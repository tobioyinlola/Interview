"""Where visitors come from, plain totals of website visits, and the downloads."""

import csv
import io
import time
import uuid

import pytest
from sqlalchemy import select

from app.models import ClientEvent, VisitCount
from app.services.engagement_export import SHEETS, cell

BOSS = "boss@example.com"
LAGOS = {
    "user-agent": "Mozilla/5.0 (Linux; Android 14)",
    "x-vercel-id": "1",
    "x-vercel-ip-country": "NG",
    "x-vercel-ip-city": "Lagos",
}


@pytest.fixture(autouse=True)
def staff(settings):
    settings.admin_emails = BOSS


def batch(*events, **kw):
    return {
        "device_id": str(uuid.uuid4()), "session_id": str(uuid.uuid4()),
        "platform": "web", "form_factor": "phone", "events": list(events), **kw,
    }  # fmt: skip


def ev(name, route="/pricing", ago=0, **props):
    return {"name": name, "route": route, "ts": int((time.time() - ago) * 1000), "props": props}


VISIT = [ev("screen_view", ago=60), ev("screen_engaged", seconds=50), ev("screen_view", "/help")]


async def test_country_and_city_are_kept_and_the_address_is_not(new_client, db):
    async with new_client() as c:
        await c.post("/api/analytics/events", json=batch(ev("screen_view")), headers=LAGOS)
        await c.post("/api/analytics/events", json=batch(ev("screen_view"), zone="Africa/Accra"))
    rows = (await db.execute(select(ClientEvent.country, ClientEvent.city))).all()
    assert sorted(rows, key=str) == [("Ghana", None), ("Nigeria", "Lagos")]
    assert not [c for c in ClientEvent.__table__.columns if "ip" in c.name.split("_")]


async def test_visits_are_counted_as_totals_only(new_client, db):
    hit = {"route": "/pricing", "first": True, "source": "linkedin"}
    async with new_client() as c:
        for body in (hit, hit, {**hit, "first": False, "route": f"/jobs/{uuid.uuid4()}"}):
            assert (
                await c.post("/api/analytics/visit", json=body, headers=LAGOS)
            ).status_code == 204
        # not counted: a robot, someone who asks not to be tracked, and something that is no page
        for extra in ({"user-agent": "Googlebot/2.1"}, {"dnt": "1"}, {"sec-gpc": "1"}):
            await c.post("/api/analytics/visit", json=hit, headers={**LAGOS, **extra})
        await c.post("/api/analytics/visit", json={**hit, "route": "<b>"}, headers=LAGOS)
        await c.post("/api/analytics/visit", json={**hit, "source": "evil words"}, headers=LAGOS)
    rows = (await db.execute(select(VisitCount).order_by(VisitCount.visits.desc()))).scalars().all()
    got = [(r.country, r.source, r.route, r.visits, r.views) for r in rows]
    assert sorted(got) == [
        ("Nigeria", "linkedin", "/jobs/:id", 0, 1),
        ("Nigeria", "linkedin", "/pricing", 2, 2),
        ("Nigeria", "other", "/pricing", 1, 1),
    ]


async def test_the_back_office_sees_places_and_can_narrow_to_one(new_client, staff_sign_in):
    async with new_client() as c:
        await c.post("/api/analytics/events", json=batch(*VISIT), headers=LAGOS)
        await c.post("/api/analytics/events", json=batch(ev("screen_view"), zone="Africa/Accra"))
        await c.post("/api/analytics/visit", json={"route": "/", "first": True}, headers=LAGOS)
        await staff_sign_in(c, BOSS)
        d = (await c.get("/api/admin/engagement")).json()
        assert [p["country"] for p in d["countries"]] == ["Ghana", "Nigeria"] or [
            p["country"] for p in d["countries"]
        ] == ["Nigeria", "Ghana"]
        assert d["cities"][0]["city"] == "Lagos" and d["devices"] == 2
        assert d["website"]["visits"] == 1 and d["website"]["sources"][0]["key"] == "direct"
        assert d["known_countries"] == ["Ghana", "Nigeria"]
        ng = (await c.get("/api/admin/engagement", params={"country": "Nigeria"})).json()
        assert ng["devices"] == 1 and {s["route"] for s in ng["screens"]} == {"/pricing", "/help"}


async def test_every_table_downloads(new_client, staff_sign_in):
    async with new_client() as c:
        await staff_sign_in(c, BOSS)
        await c.post("/api/analytics/events", json=batch(*VISIT), headers=LAGOS)
        await c.post("/api/analytics/visit", json={"route": "/", "first": True}, headers=LAGOS)
        for what in SHEETS:
            r = await c.get("/api/admin/engagement/export", params={"what": what, "days": 7})
            assert r.status_code == 200, what
            assert "attachment" in r.headers["content-disposition"]
            rows = list(csv.reader(io.StringIO(r.text.lstrip("\ufeff"))))
            assert len(rows) > 1 or what in ("users", "features"), what
            assert len({len(x) for x in rows}) == 1, what
        r = await c.get("/api/admin/engagement/export", params={"what": "visits"})
        assert "Lagos" in r.text and "/pricing > /help" in r.text
        assert (await c.get("/api/admin/engagement/export?what=x")).status_code == 404
    async with new_client() as c:
        assert (await c.get("/api/admin/engagement/export?what=visits")).status_code == 401


def test_text_that_looks_like_a_formula_stays_text():
    assert cell("=1+1") == "'=1+1" and cell("Lagos") == "Lagos" and cell(-3) == -3
