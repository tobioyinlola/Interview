"""Reach a founder: one free introduction a week. Who is matched, what may be written in someone's
name, and that a note only ever goes when its person sends it, once, under the platform's rules."""

import asyncio
import json
import uuid
from datetime import timedelta

import pytest
from sqlalchemy import select, update

from app.adapters.fakes import FakeLlmProvider
from app.adapters.interfaces import ProviderError
from app.autoapply.adapters import InboundMessage
from app.hunt import engine, intro
from app.models import HuntTarget, Note, Startup, StartupContact, Suppression, User
from app.routers.intro import get_writer
from tests.autoapply.conftest import CV

GOOD = {
    "subject": "Product Manager for your payments work",
    "body": (
        "Acme builds payments for marketplaces, which is close to what I did at Northwind: I led "
        "the payments roadmap there and grew revenue 30%.\n\nI am looking for a Product Manager "
        "role. Would you be open to a short chat this week about where I could help?"
    ),
}


@pytest.fixture
def writer(app):
    llm = FakeLlmProvider(json_reply=json.dumps(GOOD))
    app.dependency_overrides[get_writer] = lambda: llm
    return llm


@pytest.fixture(autouse=True)
def intro_on(settings, writer):
    settings.startup_outreach_enabled = True
    settings.founder_intro_enabled = True


@pytest.fixture
async def client(new_client):
    async with new_client() as c:
        yield c


async def startup(maker, name="Acme", *, person=True, region="us", **research):
    domain = f"{name.lower()}.io"
    async with maker() as db:
        s = Startup(
            name=name, domain=domain, website=f"https://{domain}", directory="YC",
            directory_url="https://d.test", one_liner="Payments for marketplaces", region=region,
            country="United States", status="researched",
            research={"summary": f"{name} builds payments.", "hiring": True, "roles": [], **research},
        )  # fmt: skip
        db.add(s)
        await db.flush()
        db.add(
            StartupContact(
                startup_id=s.id,
                email=f"grace@{domain}" if person else f"hello@{domain}",
                name="Grace Hopper" if person else None,
                title="CEO" if person else None,
                kind="person" if person else "general",
                source_url=f"https://{domain}/team",
            )
        )
        await db.commit()
        return s.id


async def draft(c, role="Product Manager", **kw):
    return await c.post("/api/intro/draft", json={"role": role, **kw})


async def connect(c):
    assert (await c.post("/api/autoapply/mailbox/connect")).json()["connected"] is True


async def send(c, d, **over):
    return await c.post(
        f"/api/intro/{d['id']}/send", json={"subject": d["subject"], "body": d["body"], **over}
    )


@pytest.fixture
async def bola(new_client, sign_in, maker):
    async with new_client() as c:
        me = (await sign_in(c, "bola@example.com")).json()
        async with maker() as db:
            db.add(Note(user_id=uuid.UUID(me["id"]), content=CV, role=""))
            await db.commit()
        yield c


# ------------------------------------------------------------------------------ who may


async def test_it_is_closed_until_opened_except_for_people_with_outreach(ada, maker, settings):
    settings.founder_intro_enabled = False
    assert (await ada.get("/api/intro")).status_code == 403
    assert (await ada.get("/api/me")).json()["founder_intro"] is False
    async with maker() as db:
        await db.execute(update(User).values(outreach_access="active"))
        await db.commit()
    assert (await ada.get("/api/intro")).status_code == 200
    assert (await ada.get("/api/me")).json()["founder_intro"] is True
    settings.startup_outreach_enabled = False
    assert (await ada.get("/api/intro")).status_code == 404
    assert (await ada.get("/api/me")).json()["founder_intro"] is False


async def test_signing_in_is_needed(client):
    assert (await client.get("/api/intro")).status_code == 401
    assert (await draft(client)).status_code == 401


async def test_a_cv_is_needed_first(client, sign_in, maker):
    await sign_in(client, "new@example.com")
    await startup(maker)
    assert (await client.get("/api/intro")).json()["has_cv"] is False
    r = await draft(client)
    assert r.status_code == 409 and r.json()["error"]["code"] == "no_cv"


# ------------------------------------------------------------------------------ draft


async def test_a_message_is_written_from_the_cv_and_waits(ada, maker, mailbox, writer):
    await startup(maker)
    r = await draft(ada)
    assert r.status_code == 200, r.text
    d = r.json()["draft"]
    assert d["startup"] == "Acme" and d["to"] == "Grace Hopper, CEO"
    assert d["subject"] == GOOD["subject"] and GOOD["body"] in d["body"]
    assert d["body"].startswith("Hi Grace,") and "reply 'no thanks'" in d["body"]
    assert "grace@acme.io" not in r.text  # the address shows only once it has been written to
    assert mailbox.sent == []
    asked = json.loads(writer.calls[0]["user"])
    assert asked["role_wanted"] == "Product Manager" and "Northwind" in asked["cv"]
    # asking again gives the same one back, and writes nothing new
    again = (await draft(ada)).json()["draft"]
    assert again["id"] == d["id"] and len(writer.calls) == 1
    assert (await ada.get("/api/intro")).json()["role"] == "Product Manager"


