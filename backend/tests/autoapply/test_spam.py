"""Outreach stays polite across everyone: an address that heard from someone on the platform
recently, or a startup that had its weekly share, waits its turn. A person's own follow-up is never
held, and one employer site takes only so many applications a minute from the whole platform."""

from datetime import UTC, datetime, timedelta

from app.autoapply import outbox, spam
from app.models import HuntTarget, Outreach, Startup, StartupContact, SubmissionAttempt, User

NOW = datetime(2026, 11, 28, 12, 0, tzinfo=UTC)


async def people(db, n):  # type: ignore[no-untyped-def]
    out = []
    for i in range(n):
        u = User(email=f"p{i}@spam.test")
        db.add(u)
        await db.flush()
        out.append(u.id)
    return out


async def startup(db, domain="acme.io"):  # type: ignore[no-untyped-def]
    s = Startup(
        name="Acme", domain=domain, website=f"https://{domain}", directory="YC",
        directory_url="https://d.test", one_liner="x", region="us", status="researched",
        created_at=NOW,
    )  # fmt: skip
    db.add(s)
    await db.flush()
    c = StartupContact(startup_id=s.id, email=f"Founder@{domain}", name="Grace", title="CEO", kind="person",
                       source_url=f"https://{domain}/team", found_at=NOW)  # fmt: skip
    db.add(c)
    await db.flush()
    return s, c


async def test_an_address_someone_else_just_wrote_to_waits_and_then_goes(maker):
    async with maker() as db:
        a, b = await people(db, 2)
        s, c = await startup(db)
        db.add(HuntTarget(user_id=a, startup_id=s.id, contact_id=c.id, step=1, status="sent",
                          sent_at=NOW - timedelta(days=3)))  # fmt: skip
        await db.flush()
        kw = {"email": "founder@acme.io", "cooldown_days": 14, "startup_id": s.id}
        assert await spam.crowded(db, user_id=b, now=NOW, **kw)
        assert await spam.crowded(db, user_id=a, now=NOW, **kw) is None  # their own
        assert await spam.crowded(db, user_id=b, now=NOW + timedelta(days=12), **kw) is None
        # a follow-up to one's own first note is never held
        assert await spam.crowded(db, user_id=b, now=NOW, first_note=False, **kw) is None
        await db.rollback()


async def test_a_note_to_a_hiring_manager_counts_too(maker):
    from app.models import JobPosting

    async with maker() as db:
        a, b = await people(db, 2)
        p = JobPosting(canonical_key="k", company="Acme", title="PM", source="t")
        db.add(p)
        await db.flush()
        db.add(Outreach(user_id=a, posting_id=p.id, recipient="Recruiter@Acme.io",
                        recipient_source="listing", subject="s", body="b", status="sent",
                        sent_at=NOW - timedelta(days=1)))  # fmt: skip
        await db.flush()
        assert await spam.crowded(
            db, email="recruiter@acme.io", user_id=b, now=NOW, cooldown_days=14
        )
        await db.rollback()


async def test_a_startup_has_a_weekly_share_of_first_notes(maker):
    async with maker() as db:
        users = await people(db, 4)
        s, _ = await startup(db)
        for i, u in enumerate(users[:3]):
            c = StartupContact(startup_id=s.id, email=f"p{i}@acme.io", name="x", title="x", kind="person",
                               source_url="https://acme.io", found_at=NOW)  # fmt: skip
            db.add(c)
            await db.flush()
            db.add(HuntTarget(user_id=u, startup_id=s.id, contact_id=c.id, step=1, status="sent",
                              sent_at=NOW - timedelta(days=1)))  # fmt: skip
        await db.flush()
        why = await spam.crowded(
            db, email="new@acme.io", user_id=users[3], now=NOW, cooldown_days=14,
            startup_id=s.id, startup_weekly_cap=3,
        )  # fmt: skip
        assert why and "this week" in why
        await db.rollback()


async def test_one_site_takes_only_its_share_a_minute(maker):
    from app.models import Application, Campaign, JobPosting, SearchProfile

    async with maker() as db:
        (u,) = await people(db, 1)
        prof = SearchProfile(user_id=u)
        p = JobPosting(canonical_key="gh", company="Acme", title="PM", source="t")
        db.add_all([prof, p])
        await db.flush()
        camp = Campaign(user_id=u, profile_id=prof.id, timezone="UTC", activated_at=NOW,
                        ends_at=NOW + timedelta(days=30), daily_application_cap=10,
                        daily_outreach_cap=1, policy_version="t")  # fmt: skip
        db.add(camp)
        await db.flush()
        app = Application(user_id=u, posting_id=p.id, campaign_id=camp.id, status="sending",
                          match={}, score=1.0, needs_input=[], answers={}, profile_version=1)  # fmt: skip
        db.add(app)
        await db.flush()
        for i in range(3):
            db.add(SubmissionAttempt(user_id=u, application_id=app.id, channel="form",
                                     idempotency_key=f"x{i}", state="dispatched",
                                     local_day=NOW.date(), claimed_at=NOW - timedelta(seconds=20),
                                     host="boards.greenhouse.io"))  # fmt: skip
        await db.flush()
        assert await outbox._site_busy(db, "boards.greenhouse.io", NOW, 3)
        assert not await outbox._site_busy(db, "boards.greenhouse.io", NOW, 4)
        assert not await outbox._site_busy(
            db, "boards.greenhouse.io", NOW + timedelta(seconds=61), 3
        )
        assert not await outbox._site_busy(db, "jobs.lever.co", NOW, 3)
        await db.rollback()
