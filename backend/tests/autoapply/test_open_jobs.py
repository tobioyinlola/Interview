"""The open jobs anyone can see on the website, before signing up."""

from datetime import timedelta

import pytest

from app.models import JobPosting


@pytest.fixture
async def client(new_client):
    async with new_client() as c:
        yield c


@pytest.fixture
def post(maker, clock):
    async def add(title, company="Acme", source="ashby", days=0, seen=0, expired=False, **over):
        now = clock.now
        async with maker() as db:
            db.add(
                JobPosting(
                    canonical_key=f"{company}-{title}-{source}",
                    title=title,
                    company=company,
                    source=source,
                    description="Write to hr@acme.example",
                    apply_email="hr@acme.example",
                    hiring_contact="grace@acme.example",
                    posted_at=now - timedelta(days=days),
                    created_at=now - timedelta(days=days),
                    last_seen_at=now - timedelta(days=seen),
                    expires_at=now - timedelta(hours=1) if expired else None,
                    **over,
                )
            )
            await db.commit()

    return add


async def ask(client, **params):
    r = await client.get("/api/open-jobs", params=params)
    assert r.status_code == 200
    return r.json()


async def test_shows_real_jobs_that_are_open_now_without_signing_in(client, post):
    await post("Product Manager", region="Lagos, Nigeria", arrangement="hybrid")
    await post("Nurse", company="Clinic", days=3)
    await post("Old Listing", company="Gone", seen=9)
    await post("Closed Role", company="Shut", expired=True)
    j = await ask(client)
    assert (j["open"], j["today"], j["found"]) == (2, 1, 2)
    assert j["jobs"][0] == {
        "title": "Product Manager",
        "company": "Acme",
        "place": "Lagos, Nigeria",
        "arrangement": "hybrid",
        "days": 0,
        "via": None,
    }
    assert j["jobs"][1]["days"] == 3


async def test_never_says_who_to_write_to_or_what_the_advert_says(client, post):
    await post("Product Manager")
    r = await client.get("/api/open-jobs")
    assert "@" not in r.text and "description" not in r.text


async def test_finds_the_role_asked_for_and_not_ones_that_only_sound_like_it(client, post):
    await post("Senior Product Manager, Payments")
    await post("Product Marketing Manager", company="Beta")
    await post("Accountant", company="Ledger")
    j = await ask(client, role="  product   MANAGER ")
    assert j["found"] == 1 and j["open"] == 3
    assert [x["title"] for x in j["jobs"]] == ["Senior Product Manager, Payments"]
    for nothing in ("Astronaut", "!!"):
        assert (await ask(client, role=nothing))["jobs"] == []


async def test_a_country_comes_first_then_what_is_open_to_everyone(client, post):
    await post("Designer", company="Anywhere Co", region="Worldwide", arrangement="remote")
    await post("Designer", company="Lagos Co", region="Lagos, Nigeria", days=2)
    await post("Designer", company="Berlin Co", region="Berlin, Germany")
    await post("Designer", company="Silent Co")
    j = await ask(client, role="designer", country="Nigeria")
    assert [x["company"] for x in j["jobs"]] == ["Lagos Co", "Anywhere Co"]
    assert j["found"] == 2


async def test_uses_employers_own_boards_and_credits_the_one_job_site(client, post):
    await post("Driver", company="Haulage", source="myjobmag")
    await post("Writer", company="Feed Co", source="remoteok")
    await post("Tester", company="Made Up", source="sample")
    j = await ask(client)
    assert [(x["company"], x["via"]) for x in j["jobs"]] == [("Haulage", "MyJobMag")]


async def test_shows_one_job_for_each_company_and_no_more_than_eight(client, post):
    for i in range(10):
        await post(f"Designer {i}", company=f"Co {i}")
    await post("Designer again", company="Co 1")
    j = await ask(client, role="designer")
    assert j["found"] == 11 and len(j["jobs"]) == 8
    assert len({x["company"] for x in j["jobs"]}) == 8


async def test_the_database_is_read_once_for_many_visitors(client, post):
    await post("Designer")
    assert (await ask(client))["open"] == 1
    await post("Writer", company="Later")
    assert (await ask(client))["open"] == 1  # the same shelf, for ten minutes
