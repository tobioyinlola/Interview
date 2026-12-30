"""Looking through the jobs we found: what a card shows, search, filters and bookmarks."""

import uuid
from datetime import timedelta

import pytest

from .conftest import job, start

LIST = "/api/autoapply/applications"


async def titles(ada, **params) -> list[str]:
    r = await ada.get(LIST, params=params)
    assert r.status_code == 200, r.text
    return sorted(a["posting"]["company"] for a in r.json()["items"])


@pytest.fixture
async def found(ada, discovery_source, tick):
    discovery_source.postings = [
        job(
            1,
            company="Acme",
            description="Lead payments in Figma. " + "More about the role. " * 40,
            salary_min=4500.0,
            salary_max=6000.0,
            salary_currency="USD",
            salary_period="month",
        ),
        job(2, company="Globex", description="Own 100% of onboarding.", arrangement="hybrid"),
    ]
    await start(ada)
    await tick()


async def test_a_card_carries_the_short_text_and_the_salary_as_written(ada, found):
    items = (await ada.get(LIST)).json()["items"]
    acme = next(a for a in items if a["posting"]["company"] == "Acme")
    p = acme["posting"]
    assert p["summary"].startswith("Lead payments in Figma.") and len(p["summary"]) <= 200
    assert (p["salary_min"], p["salary_max"], p["salary_currency"]) == (4500, 6000, "USD")
    other = next(a for a in items if a["posting"]["company"] == "Globex")["posting"]
    assert other["salary_min"] is None  # unknown stays unknown
    full = (await ada.get(f"{LIST}/{acme['id']}")).json()
    assert len(full["description"]) > 200


async def test_search_and_filters(ada, found):
    assert await titles(ada) == ["Acme", "Globex"]
    assert await titles(ada, q="figma") == ["Acme"]  # a skill
    assert await titles(ada, q="GLOB") == ["Globex"]  # a company
    assert await titles(ada, q="hybrid onboarding") == ["Globex"]  # every word, any order
    assert await titles(ada, q="figma onboarding") == []
    assert await titles(ada, q="100%") == ["Globex"]  # a % is just a %
    assert await titles(ada, q="%") == ["Globex"]
    assert await titles(ada, arrangement="hybrid") == ["Globex"]
    assert (await ada.get(LIST, params={"arrangement": "moon"})).status_code == 422


async def test_bookmarks(ada, found, new_client, sign_in):
    first = (await ada.get(LIST)).json()["items"][0]
    assert first["saved"] is False
    r = await ada.post(f"{LIST}/{first['id']}/save", json={"saved": True})
    assert r.json()["saved"] is True and r.json()["status"] == first["status"]
    assert await titles(ada, saved=True) == [first["posting"]["company"]]
    async with new_client() as other:
        await sign_in(other, "ben@example.com")
        r = await other.post(f"{LIST}/{first['id']}/save", json={"saved": True})
        assert r.status_code == 404
    await ada.post(f"{LIST}/{first['id']}/save", json={"saved": False})
    assert await titles(ada, saved=True) == []


async def test_the_list_sorts_as_a_whole_not_page_by_page(ada, discovery_source, tick):
    names = ["globex", "Acme | Co", "Zeta", "Initech", "acme | co"]
    discovery_source.postings = [
        job(i, company=n, description=f"Role {i}") for i, n in enumerate(names, 1)
    ]
    await start(ada)
    await tick()

    async def walk(sort: str) -> list[str]:
        got, before = [], None
        while True:
            params = {"sort": sort, "limit": 2} | ({"before": before} if before else {})
            r = await ada.get(LIST, params=params)
            assert r.status_code == 200, r.text
            page = r.json()
            got += [(a["id"], a["posting"]["company"]) for a in page["items"]]
            before = page["next_cursor"]
            if before is None:
                assert len({i for i, _ in got}) == len(got) == len(names)
                return [n for _, n in got]

    az = [n.lower() for n in await walk("company")]
    assert az == sorted(n.lower() for n in names)  # capitals do not matter
    assert [n.lower() for n in await walk("-company")] == az[::-1]
    assert await walk("date") == (await walk("-date"))[::-1]
    assert len(await walk("title")) == len(names)  # equal titles are neither lost nor repeated
    assert (await ada.get(LIST, params={"sort": "salary"})).status_code == 422
    bad = await ada.get(LIST, params={"before": "nonsense"})
    assert bad.status_code == 422


async def test_the_dashboard_lists_what_employers_answered(ada, found, maker):
    from app.models import Application

    dash = "/api/autoapply/dashboard"
    assert (await ada.get(dash)).json()["replies"] == []
    first = (await ada.get(LIST)).json()["items"][0]
    async with maker() as db:
        (await db.get(Application, uuid.UUID(first["id"]))).recruiting_stage = "invited"
        await db.commit()
    d = (await ada.get(dash)).json()
    assert [(a["id"], a["recruiting_stage"]) for a in d["replies"]] == [(first["id"], "invited")]
    assert d["replied"] == 1
    got = (await ada.get(LIST, params={"status": "replied"})).json()["items"]
    assert [a["id"] for a in got] == [first["id"]]


async def test_the_dashboard_counts_what_was_sent_each_day(ada, found, maker, clock):
    from app.models import Application, SubmissionAttempt

    dash = "/api/autoapply/dashboard"
    before = [d["sent"] for d in (await ada.get(dash)).json()["daily"]]
    first = (await ada.get(LIST)).json()["items"][0]
    async with maker() as db:
        a = await db.get(Application, uuid.UUID(first["id"]))
        for i, (state, back) in enumerate(
            [("confirmed", 0), ("confirmed", 3), ("failed", 3), ("confirmed", 30)]
        ):
            db.add(
                SubmissionAttempt(
                    user_id=a.user_id,
                    application_id=a.id,
                    channel="form",
                    idempotency_key=f"d{i}",
                    state=state,
                    local_day=(clock.now - timedelta(days=back)).date(),
                    claimed_at=clock.now - timedelta(days=back),
                )
            )
        await db.commit()
    after = [d["sent"] for d in (await ada.get(dash)).json()["daily"]]
    assert [b - a for a, b in zip(before, after, strict=True)] == [0] * 10 + [1, 0, 0, 1]
