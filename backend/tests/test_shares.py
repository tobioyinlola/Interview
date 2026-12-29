"""Sharing to unlock the free applications: what counts as a share, what does not, and what waits."""

import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.models import ShareLink, User
from app.services import plans, shares

TODAY = datetime.now(UTC).date()
PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1"
READERS = {
    "whatsapp": "WhatsApp/2.24.6.77 A",
    "x": "Twitterbot/1.0",
    "linkedin": "LinkedInBot/1.0 (compatible; Mozilla/5.0; +http://www.linkedin.com)",
}


@pytest.fixture
async def person(new_client, sign_in, engine, settings):
    """A new person whose free applications wait for the shares: (client, id, sessions)."""
    settings.share_to_unlock = True
    sf = async_sessionmaker(engine, expire_on_commit=False)
    async with new_client() as c:
        await sign_in(c, "new@example.com")
        uid = uuid.UUID((await c.get("/api/me")).json()["id"])
        async with sf() as db:
            await db.execute(update(User).where(User.id == uid).values(share_needed=True))
            await db.commit()
        yield c, uid, sf


async def places(c):
    d = (await c.get("/api/shares")).json()
    return d, {p["key"]: p for p in d["places"]}


async def visit(new_client, link, agent):
    async with new_client() as other:
        return await other.get("/api" + link[link.index("/s/") :], headers={"user-agent": agent})


async def test_three_networks_reading_the_links_open_the_free_applications(
    person, new_client, settings
):
    c, uid, sf = person
    settings.plans_enabled, settings.free_application_days = True, 0
    d, by = await places(c)
    assert (d["locked"], d["needed"], d["done"]) == (True, 3, 0)
    assert len({p["link"] for p in d["places"]}) == len(d["places"])
    async with sf() as db:
        assert await plans.free_today(db, uid, TODAY, settings) == 0
        assert await plans.daily_limit(db, uid, 10, TODAY, settings) == 0
    assert (await c.get("/api/billing")).json()["share_locked"] is True
    for key, agent in READERS.items():
        page = await visit(new_client, by[key]["link"], agent)
        assert page.status_code == 200
        assert 'property="og:image" content="' in page.text and "/share.png" in page.text
    d, _ = await places(c)
    assert (d["locked"], d["done"]) == (False, 3)
    async with sf() as db:
        assert await plans.free_today(db, uid, TODAY, settings) == settings.free_daily_applications


async def test_opening_your_own_link_or_with_the_wrong_reader_counts_for_nothing(
    person, new_client
):
    c, *_ = person
    _, by = await places(c)
    link = by["x"]["link"]
    own = await c.get("/api" + link[link.index("/s/") :], headers={"user-agent": PHONE})
    assert own.status_code == 302 and "utm_source=x" in own.headers["location"]
    for agent in ("curl/8.0", "Slackbot-LinkExpanding 1.0", READERS["linkedin"], ""):
        assert (await visit(new_client, link, agent)).status_code == 200
    assert (await places(c))[1]["x"]["seen"] is False


async def test_somebody_else_opening_it_counts_and_brings_the_code(person, new_client):
    c, *_ = person
    _, by = await places(c)
    code = (await c.get("/api/billing")).json()["referral_code"]
    r = await visit(new_client, by["linkedin"]["link"], PHONE)
    assert r.status_code == 302 and f"/?ref={code}&" in r.headers["location"]
    x = (await places(c))[1]["linkedin"]
    assert (x["seen"], x["opens"]) == (True, 1)
    unknown = await visit(new_client, "/s/nothing", PHONE)
    assert unknown.status_code == 302 and "ref=" not in unknown.headers["location"]


async def test_without_plans_it_waits_too_and_existing_people_never_do(person, settings):
    c, uid, sf = person
    settings.plans_enabled = False
    async with sf() as db:
        assert await plans.daily_limit(db, uid, 10, TODAY, settings) == 0
        await shares.unlock(db, uid)
        await db.commit()
        assert await plans.daily_limit(db, uid, 10, TODAY, settings) == 10
    assert (await c.get("/api/shares")).json()["locked"] is False


async def test_staff_can_open_it(person, new_client, staff_sign_in, settings):
    c, uid, _ = person
    assert (await c.post(f"/api/admin/users/{uid}/unlock")).status_code in (401, 403, 404)
    settings.admin_emails = "boss@example.com"
    async with new_client() as boss:
        await staff_sign_in(boss, "boss@example.com")
        assert (await boss.post(f"/api/admin/users/{uid}/unlock")).status_code == 200
    assert (await c.get("/api/shares")).json()["locked"] is False


def test_every_post_carries_the_link_and_says_only_what_is_true(settings):
    assert list(shares.PLACES) == ["whatsapp", "x", "linkedin"]
    for p in shares.PLACES.values():
        text = shares.words(p, settings)
        assert f"{settings.free_daily_applications} free applications a day" in text
        assert "guarantee" not in text.lower()
        for way in filter(None, (p.compose, p.computer, p.app)):
            assert "rolequiver.com%2Fs%2Fabc" in shares.compose(
                way, text, "https://www.rolequiver.com/s/abc"
            )
        assert p.compose.startswith("https://")
    # with the link (always 23 there) it fits in one post
    assert len(shares.words(shares.PLACES["x"], settings)) + 24 <= 280


async def test_a_share_on_a_place_no_longer_offered_still_counts(person, new_client):
    c, uid, sf = person
    await places(c)
    async with sf() as db:
        db.add(ShareLink(token="oldface", user_id=uid, place="facebook", opens=0))
        await db.commit()
    await visit(new_client, "/s/oldface", "facebookexternalhit/1.1")
    d, by = await places(c)
    assert d["done"] == 1 and "facebook" not in by
