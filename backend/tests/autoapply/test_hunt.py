"""Startup outreach: what may be sent and to whom, reading directories and startup sites, fit,
drafting, the sending rules, and what happens when someone replies, opts out or bounces."""

import json
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select, update

from app.adapters.fakes import FakeLlmProvider
from app.autoapply import switches
from app.autoapply.adapters import InboundMessage
from app.hunt import directory, engine, fit, policy, research
from app.models import (
    HuntSettings,
    HuntTarget,
    SearchProfile,
    Startup,
    StartupContact,
    Suppression,
    User,
)
from app.services.fetcher import FetchResult
from tests.autoapply.conftest import FACTS

NOW = datetime(2026, 11, 2, 9, 0, tzinfo=UTC)


# ------------------------------------------------------------------------------ policy


def test_regions_and_addresses():
    assert policy.classify_region("United States") == "us"
    assert policy.classify_region("Germany") == "eu"
    assert policy.classify_region("United Kingdom") == "uk"
    assert policy.classify_region("Nigeria") == "africa"
    assert policy.classify_region("Brazil") == "other"
    ok = policy.may_write_to
    assert ok("us", "jobs@acme.io", "acme.io") is None
    assert ok("eu", "ada.l@acme.io", "acme.io") is None
    assert ok("us", "x@gmail.com", "acme.io")  # personal mailbox
    assert ok("us", "ceo@other.com", "acme.io")  # not the startup's own domain
    assert ok("us", "privacy@acme.io", "acme.io")  # not for hiring conversations
    assert ok("other", "jobs@acme.io", "acme.io")  # region not chosen
    assert policy.contact_kind("careers@acme.io") == "role"
    assert policy.contact_kind("hello@acme.io") == "general"
    assert policy.contact_kind("ada@acme.io") == "person"


def test_opt_out_and_bounce_detection():
    assert policy.is_opt_out("Please unsubscribe me, thanks")
    assert policy.is_opt_out("No thanks.")
    assert not policy.is_opt_out("Sure, happy to chat Thursday")
    assert policy.is_bounce("Mail Delivery Subsystem <mailer-daemon@x.com>", "hi")
    assert policy.is_bounce("a@b.com", "Undeliverable: your note")


def test_footer_is_honest_and_regional():
    us = policy.footer("us", "Ada", "1 Main St, Austin", "https://acme.io/team")
    assert "1 Main St" in us and "acme.io" in us and "no thanks" in us
    assert "legitimate interest" not in us
    assert "legitimate interest" in policy.footer("eu", "Ada", "x", "https://acme.io")


# ------------------------------------------------------------------------------ directory


async def test_directory_page_becomes_startups():
    reply = {
        "startups": [
            {
                "name": "Acme",
                "website": "acme.io",
                "one_liner": "Payments",
                "country": "United States",
                "batch": "W26",
                "sector": "fintech",
            },
            {
                "name": "Acme again",
                "website": "https://www.acme.io/x",
                "one_liner": "",
                "country": "",
                "batch": "",
                "sector": "",
            },
            {
                "name": "Self",
                "website": "https://dir.test/co/self",
                "one_liner": "",
                "country": "",
                "batch": "",
                "sector": "",
            },
            {
                "name": "NoSite",
                "website": "",
                "one_liner": "",
                "country": "",
                "batch": "",
                "sector": "",
            },
        ]
    }
    got = await directory.extract(
        FakeLlmProvider(json_reply=json.dumps(reply)), "page", "https://dir.test/companies"
    )
    assert [f.name for f in got if f.website] == ["Acme"]
    assert got[0].website == "https://acme.io"
    # a company with no website, or only the directory's own page for it, is kept as a name: its
    # website is looked for on its profile page, and without one it is never stored
    assert [(f.name, f.website) for f in got if not f.website] == [("Self", ""), ("NoSite", "")]


async def test_directory_survives_garbage():
    assert (
        await directory.extract(FakeLlmProvider(json_reply="not json"), "p", "https://d.test") == []
    )


# ------------------------------------------------------------------------------ research


class Pages:
    """A fetcher that serves canned pages and never touches the network."""

    def __init__(self, pages):
        self.pages = pages

    async def fetch(self, url):
        hit = self.pages.get(url)
        if hit is None:
            return FetchResult(url, "blocked", "not found")
        text, emails, *links = hit
        return FetchResult(
            url, "ok", text=text, final_url=url, emails=tuple(emails), links=tuple(*links)
        )


async def add_startup(db, name="Acme", domain="acme.io", region="us", **kw):
    s = Startup(
        name=name, domain=domain, website=f"https://{domain}", directory="YC",
        directory_url="https://dir.test", one_liner=kw.pop("one_liner", "Payments for marketplaces"),
        region=region, status=kw.pop("status", "new"), created_at=NOW, **kw,
    )  # fmt: skip
    db.add(s)
    await db.commit()
    return s


async def test_research_keeps_only_published_on_domain_contacts(maker):
    async with maker() as db:
        s = await add_startup(db)
        pages = Pages(
            {
                "https://acme.io": (
                    "Acme builds payments for marketplaces. " * 5,
                    ["hello@acme.io"],
                ),
                "https://acme.io/team": (
                    "Grace Hopper, CTO, grace@acme.io. We are hiring a Senior Product Manager." * 2,
                    ["grace@acme.io", "x@gmail.com", "privacy@acme.io", "ceo@elsewhere.com"],
                ),
            }
        )
        llm = FakeLlmProvider(
            json_reply=json.dumps(
                {
                    "summary": "Acme builds payments.",
                    "hiring": True,
                    "roles": ["Senior Product Manager"],
                    "people": [
                        {"name": "Grace Hopper", "title": "CTO", "email": "grace@acme.io"},
                        {"name": "Made Up", "title": "CEO", "email": "hello@acme.io"},
                    ],
                }
            )
        )
        out = await research.research(db, pages, llm, s, NOW)
        assert out["contacts"] == 2
        rows = (await db.execute(select(StartupContact))).scalars().all()
        by = {r.email: r for r in rows}
        assert set(by) == {"hello@acme.io", "grace@acme.io"}
        assert by["grace@acme.io"].name == "Grace Hopper" and by["grace@acme.io"].kind == "person"
        assert by["hello@acme.io"].name is None  # the model's invented name is not on the page
        assert by["grace@acme.io"].source_url == "https://acme.io/team"
        assert s.status == "researched" and s.research["hiring"] is True


async def test_unreadable_site_is_marked_dead(maker):
    async with maker() as db:
        s = await add_startup(db)
        out = await research.research(db, Pages({}), FakeLlmProvider(), s, NOW)
        assert out["contacts"] == 0 and s.status == "dead"


# ------------------------------------------------------------------------------ fit + draft


async def test_fit_explains_itself(maker):
    async with maker() as db:
        s = await add_startup(
            db,
            status="researched",
            research={
                "summary": "Payments platform",
                "hiring": True,
                "roles": ["Senior Product Manager"],
            },
        )
        pts, why = fit.score(["Senior Product Manager"], FACTS, s)
        assert pts >= 60 and any("opening" in w for w in why) and any("Payments" in w for w in why)
        none, _ = fit.score(
            ["Welder"],
            {"skills": [], "history": []},
            await add_startup(db, "B", "b.io", one_liner="Dog toys"),
        )
        assert none < fit.MIN_FIT


# ------------------------------------------------------------------------------ the whole run


# The person's own emails: the only kind there is (nothing is written for them).
OWN_EMAILS = {
    "use_template": True,
    "first_subject": "{{role}} interested in {{company}}",
    "first_body": (
        "Hi {{first_name}},\n\nI've been following {{company}}. {{company_hook}}\n\n"
        "I'm {{sender_name}}, exploring {{role}} roles. My CV is attached.\n\n"
        "Best regards,\n{{sender_name}}"
    ),
    "follow_subject": "Re: {{role}} interested in {{company}}",
    "follow_body": (
        "Hi {{first_name}},\n\nFollowing up on my earlier note about {{role}} roles at "
        "{{company}}.\n\nBest regards,\n{{sender_name}}"
    ),
}


async def setup(ada, maker, mailbox, *, roles=("Senior Product Manager",), own_emails=True, **over):
    await ada.put("/api/autoapply/facts", json={"data": FACTS, "verified": True})
    await ada.post("/api/autoapply/mailbox/connect")
    async with maker() as db:  # startup outreach is by invitation: switched on for her
        await db.execute(
            update(User).where(User.email == "ada@example.com").values(outreach_access="active")
        )
        await db.commit()
    body = {
        "enabled": True, "regions": ["us", "eu"], "roles": list(roles), "pitch": "I turn messy payments into clear roadmaps.",
        "daily_cap": 8, "auto_send": False, "sender_name": "Ada Okoye", "postal_address": "12 Marina, Lagos",
    }  # fmt: skip
    body.update(over)
    if own_emails:  # outreach cannot be switched on before the person's own first email is saved
        r = await ada.put("/api/hunt/template", json=OWN_EMAILS)
        assert r.status_code == 200, r.text
    r = await ada.put("/api/hunt/settings", json=body)
    assert r.status_code == 200, r.text
    async with maker() as db:
        uid = (
            await db.execute(select(User.id).where(User.email == "ada@example.com"))
        ).scalar_one()
    return uid


async def let_in(maker, email="ada@example.com"):
    """Startup outreach is by invitation: the operator switches it on for a person."""
    async with maker() as db:
        await db.execute(update(User).where(User.email == email).values(outreach_access="active"))
        await db.commit()


async def seed(maker, n=1, **kw):
    async with maker() as db:
        out = []
        for i in range(n):
            s = await add_startup(
                db, f"Acme{i}", f"acme{i}.io", status="researched",
                research={"summary": "Payments platform", "hiring": True, "roles": ["Senior Product Manager"]},
                **kw,
            )  # fmt: skip
            db.add(
                StartupContact(
                    startup_id=s.id,
                    email=f"jobs@acme{i}.io",
                    kind="role",
                    source_url=f"https://acme{i}.io/careers",
                    found_at=NOW,
                )
            )
            out.append(s.id)
        await db.commit()
        return out


@pytest.fixture(autouse=True)
def hunt_on(settings):
    settings.startup_outreach_enabled = True


async def test_notes_wait_for_approval_then_send_once(ada, maker, mailbox, settings, clock):
    uid = await setup(ada, maker, mailbox)
    await seed(maker, 2)
    async with maker() as db:
        assert await engine.plan(db, uid, NOW) == 2
    listed = (await ada.get("/api/hunt/targets")).json()
    assert {t["status"] for t in listed} == {"drafted"}
    # no disclosure block unless the operator switches it on
    assert "no thanks" not in listed[0]["body"] and "12 Marina" not in listed[0]["body"]
    assert await engine.send_next(maker, uid, mailbox, settings, NOW) is None  # nothing approved
    assert (await ada.post(f"/api/hunt/targets/{listed[0]['id']}/approve")).status_code == 200
    assert (await ada.post(f"/api/hunt/targets/{listed[1]['id']}/approve")).status_code == 200
    assert await engine.send_next(maker, uid, mailbox, settings, NOW) == "sent"
    assert mailbox.sent[0]["from"] == "ada@example.com" and mailbox.sent[0]["to"].startswith(
        "jobs@"
    )
    assert (
        await engine.send_next(maker, uid, mailbox, settings, NOW + timedelta(seconds=30)) is None
    )
    assert (
        await engine.send_next(maker, uid, mailbox, settings, NOW + timedelta(minutes=3)) == "sent"
    )
    assert len(mailbox.sent) == 2 and len({m["to"] for m in mailbox.sent}) == 2


async def test_the_disclosure_block_is_added_only_when_the_operator_turns_it_on(
    ada, maker, mailbox
):
    uid = await setup(ada, maker, mailbox)
    await seed(maker, 1)
    async with maker() as db:
        await engine.plan(db, uid, NOW, footer=True)
    body = (await ada.get("/api/hunt/targets")).json()[0]["body"]
    assert "reply with 'no thanks'" in body and "12 Marina" in body


