"""Reading forms before anyone's turn: published definitions mapped in full, pages looked at only
when they must be, politely, once for everyone."""

import json
from dataclasses import replace
from datetime import timedelta
from pathlib import Path

import httpx
import pytest
from sqlalchemy import select, text

from app.autoapply import (
    ats,
    browserform,
    discovery,
    formbook,
    mailsync,
    postings,
    readahead,
)
from app.autoapply.adapters import AdapterError, FormField, FormSchema
from app.models import Application, FormTemplate, JobPosting, PostingForm
from tests.autoapply.conftest import apps, job, run, start

DATA = Path(__file__).with_name("data")
GREENHOUSE = json.loads((DATA / "greenhouse_job.json").read_text())
RECRUITEE = json.loads((DATA / "recruitee_offer.json").read_text())
GH = "https://job-boards.greenhouse.io/acme/jobs/{}"


def test_every_greenhouse_question_is_mapped():
    s = readahead.greenhouse_form(GREENHOUSE)
    got = {f.name: (f.kind, f.required, f.options) for f in s.fields}
    assert got == {
        "first_name": ("text", True, []),
        "last_name": ("text", True, []),
        "email": ("text", True, []),
        "phone": ("text", False, []),
        "resume": ("file", True, []),
        "cover_letter": ("file", False, []),
        "linkedin": ("text", False, []),
        "requires_sponsorship": ("choice", True, ["Yes", "No"]),
        "question_102": ("choice", True, ["Africa", "Europe"]),
        "question_103": ("text", True, []),
        "location": ("text", True, []),
        "eeo_gender": ("choice", False, ["Male", "Female", "Decline To Self Identify"]),
        "eeo_age": ("choice", False, ["18-34", "I don't wish to answer"]),
        "demographic_56": ("choice", True, ["Veteran", "Prefer not to say"]),
        "gdpr_processing_consent_given": ("declaration", True, []),
        "gdpr_demographic_data_consent_given": ("declaration", False, []),
    }
    assert "latitude" not in str(s.fields), "what the page fills in by itself is not a question"
    sections = {f.name: getattr(f, "section", "") for f in s.fields}
    assert sections["eeo_gender"] == "voluntary" and sections["location"] == "location"


def test_a_definition_with_something_unknown_in_it_is_not_half_used():
    odd = {"questions": [{"label": "X", "fields": [{"name": "q", "type": "input_hologram"}]}]}
    with pytest.raises(readahead.UnknownShapeError):
        readahead.greenhouse_form(odd)
    with pytest.raises(readahead.UnknownShapeError):
        readahead.recruitee_form({"title": "PM"})  # says nothing about its questions


def test_a_recruitee_offer_is_mapped_when_it_carries_its_questions():
    s = readahead.recruitee_form(RECRUITEE["offer"])
    got = {f.label: (f.kind, f.required, f.options) for f in s.fields}
    assert got["When can you start?"] == ("text", True, [])
    assert got["Do you speak German?"] == ("choice", True, ["Yes", "No"])
    assert got["Your level"] == ("choice", False, ["Senior", "Lead"])
    assert got["I agree to the privacy policy"][0] == "declaration"
    assert got["Phone number"][1] and got["CV"] == ("file", True, []) and "Photo" not in got
    assert "Read this first" not in got


def test_where_a_definition_is_published():
    def url(*a):
        at = readahead.published(*a)
        return at.url if at else None

    api = "https://boards-api.greenhouse.io/v1/boards/acme/jobs/123?questions=true"
    assert url("https://boards.greenhouse.io/acme/jobs/123") == api
    assert url("https://job-boards.eu.greenhouse.io/acme/jobs/123?gh_src=x") == api
    assert url("https://boards.greenhouse.io/embed/job_app?for=acme&token=123") == api
    assert url("https://acme.com/careers?gh_jid=123", "greenhouse", "acme") == api
    assert url("https://acme.com/careers?gh_jid=123") is None  # whose board is not known
    assert url("https://acme.recruitee.com/o/pm") == "https://acme.recruitee.com/api/offers/pm"
    assert url("https://jobs.lever.co/acme/1") is None
    assert url("https://boards.greenhouse.io/embed/job_app?for=../x&token=1") is None


def test_an_employers_own_page_leads_to_the_same_form_on_greenhouse():
    listed = {"id": 9001, "title": "PM", "absolute_url": "https://acme.com/careers?gh_jid=9001"}
    raw = discovery.GreenhouseDiscovery.parse("acme", listed)
    form = "https://boards.greenhouse.io/embed/job_app?for=acme&token=9001"
    assert raw.application_url == form and raw.source_url == listed["absolute_url"]
    assert raw.evidence["employer_page"] == listed["absolute_url"]
    assert browserform.BrowserForm().supports(form)
    assert not browserform.BrowserForm().supports(listed["absolute_url"])
    hosted = {**listed, "absolute_url": "https://job-boards.greenhouse.io/acme/jobs/9001"}
    raw = discovery.GreenhouseDiscovery.parse("acme", hosted)
    assert raw.application_url == hosted["absolute_url"] and "employer_page" not in raw.evidence