async def test_the_best_match_comes_first_and_someone_else_can_be_asked_for(ada, maker):
    await startup(maker, "Plain", person=False, hiring=False)
    await startup(
        maker, "Hiring", roles=["Product Manager"],
        openings=[{"title": "Product Manager", "url": "https://hiring.io/pm"}],
    )  # fmt: skip
    first = (await draft(ada)).json()
    assert first["draft"]["startup"] == "Hiring"
    assert first["draft"]["opening"] == "Product Manager"
    assert first["draft"]["opening_url"] == "https://hiring.io/pm"
    second = (await draft(ada, another=True)).json()
    assert second["draft"]["startup"] == "Plain" and second["draft"]["to"] == "The Plain team"
    assert second["drafts_left"] == first["drafts_left"] - 1
    # nobody left: the one they have is kept
    r = await draft(ada, another=True)
    assert r.status_code == 404
    assert (await ada.get("/api/intro")).json()["draft"]["startup"] == "Plain"


async def test_regions_are_respected(ada, maker):
    await startup(maker, "Usa", region="us")
    await startup(maker, "Brit", region="uk")
    assert (await draft(ada, regions=["uk"])).json()["draft"]["startup"] == "Brit"
    assert (await draft(ada, regions=["mars"], another=True)).status_code == 422


async def test_only_so_many_messages_a_week_are_written(ada, maker, settings, clock):
    settings.founder_intro_drafts_per_week = 2
    for n in ("One", "Two", "Three"):
        await startup(maker, n)
    assert (await draft(ada)).json()["drafts_left"] == 1
    assert (await draft(ada, another=True)).json()["drafts_left"] == 0
    assert (await draft(ada, another=True)).json()["error"]["code"] == "no_drafts_left"
    clock.now += timedelta(days=8)
    assert (await draft(ada, another=True)).status_code == 200


async def test_the_whole_platform_has_a_daily_ceiling(ada, bola, maker, settings):
    settings.founder_intro_daily_drafts = 1
    await startup(maker, "One")
    await startup(maker, "Two")
    assert (await draft(ada)).status_code == 200
    assert (await draft(bola)).json()["error"]["code"] == "busy_today"


async def test_a_founder_being_written_to_is_not_offered_to_someone_else(ada, bola, maker, clock):
    await startup(maker)
    assert (await draft(ada)).status_code == 200
    assert (await draft(bola)).json()["error"]["code"] == "no_match"
    clock.now += timedelta(hours=49)  # Ada never sent it
    assert (await draft(bola)).status_code == 200


async def test_who_asked_to_be_left_alone_is_never_offered(ada, maker):
    await startup(maker)
    async with maker() as db:
        await engine.suppress(
            db, user_id=None, reason="declined", email="grace@acme.io", now=intro_now()
        )
        await db.commit()
    assert (await draft(ada)).json()["error"]["code"] == "no_match"


def intro_now():
    from datetime import UTC, datetime

    return datetime(2026, 11, 2, tzinfo=UTC)


# ------------------------------------------------------------------------------ the wording


@pytest.mark.parametrize(
    "bad",
    [
        {"body": GOOD["body"].replace("30%", "45%")},  # a number the CV does not have
        {"body": GOOD["body"].replace("Northwind", "Stripe")},  # an employer it does not have
        {"body": GOOD["body"] + " I am a certified Scrum Master."},  # a qualification
        {"body": GOOD["body"] + " See www.evil.io"},  # a link
        {"body": GOOD["body"] + " [Your name]"},  # a blank left in
        {"body": "Hi."},  # too short to be a message
        {"subject": ""},
    ],
)
async def test_wording_that_adds_anything_is_never_used(ada, maker, writer, bad):
    await startup(maker)
    writer.json_reply = json.dumps({**GOOD, **bad})
    d = (await draft(ada)).json()["draft"]
    assert len(writer.calls) == 2  # one more try, then the plain one
    assert d["subject"] == "Product Manager for Acme"
    assert "I am looking for Product Manager work" in d["body"]
    assert "Acme builds payments for marketplaces." in d["body"]


async def test_a_model_that_is_down_still_leaves_a_message(ada, maker, app):
    class Down(FakeLlmProvider):
        async def generate_json(self, **kw):
            raise ProviderError("down")

    app.dependency_overrides[get_writer] = lambda: Down()
    await startup(maker)
    d = (await draft(ada)).json()["draft"]
    assert d["body"].startswith("Hi Grace,") and "Acme builds" in d["body"]