async def test_no_double_planning_and_region_filter(ada, maker, mailbox):
    uid = await setup(ada, maker, mailbox, regions=["uk"])
    await seed(maker, 1)  # a US startup
    async with maker() as db:
        assert await engine.plan(db, uid, NOW) == 0
    await ada.put(
        "/api/hunt/settings",
        json={
            "enabled": True,
            "regions": ["us"],
            "roles": ["Senior Product Manager"],
            "sender_name": "Ada",
            "postal_address": "x",
        },
    )
    async with maker() as db:
        assert await engine.plan(db, uid, NOW) == 1
        assert await engine.plan(db, uid, NOW) == 0


async def test_cannot_turn_on_until_ready(ada, maker, settings):
    settings.startup_outreach_footer = True  # a postal address is only needed for the footer
    await let_in(maker)
    r = await ada.put(
        "/api/hunt/settings", json={"enabled": True, "regions": ["us"], "roles": ["PM"]}
    )
    assert r.status_code == 409 and "postal address" in r.json()["error"]["message"].lower()
    r = await ada.put(
        "/api/hunt/settings", json={"enabled": False, "regions": ["mars"], "roles": []}
    )
    assert r.status_code == 422


async def test_rules_block_sending(ada, maker, mailbox, settings):
    uid = await setup(ada, maker, mailbox, auto_send=True)
    await seed(maker, 1)
    async with maker() as db:
        await engine.plan(db, uid, NOW)
    sat = datetime(2026, 11, 7, 9, 0, tzinfo=UTC)
    night = datetime(2026, 11, 2, 23, 0, tzinfo=UTC)
    assert await engine.send_next(maker, uid, mailbox, settings, sat) is None  # weekend
    assert await engine.send_next(maker, uid, mailbox, settings, night) is None  # outside hours
    async with maker() as db:
        await switches.set_switch(db, "channel:hunt", on=True, reason="test", by=None)
    assert await engine.send_next(maker, uid, mailbox, settings, NOW) is None  # kill switch
    async with maker() as db:
        await switches.set_switch(db, "channel:hunt", on=False, reason="test", by=None)
    assert await engine.send_next(maker, uid, mailbox, settings, NOW) == "sent"
    assert len(mailbox.sent) == 1


async def test_real_mailbox_stays_off_until_dispatch_is_on(ada, maker, mailbox, settings):
    uid = await setup(ada, maker, mailbox, auto_send=True)
    await seed(maker, 1)
    async with maker() as db:
        await engine.plan(db, uid, NOW)
    mailbox.real = True
    assert await engine.send_next(maker, uid, mailbox, settings, NOW) is None  # dispatch off
    settings.startup_outreach_dispatch = True
    assert await engine.send_next(maker, uid, mailbox, settings, NOW) is None  # not allowlisted
    settings.autoapply_allowed_recipients = "jobs@acme0.io"
    assert await engine.send_next(maker, uid, mailbox, settings, NOW) == "sent"


async def test_daily_cap(ada, maker, mailbox, settings):
    uid = await setup(ada, maker, mailbox, auto_send=True, daily_cap=2)
    await seed(maker, 4)
    async with maker() as db:
        await engine.plan(db, uid, NOW)
    sent = [
        await engine.send_next(maker, uid, mailbox, settings, NOW + timedelta(minutes=3 * i))
        for i in range(4)
    ]
    assert sent == ["sent", "sent", None, None]


async def test_suppressed_address_is_never_written(ada, maker, mailbox, settings):
    uid = await setup(ada, maker, mailbox, auto_send=True)
    await seed(maker, 1)
    async with maker() as db:
        await engine.plan(db, uid, NOW)
        await engine.suppress(db, user_id=None, email="jobs@acme0.io", reason="bounce", now=NOW)
        await db.commit()
    assert await engine.send_next(maker, uid, mailbox, settings, NOW) is None
    async with maker() as db:
        t = (await db.execute(select(HuntTarget))).scalar_one()
        assert t.status == "skipped" and mailbox.sent == []


async def test_reply_optout_and_bounce_are_respected(ada, maker, mailbox, settings):
    uid = await setup(ada, maker, mailbox, auto_send=True)
    await seed(maker, 3)
    async with maker() as db:
        await engine.plan(db, uid, NOW)
    for i in range(3):
        assert (
            await engine.send_next(maker, uid, mailbox, settings, NOW + timedelta(minutes=3 * i))
            == "sent"
        )
    async with maker() as db:
        rows = {r.id: r for r in (await db.execute(select(HuntTarget))).scalars().all()}
        contacts = {
            c.id: c.email for c in (await db.execute(select(StartupContact))).scalars().all()
        }
        by = {contacts[t.contact_id]: t for t in rows.values()}
        inbound = [
            InboundMessage(
                "m1",
                "t",
                "<1>",
                "Jo <jobs@acme0.io>",
                "Re: PM",
                "Yes, let's talk Thursday",
                NOW,
                by["jobs@acme0.io"].message_id,
            ),
            InboundMessage(
                "m2",
                "t",
                "<2>",
                "jobs@acme1.io",
                "Re: PM",
                "No thanks, please don't contact us again",
                NOW,
                None,
            ),
            InboundMessage(
                "m3",
                "t",
                "<3>",
                "Mail Delivery <mailer-daemon@gmail.com>",
                "Undeliverable: PM",
                "jobs@acme2.io could not be delivered",
                NOW,
                None,
            ),
        ]
        got = [await engine.on_inbound(db, uid, m, NOW) for m in inbound]
        await db.commit()
        assert got == ["replied", "declined", "bounced"]
        assert by["jobs@acme0.io"].status == "replied"
        assert by["jobs@acme1.io"].status == "declined"
        assert by["jobs@acme2.io"].status == "failed"
        assert await engine.suppressed(db, uid, "x@acme1.io") == "declined"  # the whole domain
        assert await engine.suppressed(db, uid, "jobs@acme2.io") == "bounce"
        other = (
            await db.execute(select(Suppression).where(Suppression.reason == "bounce"))
        ).scalar_one()
        assert other.user_id is None  # a dead address is dead for everyone


async def test_one_followup_after_five_quiet_days(ada, maker, mailbox, settings):
    uid = await setup(ada, maker, mailbox, auto_send=True)
    await seed(maker, 1)
    async with maker() as db:
        await engine.plan(db, uid, NOW)
    await engine.send_next(maker, uid, mailbox, settings, NOW)
    async with maker() as db:
        assert await engine.plan_followups(db, uid, NOW + timedelta(days=4)) == 0
        assert await engine.plan_followups(db, uid, NOW + timedelta(days=5)) == 1
        assert await engine.plan_followups(db, uid, NOW + timedelta(days=7)) == 0  # never a second
    later = NOW + timedelta(days=7)  # a Monday
    assert await engine.send_next(maker, uid, mailbox, settings, later) == "sent"
    assert mailbox.sent[1]["subject"].startswith("Re: ")


async def test_unknown_send_is_settled_not_repeated(ada, maker, mailbox, settings):
    uid = await setup(ada, maker, mailbox, auto_send=True)
    await seed(maker, 1)
    async with maker() as db:
        await engine.plan(db, uid, NOW)
    mailbox.mode = "timeout_after"  # accepted, but we never heard back
    assert await engine.send_next(maker, uid, mailbox, settings, NOW) == "ambiguous"
    mailbox.mode = "ok"
    assert await engine.send_next(maker, uid, mailbox, settings, NOW + timedelta(minutes=3)) is None
    assert await engine.reconcile(maker, mailbox, settings, NOW + timedelta(minutes=30)) == 1
    async with maker() as db:
        t = (await db.execute(select(HuntTarget))).scalar_one()
        assert t.status in ("sent", "approved")
    assert len(mailbox.sent) == 1  # never sent twice


async def test_people_only_see_their_own_notes(ada, maker, mailbox, new_client, sign_in):
    uid = await setup(ada, maker, mailbox)
    await seed(maker, 1)
    async with maker() as db:
        await engine.plan(db, uid, NOW)
    tid = (await ada.get("/api/hunt/targets")).json()[0]["id"]
    async with new_client() as other:
        await sign_in(other, "mallory@example.com")
        await let_in(maker, "mallory@example.com")
        assert (await other.get("/api/hunt/targets")).json() == []
        assert (await other.post(f"/api/hunt/targets/{tid}/approve")).status_code == 404


async def test_flag_off_means_404(ada, settings):
    settings.startup_outreach_enabled = False
    assert (await ada.get("/api/hunt/settings")).status_code == 404


# ------------------------------------------------------------------------------ careers + sync


LinkedPages = Pages


async def test_careers_page_is_found_through_a_job_board_link(maker):
    async with maker() as db:
        s = await add_startup(db)
        pages = LinkedPages(
            {
                "https://acme.io": (
                    "Acme builds payments for marketplaces. " * 5,
                    [],
                    [
                        ("We're hiring", "https://jobs.ashbyhq.com/acme"),
                        ("Blog", "https://acme.io/blog"),
                    ],
                ),
                "https://jobs.ashbyhq.com/acme": (
                    "Open roles at Acme. Senior Product Manager. Backend Engineer. " * 3,
                    [],
                    [
                        ("Senior Product Manager", "https://jobs.ashbyhq.com/acme/pm-1"),
                        ("Backend Engineer", "https://elsewhere.example/x"),
                    ],
                ),
            }
        )
        llm = FakeLlmProvider(
            json_reply=json.dumps(
                {
                    "summary": "Acme builds payments.",
                    "hiring": True,
                    "roles": ["Senior Product Manager", "Backend Engineer"],
                    "people": [],
                }
            )
        )
        await research.research(db, pages, llm, s, NOW)
        r = s.research
        assert r["careers_url"] == "https://jobs.ashbyhq.com/acme"
        urls = {o["title"]: o["url"] for o in r["openings"]}
        assert urls["Senior Product Manager"] == "https://jobs.ashbyhq.com/acme/pm-1"
        # a link to an unrelated site is never offered as the opening: fall back to the careers page
        assert urls["Backend Engineer"] == "https://jobs.ashbyhq.com/acme"
        assert [o["title"] for o in fit.openings_for(["Senior Product Manager"], s)] == [
            "Senior Product Manager"
        ]


async def test_notes_carry_the_matching_opening_and_stay_short(ada, maker, mailbox, settings):
    uid = await setup(ada, maker, mailbox)
    await seed(maker, 1)
    async with maker() as db:
        s = (await db.execute(select(Startup))).scalar_one()
        s.research = {
            **s.research,
            "careers_url": "https://acme0.io/careers",
            "openings": [{"title": "Senior Product Manager", "url": "https://acme0.io/careers/pm"}],
        }
        await db.commit()
    async with maker() as db:
        await engine.plan(db, uid, NOW)
    t = (await ada.get("/api/hunt/targets")).json()[0]
    assert t["openings"] == [
        {"title": "Senior Product Manager", "url": "https://acme0.io/careers/pm"}
    ]
    assert t["careers_url"] == "https://acme0.io/careers"
    # the note is exactly the person's own email, nothing added or written for them
    assert t["body"].startswith("Hi there,\n\nI've been following Acme0.")
    assert "Senior Product Manager opening" not in t["body"]


async def test_pausing_auto_apply_pauses_applications_only_and_outreach_has_its_own_pause(
    ada, maker, mailbox, settings
):
    from tests.autoapply.conftest import PROFILE

    uid = await setup(ada, maker, mailbox, auto_send=True)
    await ada.put("/api/autoapply/profile", json=PROFILE)
    await seed(maker, 2)
    async with maker() as db:
        await engine.plan(db, uid, NOW)
        prof = (
            await db.execute(select(SearchProfile).where(SearchProfile.user_id == uid))
        ).scalar_one()
        prof.paused = True  # Auto-Apply paused: applications stop, pitches carry on
        await db.commit()
    assert (await ada.get("/api/hunt/settings")).json()["paused"] is False
    assert await engine.send_next(maker, uid, mailbox, settings, NOW) == "sent"
    # outreach's own pause stops the next one, and carrying on lets it go
    assert (await ada.post("/api/hunt/pause")).json() == {"paused": True}
    assert (await ada.get("/api/hunt/settings")).json()["paused"] is True
    assert await engine.send_next(maker, uid, mailbox, settings, NOW) is None
    assert (await ada.post("/api/hunt/unpause")).json() == {"paused": False}
    later = NOW + timedelta(minutes=2)  # past the short gap kept between notes
    assert await engine.send_next(maker, uid, mailbox, settings, later) == "sent"


