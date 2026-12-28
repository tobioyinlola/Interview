"""Marketing emails: written and previewed, sent once each to the right people, never to anybody who
said no, within a day's limit, and followed afterwards."""

import re
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.models import EmailCampaignSend, Note, User
from app.services import marketing_mail as mm

BASE = "/api/admin/marketing/emails"
NOW = datetime.now(UTC)
WORDS = {
    "name": "Spring",
    "subject": "{first_name}, a new thing",
    "heading": "Hello {first_name}",
    "body": "One <b>line</b>.\n\n- First: do this\n- Second: then this",
    "cta_label": "Have a look",
    "cta_url": "/jobs",
}


class Post:
    def __init__(self, ok=True):
        self.ok, self.sent = ok, []

    async def send(self, m):
        self.sent.append(m)
        return self.ok


@pytest.fixture
async def boss(new_client, staff_sign_in, settings):
    settings.admin_emails = "boss@example.com"
    async with new_client() as c:
        await staff_sign_in(c, "boss@example.com")
        yield c


@pytest.fixture
def maker(engine):
    return async_sessionmaker(engine, expire_on_commit=False)


async def person(db, email, *, days=1, name="Ada Obi", cv=False, **kw):
    u = User(
        email=email,
        full_name=name,
        created_at=NOW - timedelta(days=days),
        referral_code=uuid.uuid4().hex[:8],
        **{"marketing_ok": True, **kw},
    )
    db.add(u)
    await db.flush()
    if cv:
        db.add(Note(user_id=u.id, content="Ten years."))
    await db.commit()
    return u


async def test_preview_shows_the_email_and_how_many_get_it(boss, db):
    await person(db, "a@x.com")
    await person(db, "no@x.com", marketing_ok=False)
    r = (await boss.post(f"{BASE}/preview", json=WORDS)).json()
    assert "&lt;b&gt;line&lt;/b&gt;" in r["html"]  # words, never markup
    assert "Unsubscribe" in r["html"] and "Unsubscribe" in r["text"]
    assert "{first_name}" not in r["subject"] + r["html"] + r["text"]
    assert "utm_source=email&amp;utm_campaign=spring" in r["html"]
    assert r["audience"] == 1  # only the one who said yes: not the other, nor staff


@pytest.mark.parametrize(
    "bad",
    [
        {"subject": " "},
        {"body": ""},
        {"cta_label": ""},
        {"cta_url": "javascript:alert(1)"},
        {"cta_url": "//evil.example"},
        {"stage": "nonsense"},
        {"stage": "quiet", "after_days": 999},
    ],
)
async def test_what_is_wrong_is_said(boss, bad):
    r = await boss.post(BASE, json={**WORDS, **bad})
    assert r.status_code == 422 and r.json()["error"]["message"]