async def test_the_plain_message_uses_the_checked_cv_facts():
    s = Startup(name="Acme", one_liner="Payments for marketplaces", research={}, website="x")
    facts = {
        "history": [{"title": "Nurse", "company": "St Mary's"}],
        "skills": ["Triage", "Rostering"],
    }
    _, body = intro.plain(s, role="Clinical lead", facts=facts)
    assert "Nurse at St Mary's" in body and "Triage, Rostering" in body


# ------------------------------------------------------------------------------ send


async def test_it_goes_from_their_mailbox_as_they_left_it_once_a_week(ada, maker, mailbox, clock):
    await startup(maker)
    await startup(maker, "Other")
    d = (await draft(ada)).json()["draft"]
    r = await send(ada, d, body="Hi Grace, my own words.")
    assert r.json()["error"]["code"] == "mailbox_not_connected"
    # connecting is a trip to Google: what they wrote is still here afterwards
    assert (await ada.get("/api/intro")).json()["draft"]["body"] == "Hi Grace, my own words."
    await connect(ada)
    out = await send(ada, d, subject="Line one\nBcc: x@y.z", body="Hi Grace, my own words.")
    assert out.status_code == 200, out.text
    (m,) = mailbox.sent
    assert m["from"] == "ada@example.com" and m["body"] == "Hi Grace, my own words."
    assert m["to"] == f"grace@{d['startup'].lower()}.io"
    assert "\n" not in m["subject"] and len(m["attachments"]) == 1
    state = out.json()
    assert state["draft"] is None and state["sent"][0]["state"] == "sent"
    assert state["sent"][0]["address"] == m["to"] and state["next_at"]
    assert (await send(ada, d)).json()["error"]["code"] == "locked"
    assert (await draft(ada)).json()["error"]["code"] == "week_used"
    clock.now += timedelta(days=7, minutes=1)
    nxt = (await draft(ada)).json()
    assert nxt["next_at"] is None and nxt["draft"]["startup"] != d["startup"]


async def test_two_taps_send_one_email(ada, maker, mailbox):
    await startup(maker)
    d = (await draft(ada)).json()["draft"]
    await connect(ada)
    codes = sorted(r.status_code for r in await asyncio.gather(send(ada, d), send(ada, d)))
    assert codes == [200, 409] and len(mailbox.sent) == 1


async def test_nobody_can_touch_someone_elses(ada, bola, maker):
    await startup(maker)
    d = (await draft(ada)).json()["draft"]
    await connect(bola)
    assert (await send(bola, d)).status_code == 404
    edit = {"subject": "x", "body": "y"}
    assert (await bola.put(f"/api/intro/{d['id']}", json=edit)).status_code == 404


async def test_a_founder_who_just_heard_from_someone_is_left_to_rest(ada, bola, maker, clock):
    await startup(maker)
    mine = (await draft(ada)).json()["draft"]
    clock.now += timedelta(hours=49)
    theirs = (await draft(bola)).json()["draft"]
    await connect(ada)
    await connect(bola)
    assert (await send(bola, theirs)).status_code == 200
    r = await send(ada, mine)
    assert r.json()["error"]["code"] == "resting"
    after = (await ada.get("/api/intro")).json()
    assert after["draft"] is None and after["next_at"] is None
    assert after["drafts_left"] == 5  # not held against them


async def test_a_refused_message_stays_to_be_sent_again(ada, maker, mailbox):
    await startup(maker)
    d = (await draft(ada)).json()["draft"]
    await connect(ada)
    mailbox.mode = "fail"
    r = await send(ada, d)
    assert r.json()["error"]["code"] == "not_sent"
    kept = (await ada.get("/api/intro")).json()
    assert kept["draft"]["id"] == d["id"] and kept["next_at"] is None
    mailbox.mode = "ok"
    assert (await send(ada, d)).status_code == 200


async def test_an_unclear_send_is_settled_from_the_mailbox(ada, maker, mailbox, settings, clock):
    await startup(maker)
    d = (await draft(ada)).json()["draft"]
    await connect(ada)
    mailbox.mode = "timeout_before"
    r = (await send(ada, d)).json()
    assert r["draft"]["status"] == "sending" and r["next_at"]
    mailbox.mode = "ok"
    later = clock.now + timedelta(minutes=11)
    await engine.reconcile(maker, mailbox, settings, later)
    back = (await ada.get("/api/intro")).json()
    assert back["draft"]["status"] == "drafted" and "Send it again" in back["draft"]["reason"]
    assert mailbox.sent == []  # nothing goes by itself


