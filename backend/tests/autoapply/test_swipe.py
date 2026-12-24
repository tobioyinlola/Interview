"""Choosing by swiping: a match waits for a yes, and only a yes is applied to."""

import pytest

from .conftest import apps, job, start

API = "/api/autoapply"


async def deck(ada, **params) -> list[str]:
    r = await ada.get(f"{API}/deck", params=params)
    assert r.status_code == 200, r.text
    return [a["posting"]["company"] for a in r.json()["items"]]


async def pick(ada, company: str, choice: str):
    everything = await apps(ada)
    one = next(a for a in everything if a["posting"]["company"] == company)
    return await ada.post(f"{API}/applications/{one['id']}/choose", json={"choice": choice})


async def status(ada, company: str) -> str:
    return next(a["status"] for a in await apps(ada) if a["posting"]["company"] == company)


@pytest.fixture
async def dealt(ada, discovery_source, tick):
    discovery_source.postings = [
        job(1, company="Acme", salary_min=10.0, salary_currency="USD", salary_period="hour"),
        job(2, company="Globex", contract="contract"),
    ]
    await start(ada, pick_first=True)
    await tick()


async def test_nothing_is_prepared_or_sent_until_they_say_yes(ada, dealt, tick, form):
    assert sorted(await deck(ada)) == ["Acme", "Globex"]
    assert (await ada.get(f"{API}/dashboard")).json()["to_choose"] == 2
    await tick()
    assert await status(ada, "Acme") == "eligible"
    full = (await ada.get(f"{API}/deck")).json()["items"][0]
    detail = (await ada.get(f"{API}/applications/{full['id']}")).json()
    assert detail["package"] is None and detail["attempts"] == []
    assert "role" in full["fits"] and "open" not in full["fits"]


async def test_right_is_applied_to_and_left_is_not(ada, dealt, tick):
    assert (await pick(ada, "Acme", "apply")).status_code == 200
    assert (await pick(ada, "Acme", "apply")).status_code == 200  # sent twice: still one yes
    assert (await pick(ada, "Globex", "pass")).json()["status"] == "skipped"
    assert await deck(ada) == []
    await tick()
    assert await status(ada, "Acme") == "submitted"
    assert await status(ada, "Globex") == "skipped"
    r = await pick(ada, "Acme", "undo")
    assert r.status_code == 409  # it has gone out


async def test_the_last_swipe_can_be_taken_back(ada, dealt, tick):
    for choice in ("apply", "pass"):
        await pick(ada, "Acme", choice)
        assert await deck(ada) == ["Globex"]
        assert (await pick(ada, "Acme", "undo")).status_code == 200
        assert sorted(await deck(ada)) == ["Acme", "Globex"]
    await tick()
    assert await status(ada, "Acme") == "eligible"


async def test_the_deck_can_be_narrowed(ada, dealt):
    assert await deck(ada, contract="contract,part_time") == ["Globex"]
    assert await deck(ada, paid=True) == ["Acme"]
    assert await deck(ada, arrangement="onsite") == []
    assert (await ada.get(f"{API}/deck", params={"seniority": "boss"})).status_code == 422


async def test_changing_to_automatic_applies_to_the_rest(ada, dealt, tick):
    await ada.put(f"{API}/profile", json={"pick_first": False})
    assert await deck(ada) == []
    await tick()
    assert {await status(ada, "Acme"), await status(ada, "Globex")} == {"submitted"}


async def test_without_it_every_match_is_applied_to_as_before(ada, discovery_source, tick):
    discovery_source.postings = [job(1, company="Acme")]
    await start(ada)
    await tick()
    assert await status(ada, "Acme") == "submitted" and await deck(ada) == []


async def test_only_your_own_jobs(ada, dealt, new_client, sign_in):
    one = (await ada.get(f"{API}/deck")).json()["items"][0]
    async with new_client() as other:
        await sign_in(other, "ben@example.com")
        r = await other.post(f"{API}/applications/{one['id']}/choose", json={"choice": "apply"})
        assert r.status_code == 404