async def test_sent_once_to_a_segment_and_followed(boss, db, maker, settings, new_client):
    await person(db, "new@x.com", days=1)
    await person(db, "old@x.com", days=90)
    await person(db, "no@x.com", days=1, marketing_ok=False)
    rules = {
        "match": "all",
        "conditions": [{"field": "signed_up_days", "op": "<=", "value": 7}],
    }
    seg = (
        await boss.post("/api/admin/marketing/segments", json={"name": "New", "rules": rules})
    ).json()
    c = (await boss.post(BASE, json={**WORDS, "segment_id": seg["id"]})).json()
    post = Post()
    assert await mm.run(maker, settings, post, NOW, pace=0) == 0  # a draft goes nowhere
    later = (NOW + timedelta(hours=2)).isoformat()
    s = (await boss.post(f"{BASE}/{c['id']}/start", json={"at": later})).json()
    assert s["status"] == "scheduled"
    assert await mm.run(maker, settings, post, NOW, pace=0) == 0  # not yet
    await mm.run(maker, settings, post, NOW + timedelta(hours=3), pace=0)
    got = {m.to for m in post.sent}
    assert "new@x.com" in got and not got & {"old@x.com", "no@x.com"}
    n = len(post.sent)
    await mm.run(maker, settings, post, NOW + timedelta(hours=4), pace=0)
    assert len(post.sent) == n  # nobody twice
    item = next(i for i in (await boss.get(BASE)).json()["items"] if i["id"] == c["id"])
    assert item["status"] == "done" and item["sent"] == n

    m = next(m for m in post.sent if m.to == "new@x.com")
    assert m.subject == "Ada, a new thing"
    assert m.headers["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    stop = re.search(r"/api/mail/[0-9a-f-]+/stop", m.headers["List-Unsubscribe"]).group(0)
    async with new_client() as mail_app:
        mail_app.headers.clear()
        r = await mail_app.get(stop.replace("/stop", "/open"), follow_redirects=False)
        assert r.status_code == 302
        assert r.headers["location"].endswith("/jobs?utm_source=email&utm_campaign=spring")
        assert (await mail_app.get(stop)).status_code == 200  # looking changes nothing
        assert (await db.scalar(select(User.marketing_ok).where(User.email == "new@x.com"))) is True
        assert (await mail_app.post(stop)).status_code == 200
        assert (await mail_app.post("/api/mail/sample/stop")).status_code == 200
        assert (await mail_app.post("/api/mail/x/other")).status_code in (403, 404)
    await db.rollback()
    assert not await db.scalar(select(User.marketing_ok).where(User.email == "new@x.com"))
    who = (await boss.get(f"{BASE}/{c['id']}/people")).json()
    row = next(p for p in who if p["email"] == "new@x.com")
    assert row["clicked"] and row["unsubscribed"]
    assert (await boss.delete(f"{BASE}/{c['id']}")).status_code == 409  # it is kept


async def test_a_stage_email_reaches_each_person_when_they_get_there(boss, db, maker, settings):
    await person(db, "ready@x.com", days=5)
    await person(db, "hascv@x.com", days=5, cv=True)
    await person(db, "early@x.com", days=1)
    c = (await boss.post(BASE, json={**WORDS, "stage": "no_cv", "after_days": 3})).json()
    on = (await boss.post(f"{BASE}/{c['id']}/start", json={})).json()
    assert on["status"] == "on" and on["audience_label"].startswith("No CV yet: 3 days")
    post = Post()
    await mm.run(maker, settings, post, NOW, pace=0)
    assert {m.to for m in post.sent} & {"ready@x.com", "hascv@x.com", "early@x.com"} == {
        "ready@x.com"
    }
    await mm.run(maker, settings, post, NOW + timedelta(days=2, hours=1), pace=0)
    assert [m.to for m in post.sent].count("early@x.com") == 1  # got there since
    assert [m.to for m in post.sent].count("ready@x.com") == 1

    # another stage email waits two days after the last one
    d = (await boss.post(BASE, json={**WORDS, "stage": "first_steps", "after_days": 1})).json()
    await boss.post(f"{BASE}/{d['id']}/start", json={})
    before = [m.to for m in post.sent].count("early@x.com")
    await mm.run(maker, settings, post, NOW + timedelta(days=2, hours=2), pace=0)
    assert [m.to for m in post.sent].count("early@x.com") == before

    paused = (await boss.post(f"{BASE}/{c['id']}/pause")).json()
    assert paused["status"] == "paused"
    n = len(post.sent)
    await boss.post(f"{BASE}/{d['id']}/stop")
    await mm.run(maker, settings, post, NOW + timedelta(days=9), pace=0)
    assert len(post.sent) == n


async def test_the_day_has_a_limit_and_a_failure_is_not_repeated(boss, db, maker, settings):
    for i in range(4):
        await person(db, f"p{i}@x.com")
    settings.marketing_daily_cap = 3
    c = (await boss.post(BASE, json=WORDS)).json()
    await boss.post(f"{BASE}/{c['id']}/start", json={})
    noon = NOW.replace(hour=12)
    post = Post(ok=False)
    assert await mm.run(maker, settings, post, noon, pace=0) == 3
    assert await mm.run(maker, settings, post, noon, pace=0) == 0  # that is all for today
    settings.marketing_daily_cap = 0
    await mm.run(maker, settings, post, noon + timedelta(days=1), pace=0)
    assert len({m.to for m in post.sent}) == len(post.sent)
    item = (await boss.get(BASE)).json()["items"][0]
    assert item["failed"] == len(post.sent) and item["sent"] == 0


async def test_an_email_left_half_way_is_never_sent_again(boss, db, maker, settings):
    await person(db, "half@x.com")
    c = (await boss.post(BASE, json=WORDS)).json()
    await boss.post(f"{BASE}/{c['id']}/start", json={})
    post = Post()
    await mm.run(maker, settings, post, NOW, pace=0)
    await db.execute(update(EmailCampaignSend).values(status="sending"))
    await db.commit()
    await mm.run(maker, settings, post, NOW + timedelta(hours=1), pace=0)
    assert [m.to for m in post.sent].count("half@x.com") == 1


async def test_a_deleted_segment_stops_it_instead_of_writing_to_everyone(boss, db, maker, settings):
    await person(db, "a@x.com")
    rules = {"match": "all", "conditions": [{"field": "country", "op": "is", "value": "Ghana"}]}
    seg = (
        await boss.post("/api/admin/marketing/segments", json={"name": "Ghana", "rules": rules})
    ).json()
    c = (await boss.post(BASE, json={**WORDS, "segment_id": seg["id"]})).json()
    await boss.post(f"{BASE}/{c['id']}/start", json={"at": (NOW + timedelta(days=1)).isoformat()})
    await boss.delete(f"/api/admin/marketing/segments/{seg['id']}")
    item = (await boss.get(BASE)).json()["items"][0]
    assert item["status"] == "paused" and item["problem"]
    assert (await boss.post(f"{BASE}/{c['id']}/start", json={})).status_code == 422
    post = Post()
    await mm.run(maker, settings, post, NOW + timedelta(days=2), pace=0)
    assert post.sent == []


async def test_a_test_goes_only_to_yourself_and_copies_are_drafts(boss):
    c = (await boss.post(BASE, json=WORDS)).json()
    r = await boss.post(f"{BASE}/{c['id']}/test")
    assert r.json() == {"to": "boss@example.com"}
    copy = (await boss.post(f"{BASE}/{c['id']}/copy")).json()
    assert copy["status"] == "draft" and copy["id"] != c["id"]
    assert (await boss.delete(f"{BASE}/{copy['id']}")).status_code == 204


async def test_people_choose_in_settings_and_only_staff_write(new_client, sign_in):
    async with new_client() as c:
        await sign_in(c, "me@x.com")
        assert (await c.get("/api/me")).json()["marketing_emails"] is False  # nobody is signed up
        await c.put("/api/account/marketing-emails", json={"on": True})
        assert (await c.get("/api/me")).json()["marketing_emails"] is True
        assert (await c.get(BASE)).status_code == 401


def test_every_stage_has_words_that_can_be_sent():
    for s in mm.STAGES:
        mm.clean({**{k: getattr(s, k) for k in WORDS if k != "name"}, "stage": s.key})
        assert "—" not in s.body + s.subject + s.heading