async def test_a_job_stored_with_the_employers_page_gets_the_form_and_keeps_its_place(db, clock):
    listed = {"id": 9001, "title": "PM", "absolute_url": "https://acme.com/careers?gh_jid=9001"}
    new = discovery.GreenhouseDiscovery.parse("acme", {**listed, "internal_job_id": 5})
    old = replace(new, application_url=listed["absolute_url"], evidence={})
    before, _, _ = await postings.upsert(db, old, clock.now)
    ident, page = before.id, before.application_url
    after, created, _ = await postings.upsert(db, new, clock.now)
    assert (after.id, created) == (ident, False) and page == listed["absolute_url"]
    assert ats.greenhouse_job(after.application_url) == ("acme", "9001")
    assert mailsync._domains(after) == {"acme.com"}, "their own mail is still recognised"
    again, _, _ = await postings.upsert(db, old, clock.now)
    assert ats.greenhouse_job(again.application_url), "and it is never put back"


async def test_the_published_questions_win_over_what_the_page_scan_thinks_it_saw(db, clock):
    p = JobPosting(canonical_key="k", company="Acme", title="PM", application_url=GH.format(7))
    db.add(p)
    await db.flush()
    true = readahead.greenhouse_form(GREENHOUSE)
    fields = formbook.fields_from([(1, true)])
    await formbook.remember(db, p, fields, source="public", now=clock.now)
    twins = FormSchema([*true.fields, FormField("x1", "Select...", True)], "page")
    del twins.fields[2]
    await formbook.saw(db, p, [(1, twins)], clock.now)
    stored = await formbook.fresh(db, p.id, clock.now)
    assert {f.name for f in stored.schema.fields} == {f.name for f in true.fields}
    assert len((await db.execute(select(FormTemplate))).scalars().all()) == 1


# -------------------------------------------------------------------------------- the rounds


@pytest.fixture
def real_form(form, monkeypatch):
    """The fixture form, taken for a real one that supports the systems we fill in."""
    monkeypatch.setattr(form, "real", True)
    monkeypatch.setattr(form, "supports", browserform.BrowserForm().supports)
    form.reads = []
    plain = form.read_form

    async def read(url):
        form.reads.append(url)
        return await plain(url)

    form.read_form = read
    return form


def board(answers: dict[str, httpx.Response | int], asked: list[str]) -> httpx.MockTransport:
    def answer(req: httpx.Request) -> httpx.Response:
        asked.append(str(req.url))
        ident = req.url.path.rsplit("/", 1)[-1]
        got = answers.get(ident, GREENHOUSE)
        return httpx.Response(got) if isinstance(got, int) else httpx.Response(200, json=got)

    return httpx.MockTransport(answer)


async def two_people(new_client, sign_in, maker, discovery_source, postings) -> None:
    from uuid import UUID

    from app.models import Note
    from tests.autoapply.conftest import CV

    discovery_source.postings = postings
    for who in ("ada", "bola"):
        async with new_client() as c:
            me = (await sign_in(c, f"{who}@example.com")).json()
            async with maker() as db:
                db.add(Note(user_id=UUID(me["id"]), content=CV, role="PM"))
                await db.commit()
            await start(c)
            await run(c)


async def test_a_published_form_is_read_once_for_everyone_and_wakes_the_preparation(
    new_client, sign_in, discovery_source, real_form, maker, settings, clock
):
    await two_people(
        new_client, sign_in, maker, discovery_source, [job(1, application_url=GH.format(7))]
    )
    asked: list[str] = []
    got = await readahead.read_published(
        maker, settings, real_form, clock.now, transport=board({}, asked)
    )
    assert got == {"read": 1, "closed": 0, "later": 0, "open_page": 0} and len(asked) == 1
    again = await readahead.read_published(
        maker, settings, real_form, clock.now, transport=board({}, asked)
    )
    assert again["read"] == 0 and len(asked) == 1 and not real_form.reads, "one look per job"
    async with maker() as db:
        p = (await db.execute(select(JobPosting))).scalar_one()
    by = {q["field"]: q for q in p.questions}
    assert by["requires_sponsorship"]["options"] == ["Yes", "No"]
    assert "resume" not in by and "cover_letter" not in by, "those come from the package"


async def test_a_form_an_older_worker_read_during_an_update_is_read_once_more(
    new_client, sign_in, discovery_source, real_form, maker, settings, clock
):
    await two_people(
        new_client, sign_in, maker, discovery_source, [job(1, application_url=GH.format(7))]
    )
    asked: list[str] = []

    async def look():
        t = board({}, asked)
        got = await readahead.read_published(maker, settings, real_form, clock.now, transport=t)
        return got["read"]

    assert await look() == 1
    async with maker() as db:
        await db.execute(text("update aa_posting_forms set reader = 0"))
        await db.commit()
    assert await look() == 1 and await look() == 0


