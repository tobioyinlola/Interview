"""The second set of job sources, against sample responses in each feed's format. None has been run
against its live service from here (no outbound network)."""

import json
import xml.etree.ElementTree as ET
from datetime import UTC, datetime

import httpx
import pytest

from app.autoapply import discovery
from app.autoapply import sources_more as more
from app.autoapply.adapters import AdapterError
from app.autoapply.postings import normalise
from app.config import Settings

NOW = datetime(2026, 11, 2, 9, 0, tzinfo=UTC)


def reply(body, status=200, seen=None):
    def handler(req: httpx.Request) -> httpx.Response:
        if seen is not None:
            seen.append(req)
        if isinstance(body, bytes | str):
            return httpx.Response(status, content=body)
        return httpx.Response(status, json=body)

    return httpx.MockTransport(handler)


async def test_jobicy():
    body = {
        "jobs": [
            {
                "id": 5,
                "url": "https://jobicy.com/jobs/5-pm",
                "jobTitle": "Product Manager",
                "companyName": "Acme",
                "jobGeo": "Anywhere",
                "jobType": ["full-time"],
                "jobIndustry": ["Product"],
                "jobDescription": "<p>Lead <b>it</b></p>",
                "pubDate": "2026-11-01T08:00:00+00:00",
                "salaryMin": 90000,
                "salaryMax": 120000,
                "salaryCurrency": "USD",
                "salaryPeriod": "yearly",
            },
            {"id": 6, "url": "", "jobTitle": "No link"},
        ]
    }
    jobs = await more.JobicySource(reply(body)).search({}, NOW)
    assert len(jobs) == 1
    j = jobs[0]
    assert j.company == "Acme" and j.arrangement == "remote" and j.salary_min == 90000
    assert "<" not in j.description and j.requisition_id == "jobicy-5"


async def test_himalayas_pages_until_short():
    seen: list[httpx.Request] = []
    rows = [
        {
            "title": f"Role {i}",
            "companyName": "Co",
            "applicationLink": f"https://himalayas.app/j/{i}",
            "guid": f"g{i}",
            "locationRestrictions": ["Nigeria"],
            "pubDate": 1793000000,
        }
        for i in range(3)
    ]
    jobs = await more.HimalayasSource(reply({"jobs": rows}, seen=seen)).search({}, NOW)
    assert len(seen) == 1 and len(jobs) == 3 and jobs[0].region == "Nigeria"


async def test_muse_and_working_nomads():
    muse = {
        "results": [
            {
                "id": 1,
                "name": "Designer",
                "company": {"name": "Muse Co"},
                "locations": [{"name": "Flexible / Remote"}],
                "refs": {"landing_page": "https://www.themuse.com/jobs/1"},
                "contents": "<p>Design</p>",
                "publication_date": "2026-11-01T00:00:00Z",
            }
        ]
    }
    (m,) = await more.MuseSource(reply(muse)).search({}, NOW)
    assert m.company == "Muse Co" and m.arrangement == "remote"
    nomads = [
        {
            "url": "https://www.workingnomads.com/jobs/x",
            "title": "Dev",
            "company_name": "N",
            "description": "<b>hi</b>",
            "pub_date": "2026-11-01T00:00:00Z",
        }
    ]
    (n,) = await more.WorkingNomadsSource(reply(nomads)).search({}, NOW)
    assert n.region == "Anywhere" and n.description == "hi"


RSS = """<?xml version="1.0"?><rss><channel><item>
<title>Acme: Senior PM</title><link>https://weworkremotely.com/jobs/1</link>
<region>Anywhere in the World</region><category>Product</category><type>Full-Time</type>
<pubDate>Mon, 02 Nov 2026 09:00:00 +0000</pubDate><description>&lt;p&gt;Lead&lt;/p&gt;</description>
</item></channel></rss>"""


async def test_weworkremotely_splits_company_from_title():
    (j,) = await more.WeWorkRemotelySource(reply(RSS)).search({}, NOW)
    assert j.company == "Acme" and j.title == "Senior PM" and j.description == "Lead"
    assert j.posted_at is not None


async def test_xml_with_entity_tricks_is_refused():
    bomb = (
        '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]><rss>&b;</rss>'
    )
    with pytest.raises(AdapterError):
        await more.WeWorkRemotelySource(reply(bomb)).search({}, NOW)


async def test_smartrecruiters_reads_each_posting_once():
    seen: list[httpx.Request] = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(req)
        if req.url.path.endswith("/postings"):
            return httpx.Response(
                200,
                json={
                    "content": [
                        {
                            "id": "77",
                            "name": "Analyst",
                            "company": {"name": "Big Co"},
                            "location": {"city": "Lagos", "country": "ng", "remote": False},
                            "typeOfEmployment": {"label": "Full-time"},
                            "releasedDate": "2026-11-01T00:00:00Z",
                        }
                    ]
                },
            )
        return httpx.Response(
            200, json={"jobAd": {"sections": {"jobDescription": {"text": "<p>Numbers</p>"}}}}
        )

    (j,) = await more.SmartRecruitersSource(["bigco"], httpx.MockTransport(handler)).search({}, NOW)
    assert len(seen) == 2 and j.description == "Numbers" and j.region == "Lagos, NG"
    assert j.source_url == "https://jobs.smartrecruiters.com/bigco/77"


