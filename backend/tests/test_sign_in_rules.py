"""Sign-in without emailed links, the country asked for at sign-up, and the back office's address."""

import pytest
from sqlalchemy import select

from app.config import Settings
from app.models import User
from app.services.geo import clean_country, place
from app.services.passwords import hash_password

ME = "ada@example.com"
NEW = {"email": ME, "password": "Correct-horse-9battery", "full_name": "Ada Obi"}


@pytest.fixture(autouse=True)
def rules(settings):
    settings.email_link_sign_in, settings.share_to_unlock = False, True
    settings.admin_emails = "boss@example.com"


async def _user(db) -> User:
    return (await db.execute(select(User).where(User.email == ME))).scalar_one()


async def test_no_sign_in_link_is_sent(new_client, sender, db):
    db.add(User(email=ME))
    await db.commit()
    async with new_client() as c:
        r = await c.post("/api/auth/request-link", json={"email": ME})
        assert r.status_code == 410 and "Forgot password" in r.json()["error"]["message"]
        r = await c.post("/api/admin/auth/request-link", json={"email": "boss@example.com"})
        assert r.status_code == 410
    assert sender.messages == []


async def test_someone_without_a_password_makes_one_and_is_signed_in(new_client, sender, db):
    db.add(User(email=ME))
    await db.commit()
    async with new_client() as c:
        await c.post("/api/auth/request-reset", json={"email": ME})
        token = sender.token_for(ME)
        r = await c.post(
            "/api/auth/reset-password", json={"token": token, "password": NEW["password"]}
        )
        assert r.status_code == 200 and (await c.get("/api/me")).json()["has_password"]


async def test_signing_up_again_says_there_is_an_account_and_never_signs_in(new_client, sender, db):
    db.add(User(email=ME))
    await db.commit()
    async with new_client() as c:
        r = await c.post("/api/auth/signup", json=NEW)
        assert r.status_code == 202 and r.json() == {"status": "sent"}  # tells a stranger nothing
        assert sender.kinds(ME) == ["have_account"]
        r = await c.post("/api/auth/verify", json={"token": sender.token_for(ME)})
        assert r.status_code == 400  # only good for choosing a new password


async def test_the_country_chosen_at_sign_up_is_kept(new_client, sender, db):
    async with new_client() as c:
        await c.post("/api/auth/signup", json={**NEW, "country": "nigeria"})
        r = await c.post("/api/auth/verify", json={"token": sender.token_for(ME)})
        assert r.json()["country"] == "Nigeria"
    assert (await _user(db)).country == "Nigeria"


async def test_an_older_app_that_sends_no_country_gets_the_one_it_comes_from(
    new_client, sender, db
):
    async with new_client() as c:
        await c.post("/api/auth/signup", json=NEW, headers={"cf-ipcountry": "GH"})
        await c.post("/api/auth/verify", json={"token": sender.token_for(ME)})
    assert (await _user(db)).country == "Ghana"


async def test_a_made_up_country_is_refused(new_client):
    async with new_client() as c:
        r = await c.post("/api/auth/signup", json={**NEW, "country": "Atlantis"})
        assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_country"


async def test_the_sign_up_form_is_told_the_likely_country(new_client):
    async with new_client() as c:
        r = await c.get(
            "/api/auth/providers",
            headers={"x-vercel-id": "x", "x-vercel-ip-country": "NG", "cf-ipcountry": "US"},
        )
        assert r.json()["country"] == "Nigeria"  # the visitor's, not our own proxy's
        assert (await c.get("/api/auth/providers")).json()["country"] is None


def test_place_uses_the_time_zone_when_the_network_says_nothing():
    nothing = {}.get
    assert place(nothing, "Africa/Lagos").country == "Nigeria"
    assert place(nothing, "Mars/Olympus").country is None
    p = place({"x-vercel-id": "a", "x-vercel-ip-city": "S%C3%A3o%20Paulo<b>"}.get)
    assert p.city == "São Paulob" and p.country is None
    assert clean_country(" united kingdom ") == "United Kingdom" and clean_country("") is None


async def test_without_the_address_there_is_no_staff_sign_in(new_client, settings, db):
    db.add(User(email="boss@example.com", password_hash=hash_password(NEW["password"])))
    await db.commit()
    body = {"email": "boss@example.com", "password": NEW["password"]}
    async with new_client() as c:
        for key in ("", "admin", "x" * 32):
            r = await c.post("/api/admin/auth/login", json=body, headers={"x-office-key": key})
            assert r.status_code == 404
            assert (await c.post("/api/door", json={"key": key})).status_code == 404
        assert (await c.post("/api/door", json={"key": settings.office_path})).status_code == 204
        assert (await c.post("/api/admin/auth/login", json=body)).status_code == 200


def test_the_address_is_never_a_guessable_default():
    a = Settings(cookie_secret="one").office_path  # type: ignore[arg-type]
    b = Settings(cookie_secret="two").office_path  # type: ignore[arg-type]
    assert a != b and len(a) == 32
    assert Settings(admin_path="/chosen-by-us/").office_path == "chosen-by-us"  # type: ignore[arg-type]


@pytest.mark.parametrize("can", [True, False])
async def test_only_a_version_that_can_show_sharing_makes_new_people_share(
    new_client, sender, db, can
):
    async with new_client() as c:
        await c.post(
            "/api/auth/signup", json={**NEW, "country": "nigeria", "can_share": can, "news": can}
        )
        await c.post("/api/auth/verify", json={"token": sender.token_for(ME)})
    u = await _user(db)
    assert (u.share_needed, u.marketing_ok) == (can, can)