async def test_settings_start_from_the_auto_apply_search(ada, maker):
    await let_in(maker)
    from tests.autoapply.conftest import PROFILE

    await ada.put("/api/autoapply/profile", json=PROFILE)
    await ada.put("/api/autoapply/facts", json={"data": FACTS, "verified": True})
    s = (await ada.get("/api/hunt/settings")).json()
    assert s["roles"] == ["Senior Product Manager"] and s["sender_name"] == "Ada Okoye"
    assert s["prefilled"] is True and s["enabled"] is False


async def test_auto_apply_overview_shows_startup_counts(ada, maker, mailbox):
    from tests.autoapply.conftest import start

    await start(ada)
    uid = await setup(ada, maker, mailbox)
    await seed(maker, 2)
    async with maker() as db:
        await engine.plan(db, uid, NOW)
    d = (await ada.get("/api/autoapply/dashboard")).json()
    assert d["startups"]["waiting"] == 2 and d["startups"]["sent"] == 0


async def test_every_note_goes_with_the_cv_attached_and_reads_like_a_proper_email(
    ada, maker, mailbox, settings, clock
):
    """The person's own email, filled in: greeting, the startup's name and what it builds, the CV
    line and their sign-off. Nothing is written for them."""
    uid = await setup(ada, maker, mailbox)
    await ada.put("/api/notes", json={"role": "PM", "content": "Ada Okoye\nSenior PM at Northwind"})
    await seed(maker, 1)
    async with maker() as db:
        await engine.plan(db, uid, NOW)
    [t] = (await ada.get("/api/hunt/targets")).json()
    body = t["body"]
    assert body.startswith("Hi there,")
    assert "I'm Ada Okoye" in body and "Acme0" in body
    assert "Acme0 builds payments for marketplaces." in body  # the startup's own description
    assert body.index("My CV is attached.") < body.index("Best regards,\nAda Okoye")
    assert (await ada.post(f"/api/hunt/targets/{t['id']}/approve")).status_code == 200
    assert await engine.send_next(maker, uid, mailbox, settings, NOW) == "sent"
    [att] = mailbox.sent[0]["attachments"]
    assert att.filename == "Ada Okoye - CV.pdf" and att.content.startswith(b"%PDF")


def test_the_cv_file_name_is_clean():
    assert engine.cv_filename("Ada Okoye") == "Ada Okoye - CV.pdf"
    assert engine.cv_filename("Ada/../Okoye<>") == "Ada..Okoye - CV.pdf"
    assert engine.cv_filename("") == "CV.pdf"


async def test_the_overview_lists_sent_pitches_with_who_they_went_to(ada, maker, mailbox, settings):
    from tests.autoapply.conftest import start

    await start(ada)
    uid = await setup(ada, maker, mailbox)
    await seed(maker, 1)
    async with maker() as db:
        await engine.plan(db, uid, NOW)
    assert (await ada.get("/api/autoapply/dashboard")).json()["startup_recent"] == []  # not sent
    listed = (await ada.get("/api/hunt/targets")).json()
    assert (await ada.post(f"/api/hunt/targets/{listed[0]['id']}/approve")).status_code == 200
    assert await engine.send_next(maker, uid, mailbox, settings, NOW) == "sent"
    d = (await ada.get("/api/autoapply/dashboard")).json()
    assert d["startups"]["sent"] == 1
    [one] = d["startup_recent"]
    assert one["status"] == "sent" and one["company"] and one["subject"]
    assert one["sent_at"]


# ------------------------------------------------------------------------------ directories


class OnePage:
    """A fetcher that returns one directory page, whatever the address."""

    def __init__(self, text="Directory of startups listed here. " * 5):
        self.text, self.fetched = text, []

    async def fetch(self, url):
        self.fetched.append(url)
        return FetchResult(url, "ok", text=self.text, final_url=url)


def listing(*rows):
    return FakeLlmProvider(
        json_reply=json.dumps(
            {
                "startups": [
                    {
                        "name": n,
                        "website": w,
                        "one_liner": "x",
                        "country": c,
                        "batch": "",
                        "sector": "",
                    }
                    for n, w, c in rows
                ]
            }
        )
    )


async def test_there_are_at_least_ten_default_directories_and_they_are_added_once(maker):
    from app.models import Directory

    assert len(directory.DEFAULTS) >= 10
    async with maker() as db:
        assert await directory.ensure_defaults(db, NOW) == len(directory.DEFAULTS)
        assert await directory.ensure_defaults(db, NOW) == 0  # never twice
        d = (await db.execute(select(Directory).where(Directory.name == "Seedcamp"))).scalar_one()
        d.enabled = False  # an operator's choice survives
        await db.commit()
        await directory.ensure_defaults(db, NOW)
        await db.refresh(d)
        assert d.enabled is False and d.builtin is True


async def test_a_regional_hint_fills_in_a_missing_country_but_a_global_one_does_not(maker):
    async with maker() as db:
        found = [
            directory.Found("Acme", "https://acme.io"),
            directory.Found("Beta", "https://beta.io", country="Germany"),
        ]
        await directory.save(db, "Seedcamp", "https://x", found, NOW, hint="uk")
        await directory.save(
            db, "Antler", "https://y", [directory.Found("Gamma", "https://gamma.io")], NOW
        )
        regions = {s.name: s.region for s in (await db.execute(select(Startup))).scalars().all()}
    assert regions == {"Acme": "uk", "Beta": "eu", "Gamma": "other"}  # never guessed into a region


async def test_directories_are_read_a_couple_at_a_time_and_then_weekly(maker):
    from app.models import Directory

    llm = listing(("Acme", "https://acme.io", "France"))
    pages = OnePage()
    async with maker() as db:
        assert await directory.refresh_due(db, pages, llm, NOW) == 2  # a couple per pass
        assert await directory.refresh_due(db, pages, llm, NOW) == 2
        ran = (
            (await db.execute(select(Directory).where(Directory.last_run_at.is_not(None))))
            .scalars()
            .all()
        )
        assert len(ran) == 4 and {d.last_found for d in ran} == {1}
        total = len(directory.DEFAULTS)
        for _ in range(total):
            await directory.refresh_due(db, pages, llm, NOW)
        assert await directory.refresh_due(db, pages, llm, NOW) == 0  # all read: nothing due
        assert (
            await directory.refresh_due(db, pages, llm, NOW + timedelta(days=15)) == 2
        )  # two weeks on
        assert (
            await db.execute(select(Startup).where(Startup.name == "Acme"))
        ).scalar_one().region == "eu"


def test_the_directory_lists_are_sound():
    built_in = {d[0] for d in directory.DEFAULTS}
    assert not built_in & set(directory.RETIRED)  # else it would be added and removed every pass
    assert set(directory.FIXED_URLS) <= built_in
    assert all(
        dict((d[0], d[1]) for d in directory.DEFAULTS)[n] == u
        for n, u in directory.FIXED_URLS.items()
    )
    names = [d[0] for d in directory.DEFAULTS] + [c[0] for c in directory.CANDIDATES]
    assert len(names) == len(set(names))  # no name twice, so nothing is added twice
    assert (
        len(directory.DEFAULTS) >= 40
    )  # the first eleven, the checked ones, and the world and Gulf
    for _name, url, hint in directory.DEFAULTS + directory.CANDIDATES:
        assert url.startswith("https://") and hint in (
            "",
            "us",
            "eu",
            "uk",
            "ksa",
            "mena",
            "africa",
        )


async def test_the_daily_scout_tries_a_batch_of_new_places_and_keeps_only_those_that_work(maker):
    from app.models import Directory

    good = listing(
        ("A1", "https://a1.io", "Germany"),
        ("A2", "https://a2.io", "France"),
        ("A3", "https://a3.io", "Spain"),
    )
    n = directory.CANDIDATES_PER_DAY
    names = [c[0] for c in directory.CANDIDATES]
    async with maker() as db:
        out = await directory.scout(db, OnePage(), good, NOW)
        assert [o["name"] for o in out] == names[:n]
        assert all(o["enabled"] and o["found"] == 3 for o in out)
        assert await directory.scout(db, OnePage(), good, NOW + timedelta(hours=3)) == []  # today
        thin = listing(("B1", "https://b1.io", "Germany"))
        out = await directory.scout(db, OnePage(), thin, NOW + timedelta(days=1))
        assert [o["name"] for o in out] == names[n : 2 * n]
        assert not any(o["enabled"] for o in out)  # one startup is not enough to switch it on
        off = (
            await db.execute(select(Directory).where(Directory.name == out[0]["name"]))
        ).scalar_one()
        assert off.enabled is False and off.builtin is False and "stays off" in off.last_problem
        again = await directory.scout(db, OnePage(), good, NOW + timedelta(days=2))
        assert [o["name"] for o in again] == names[2 * n : 3 * n]  # no retries


async def test_an_unreadable_candidate_stays_off_with_the_reason(maker):
    from app.models import Directory
    from app.services.fetcher import FetchResult

    class Down:
        async def fetch(self, url):
            return FetchResult(url, "blocked", reason="The site asks robots not to read it.")

    async with maker() as db:
        [one, *_rest] = await directory.scout(db, Down(), listing(), NOW)
        assert not one["enabled"]
        d = (await db.execute(select(Directory).where(Directory.name == one["name"]))).scalar_one()
        assert d.enabled is False and "robots" in d.last_problem


def test_a_long_page_is_cut_into_pieces_at_spaces_and_only_so_many():
    text = "word " * 20_000  # 100,000 characters
    pieces = directory._chunks(text)
    assert 1 < len(pieces) <= directory.MAX_CHUNKS
    assert all(len(p) <= directory.CHUNK_CHARS for p in pieces)
    assert all(not p.startswith(" ") and "wor " not in p[-4:] for p in pieces)  # no cut words
    assert directory._chunks("short page") == ["short page"] and directory._chunks("  ") == []


async def test_a_long_directory_page_is_read_in_pieces_and_what_each_piece_finds_is_kept(
    monkeypatch,
):
    monkeypatch.setattr(directory, "MAX_CHUNKS", 4)

    class PerPiece:
        """Each call gets the next piece and names a different company; one call fails."""

        def __init__(self):
            self.calls = 0

        async def generate_json(self, *, system, user, schema):
            from app.adapters.interfaces import ProviderError

            self.calls += 1
            if self.calls == 2:
                raise ProviderError("busy")
            return json.dumps(
                {
                    "startups": [
                        {
                            "name": f"Co{self.calls}",
                            "website": f"https://co{self.calls}.io",
                            "one_liner": "x",
                            "country": "France",
                            "batch": "",
                            "sector": "",
                        }
                    ]
                }
            )

    llm = PerPiece()
    found = await directory.extract(llm, "word " * 20_000, "https://dir.test/portfolio")
    assert llm.calls == directory.MAX_CHUNKS
    assert [f.name for f in found] == ["Co1", "Co3", "Co4"]  # the failed piece cost only itself


async def test_the_same_company_named_in_two_pieces_counts_once():
    rows = [(f"N{i}", f"https://n{i}.io", "France") for i in range(60)]
    found = await directory.extract(listing(*rows), "word " * 20_000, "https://dir.test/p")
    assert len(found) == 60 and len({f.website for f in found}) == 60


async def test_one_directory_page_gives_at_most_the_total_allowed(monkeypatch):
    monkeypatch.setattr(directory, "MAX_TOTAL", 200)

    class Many:
        calls = 0

        async def generate_json(self, *, system, user, schema):
            Many.calls += 1
            rows = [
                {
                    "name": f"P{Many.calls}N{i}",
                    "website": f"https://p{Many.calls}n{i}.io",
                    "one_liner": "",
                    "country": "",
                    "batch": "",
                    "sector": "",
                }
                for i in range(80)
            ]
            return json.dumps({"startups": rows})

    found = await directory.extract(Many(), "word " * 20_000, "https://dir.test/p")
    assert len(found) == directory.MAX_TOTAL


