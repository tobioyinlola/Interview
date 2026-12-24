"""Looking through the jobs we found: what a card shows, search, filters and bookmarks."""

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