async def test_recruitee_workable_personio():
    rec = {
        "offers": [
            {
                "id": 1,
                "title": "Ops",
                "careers_url": "https://a.recruitee.com/o/1",
                "city": "Berlin",
                "country": "Germany",
                "remote": True,
                "description": "<p>x</p>",
            }
        ]
    }
    (r,) = await more.RecruiteeSource(["a"], reply(rec)).search({}, NOW)
    assert r.arrangement == "remote" and r.region == "Berlin, Germany"
    wk = {
        "name": "Wk Co",
        "jobs": [
            {
                "title": "QA",
                "shortcode": "AB1",
                "url": "https://apply.workable.com/wk/j/AB1/",
                "city": "Accra",
                "country": "Ghana",
                "description": "<p>t</p>",
            }
        ],
    }
    (w,) = await more.WorkableSource(["wk"], reply(wk)).search({}, NOW)
    assert w.company == "Wk Co" and w.region == "Accra, Ghana"
    xml = """<workzag-jobs><position><id>9</id><name>HR Lead</name><office>Munich</office>
    <department>People</department><employmentType>permanent</employmentType>
    <jobDescriptions><jobDescription><name>Tasks</name><value>&lt;p&gt;Hire&lt;/p&gt;</value></jobDescription></jobDescriptions>
    <createdAt>2026-11-01T00:00:00+00:00</createdAt></position></workzag-jobs>"""
    (p,) = await more.PersonioSource(["pco"], reply(xml)).search({}, NOW)
    assert p.title == "HR Lead" and p.description == "Hire" and p.source_url.endswith("/job/9")


async def test_busy_source_is_transient():
    with pytest.raises(AdapterError) as e:
        await more.JobicySource(reply({}, status=429)).search({}, NOW)
    assert e.value.transient


def test_all_are_built_by_name_and_labelled():
    names = ",".join([*discovery.MORE_BROAD, *discovery.MORE_COMPANY])
    s = Settings(autoapply_discovery_sources=names, autoapply_recruitee_companies="a")
    built = discovery.build_sources(s)
    assert len(built) == 10
    assert len(discovery.source_labels(s)) == 10
    assert all(n in discovery.KNOWN_SOURCES for n in names.split(","))


MJM_FEED = """<?xml version="1.0"?><rss version="2.0"><channel>
<item><title><![CDATA[Field Engineer at Winbert]]></title><industry>Engineering</industry>
<link>https://www.myjobmag.com/jobs/field-engineer-at-winbert</link>
<pubDate>Mon, 02 Nov 2026 08:00:00 GMT</pubDate><description>We mend things.</description></item>
<item><title>Jobs at Many</title><link>https://www.myjobmag.com/jobs/jobs-at-many</link></item>
<item><title>Elsewhere at X</title><link>https://example.com/jobs/1</link></item>
</channel></rss>"""
MJM_PAGE = """<b class="x">Expires:</b> Nov 20, 2026<ul class="job-key-info">
<li><span class="jkey-title">Job Type</span> <span class="jkey-info"><a>Full Time</a> , <a>Onsite</a></span></li>
<li><span class="jkey-title">Location</span> <span class="jkey-info"><a>Lagos</a></span></li>
<li><span class="jkey-title">City</span> <span class="jkey-info"><a>Yaba</a></span></li>
<li><span class="jkey-title">Salary Range</span> <span class="jkey-info">₦100,000 - ₦150,000/month</span></li></ul>
<div class="job-details"><p>Mend machines.</p></div>
<h2 id="application-method"><b>Method of Application </b></h2> <div class="b"> <p>Interested candidates
should forward their CV to: <strong>jobs@winbert.ng or Whatsapp 09121748860</strong> using the position
as subject of email.</p></div>"""


async def test_myjobmag_reads_naira_pay_and_where_to_send_the_cv(monkeypatch):
    monkeypatch.setattr(more.MyJobMagSource, "_read", {})
    monkeypatch.setattr(more.MyJobMagSource, "PAUSE", 0)
    asked = []

    def handler(req):
        asked.append(str(req.url))
        if req.url.path == "/jobsxml.xml":
            return httpx.Response(200, content=MJM_FEED)
        if "/jobs-by-field/" in req.url.path:
            return httpx.Response(404)
        two = '<div class="job-details">a</div><div class="job-details">b</div>'
        return httpx.Response(200, text=two if "many" in req.url.path else MJM_PAGE)

    source = more.MyJobMagSource(httpx.MockTransport(handler))
    jobs = await source.search({}, NOW)
    assert len(jobs) == 1  # a page of several vacancies is not one job
    j = normalise(jobs[0])
    assert (j["title"], j["company"], j["region"]) == (
        "Field Engineer", "Winbert", "Yaba, Lagos, Nigeria",
    )  # fmt: skip
    assert (j["salary_min"], j["salary_max"]) == (100_000, 150_000)
    assert (j["salary_currency"], j["salary_period"]) == ("NGN", "month")
    assert j["apply_email"] == "jobs@winbert.ng" and "0912" not in j["description"]
    assert (j["arrangement"], j["contract"]) == ("onsite", "full_time")
    assert j["expires_at"].date().isoformat() == "2026-11-20"
    assert len(await source.search({}, NOW)) == 1
    assert len([u for u in asked if "at-winbert" in u]) == 1  # a page is read once
    assert not any("example.com" in u for u in asked)