async def test_the_model_is_given_the_pages_outside_links_so_it_can_name_each_website():
    seen = {}

    class Spy:
        async def generate_json(self, *, system, user, schema):
            seen["user"], seen["system"] = user, system
            return json.dumps({"startups": []})

    links = (
        ("Visit site", "https://dronamics.com/about"),
        ("15Five", "https://www.15five.com/"),
        ("Visit site", "https://dronamics.com/other"),  # same site again: once
        ("LinkedIn", "https://www.linkedin.com/company/x"),  # never a company
        ("Our team", "https://dir.test/team"),  # the directory's own page
        ("Sub", "https://news.dir.test/x"),  # and its subdomain
    )
    await directory.extract(Spy(), "Dronamics 15Five " * 3, "https://www.dir.test/p", links)
    assert "LINKS ON THE PAGE:" in seen["user"]
    assert "Visit site -> https://dronamics.com" in seen["user"]
    assert "15Five -> https://15five.com" in seen["user"]
    assert seen["user"].count("dronamics.com") == 1
    assert "linkedin" not in seen["user"] and "dir.test" not in seen["user"].split("LINKS")[1]
    assert "links on the page" in seen["system"]
    out = await directory.extract(
        listing(("Dronamics", "https://dronamics.com", "Bulgaria")), "t " * 50, "https://dir.test/p"
    )
    assert out[0].website == "https://dronamics.com"


async def test_a_page_that_is_all_links_is_still_read(maker):
    """Initialized-style portfolio: almost no text, many links. It reaches the model."""
    from app.services.fetcher import FetchResult

    class LogosOnly:
        async def fetch(self, url):
            links = tuple((f"Co{i}", f"https://co{i}.io") for i in range(30))
            return FetchResult(url, "ok", text="Portfolio", final_url=url, links=links)

    async with maker() as db:
        out = await directory.ingest(
            db,
            LogosOnly(),
            listing(("Co1", "https://co1.io", "United States")),
            "Initialized Capital",
            "https://dir.test/p",
            NOW,
        )
    assert out["found"] == 1 and out["added"] == 1


async def test_dead_built_in_directories_are_removed_and_wrong_addresses_are_fixed(maker):
    from app.models import Directory

    async with maker() as db:
        await directory.ensure_defaults(db, NOW)
        for name in directory.RETIRED:  # as an older install has them
            db.add(Directory(name=name, url="https://old.example/x", builtin=True, created_at=NOW))
        keep = Directory(
            name="Atomico2", url="https://old.example/y", builtin=True, last_found=5, created_at=NOW
        )
        db.add(keep)
        pn = (
            await db.execute(select(Directory).where(Directory.name == "Point Nine"))
        ).scalar_one()
        pn.url, pn.last_run_at, pn.last_problem = "https://www.pointnine.com/portfolio", NOW, "gone"
        await db.commit()
        await directory.ensure_defaults(db, NOW)
        names = set((await db.execute(select(Directory.name))).scalars().all())
        assert not names & set(directory.RETIRED)
        assert "Atomico2" in names  # not on the list: untouched
        await db.refresh(pn)
        assert pn.url == "https://www.pointnine.com/companies"
        assert pn.last_run_at is None and pn.last_problem is None  # read again

        db.add(
            Directory(
                name="Atomico", url="https://x.example", builtin=True, last_found=7, created_at=NOW
            )
        )
        await db.commit()
        await directory.ensure_defaults(db, NOW)
        assert "Atomico" in set(
            (await db.execute(select(Directory.name))).scalars().all()
        )  # had startups


LINKS = (
    ("Echelon Echelon is a global AI", "https://dir.test/portfolio/echelon/"),
    ("Tabby", "https://dir.test/portfolio/tabby"),
    ("Anghami Anghami is the leading", "https://dir.test/portfolio/anghami"),
    ("عربي", "https://dir.test/ar/portfolio/"),
    ("Portfolio", "https://dir.test/portfolio/"),
    ("Contact", "https://dir.test/contact"),
)


def test_a_company_is_matched_to_its_own_profile_page_on_the_directory():
    link = directory.profile_link
    assert (
        link("Echelon", LINKS, "https://dir.test/portfolio/")
        == "https://dir.test/portfolio/echelon/"
    )
    assert link("Tabby", LINKS, "https://dir.test/portfolio/") == "https://dir.test/portfolio/tabby"
    assert (
        link("Anghami", LINKS, "https://dir.test/portfolio/")
        == "https://dir.test/portfolio/anghami"
    )
    assert link("Nobody", LINKS, "https://dir.test/portfolio/") is None
    assert link("Portfolio", LINKS, "https://dir.test/portfolio/") is None  # the page itself
    assert link("Ab", LINKS, "https://dir.test/portfolio/") is None  # too short to match safely
    assert link("Tabby", (("Tabby", "https://elsewhere.io/tabby"),), "https://dir.test/p") is None


def test_the_companys_website_is_picked_from_its_profile_page_only_when_it_is_clear():
    site = directory.company_site
    d = "https://dir.test/portfolio/"
    named = (("Home", "https://dir.test/"), ("Site", "https://www.tabby.ai/about"))
    assert site(named, d, "Tabby") == "https://tabby.ai"  # the address carries the name
    labelled = (("Visit website", "https://getsalla.com"), ("Press", "https://news.example/x"))
    assert site(labelled, d, "Salla") == "https://getsalla.com"
    footer = (
        ("Press kit", "https://courageous-libra.notion.site/kit"),
        ("Form", "https://forms.gle/x"),
    )
    assert site(footer, d, "Think") is None  # the directory's own footer links are never a company
    assert (
        site((("x", "https://only.io"),), d, "Whatever") is None
    )  # one link and no clue: not guessed
    two = (("a", "https://one.io"), ("b", "https://two.io"))
    assert site(two, d, "Whatever") is None  # two outside links and no clue: not guessed
    social = (("LinkedIn", "https://www.linkedin.com/company/x"), ("Tw", "https://x.com/y"))
    assert site(social, d, "Whatever") is None


class Profiles:
    """A fetcher where the directory page and each company's profile page are known."""

    def __init__(self, pages):
        self.pages, self.fetched = pages, []

    async def fetch(self, url):
        from app.services.fetcher import FetchResult

        self.fetched.append(url)
        page = self.pages.get(url)
        if page is None:
            return FetchResult(url, "blocked", "The page was not found.")
        text, links = page
        return FetchResult(url, "ok", text=text, final_url=url, links=tuple(links))


async def test_names_without_websites_get_theirs_from_their_profile_pages(maker):
    from app.models import Directory  # noqa: F401

    pages = {
        "https://dir.test/portfolio/": (
            "Portfolio of Echelon and Tabby and Ghost. " * 3,
            LINKS + (("Ghost", "https://dir.test/portfolio/ghost"),),
        ),
        "https://dir.test/portfolio/echelon/": (
            "Echelon",
            [("Visit website", "https://echelon.ai")],
        ),
        "https://dir.test/portfolio/tabby": ("Tabby", [("a", "https://www.tabby.ai/x")]),
        "https://dir.test/portfolio/ghost": (
            "Ghost",
            [("a", "https://one.io"), ("b", "https://two.io")],
        ),
    }
    llm = FakeLlmProvider(
        json_reply=json.dumps(
            {
                "startups": [
                    {
                        "name": n,
                        "website": "",
                        "one_liner": "x",
                        "country": "Saudi Arabia",
                        "batch": "",
                        "sector": "",
                    }
                    for n in ("Echelon", "Tabby", "Ghost")
                ]
            }
        )
    )
    fetcher = Profiles(pages)
    async with maker() as db:
        out = await directory.ingest(
            db, fetcher, llm, "Raed", "https://dir.test/portfolio/", NOW, "ksa"
        )
        assert out["found"] == 2 and out["added"] == 2 and out["problem"] is None  # Ghost: unclear
        rows = (
            (await db.execute(select(Startup).where(Startup.directory == "Raed"))).scalars().all()
        )
        assert {s.domain for s in rows} == {"echelon.ai", "tabby.ai"}
        assert {s.region for s in rows} == {"ksa"}  # Saudi companies are labelled, never written to
        fetched = len(fetcher.fetched)
        again = await directory.ingest(
            db, Profiles(pages), llm, "Raed", "https://dir.test/portfolio/", NOW, "ksa"
        )
        assert again["added"] == 0  # already known
        # the page has not changed since a model read it, so it is not read again (and no profile
        # page is opened again): a name that gave no website is tried again when the page changes
        second = Profiles(pages)
        await directory.ingest(db, second, llm, "Raed", "https://dir.test/portfolio/", NOW, "ksa")
        assert second.fetched == ["https://dir.test/portfolio/"]
        assert fetched == 4


async def test_names_with_no_website_anywhere_say_so_instead_of_pretending(maker):
    page = {"https://dir.test/p": ("Names only here. " * 6, [])}
    llm = listing()
    llm = FakeLlmProvider(
        json_reply=json.dumps(
            {
                "startups": [
                    {
                        "name": "Solo",
                        "website": "",
                        "one_liner": "",
                        "country": "",
                        "batch": "",
                        "sector": "",
                    }
                ]
            }
        )
    )
    async with maker() as db:
        out = await directory.ingest(db, Profiles(page), llm, "D", "https://dir.test/p", NOW)
    assert out["found"] == 0 and "none gave a website" in out["problem"]


def test_a_data_feed_is_read_as_data():
    feed = json.dumps(
        [
            {
                "name": "CircuitHub",
                "website": "https://www.circuithub.com",
                "one_liner": "Electronics",
                "all_locations": "San Francisco, CA, USA",
                "batch": "Winter 2012",
                "industry": "Industrials",
                "isHiring": True,
            },
            {
                "name": "Lumen",
                "website": "https://lumen.io",
                "all_locations": "London, England, United Kingdom",
            },
            {"name": "NoSite", "website": ""},
            {"name": "Dup", "website": "https://lumen.io"},
            {"website": "https://noname.io"},
        ]
    )
    got = directory.parse_feed(feed, "https://yc-oss.github.io/api/companies/hiring.json")
    assert [(f.name, f.website, f.country) for f in got] == [
        ("CircuitHub", "https://circuithub.com", "USA"),
        ("Lumen", "https://lumen.io", "United Kingdom"),
    ]
    assert got[0].batch == "Winter 2012" and got[0].sector == "Industrials"
    assert directory.parse_feed("not json", "https://x.io/f.json") == []
    assert [
        f.name
        for f in directory.parse_feed(
            json.dumps({"companies": [{"name": "A", "website": "a.io"}]}), "https://x.io/f"
        )
    ] == ["A"]


async def test_a_feed_directory_is_ingested_without_the_model(maker):
    from app.services.fetcher import FetchResult

    class Feed:
        async def fetch(self, url):
            body = json.dumps(
                [
                    {
                        "name": "Acme",
                        "website": "https://acme.io",
                        "all_locations": "Dubai, United Arab Emirates",
                    }
                ]
            )
            return FetchResult(url, "ok", text=body, final_url=url)

    class NoModel:
        async def generate_json(self, **kw):
            raise AssertionError("the model must not be used for a feed")

    async with maker() as db:
        out = await directory.ingest(db, Feed(), NoModel(), "Feed", "https://x.io/feed.json", NOW)
        s = (await db.execute(select(Startup).where(Startup.name == "Acme"))).scalar_one()
    assert out["found"] == 1 and s.region == "uae" and s.country == "United Arab Emirates"