async def test_sending_can_be_switched_off(ada, maker, mailbox, settings):
    await startup(maker)
    d = (await draft(ada)).json()["draft"]
    await connect(ada)
    mailbox.real = True  # a real mailbox needs the operator's switch
    assert (await send(ada, d)).json()["error"]["code"] == "sending_off"
    assert mailbox.sent == []


# ------------------------------------------------------------------------------ replies


async def _reply(maker, clock, text, sender="Grace <grace@acme.io>"):
    async with maker() as db:
        uid = (await db.execute(select(User.id))).scalars().first()
        msg = InboundMessage(
            provider_id="p1", message_id="r1", from_addr=sender, subject="Re: hello", snippet=text,
            received_at=clock.now, thread_id=None, in_reply_to=None,
        )  # fmt: skip
        out = await engine.on_inbound(db, uid, msg, clock.now)
        await db.commit()
        return out


async def test_a_reply_shows(ada, maker, clock):
    await startup(maker)
    d = (await draft(ada)).json()["draft"]
    await connect(ada)
    await send(ada, d)
    assert await _reply(maker, clock, "Sure, does Thursday work?") == "replied"
    assert (await ada.get("/api/intro")).json()["sent"][0]["state"] == "replied"


async def test_no_thanks_is_for_everyone(ada, bola, maker, clock):
    await startup(maker)
    d = (await draft(ada)).json()["draft"]
    await connect(ada)
    await send(ada, d)
    assert await _reply(maker, clock, "no thanks") == "declined"
    async with maker() as db:
        rows = (await db.execute(select(Suppression.user_id, Suppression.email))).all()
    assert (None, "grace@acme.io") in [(u, e) for u, e in rows]
    clock.now += timedelta(days=30)
    assert (await draft(bola)).json()["error"]["code"] == "no_match"


async def test_a_bounce_gives_the_week_back(ada, maker, clock):
    await startup(maker)
    d = (await draft(ada)).json()["draft"]
    await connect(ada)
    await send(ada, d)
    await _reply(maker, clock, "could not deliver to grace@acme.io", "mailer-daemon@google.com")
    after = (await ada.get("/api/intro")).json()
    assert after["sent"][0]["state"] == "bounced" and after["next_at"] is None


async def test_the_outreach_loop_leaves_introductions_alone(ada, maker, settings):
    """Someone with paid outreach too: their queue never shows, rewrites or reopens these."""
    from app.models import HuntSettings

    await startup(maker)
    async with maker() as db:
        await db.execute(update(User).values(outreach_access="active"))
        uid = (await db.execute(select(User.id))).scalars().first()
        db.add(
            HuntSettings(
                user_id=uid, enabled=True, regions=["us"], roles=["PM"], sender_name="Ada",
                auto_send=True, template={"first_body": "Hi {{first_name}}"},
            )
        )  # fmt: skip
        await db.commit()
    d = (await draft(ada)).json()["draft"]
    assert (await ada.get("/api/hunt/targets")).json() == []
    assert (await ada.post(f"/api/hunt/targets/{d['id']}/approve")).status_code == 404
    async with maker() as db:
        assert await engine.redraft(db, uid) == 0
        await db.execute(update(HuntTarget).values(status="skipped", reason=None))
        await db.commit()
        assert await engine.reopen_skipped(db, uid, everything=True) == 0


# ------------------------------------------------------------------------------ the public page


async def test_anyone_can_see_who_fits_but_never_an_address(client, maker, settings):
    await startup(
        maker, "Hiring", roles=["Product Manager"],
        openings=[{"title": "Product Manager", "url": "https://hiring.io/pm"}],
    )  # fmt: skip
    await startup(maker, "Brit", region="uk")
    settings.founder_intro_enabled = False
    r = await client.get("/api/intro/preview", params={"role": "Product Manager"})
    assert r.status_code == 200
    j = r.json()
    assert j["open"] is False and j["label"] == "2"
    assert j["matches"][0]["name"] == "Hiring" and j["matches"][0]["opening"] == "Product Manager"
    assert "@" not in r.text and "Grace" not in r.text
    settings.founder_intro_enabled = True
    uk = await client.get("/api/intro/preview", params={"role": "designer", "region": "uk"})
    assert uk.json()["open"] is True and [m["name"] for m in uk.json()["matches"]] == ["Brit"]
    assert (await client.get("/api/intro/preview")).json()["matches"] == []


async def test_a_long_description_ends_at_a_word(client, maker):
    sid = await startup(maker)
    async with maker() as db:
        await db.execute(
            update(Startup).where(Startup.id == sid).values(one_liner="Payments " * 40)
        )
        await db.commit()
    r = await client.get("/api/intro/preview", params={"role": "designer"})
    line = r.json()["matches"][0]["one_liner"]
    assert len(line) <= 140 and line.endswith("Payments…")