def test_a_myjobmag_advert_that_gives_the_employers_own_link_is_applied_to_there():
    def parsed(how):
        from defusedxml import ElementTree

        item = ElementTree.fromstring(MJM_FEED).find("channel/item")
        page = MJM_PAGE.split('<h2 id="application-method">')[0]
        page += f'<h2 id="application-method">How</h2><div class="b">{how}</div>'
        return more.MyJobMagSource.parse(item, page)

    advert = "https://www.myjobmag.com/jobs/field-engineer-at-winbert"
    own = parsed('Apply <a href="https://jobs.lever.co/winbert/1?a=1&amp;b=2">here</a>.')
    assert own.application_url == "https://jobs.lever.co/winbert/1?a=1&b=2"
    assert own.source_url == advert and own.evidence["apply_link"]
    # their redirect is closed to robots, two links are a guess, a chat group is not a form
    for how in (
        'Go to Winbert on winbert.ng <a href="/apply-now/14">to apply</a>',
        "https://winbert.ng/a or https://winbert.ng/b",
        '<a href="https://chat.whatsapp.com/x">join</a>',
        '<a href="https://www.linkedin.com/jobs/view/1">apply</a>',
    ):
        got = parsed(how)
        assert got.application_url == advert and "apply_link" not in got.evidence


async def test_the_tech_sections_of_myjobmag_are_looked_through(monkeypatch):
    monkeypatch.setattr(more.MyJobMagSource, "_read", {})
    monkeypatch.setattr(more.MyJobMagSource, "PAUSE", 0)
    monkeypatch.setattr(more.MyJobMagSource, "FIELDS", (("information-technology", 3),))
    asked = []
    data = {
        "@type": "JobPosting",
        "title": "Backend &amp; Cloud Engineer",
        "datePosted": "2026-10-20T09:00:00+00:00",
        "hiringOrganization": {"name": "Naija Pay"},
        "industry": "Fintech",
    }
    told = f'<script type="application/ld+json">{json.dumps(data)}</script>'

    def handler(req):
        path = req.url.path
        asked.append(path)
        if path == "/jobsxml.xml":
            return httpx.Response(200, content=MJM_FEED)
        if path.startswith("/jobs-by-field/"):
            n = path.rsplit("/", 1)[-1]
            n = n if n.isdigit() else "1"
            return httpx.Response(200, text=f'<h2><a href="/job/engineer-{n}">Engineer</a></h2>')
        return httpx.Response(200, text=told + MJM_PAGE)

    source = more.MyJobMagSource(httpx.MockTransport(handler))
    jobs = [normalise(p) for p in await source.search({}, NOW)]
    assert [j["title"] for j in jobs].count("Backend & Cloud Engineer") == 3
    tech = jobs[0]
    assert tech["company"] == "Naija Pay" and tech["industry"] == "Fintech"
    assert tech["posted_at"].date().isoformat() == "2026-10-20"
    assert tech["apply_email"] == "jobs@winbert.ng"
    asked.clear()
    await source.search({}, NOW)
    sections = [p for p in asked if "by-field" in p]
    assert len(sections) == 1, "nothing new on the first page: the others were read before"
    assert not [p for p in asked if p.startswith("/job/")]


async def test_one_myjobmag_advert_reached_by_two_links_is_one_job(monkeypatch, maker):
    """The feed and the site link to the same advert differently, down to its number."""
    from sqlalchemy import func, select

    from app.autoapply.postings import upsert
    from app.models import JobPosting

    own = "https://www.myjobmag.com/job/engineer-winbert-6"
    page = f'<link rel="canonical" href="{own}" />' + MJM_PAGE
    data = {"@type": "JobPosting", "title": "Engineer", "hiringOrganization": {"name": "Winbert"}}
    told = page + f'<script type="application/ld+json">{json.dumps(data)}</script>'
    feed = "https://www.myjobmag.com/jobs/engineer-at-winbert-2"
    item = ET.fromstring(f"<item><title>Engineer at Winbert</title><link>{feed}</link></item>")
    by_feed = more.MyJobMagSource.parse(item, page)
    by_site = more.MyJobMagSource.parse(None, told, own)
    before = more.MyJobMagSource.parse(item, MJM_PAGE)  # as it was stored until now
    assert by_feed.requisition_id == by_site.requisition_id != before.requisition_id
    async with maker() as db:
        for sighting in (before, by_feed, by_site):
            await upsert(db, sighting, NOW)
        await db.commit()
        assert (await db.execute(select(func.count(JobPosting.id)))).scalar_one() == 1