def test_gulf_places_are_labelled_but_never_written_to():
    assert policy.classify_region("United Arab Emirates") == "uae"
    assert policy.classify_region("Dubai") == "uae"
    assert policy.classify_region("Saudi Arabia") == "ksa"
    assert policy.classify_region("Kingdom of Saudi Arabia") == "ksa"
    assert policy.classify_region("Riyadh") == "ksa"
    assert policy.classify_region("Brazil") == "other"
    assert policy.may_write_to(
        "uae", "jobs@acme.io", "acme.io"
    )  # a reason: not a region we write to
    assert policy.may_write_to("ksa", "jobs@acme.io", "acme.io")


def test_a_list_hidden_in_a_page_is_found_wherever_it_sits_and_read_as_data():
    rows = [
        {"title": f"Co{i}", "web": f"https://co{i}.io", "overview": f"<p>Does <b>thing</b> {i}</p>"}
        for i in range(8)
    ]
    for wrapped in (rows, {"props": {"pageProps": {"companies": rows}}}):
        got = directory.parse_feed(json.dumps(wrapped), "https://a16z.com/portfolio/", 5)
        assert [f.name for f in got] == [f"Co{i}" for i in range(8)]
        assert got[0].website == "https://co0.io" and got[0].one_liner == "Does  thing  0"
    few = json.dumps(
        [{"title": "A", "web": "https://a.io"}] * 3
    )  # too few to be a list of companies
    assert directory.parse_feed(few, "https://x.io/", 5) == []
    settings = json.dumps({"menu": [{"title": "Home", "url": "/"}] * 6, "theme": {"a": 1}})
    assert directory.parse_feed(settings, "https://x.io/", 5) == []  # no websites: nothing to keep
    assert len(directory.parse_feed(few, "https://x.io/")) == 1  # a real feed file may be short


async def test_a_page_with_almost_no_text_but_a_list_in_a_script_gives_its_companies(maker):
    from app.services.fetcher import FetchResult

    rows = [
        {"title": f"Co{i}", "web": f"https://co{i}.io", "overview": "Does a thing"}
        for i in range(9)
    ]

    class Grid:
        async def fetch(self, url):
            return FetchResult(url, "ok", text="Portfolio", final_url=url, data=(json.dumps(rows),))

    class NoModel:
        async def generate_json(self, **kw):
            return json.dumps({"startups": []})

    async with maker() as db:
        out = await directory.ingest(
            db, Grid(), NoModel(), "a16z", "https://a16z.com/portfolio/", NOW, "us"
        )
        regions = set(
            (await db.execute(select(Startup.region).where(Startup.directory == "a16z"))).scalars()
        )
    assert out["found"] == 9 and out["added"] == 9 and regions == {"us"}


async def test_a_directory_that_failed_is_tried_again_after_hours_not_after_a_week(maker):
    from app.models import Directory

    async with maker() as db:
        db.add(Directory(name="Blocked", url="https://x.example/p", enabled=True, builtin=False,
                         created_at=NOW, last_run_at=NOW, last_problem="The site blocked the request."))  # fmt: skip
        db.add(Directory(name="Fine", url="https://y.example/p", enabled=True, builtin=False,
                         created_at=NOW, last_run_at=NOW, last_problem=None))  # fmt: skip
        await db.commit()
        due = lambda t: select(Directory.name).where(  # noqa: E731
            Directory.enabled.is_(True),
            (Directory.last_run_at.is_(None))
            | (Directory.last_run_at <= t - directory.REFRESH_AFTER)
            | (
                Directory.last_problem.is_not(None)
                & (Directory.last_run_at <= t - directory.RETRY_AFTER)
            ),
        )
        assert "Blocked" not in set((await db.execute(due(NOW + timedelta(hours=1)))).scalars())
        later = set((await db.execute(due(NOW + timedelta(hours=7)))).scalars())
        assert "Blocked" in later and "Fine" not in later  # a good read waits its week


async def test_a_directory_with_a_problem_is_not_reset_on_every_pass(maker):
    """A read that ends with 'companies were listed but none gave a website' must not make the
    directory due again on the next pass (it was: it was read, and paid for, every minute)."""
    from app.models import Directory

    async with maker() as db:
        await directory.ensure_defaults(db, NOW)
        raed = (
            await db.execute(select(Directory).where(Directory.name.like("Raed%")))
        ).scalar_one()
        raed.last_run_at = NOW
        raed.last_problem = "53 companies were listed but none gave a website we could find (x)."
        await db.commit()
        await directory.ensure_defaults(db, NOW)
        await db.refresh(raed)
    assert raed.last_run_at == NOW and raed.last_problem


async def test_a_page_that_gave_no_websites_is_not_read_again_while_unchanged(maker):
    llm = CountingLlm(
        FakeLlmProvider(
            json_reply=json.dumps(
                {
                    "startups": [
                        {
                            "name": "Solo",
                            "website": "",
                            "one_liner": "x",
                            "country": "",
                            "batch": "",
                            "sector": "",
                        }
                    ]
                }
            )
        )
    )
    pages = OnePage("Names only here. " * 6)
    async with maker() as db:
        first = await directory.ingest(db, pages, llm, "Names", "https://n.example/", NOW)
        assert first["found"] == 0 and first["problem"]
        again = await directory.ingest(db, pages, llm, "Names", "https://n.example/", NOW)
    assert llm.reads == 1 and again["unchanged"] == 1


def test_a_website_that_is_only_a_logo_link_is_found_on_the_profile_page():
    from app.services.fetcher import page_links

    html = (
        '<a class="overview__logo-link" href="https://www.echelon.inc/" target="_blank">'
        '<img src="/echelon.svg" alt=""></a>'
        '<footer><a href="https://courageous.notion.site/kit">Press kit</a>'
        '<a href="https://www.linkedin.com/company/echelon/"><i class="icon"></i></a></footer>'
    )
    links = page_links(html, "https://raed.vc/portfolio/echelon/")
    assert (
        directory.company_site(links, "https://raed.vc/portfolio/", "Echelon")
        == "https://echelon.inc"
    )
    # the footer's press kit and LinkedIn are never taken for the company
    only_footer = page_links(html.split("</a>", 1)[1], "https://raed.vc/portfolio/echelon/")
    assert directory.company_site(only_footer, "https://raed.vc/portfolio/", "Echelon") is None


def test_a_name_is_matched_to_an_outside_link_that_is_named_like_it_and_only_then():
    links = (
        ("", "https://deep.sa/"),
        ("", "https://www.vennre.com/x"),
        ("", "https://thinkific.com"),
        ("", "https://www.linkedin.com/company/think"),
        ("Home", "https://dir.test/"),
    )
    f = directory.link_for_name
    d = "https://dir.test/portfolio/"
    assert f("Deep", links, d) == "https://deep.sa"
    assert f("Vennre", links, d) == "https://vennre.com"
    assert f("Venn", (("", "https://vennhq.com"),), d) == "https://vennhq.com"  # a common ending
    assert f("Spare", (("", "http://tryspare.com/"),), d) == "https://tryspare.com"  # and beginning
    assert f("Think", links, d) is None  # 'thinkific' is another company; LinkedIn is never one
    assert f("Ab", links, d) is None and f("Nobody Inc", links, d) is None


async def test_logo_links_with_no_text_give_the_websites_the_model_only_has_names_for(maker):
    from app.services.fetcher import FetchResult

    class Logos:
        async def fetch(self, url):
            links = tuple(("", f"https://{n}.sa") for n in ("deep", "yamm", "madeed", "ejari"))
            return FetchResult(
                url,
                "ok",
                text="Portfolio of Deep, Yamm, Madeed, Ejari " * 3,
                final_url=url,
                links=links,
            )

    names = ("Deep", "Yamm", "Madeed", "Ejari", "Unlinked")
    llm = FakeLlmProvider(
        json_reply=json.dumps(
            {
                "startups": [
                    {
                        "name": n,
                        "website": "",
                        "one_liner": "",
                        "country": "",
                        "batch": "",
                        "sector": "",
                    }
                    for n in names
                ]
            }
        )
    )
    async with maker() as db:
        out = await directory.ingest(
            db, Logos(), llm, "Vision", "https://dir.test/portfolio/", NOW, "ksa"
        )
        got = {
            s.name: s.domain
            for s in (
                await db.execute(select(Startup).where(Startup.directory == "Vision"))
            ).scalars()
        }
    assert out["found"] == 4 and got == {
        "Deep": "deep.sa",
        "Yamm": "yamm.sa",
        "Madeed": "madeed.sa",
        "Ejari": "ejari.sa",
    }


async def test_a_directory_that_cannot_be_read_says_why(maker):
    from app.models import Directory

    class Down:
        async def fetch(self, url):
            return FetchResult(
                url, "blocked", "No readable text was found. The page may need JavaScript."
            )

    async with maker() as db:
        await directory.ensure_defaults(db, NOW)
        d = (await db.execute(select(Directory).limit(1))).scalar_one()
        await directory.refresh(db, Down(), FakeLlmProvider(), d, NOW)
        assert d.last_found == 0 and "JavaScript" in d.last_problem and d.last_run_at is not None


@pytest.fixture
async def boss(new_client, staff_sign_in, settings, app):
    from app.routers.hunt import get_fetcher

    settings.admin_emails = "boss@example.com"
    app.dependency_overrides[get_fetcher] = lambda: OnePage()
    async with new_client() as c:
        await staff_sign_in(c, "boss@example.com")
        yield c


async def test_the_back_office_sees_directories_and_counts(boss, maker):
    await seed(maker, 2)
    d = (await boss.get("/api/admin/startups/overview")).json()
    assert len(d["directories"]) >= 10 and d["startups"] == 2
    assert (
        d["by_status"] == {"researched": 2} and d["with_contacts"] == 2 and d["with_openings"] == 0
    )


async def test_the_back_office_adds_turns_off_reads_and_deletes_directories(boss, app, cv_llm):
    from app.routers.autoapply import get_llm

    app.dependency_overrides[get_llm] = lambda: listing(
        ("Acme", "https://acme.io", "United States")
    )
    r = await boss.post(
        "/api/admin/startups/directories",
        json={"name": "Local Hub", "url": "https://hub.example/portfolio", "region_hint": "us"},
    )
    assert r.status_code == 201
    did = r.json()["id"]
    assert (
        await boss.post(
            "/api/admin/startups/directories",
            json={"name": "Local Hub", "url": "https://x.example/a"},
        )
    ).status_code == 409
    assert (
        await boss.post("/api/admin/startups/directories", json={"name": "Bad", "url": "ftp://x"})
    ).status_code == 422
    assert (
        await boss.post(
            "/api/admin/startups/directories",
            json={"name": "B", "url": "https://x.example/a", "region_hint": "mars"},
        )
    ).status_code == 422
    read = (await boss.post(f"/api/admin/startups/directories/{did}/refresh")).json()
    assert read["last_found"] == 1 and read["last_added"] == 1 and read["last_run_at"]
    assert (
        await boss.put(f"/api/admin/startups/directories/{did}", json={"enabled": False})
    ).json()["enabled"] is False
    assert (await boss.delete(f"/api/admin/startups/directories/{did}")).status_code == 204
    builtin = next(
        x
        for x in (await boss.get("/api/admin/startups/overview")).json()["directories"]
        if x["builtin"]
    )
    assert (
        await boss.delete(f"/api/admin/startups/directories/{builtin['id']}")
    ).status_code == 409


async def test_pasted_companies_are_imported_with_a_region(boss, maker):
    r = await boss.post(
        "/api/admin/startups/import",
        json={
            "directory": "Pasted",
            "region_hint": "eu",
            "startups": [
                {"name": "Acme", "website": "acme.io"},
                {"name": "Acme", "website": "https://www.acme.io/about"},
                {"name": "Bad", "website": "bad"},
            ],
        },
    )
    assert r.json() == {"added": 1, "skipped": 2}
    async with maker() as db:
        assert (await db.execute(select(Startup.region))).scalar_one() == "eu"


