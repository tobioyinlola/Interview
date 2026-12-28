"""Interviews are switched on per person: they ask, an admin approves, and only then can they start
one or have a company researched."""

import pytest

COMPANY = {"name": "Acme", "website_url": "https://acme.com/", "role": "PM"}


@pytest.fixture
async def ada(new_client, sign_in, settings):
    settings.interviews_by_request = True
    settings.admin_emails = "boss@example.com"
    async with new_client() as c:
        await sign_in(c, "ada@example.com")
        yield c


@pytest.fixture
async def boss(new_client, staff_sign_in, ada):
    async with new_client() as c:
        await staff_sign_in(c, "boss@example.com")
        yield c


async def access(c) -> str:
    return (await c.get("/api/me")).json()["interview_access"]


async def test_nobody_starts_an_interview_until_they_are_switched_on(ada, boss, sender):
    assert await access(ada) == "none"
    for r in (
        await ada.post("/api/sessions", json={}),
        await ada.post("/api/companies", json=COMPANY),
    ):
        assert (r.status_code, r.json()["error"]["code"]) == (403, "interviews_not_active")

    assert (await ada.post("/api/interviews/request")).json() == {"access": "requested"}
    assert (await ada.post("/api/interviews/request")).json() == {"access": "requested"}
    assert (await ada.post("/api/sessions", json={})).status_code == 403  # asking is not having

    people = (await boss.get("/api/admin/interviews")).json()
    assert (people["requested"], people["active"]) == (1, 0)
    (person,) = people["items"]
    assert person["email"] == "ada@example.com" and person["requested_at"]
    url = f"/api/admin/interviews/{person['id']}"
    for _ in range(2):
        assert (await boss.put(url, json={"access": "active"})).json()["access"] == "active"
    assert [m.kind for m in sender.messages].count("interviews_approved") == 1  # told once

    assert await access(ada) == "active"
    assert (await ada.post("/api/sessions", json={})).status_code == 201
    assert (await ada.post("/api/companies", json=COMPANY)).status_code == 201

    assert (await boss.put(url, json={"access": "none"})).json()["access"] == "none"
    assert (await ada.post("/api/sessions", json={})).status_code == 403


async def test_admins_have_interviews_and_only_they_can_give_them(ada, new_client, sign_in):
    me = (await ada.get("/api/me")).json()
    r = await ada.put(f"/api/admin/interviews/{me['id']}", json={"access": "active"})
    assert r.status_code == 401
    async with new_client() as c:
        await sign_in(c, "boss@example.com")
        assert await access(c) == "active"
        assert (await c.post("/api/sessions", json={})).status_code == 201


async def test_an_admin_finds_someone_who_has_not_asked(ada, boss):
    assert (await boss.get("/api/admin/interviews")).json()["items"] == []
    found = (await boss.get("/api/admin/interviews", params={"q": "ada@"})).json()["items"]
    assert [p["access"] for p in found] == ["none"]