async def test_a_job_that_is_gone_is_closed_and_a_busy_board_is_asked_again_later(
    ada, discovery_source, real_form, maker, settings, clock
):
    discovery_source.postings = [job(n, application_url=GH.format(n)) for n in (1, 2, 3)]
    await start(ada)
    await run(ada)
    asked: list[str] = []
    odd = {"questions": [{"label": "X", "fields": [{"name": "q", "type": "input_hologram"}]}]}
    net = board({"1": 404, "2": 503, "3": odd}, asked)
    got = await readahead.read_published(maker, settings, real_form, clock.now, transport=net)
    assert got == {"read": 0, "closed": 1, "later": 1, "open_page": 1}
    assert sorted(a["status"] for a in await apps(ada)) == ["expired", "queued", "queued"]
    # the one with something unknown in it is looked at on its page instead
    pages = await readahead.read_pages(maker, settings, real_form, clock.now)
    assert pages["read"] == 1 and real_form.reads == [GH.format(3)]
    # the busy one again, after its wait
    later = clock.now + timedelta(hours=1)
    got = await readahead.read_published(maker, settings, real_form, later, transport=net)
    assert got["later"] == 1 and len(asked) == 4


async def test_one_site_is_asked_a_few_times_a_minute_and_no_more(
    ada, discovery_source, real_form, maker, settings, clock
):
    settings.autoapply_readahead_host_per_minute = 2
    discovery_source.postings = [job(n, application_url=GH.format(n)) for n in range(1, 6)]
    await start(ada)
    await run(ada)
    asked: list[str] = []
    net = board({}, asked)
    for seconds, total in ((0, 2), (20, 2), (61, 4)):
        await readahead.read_published(
            maker, settings, real_form, clock.now + timedelta(seconds=seconds), transport=net
        )
        assert len(asked) == total


async def test_pages_are_only_looked_at_within_the_budget_and_what_stops_us_is_kept(
    ada, discovery_source, real_form, maker, settings, clock
):
    urls = [f"https://jobs.lever.co/acme/{n}" for n in range(5)]
    discovery_source.postings = [job(n, application_url=u) for n, u in enumerate(urls)]
    await start(ada)
    await run(ada)
    settings.autoapply_readahead_browser_per_run = 5
    settings.autoapply_readahead_browser_daily = 4
    said = {
        urls[0]: "The employer asks you to sign in to apply.",
        urls[1]: "No application form was found on that page.",
        urls[2]: "This job is no longer open.",
    }

    async def read(url):
        real_form.reads.append(url)
        if url in said:
            raise AdapterError("rejected", said[url])
        return FormSchema([FormField("captcha", "Prove you are human", kind="captcha")], "c")

    real_form.read_form = read
    await readahead.read_pages(maker, settings, real_form, clock.now)
    assert len(real_form.reads) == 4
    settings.autoapply_readahead_browser_daily = 100
    await readahead.read_pages(maker, settings, real_form, clock.now)
    await readahead.read_pages(maker, settings, real_form, clock.now)
    assert sorted(real_form.reads) == urls
    async with maker() as db:
        rows = await db.execute(
            select(JobPosting.application_url, PostingForm.blocked).join(
                PostingForm, PostingForm.posting_id == JobPosting.id
            )
        )
        why = {u: b for u, b in rows.all()}
    assert [why[u] for u in urls] == ["login", "none", "closed", "human_check", "human_check"]


async def test_nothing_is_read_for_jobs_nobody_waits_for_or_with_the_switch_off(
    ada, discovery_source, real_form, maker, settings, clock
):
    discovery_source.postings = [job(1, application_url="https://jobs.lever.co/acme/1")]
    await start(ada)
    await run(ada)
    async with maker() as db:
        await db.execute(text("UPDATE aa_applications SET status = 'submitted'"))
        await db.commit()
    await readahead.read_pages(maker, settings, real_form, clock.now)
    async with maker() as db:
        await db.execute(text("UPDATE aa_applications SET status = 'queued'"))
        await db.commit()
    settings.autoapply_readahead = False
    assert await readahead.run(maker, settings, real_form) == {} and not real_form.reads


async def test_a_queued_job_is_prepared_again_once_its_form_is_known(
    ada, discovery_source, form, maker, settings, clock, tick
):
    """It was ready to go with nothing known about its form. The form asks something new: that is
    found out now, not in front of the employer's page."""
    settings.autoapply_form_dispatch = False
    discovery_source.postings = [job(1)]
    await start(ada)
    await run(ada)
    assert (await apps(ada))[0]["status"] == "queued"
    clock.now += timedelta(minutes=5)
    async with maker() as db:
        p = (await db.execute(select(JobPosting))).scalar_one()
        fields = [FormField("email", "Email"), FormField("visa", "Which visa do you hold?")]
        await readahead.keep(db, p, FormSchema(fields, "x"), clock.now)
        await db.execute(text('UPDATE aa_profiles SET active_hours = \'{"start": 1, "end": 2}\''))
        await db.commit()
    await tick()
    async with maker() as db:
        a = (await db.execute(select(Application))).scalar_one()
    assert a.status == "needs_answer" and a.needs_input[0]["question"] == "Which visa do you hold?"