async def _with_roles(maker):
    """Two startups with open roles (one with a page per role), one researched without, one waiting."""
    async with maker() as db:
        a = await add_startup(
            db, "Lumen", "lumen.io", "eu", status="researched", country="France",
            research={
                "summary": "Lumen makes payment links.",
                "hiring": True,
                "careers_url": "https://lumen.io/careers",
                "openings": [
                    {"title": "Senior Product Manager", "url": "https://lumen.io/careers/pm"},
                    {"title": "Data Engineer", "url": "https://lumen.io/careers"},
                ],
            },
        )  # fmt: skip
        db.add(
            StartupContact(
                startup_id=a.id, email="jobs@lumen.io", kind="role",
                source_url="https://lumen.io/contact", found_at=NOW,
            )
        )  # fmt: skip
        await db.commit()
        await add_startup(
            db, "Nova", "nova.io", "us", status="researched",
            research={"summary": "Nova builds routers.", "hiring": True, "careers_url": None,
                      "openings": [{"title": "Product Designer", "url": "https://nova.io/jobs/1"}]},
        )  # fmt: skip
        await add_startup(db, "Quiet", "quiet.io", "us", status="researched",
                          research={"summary": "Quiet.", "hiring": False, "openings": []})  # fmt: skip
        await add_startup(db, "Fresh", "fresh.io", "uk", status="new")


async def test_the_back_office_lists_the_startups_behind_each_total_with_their_details(boss, maker):
    await _with_roles(maker)
    allr = (await boss.get("/api/admin/startups/list")).json()
    assert allr["total"] == 4 and len(allr["items"]) == 4
    lumen = next(i for i in allr["items"] if i["name"] == "Lumen")
    assert lumen["website"] == "https://lumen.io" and lumen["directory"] == "YC"
    assert lumen["directory_url"] == "https://dir.test" and lumen["country"] == "France"
    assert lumen["summary"] == "Lumen makes payment links." and lumen["hiring"] is True
    assert lumen["careers_url"] == "https://lumen.io/careers"
    assert [o["title"] for o in lumen["openings"]] == ["Senior Product Manager", "Data Engineer"]
    assert lumen["openings"][0]["url"] == "https://lumen.io/careers/pm"
    assert lumen["contacts"][0]["email"] == "jobs@lumen.io"
    assert lumen["contacts"][0]["source_url"] == "https://lumen.io/contact"

    def names(**q):
        r = boss.get("/api/admin/startups/list", params=q)
        return r

    for q, want in (
        ({"filter": "researched"}, {"Lumen", "Nova", "Quiet"}),
        ({"filter": "new"}, {"Fresh"}),
        ({"filter": "contacts"}, {"Lumen"}),
        ({"filter": "openings"}, {"Lumen", "Nova"}),
        ({"region": "us"}, {"Nova", "Quiet"}),
        ({"q": "ROUTERS"}, {"Nova"}),
        ({"q": "lumen.io"}, {"Lumen"}),
        ({"directory": "YC", "filter": "openings"}, {"Lumen", "Nova"}),
        ({"directory": "nowhere"}, set()),
    ):
        got = (await names(**q)).json()
        assert {i["name"] for i in got["items"]} == want and got["total"] == len(want), q


async def test_the_startup_list_is_paged(boss, maker):
    await _with_roles(maker)
    first = (await boss.get("/api/admin/startups/list", params={"limit": 3})).json()
    rest = (await boss.get("/api/admin/startups/list", params={"limit": 3, "offset": 3})).json()
    assert first["total"] == rest["total"] == 4 and len(first["items"]) == 3
    assert len(rest["items"]) == 1
    assert not {i["id"] for i in first["items"]} & {i["id"] for i in rest["items"]}
    assert (await boss.get("/api/admin/startups/list", params={"limit": 500})).status_code == 422
    assert (await boss.get("/api/admin/startups/list", params={"filter": "x"})).status_code == 422


async def test_the_back_office_lists_every_open_role_with_the_startup_and_where_to_apply(
    boss, maker
):
    await _with_roles(maker)
    d = (await boss.get("/api/admin/startups/roles")).json()
    assert d["total"] == 3 and d["startups"] == 2
    by_title = {i["title"]: i for i in d["items"]}
    pm = by_title["Senior Product Manager"]
    assert pm["startup"] == "Lumen" and pm["url"] == "https://lumen.io/careers/pm"
    assert pm["website"] == "https://lumen.io" and pm["careers_url"] == "https://lumen.io/careers"
    assert pm["region"] == "eu" and pm["country"] == "France" and pm["directory"] == "YC"
    assert by_title["Product Designer"]["url"] == "https://nova.io/jobs/1"
    one = (await boss.get("/api/admin/startups/roles", params={"q": "designer"})).json()
    assert [i["title"] for i in one["items"]] == ["Product Designer"] and one["total"] == 1
    assert (await boss.get("/api/admin/startups/roles", params={"q": "lumen"})).json()["total"] == 2
    us = (await boss.get("/api/admin/startups/roles", params={"region": "us"})).json()
    assert [i["startup"] for i in us["items"]] == ["Nova"]
    page = (await boss.get("/api/admin/startups/roles", params={"limit": 2, "offset": 2})).json()
    assert page["total"] == 3 and len(page["items"]) == 1


async def test_customers_cannot_see_the_startup_lists(ada):
    assert (await ada.get("/api/admin/startups/list")).status_code in (401, 403)
    assert (await ada.get("/api/admin/startups/roles")).status_code in (401, 403)


async def test_customers_cannot_use_the_back_office_tools(ada):
    assert (await ada.get("/api/admin/startups/overview")).status_code in (401, 403)
    assert (
        await ada.post(
            "/api/admin/startups/directories", json={"name": "x", "url": "https://x.example"}
        )
    ).status_code in (401, 403)


# ------------------------------------------------------------------------------ placing + seed


async def test_a_company_with_no_country_is_placed_from_its_own_site_or_left_alone(maker):
    llm = lambda country: FakeLlmProvider(  # noqa: E731
        json_reply=json.dumps(
            {"summary": "x", "hiring": False, "roles": [], "people": [], "country": country}
        )
    )
    page = "Acme builds payments. Our head office is in Berlin, Germany. " * 3
    pages = Pages({"https://acme.io": (page, ["hello@acme.io"])})
    async with maker() as db:
        s = await add_startup(db, region="other")
        out = await research.research(db, pages, llm("Germany"), s, NOW)
        assert s.region == "eu" and s.country == "Germany" and out["contacts"] == 1

        lied = await add_startup(db, "Beta", "beta.io", region="other")
        pages2 = Pages({"https://beta.io": (page, ["hello@beta.io"])})
        # the model says a country the page never mentions: not believed, company left unplaced
        await research.research(db, pages2, llm("United States"), lied, NOW)
        assert lied.region == "other"
        assert (
            await db.execute(select(StartupContact).where(StartupContact.startup_id == lied.id))
        ).first() is None

        unknown = await add_startup(db, "Gamma", "gamma.io", region="other")
        await research.research(
            db,
            Pages({"https://gamma.io": (page, ["hello@gamma.io"])}),
            llm("Nigeria"),
            unknown,
            NOW,
        )
        assert unknown.region == "other"  # not US, Europe or UK: never written to


async def test_unplaced_companies_are_researched_too_but_placed_ones_go_first(maker):
    from app.hunt import jobs

    async with maker() as db:
        await add_startup(db, "Other", "other.io", region="other")
        await add_startup(db, "Placed", "placed.io", region="us")
    seen = []

    class Spy(Pages):
        async def fetch(self, url):
            seen.append(url)
            return await super().fetch(url)

    n = await jobs.research_pending(maker, Spy({}), FakeLlmProvider(), NOW, limit=1)
    assert n == 1 and seen[0].startswith("https://placed.io")
    assert (
        await jobs.research_pending(maker, Spy({}), FakeLlmProvider(), NOW, limit=5) == 1
    )  # then the other one


async def test_the_starter_list_is_added_once_and_gets_its_regions_from_the_country(maker):
    from app.hunt import seed

    async with maker() as db:
        assert len(seed.SEED) >= 30
        first = await directory.ensure_seed(db, NOW)
        assert first == len(seed.SEED) and await directory.ensure_seed(db, NOW) == 0
        by = {s.name: s.region for s in (await db.execute(select(Startup))).scalars().all()}
    assert (
        by["Stripe"] == "us"
        and by["Monzo"] == "uk"
        and by["Mollie"] == "eu"
        and by["Klarna"] == "eu"
    )
    assert "other" not in by.values()


# ------------------------------------------------------------------ complete roles, own apply pages


def test_job_boards_are_identified_from_links_and_embeds():
    from app.hunt import jobboards

    got = jobboards.identify(
        [
            "https://boards.greenhouse.io/embed/job_board?for=acme&b=x",
            "https://jobs.lever.co/acme/123",
            "https://jobs.ashbyhq.com/acme",
            "https://apply.workable.com/acme/",
            "https://acme.recruitee.com/o/pm",
            "https://example.com/x",
        ]
    )
    assert got == [
        ("greenhouse", "acme"),
        ("lever", "acme"),
        ("ashby", "acme"),
        ("workable", "acme"),
        ("recruitee", "acme"),
    ]


def test_each_board_feed_gives_every_role_with_its_own_page():
    from app.hunt import jobboards

    gh = json.dumps(
        {"jobs": [{"title": "PM", "absolute_url": "https://boards.greenhouse.io/a/jobs/1"}]}
    )
    assert jobboards.parse("greenhouse", "a", gh) == [
        {"title": "PM", "url": "https://boards.greenhouse.io/a/jobs/1"}
    ]
    lv = json.dumps(
        [{"text": "Eng", "hostedUrl": "https://jobs.lever.co/a/9"}, {"text": "No link"}]
    )
    assert jobboards.parse("lever", "a", lv) == [
        {"title": "Eng", "url": "https://jobs.lever.co/a/9"}
    ]
    sr = json.dumps({"content": [{"name": "Ops", "id": "77"}]})
    assert (
        jobboards.parse("smartrecruiters", "a", sr)[0]["url"]
        == "https://jobs.smartrecruiters.com/a/77"
    )
    assert jobboards.parse("ashby", "a", "not json") == []


async def test_research_reads_the_whole_board_not_just_the_visible_roles(maker):
    feed = json.dumps(
        {
            "jobs": [
                {
                    "title": f"Role {i}",
                    "absolute_url": f"https://boards.greenhouse.io/acme/jobs/{i}",
                }
                for i in range(30)
            ]
        }
    )

    class Pages:
        async def fetch(self, url):
            if url == "https://boards-api.greenhouse.io/v1/boards/acme/jobs":
                return FetchResult(url, "ok", text=feed, final_url=url)
            if url == "https://acme.io/careers":
                return FetchResult(
                    url, "ok", text="Join us " * 20, final_url=url,
                    boards=("https://boards.greenhouse.io/embed/job_board?for=acme",),
                )  # fmt: skip
            return FetchResult(url, "blocked", "no")

    async with maker() as db:
        s = await add_startup(db)
        await research.research(db, Pages(), FakeLlmProvider(), s, NOW)
        r = s.research
        assert len(r["openings"]) == 30 and r["hiring"] is True
        assert r["openings"][7] == {
            "title": "Role 7",
            "url": "https://boards.greenhouse.io/acme/jobs/7",
        }
        assert r["careers_url"] == "https://acme.io/careers"


def test_role_links_on_a_careers_page_are_found_without_the_model():
    got = research.job_links(
        (
            ("Staff Engineer", "https://acme.io/careers/staff-engineer"),
            ("Apply", "https://acme.io/apply"),
            ("About", "https://acme.io/about"),
            ("Data Scientist", "https://elsewhere.example/jobs/1"),
            ("Designer", "https://jobs.lever.co/acme/5"),
        ),
        "acme.io",
    )
    assert got == [("Staff Engineer", "https://acme.io/careers/staff-engineer")]


def test_a_card_with_extra_words_still_matches_its_role():
    url = research.opening_url(
        "Senior Product Manager",
        (("Senior Product Manager Payments Remote", "https://acme.io/careers/pm-7"),),
        "acme.io",
        "https://acme.io/careers",
    )
    assert url == "https://acme.io/careers/pm-7"


# ------------------------------------------------------------------ sitemap directories (Techstars)


def _company_blob(name, domain, place="Boulder, CO, USA"):
    return json.dumps(
        {
            "props": {
                "pageProps": {
                    "company": {
                        "name": name,
                        "domain": domain,
                        "websiteUrl": f"http://{domain}",
                        "description": f"{name} builds things.",
                        "locations": [{"name": place}],
                        "industryTags": ["Aerospace"],
                    }
                }
            }
        }
    )


async def test_a_sitemap_directory_is_read_a_batch_at_a_time(maker, monkeypatch):
    base = "https://jobs.techstars.com"
    names = [f"Co{i}" for i in range(5)]
    sitemap = (
        "<?xml version='1.0'?><urlset>"
        + "".join(f"<url><loc>{base}/companies/co{i}</loc></url>" for i in range(5))
        + f"<url><loc>{base}/about</loc></url></urlset>"
    )

    class Site:
        async def fetch(self, url):
            if url.endswith("sitemap_companies.xml"):
                return FetchResult(url, "ok", text=sitemap, final_url=url)
            i = int(url.rsplit("co", 1)[1])
            return FetchResult(
                url, "ok", text="x", final_url=url, data=(_company_blob(names[i], f"co{i}.io"),)
            )

    monkeypatch.setattr(directory, "SITEMAP_BATCH", 3)
    url = f"{base}/sitemap_companies.xml"
    async with maker() as db:
        first = await directory.ingest(
            db, Site(), FakeLlmProvider(), "Techstars companies", url, NOW
        )
        assert first["added"] == 3 and first["more"] is True
        second = await directory.ingest(
            db, Site(), FakeLlmProvider(), "Techstars companies", url, NOW
        )
        assert second["added"] == 2 and second["more"] is False
        rows = (await db.execute(select(Startup))).scalars().all()
        assert {r.domain for r in rows} == {f"co{i}.io" for i in range(5)}
        assert all(
            r.region == "us" and r.directory_url.startswith(base + "/companies/") for r in rows
        )


# ------------------------------------------------------------------ paged directories (Antler)


def test_the_next_page_is_the_directorys_own_load_more_link():
    here = "https://www.antler.co/portfolio"
    links = (
        ("Load more", f"{here}?0b933bfd_page=2"),
        ("Load more", f"{here}?0b933bfd_page=3"),
        ("UK", "https://www.antler.co/location/uk"),
        ("Else", "https://elsewhere.example/portfolio?page=2"),
    )
    assert directory.next_page(links, here) == f"{here}?0b933bfd_page=2"
    assert directory.next_page(links, f"{here}?0b933bfd_page=2") == f"{here}?0b933bfd_page=3"
    assert directory.next_page(links, f"{here}?0b933bfd_page=3") is None


async def test_a_paged_directory_is_read_a_few_pages_at_a_time(maker, monkeypatch):
    base = "https://www.antler.co/portfolio"
    pages = {
        base: ("A", f"{base}?x_page=2"),
        f"{base}?x_page=2": ("B", f"{base}?x_page=3"),
        f"{base}?x_page=3": ("C", f"{base}?x_page=4"),
        f"{base}?x_page=4": ("D", None),
    }

    class Site:
        async def fetch(self, url):
            name, nxt = pages[url]
            links = [(name, f"https://{name.lower()}.io")]
            if nxt:
                links.append(("Load more", nxt))
            return FetchResult(url, "ok", text=f"{name} " * 40, final_url=url, links=tuple(links))

    class Llm(FakeLlmProvider):
        async def generate_json(self, *, system, user, schema):
            name = user.split()[0] if user.split()[0] in "ABCD" else "A"
            return json.dumps(
                {"startups": [{"name": f"Co{name}", "website": f"https://{name.lower()}.io"}]}
            )

    monkeypatch.setattr(directory, "PAGES_PER_READ", 2)
    async with maker() as db:
        first = await directory.ingest(db, Site(), Llm(), "Antler", base, NOW)
        assert first["next"] == f"{base}?x_page=3" and first["more"] is True
        second = await directory.ingest(db, Site(), Llm(), "Antler", base, NOW, "", first["next"])
        assert second["next"] is None and second["more"] is False
        rows = (await db.execute(select(Startup))).scalars().all()
        assert {r.domain for r in rows} == {"a.io", "b.io", "c.io", "d.io"}


# ------------------------------------------------------------------ founders, and long directories


async def test_founders_are_kept_only_when_a_page_names_them_and_emails_only_when_published(maker):
    pages = Pages(
        {
            "https://acme.io": ("Acme builds payments. " * 8, [], []),
            "https://acme.io/team": (
                "Our team: Ada Lovelace, Co-founder and CEO. Reach her at ada@acme.io. "
                "Grace Hopper, CTO. " * 2,
                ["ada@acme.io"],
                [],
            ),
        }
    )
    llm = FakeLlmProvider(
        json_reply=json.dumps(
            {
                "summary": "Acme builds payments.",
                "hiring": False,
                "roles": [],
                "founders": [
                    {"name": "Ada Lovelace", "title": "Co-founder and CEO"},
                    {"name": "Grace Hopper", "title": "CTO"},
                    {"name": "Invented Person", "title": "Co-founder"},
                ],
                "people": [{"name": "Ada Lovelace", "title": "CEO", "email": "ada@acme.io"}],
            }
        )
    )
    async with maker() as db:
        s = await add_startup(db)
        await research.research(db, pages, llm, s, NOW)
        got = {f["name"]: f for f in s.research["founders"]}
        assert set(got) == {"Ada Lovelace", "Grace Hopper"}  # the invented name is not on a page
        assert got["Ada Lovelace"]["email"] == "ada@acme.io"
        assert got["Ada Lovelace"]["source"] == "https://acme.io/team"
        assert "email" not in got["Grace Hopper"]  # never guessed or patterned from a name


def test_a_long_directory_page_gives_each_piece_its_own_links():
    lines = [f"Firm{i:04d} -> https://firm{i:04d}.io" for i in range(1000)]
    got = directory.links_for("intro Firm0007 builds things. Firm0900 too.", lines)
    assert got == ["Firm0007 -> https://firm0007.io", "Firm0900 -> https://firm0900.io"]
    assert len(directory.links_for("nothing named here", lines)) == directory.LINKS_PER_PIECE


def test_path_style_pages_are_followed_too():
    links = (
        ("Older", "https://d.test/portfolio/page/2/"),
        ("x", "https://d.test/portfolio/page/3/"),
    )
    assert (
        directory.next_page(links, "https://d.test/portfolio") == "https://d.test/portfolio/page/2/"
    )
    assert (
        directory.next_page(links, "https://d.test/portfolio/page/2/")
        == "https://d.test/portfolio/page/3/"
    )


# ------------------------------------------------------------------ profile hops, big feeds


async def test_profile_pages_are_opened_a_batch_at_a_time_and_the_directory_is_read_again_soon(
    maker, monkeypatch
):
    base = "https://dir.test/companies"
    names = [f"Firm{i:02d}" for i in range(5)]
    links = tuple((n, f"{base}/{n.lower()}") for n in names)

    class Site:
        async def fetch(self, url):
            if url == base:
                return FetchResult(url, "ok", text="x " * 80, final_url=url, links=links)
            n = url.rsplit("/", 1)[1]
            return FetchResult(
                url, "ok", text="y " * 80, final_url=url,
                links=(("Visit website", f"https://{n}.io"),),
            )  # fmt: skip

    class Llm(FakeLlmProvider):
        async def generate_json(self, *, system, user, schema):
            return json.dumps({"startups": [{"name": n, "website": ""} for n in names]})

    monkeypatch.setattr(directory, "PROFILES_PER_READ", 2)
    async with maker() as db:
        first = await directory.ingest(db, Site(), Llm(), "Dir", base, NOW)
        assert first["added"] == 2 and first["more"] is True
        await directory.ingest(db, Site(), Llm(), "Dir", base, NOW)
        last = await directory.ingest(db, Site(), Llm(), "Dir", base, NOW)
        assert last["added"] == 1 and last["more"] is False
        assert len((await db.execute(select(Startup))).scalars().all()) == 5


def test_a_feed_skips_companies_that_have_shut_down():
    feed = json.dumps(
        [
            {"name": "Live", "website": "https://live.io", "status": "Active"},
            {"name": "Gone", "website": "https://gone.io", "status": "Inactive"},
        ]
        * 3
    )
    assert [f.name for f in directory.parse_feed(feed, "https://yc-oss.github.io/x.json")] == [
        "Live"
    ]


# ------------------------------------------------------------------ by invitation


async def test_outreach_is_closed_until_the_operator_lets_a_person_in(ada, maker):
    assert (await ada.get("/api/me")).json()["outreach_access"] == "none"
    r = await ada.get("/api/hunt/settings")
    assert r.status_code == 403 and r.json()["error"]["code"] == "outreach_not_active"
    assert (await ada.get("/api/hunt/targets")).status_code == 403
    # asking is allowed, and asking twice changes nothing
    assert (await ada.post("/api/hunt/access/request")).json() == {"access": "requested"}
    assert (await ada.post("/api/hunt/access/request")).json() == {"access": "requested"}
    assert (await ada.get("/api/hunt/settings")).status_code == 403
    await let_in(maker)
    assert (await ada.get("/api/hunt/settings")).status_code == 200


async def test_the_operator_sees_requests_and_switches_a_person_on_and_off(
    ada, boss, maker, mailbox, sender
):
    await ada.post("/api/hunt/access/request")
    seen = (await boss.get("/api/admin/startups/access")).json()
    assert seen["requested"] == 1 and seen["items"][0]["email"] == "ada@example.com"
    uid = seen["items"][0]["id"]
    on = await boss.put(f"/api/admin/startups/access/{uid}", json={"access": "active"})
    assert on.status_code == 200 and on.json()["access"] == "active"
    assert (await ada.get("/api/me")).json()["outreach_access"] == "active"
    # she is told by email, once
    (mail,) = [m for m in sender.messages if m.kind == "outreach_approved"]
    assert mail.to == "ada@example.com" and "/startups" in mail.text
    await boss.put(f"/api/admin/startups/access/{uid}", json={"access": "active"})
    assert len([m for m in sender.messages if m.kind == "outreach_approved"]) == 1
    await setup(ada, maker, mailbox)
    assert (await ada.get("/api/hunt/settings")).json()["enabled"] is True
    # switching her off stops her pitches at once
    await boss.put(f"/api/admin/startups/access/{uid}", json={"access": "none"})
    assert (await ada.get("/api/hunt/settings")).status_code == 403
    async with maker() as db:
        st = await engine.get_settings(db, uuid.UUID(uid))
        assert st is not None and st.enabled is False
    # a customer cannot do any of it
    r = await ada.put(f"/api/admin/startups/access/{uid}", json={"access": "active"})
    assert r.status_code in (401, 403)


# ------------------------------------------------------------------ proper emails


# ------------------------------------------------------------------ how many companies


def test_a_count_is_said_the_way_a_headline_can_honestly_say_it():
    from app.routers.hunt import reach_label

    assert [reach_label(n) for n in (0, 7, 14, 99, 100, 250, 999, 1000, 1999, 4321)] == [
        "0", "7", "10+", "90+", "over 100", "over 200", "over 900", "over 1,000", "over 1,000",
        "over 4,000",
    ]  # fmt: skip


async def test_anyone_signed_in_can_see_how_many_companies_outreach_reaches(ada, maker):
    assert (await ada.get("/api/hunt/reach")).json() == {"companies": 0, "label": "0"}
    async with maker() as db:
        await add_startup(db, "UsCo", "usco.io", "us")
        await add_startup(db, "EuCo", "euco.io", "eu")
        await add_startup(db, "GulfCo", "gulfco.io", "uae")  # never written to: not counted
        await add_startup(db, "Dead", "dead.io", "us", status="dead")  # could not be read
    assert (await ada.get("/api/hunt/reach")).json() == {"companies": 2, "label": "2"}


async def test_the_reason_nothing_is_going_out_is_said_in_words(ada, maker, mailbox, settings):
    """A note held back used to wait in silence. The same gates the sender applies are listed, in the
    order a person can fix them."""
    uid = await setup(ada, maker, mailbox, auto_send=True)
    await seed(maker, 1)
    async with maker() as db:
        await engine.plan(db, uid, NOW)

    def codes(r):
        return [b["code"] for b in r["blockers"]]

    clear = await engine.delivery_blockers(maker, uid, mailbox, settings, NOW)
    assert clear["approved"] == 1 and clear["blockers"] == []  # the next pass sends it

    sat = datetime(2026, 11, 7, 9, 0, tzinfo=UTC)
    assert codes(await engine.delivery_blockers(maker, uid, mailbox, settings, sat)) == ["window"]

    mailbox.real = True  # a real mailbox: the server's own switches now matter
    assert codes(await engine.delivery_blockers(maker, uid, mailbox, settings, NOW)) == ["server"]
    settings.startup_outreach_dispatch = True
    got = await engine.delivery_blockers(maker, uid, mailbox, settings, NOW)
    assert codes(got) == ["allowlist"]
    assert "AUTOAPPLY_ALLOWED_RECIPIENTS" in got["blockers"][0]["text"]
    assert "STARTUP_OUTREACH_ANY_RECIPIENT" in got["blockers"][0]["text"]
    # the operator may say, on purpose, that this server writes to real startups
    settings.startup_outreach_any_recipient = True
    assert (await engine.delivery_blockers(maker, uid, mailbox, settings, NOW))["blockers"] == []
    settings.startup_outreach_any_recipient = False
    settings.environment = "production"
    assert (await engine.delivery_blockers(maker, uid, mailbox, settings, NOW))["blockers"] == []

    async with maker() as db:
        await switches.set_switch(db, "channel:hunt", on=True, reason="test", by=None)
    assert codes(await engine.delivery_blockers(maker, uid, mailbox, settings, NOW)) == ["switch"]


async def test_missing_setup_and_email_are_named_with_where_to_fix_them(
    ada, maker, mailbox, settings
):
    settings.startup_outreach_footer = True
    uid = await setup(ada, maker, mailbox, auto_send=True)
    await seed(maker, 1)
    async with maker() as db:
        await engine.plan(db, uid, NOW)
        await db.execute(
            update(HuntSettings).where(HuntSettings.user_id == uid).values(postal_address="")
        )
        await db.commit()
    await ada.post("/api/autoapply/mailbox/disconnect")
    r = (await ada.get("/api/hunt/delivery")).json()
    got = {b["code"]: b["where"] for b in r["blockers"]}
    assert r["approved"] == 1
    assert got["address"] == "setup" and got["mailbox"] == "email"


async def test_nothing_is_said_when_nothing_is_waiting(ada, maker, mailbox):
    await setup(ada, maker, mailbox)
    r = (await ada.get("/api/hunt/delivery")).json()
    assert r == {"approved": 0, "blockers": []}


def test_a_test_server_writes_to_real_startups_only_when_the_operator_says_so(settings):
    from app.autoapply.outbox import dispatch_allowed

    settings.startup_outreach_dispatch = True
    settings.environment = "staging"
    assert dispatch_allowed(settings, "hunt", True, "jobs@acme.io") is False  # test list is empty
    settings.autoapply_allowed_recipients = "jobs@acme.io"
    assert dispatch_allowed(settings, "hunt", True, "jobs@acme.io") is True
    assert dispatch_allowed(settings, "hunt", True, "jobs@other.io") is False
    settings.startup_outreach_any_recipient = True
    assert dispatch_allowed(settings, "hunt", True, "jobs@other.io") is True
    # it is only for startup notes: applications and notes to hiring contacts stay on the test list
    settings.autoapply_email_dispatch = True
    assert dispatch_allowed(settings, "email", True, "jobs@other.io") is False


# ------------------------------------------------------------------ research only for those who use it


from app.hunt import jobs  # noqa: E402


async def _waiting_startups(maker, n=6, region="us"):
    async with maker() as db:
        for i in range(n):
            await add_startup(db, f"Co{i}", f"co{i}.io", region=region)


async def _enable(maker, *regions):
    from app.models import HuntSettings, User

    async with maker() as db:
        u = User(email="hunter@example.com")
        db.add(u)
        await db.flush()
        db.add(HuntSettings(user_id=u.id, enabled=True, regions=list(regions), roles=["PM"]))
        await db.commit()


async def test_nobody_using_outreach_means_no_startup_is_researched(maker):
    await _waiting_startups(maker)
    n = await jobs.research_pending(
        maker, Pages({}), FakeLlmProvider(), NOW, only_wanted=True, daily_cap=40
    )
    assert n == 0


async def test_only_the_regions_somebody_writes_to_are_researched(maker):
    await _waiting_startups(maker, 3, "us")
    async with maker() as db:
        await add_startup(db, "Euro", "euro.io", region="eu")
    await _enable(maker, "eu")
    n = await jobs.research_pending(
        maker, Pages({}), FakeLlmProvider(), NOW, limit=10, only_wanted=True, daily_cap=40
    )
    assert n == 1  # the one European startup; the three American ones wait


async def test_research_stops_at_the_daily_cap(maker):
    await _waiting_startups(maker, 6)
    await _enable(maker, "us")
    kw = dict(only_wanted=True, daily_cap=3)
    assert await jobs.research_pending(maker, Pages({}), FakeLlmProvider(), NOW, limit=2, **kw) == 2
    assert await jobs.research_pending(maker, Pages({}), FakeLlmProvider(), NOW, limit=2, **kw) == 1
    assert await jobs.research_pending(maker, Pages({}), FakeLlmProvider(), NOW, limit=2, **kw) == 0
    assert (
        await jobs.research_pending(
            maker, Pages({}), FakeLlmProvider(), NOW, daily_cap=0, only_wanted=True
        )
        == 0
    )


async def test_a_directory_is_read_again_only_after_two_weeks(maker):
    llm = listing(("Acme", "https://acme.io", "France"))
    pages = OnePage()
    async with maker() as db:
        for _ in range(len(directory.DEFAULTS)):
            await directory.refresh_due(db, pages, llm, NOW)
        assert await directory.refresh_due(db, pages, llm, NOW + timedelta(days=8)) == 0
        assert await directory.refresh_due(db, pages, llm, NOW + timedelta(days=15)) == 2


class CountingLlm:
    """Counts the pages a model was asked to read."""

    def __init__(self, inner):
        self.inner, self.reads = inner, 0

    async def generate_json(self, **kw):
        self.reads += 1
        return await self.inner.generate_json(**kw)

    def __getattr__(self, name):
        return getattr(self.inner, name)


async def test_an_unchanged_directory_page_is_not_sent_to_the_model_again(maker):
    llm = CountingLlm(listing(("Acme", "https://acme.io", "France")))
    pages = OnePage("Directory of startups listed here. " * 5)
    url = "https://dir.example/startups"
    async with maker() as db:
        first = await directory.ingest(db, pages, llm, "Dir", url, NOW)
        assert first["added"] == 1 and llm.reads == 1
        again = await directory.ingest(db, pages, llm, "Dir", url, NOW + timedelta(days=15))
        assert llm.reads == 1  # the page said the same: no model call, nothing to add
        assert again["added"] == 0 and again["unchanged"] == 1 and again["problem"] is None
        pages.text = "Directory of startups listed here. " * 5 + "A new batch joined."
        await directory.ingest(db, pages, llm, "Dir", url, NOW + timedelta(days=30))
        assert llm.reads == 2  # the page changed, so it is read again


async def test_spacing_alone_does_not_make_a_page_look_changed(maker):
    llm = CountingLlm(listing(("Acme", "https://acme.io", "France")))
    pages = OnePage("Directory   of startups\n listed here. " * 5)
    async with maker() as db:
        await directory.ingest(db, pages, llm, "Dir", "https://dir.example/", NOW)
        pages.text = "Directory of startups listed here. " * 5
        pages.text = " ".join(pages.text.split())
        await directory.ingest(db, pages, llm, "Dir", "https://dir.example/", NOW)
    assert llm.reads == 1


def test_any_address_allows_other_domains_and_personal_mail_but_not_the_rest():
    ok = policy.may_write_to
    assert ok("us", "ade@gmail.com", "acme.io")  # by default: refused
    assert ok("us", "ade@other.com", "acme.io")
    assert ok("us", "ade@gmail.com", "acme.io", any_address=True) is None
    assert ok("us", "ade@other.com", "acme.io", any_address=True) is None
    assert ok("us", "noreply@acme.io", "acme.io", any_address=True)  # still never
    assert ok("us", "privacy@gmail.com", "acme.io", any_address=True)
    assert ok("us", "not-an-address", "acme.io", any_address=True)
    assert ok("ksa", "jobs@acme.io", "acme.io", any_address=True)  # still no writing to the Gulf


async def test_notes_skipped_for_a_personal_or_other_domain_address_come_back(maker):
    from app.models import HuntSettings, HuntTarget, User

    [sid] = await seed(maker, 1)
    async with maker() as db:
        u = User(email="hunter2@example.com")
        db.add(u)
        await db.flush()
        db.add(HuntSettings(user_id=u.id, enabled=True, regions=["us"], roles=["PM"]))
        contact = (await db.execute(select(StartupContact))).scalars().first()
        rows = []
        for why in (
            "A personal mailbox, not a company address.",
            "The address is not on the startup's own domain.",
            "This address asked not to be written to.",
        ):
            t = HuntTarget(
                user_id=u.id, startup_id=sid, contact_id=contact.id, step=len(rows) + 1,
                fit=50, subject="s", body="b", status="skipped", reason=why, created_at=NOW,
            )  # fmt: skip
            db.add(t)
            rows.append(t)
        await db.commit()
        assert await engine.reopen_skipped(db, u.id) == 2
        for t in rows:
            await db.refresh(t)
    assert [t.status for t in rows] == ["drafted", "drafted", "skipped"]  # an opt-out stays skipped


async def test_reopen_everything_skipped_keeps_replies_and_opt_outs_closed(maker):
    from app.models import HuntSettings, HuntTarget, User

    [sid] = await seed(maker, 1)
    async with maker() as db:
        u = User(email="hunter3@example.com")
        db.add(u)
        await db.flush()
        db.add(HuntSettings(user_id=u.id, enabled=True, regions=["us"], roles=["PM"]))
        contact = (await db.execute(select(StartupContact))).scalars().first()
        rows = []
        for why in (
            "You chose not to send it.",
            "Outside the regions you chose.",
            "They already replied.",
            "This address asked not to be written to.",
        ):
            t = HuntTarget(
                user_id=u.id, startup_id=sid, contact_id=contact.id, step=len(rows) + 1,
                fit=50, subject="s", body="b", status="skipped", reason=why, created_at=NOW,
            )  # fmt: skip
            db.add(t)
            rows.append(t)
        await db.commit()
        assert await engine.reopen_skipped(db, u.id, everything=True) == 2
        for t in rows:
            await db.refresh(t)
    assert [t.status for t in rows] == ["drafted", "drafted", "skipped", "skipped"]


async def test_ignore_fit_writes_to_startups_below_the_reach_floor(ada, maker, mailbox):
    uid = await setup(ada, maker, mailbox, roles=("Marine Biologist",), reach="best")
    await seed(maker, 2)
    async with maker() as db:
        assert await engine.plan(db, uid, NOW) == 0  # no fit: left alone by default
        assert await engine.plan(db, uid, NOW, ignore_fit=True) == 2


async def test_the_back_office_exports_every_startup_and_address_as_a_csv(boss, maker, ada):
    import csv as csvlib
    import io

    await _with_roles(maker)
    r = await boss.get("/api/admin/startups/export.csv")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    rows = list(csvlib.DictReader(io.StringIO(r.text)))
    assert len(rows) == 4  # Lumen has one address, the other three have none
    lumen = next(x for x in rows if x["startup"] == "Lumen")
    assert lumen["email"] == "jobs@lumen.io" and lumen["contact_kind"] == "role"
    assert next(x for x in rows if x["startup"] == "Fresh")["email"] == ""
    assert (await ada.get("/api/admin/startups/export.csv")).status_code in (401, 403)
