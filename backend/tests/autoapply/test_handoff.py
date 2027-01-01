"""Handing an application to the person, and getting it back: a human check waits at their computer
without holding up the others, a question from the live form is asked once and not in a loop, and
nothing that may have arrived is ever sent again."""

from datetime import timedelta

import pytest
from sqlalchemy import select, update

from app.adapters.fakes import FakeLlmProvider
from app.autoapply import campaign, outbox, pipeline, waiting
from app.autoapply.adapters import AdapterError
from app.autoapply.fixtures import FixtureForm
from app.models import Application, ApplicationEvent, Campaign, SubmissionAttempt
from app.services.notify import Notifier
from tests.autoapply.conftest import apps, job, run, start, user_id
from tests.autoapply.test_run import API, DESK, claim, live_forms, register, set_settings, view

__all__ = ["live_forms"]
YES = {"text": "Thank you for applying", "form": False}


def seen(after=None, requests=(), **before):
    form = {"url": "https://x.example/apply", "text": "", "form": True}
    return {
        "before": {**form, **before},
        "after": {**form, **(after or {})},
        "requests": None if requests is None else list(requests),
    }


def post(status):
    return {"method": "POST", "url": "https://x.example/api", "status": status, "kind": "fetch"}


async def pressed(ada, discovery_source):
    """An application whose desktop has been given the go-ahead to press."""
    discovery_source.postings = [job(1)]
    await start(ada)
    await register(ada)
    await run(ada)
    j = await claim(ada)
    aid = j["attempt_id"]
    r = await ada.post(f"{API}/desktop/attempts/{aid}/dispatch", json={"executor_id": DESK})
    assert r.json()["ok"], r.text
    return aid


async def ended(ada, aid, **body):
    return await ada.post(
        f"{API}/desktop/attempts/{aid}/result", json={"executor_id": DESK, **body}
    )


# ------------------------------------------------------------------ the server judges it again

SAID = "Email is invalid"
CASES = {
    "an older app cannot be sure": ({"status": "failed", "message": "It said no"}, "ambiguous"),
    "an older app that never pressed": (
        {"status": "failed", "message": "The form's submit button could not be pressed."},
        "failed",
    ),
    "never pressed": ({"status": "failed", "message": "x", "pressed": False}, "failed"),
    "a certain refusal": (
        {
            "status": "failed",
            "pressed": False,
            "message": f"The form did not accept it: {SAID}",
            "seen": seen({"errors": [SAID]}, [post(422)]),
        },
        "failed",
    ),
    "a refusal the page does not bear out": (
        {
            "status": "failed",
            "pressed": False,
            "message": "The form did not accept it",
            "seen": seen({"errors": [SAID]}, [post(200)]),
        },
        "ambiguous",
    ),
    "a question asked after the press": (
        {
            "status": "needs_input",
            "pressed": True,
            "need": [{"kind": "answer", "field": "x", "question": "X?"}],
            "seen": seen(None, [post(200)]),
        },
        "ambiguous",
    ),
    "skipped after the press": ({"status": "interrupted", "pressed": True}, "ambiguous"),
    "a check nobody passed, nothing sent": (
        {
            "status": "handed_over",
            "away": True,
            "pressed": False,
            "seen": seen({"challenge": True}),
        },
        "cancelled",
    ),
    "a check nobody passed, but something went": (
        {
            "status": "handed_over",
            "away": True,
            "pressed": True,
            "seen": seen({"challenge": True}, [post(200)]),
        },
        "ambiguous",
    ),
    "a yes": (
        {"status": "confirmed", "pressed": True, "seen": seen(YES, [post(200)])},
        "confirmed",
    ),
    "a yes that was there before": (
        {"status": "confirmed", "pressed": True, "seen": seen(YES, None, text=YES["text"])},
        "ambiguous",
    ),
}


@pytest.mark.parametrize("name", CASES)
async def test_what_the_desktop_says_is_judged_again(name, ada, discovery_source, live_forms):
    body, want = CASES[name]
    aid = await pressed(ada, discovery_source)
    r = await ended(ada, aid, **body)
    assert r.json() == {"state": want}
    if want == "ambiguous":
        assert len(await apps(ada, "confirmation_pending")) == 1
        assert await claim(ada) is None  # and it is never handed out again


async def test_a_confirmation_that_comes_late_is_still_taken(
    ada, discovery_source, live_forms, maker, outbox_adapters, clock
):
    aid = await pressed(ada, discovery_source)
    # the person took their time over the check, and the server had stopped waiting
    await outbox.reconcile(maker, outbox_adapters, clock.now + timedelta(hours=1))
    assert len(await apps(ada, "confirmation_pending")) == 1
    no = await ended(ada, aid, status="confirmed", pressed=True, seen=seen(None, None))
    assert no.status_code == 409  # nothing new in that
    r = await ended(ada, aid, status="confirmed", pressed=True, seen=seen(YES, [post(200)]))
    assert r.json() == {"state": "confirmed"}
    (a,) = await apps(ada, "submitted")
    assert a["needs_input"] == []
    again = await ended(ada, aid, status="confirmed", pressed=True, seen=seen(YES, [post(200)]))
    assert again.status_code == 409


# ------------------------------------------------------------------------- waiting in the queue


async def mark(maker, **match):
    async with maker() as db:
        await db.execute(
            update(Application)
            .where(Application.status == "queued")
            .values(match=Application.match.op("||")(match))
        )
        await db.commit()


async def test_many_waiting_for_the_computer_do_not_hold_up_the_rest(
    ada, discovery_source, maker, outbox_adapters, clock, form
):
    discovery_source.postings = [job(n, company=f"Firm {n}") for n in range(1, 14)]
    await start(ada, daily_application_cap=30)
    await run(ada)
    waiting = await apps(ada, "queued")
    assert len(waiting) == 13
    last = waiting[-1]["id"]
    async with maker() as db:
        for a in (await db.execute(select(Application))).scalars():
            if str(a.id) == last:
                a.score = -1.0  # behind all the others
            else:
                a.match = {
                    **a.match,
                    "needs_desktop": True,
                    "needs_desktop_at": clock.now.isoformat(),
                }
        await db.commit()
    uid = await user_id(maker)
    got = await outbox.claim_next(maker, uid, outbox_adapters, clock.now)
    assert got is not None and str(got.application_id) == last


async def test_the_ones_waiting_for_the_computer_do_not_keep_others_from_being_prepared(
    ada, discovery_source, maker, clock
):
    """Two days' worth is prepared ahead; ones that cannot go from here take none of that room."""
    discovery_source.postings = [job(n, company=f"Firm {n}") for n in range(1, 11)]
    await start(ada, daily_application_cap=2)
    await run(ada)
    assert (len(await apps(ada, "queued")), len(await apps(ada, "eligible"))) == (4, 6)
    await mark(maker, needs_desktop=True, needs_desktop_at=clock.now.isoformat())
    parked = {a["id"] for a in await apps(ada, "queued")}
    async with maker() as db:
        camp = (await db.execute(select(Campaign))).scalar_one()
        prof = await campaign.get_profile(db, camp.user_id)
        ctx = await pipeline.load_context(
            db, camp.user_id, camp, prof, llm=FakeLlmProvider(), form=FixtureForm(), now=clock.now
        )
        assert ctx.prepare_room == 4
        assert await pipeline.prepare_waiting(db, ctx) == 4
    now_queued = {a["id"] for a in await apps(ada, "queued")}
    assert parked < now_queued and len(now_queued) == 8


async def test_a_long_wait_ends_with_the_person_even_when_others_are_in_front(
    ada, discovery_source, maker, outbox_adapters, clock
):
    discovery_source.postings = [job(1)]
    await start(ada)
    await run(ada)
    old = (clock.now - timedelta(hours=25)).isoformat()
    await mark(maker, needs_desktop=True, needs_desktop_at=old)
    assert await outbox.claim_next(maker, await user_id(maker), outbox_adapters, clock.now) is None
    assert len(await apps(ada, "apply_yourself")) == 1


async def test_a_check_nobody_passed_waits_at_the_computer_and_keeps_its_first_time(
    ada, discovery_source, live_forms, maker, clock
):
    aid = await pressed(ada, discovery_source)
    first = (clock.now - timedelta(hours=3)).isoformat()
    async with maker() as db:
        a = (await db.execute(select(Application))).scalar_one()
        a.match = {**a.match, "needs_desktop": True, "needs_desktop_at": first}
        await db.commit()
    await ended(
        ada, aid, status="handed_over", away=True, pressed=False, seen=seen({"challenge": True})
    )
    assert await claim(ada) is None  # not again straight away
    clock.now += timedelta(minutes=31)
    await register(ada)
    async with maker() as db:
        a = (await db.execute(select(Application))).scalar_one()
        assert a.status == "queued" and a.match["needs_desktop_at"] == first
        assert a.package["cv"]  # everything prepared stays with it
    assert (await claim(ada)) is not None


@pytest.mark.parametrize("code", ["human_check", "rejected"])
async def test_a_check_met_on_the_press_goes_to_the_persons_computer(
    code, ada, discovery_source, tick, form, monkeypatch, maker, clock
):
    async def submit(*a, **k):
        raise AdapterError(code, "The form asks for a human check (CAPTCHA) before it sends.")

    monkeypatch.setattr(form, "submit", submit)
    discovery_source.postings = [job(1)]
    await start(ada)
    await register(ada)  # they use the desktop app, and it is closed now
    clock.now += timedelta(hours=1)
    await tick()
    (a,) = await apps(ada, "queued")
    async with maker() as db:
        row = (await db.execute(select(Application))).scalar_one()
        assert row.match["needs_desktop"] is True
    assert "computer" in (await view(ada))["waiting"]
    # someone who only uses our servers has no computer to send it to: it is theirs to finish
    await set_settings(ada, execution_mode="cloud")
    await tick()
    assert [x["id"] for x in await apps(ada, "apply_yourself")] == [a["id"]]
    # and it can still be finished on a computer, when they say so
    (mine,) = await apps(ada, "apply_yourself")
    assert mine["can_finish_there"] is True
    r = await ada.post(f"{API}/applications/{a['id']}/computer")
    assert r.status_code == 200, r.text
    assert (r.json()["status"], r.json()["waits_for_check"]) == ("queued", True)
    assert (await view(ada))["execution_mode"] == "auto"
    assert (await ada.post(f"{API}/applications/{a['id']}/computer")).status_code == 409


async def test_a_site_that_shows_a_check_is_left_alone_for_a_while(maker):
    from datetime import UTC, datetime, timedelta

    from app.autoapply import outbox
    from app.models import SubmissionAttempt

    now = datetime(2026, 12, 30, 12, tzinfo=UTC)
    async with maker() as db:
        u, app = await _one(db, now)

        def met(minutes: int, key: str, **k):
            at = now - timedelta(minutes=minutes)
            row = {"dispatched_at": at, "failure_message": "The form asks for a human check."} | k
            db.add(SubmissionAttempt(user_id=u, application_id=app, channel="form", state="cancelled",
                                     idempotency_key=key, local_day=now.date(), claimed_at=at,
                                     finished_at=at, host="jobs.ashbyhq.com", **row))  # fmt: skip

        met(5, "a", dispatched_at=None)  # a check on the page itself says nothing about our pace
        met(5, "b", executor="desktop")
        await db.flush()
        assert not await outbox._site_resting(db, "jobs.ashbyhq.com", now)
        met(8, "c")
        await db.flush()
        assert await outbox._site_resting(db, "jobs.ashbyhq.com", now)
        assert not await outbox._site_resting(db, "jobs.lever.co", now)
        assert not await outbox._site_resting(db, "jobs.ashbyhq.com", now + timedelta(minutes=3))
        met(9, "d")  # twice in an hour: twice as long
        await db.flush()
        assert await outbox._site_resting(db, "jobs.ashbyhq.com", now + timedelta(minutes=3))
        await db.rollback()


async def test_a_site_that_only_shows_checks_is_shut_until_one_is_taken(maker):
    from datetime import UTC, datetime

    now = datetime(2026, 12, 30, 12, tzinfo=UTC)
    async with maker() as db:
        u, app = await _one(db, now)

        def met(hours: float, state="cancelled", said="The form asks for a human check."):
            at = now - timedelta(hours=hours)
            db.add(SubmissionAttempt(user_id=u, application_id=app, channel="form", state=state,
                                     idempotency_key=f"{hours}{state}", local_day=now.date(),
                                     claimed_at=at, dispatched_at=at, finished_at=at,
                                     host="jobs.ashbyhq.com", failure_message=said))  # fmt: skip

        for i in range(outbox.SHUT_AFTER - 1):
            met(20 - i)
        await db.flush()
        assert not await outbox.shut_hosts(db, now)
        met(1)
        await db.flush()
        assert await outbox.shut_hosts(db, now) == {"jobs.ashbyhq.com"}
        assert not await outbox.shut_hosts(db, now + timedelta(hours=6))  # one more is tried
        met(0.5, "confirmed", None)
        await db.flush()
        assert not await outbox.shut_hosts(db, now)  # it was taken: open again
        await db.rollback()


async def test_a_job_on_a_shut_site_goes_to_its_person_and_the_next_one_is_sent(
    ada, discovery_source, maker, outbox_adapters, clock, monkeypatch
):
    discovery_source.postings = [job(1), job(2, company="Beta")]
    await start(ada)
    await run(ada)
    first, second = await apps(ada, "queued")
    async with maker() as db:
        from app.models import JobPosting

        for a, p in (
            await db.execute(
                select(Application, JobPosting).join(
                    JobPosting, JobPosting.id == Application.posting_id
                )
            )
        ).all():
            if str(a.id) == first["id"]:
                a.score, p.application_url = 99.0, "https://jobs.shut.example/1/application"
        await db.commit()

    async def shut(db, now):
        return frozenset({"jobs.shut.example"})

    monkeypatch.setattr(outbox, "shut_hosts", shut)
    monkeypatch.setattr(type(outbox_adapters.form), "real", True, raising=False)
    monkeypatch.setattr(outbox, "dispatch_allowed", lambda *a: True)
    got = await outbox.claim_next(maker, await user_id(maker), outbox_adapters, clock.now)
    assert got is not None and str(got.application_id) == second["id"]
    (theirs,) = await apps(ada, "apply_yourself")
    assert theirs["id"] == first["id"] and theirs["can_finish_there"] is True


async def test_someone_without_the_desktop_app_is_told_of_a_check_at_once(
    ada, discovery_source, tick, form, monkeypatch
):
    async def submit(*a, **k):
        raise AdapterError("human_check", "The form asks for a human check (CAPTCHA).")

    monkeypatch.setattr(form, "submit", submit)
    discovery_source.postings = [job(1)]
    await start(ada)
    await tick()
    assert not await apps(ada, "queued")
    (a,) = await apps(ada, "apply_yourself")
    assert a["can_finish_there"] is True


async def test_an_unclear_one_whose_page_says_no_is_settled_with_its_reason(
    ada, discovery_source, tick, form, monkeypatch, maker, clock
):
    from app.models import AttemptPage

    async def submit(*a, **k):
        raise AdapterError("ambiguous", "The form did not show a confirmation in time.")

    monkeypatch.setattr(form, "submit", submit)
    discovery_source.postings = [job(1)]
    await start(ada)
    await tick()
    async with maker() as db:
        t = (await db.execute(select(SubmissionAttempt))).scalar_one()
        page = (
            await db.execute(select(AttemptPage).where(AttemptPage.attempt_id == t.id))
        ).scalar_one_or_none()
        said = "We couldn't submit your application\nWe limit applications to two per role."
        if page is None:
            db.add(AttemptPage(attempt_id=t.id, text=said))
        else:
            page.text = said
        await db.flush()
        assert await outbox._turned_away(db, clock.now) == 1
        await db.commit()
    (a,) = await apps(ada, "failed")
    async with maker() as db:
        t = (await db.execute(select(SubmissionAttempt))).scalar_one()
        assert t.state == "failed" and "two per role" in t.failure_message
        assert pipeline and outbox.repair.plan(t.failure_message) is None  # never tried again


async def _one(db, now):
    from datetime import timedelta

    from app.models import Campaign, JobPosting, SearchProfile, User

    u = User(email="rest@example.com")
    p = JobPosting(canonical_key="rest", company="Acme", title="PM", source="t")
    db.add_all([u, p])
    await db.flush()
    prof = SearchProfile(user_id=u.id)
    db.add(prof)
    await db.flush()
    camp = Campaign(user_id=u.id, profile_id=prof.id, timezone="UTC", activated_at=now,
                    ends_at=now + timedelta(days=30), daily_application_cap=10,
                    daily_outreach_cap=1, policy_version="t")  # fmt: skip
    db.add(camp)
    await db.flush()
    app = Application(user_id=u.id, posting_id=p.id, campaign_id=camp.id, status="sending",
                      match={}, score=1.0, needs_input=[], answers={}, profile_version=1)  # fmt: skip
    db.add(app)
    await db.flush()
    return u.id, app.id


async def test_a_site_that_wants_no_app_is_left_to_the_person_and_not_tried_again(
    ada, discovery_source, tick, form, monkeypatch, maker
):
    async def submit(*a, **k):
        raise AdapterError("flagged", "The employer's site took this for an automated application.")

    monkeypatch.setattr(form, "submit", submit)
    discovery_source.postings = [job(1)]
    await start(ada)
    await tick()
    await tick()
    assert len(await apps(ada, "apply_yourself")) == 1
    async with maker() as db:
        assert len((await db.execute(select(SubmissionAttempt))).scalars().all()) == 1


# ---------------------------------------------------------------------- questions from the form


@pytest.mark.parametrize("status", ["needs_answer", "needs_input"])
async def test_a_question_from_the_live_form_is_not_asked_over_and_over(
    ada, discovery_source, tick, form, monkeypatch, maker, clock, request, status
):
    if status == "needs_input":  # the older mode, where each job asks for itself
        request.getfixturevalue("manual_mode")
    given: list[dict] = []
    real = form.submit

    async def submit(url, *, values, **k):
        given.append(values)
        if values.get("why_us") != "I use it daily":
            q = {"kind": "answer", "field": "why_us", "question": "Why us, in your words?"}
            raise AdapterError("needs_input", "The form asks something.", need=[q])
        return await real(url, values=values, **k)

    monkeypatch.setattr(form, "submit", submit)
    discovery_source.postings = [job(1)]
    await start(ada)
    await tick()
    for _ in range(4):  # two hours of passes, with nothing answered
        clock.now += timedelta(minutes=31)
        await tick()
    assert len(given) == 1
    (a,) = await apps(ada, status)
    assert a["needs_input"][0]["question"] == "Why us, in your words?"
    # an answer the form does not take is asked for again, not sent again and again
    path = f"{API}/applications/{a['id']}/answer"
    assert (await ada.post(path, json={"field": "why_us", "value": "No"})).status_code == 200
    for _ in range(3):
        clock.now += timedelta(minutes=31)
        await tick()
    assert len(given) == 2 and len(await apps(ada, status)) == 1
    await ada.post(path, json={"field": "why_us", "value": "I use it daily"})
    clock.now += timedelta(minutes=31)
    await tick()
    assert len(given) == 3 and len(await apps(ada, "submitted")) == 1


# -------------------------------------------------------------------------- telling the person


class Mail:
    def __init__(self):
        self.sent = []

    async def send(self, message):
        self.sent.append(message)


async def test_the_person_is_told_at_once_and_can_finish_it_themselves(
    ada, discovery_source, tick, form
):
    discovery_source.postings = [job(1)]
    await start(ada)
    form.mode = "captcha"
    await tick()
    d = (await ada.get(f"{API}/dashboard")).json()
    (a,) = d["checks"]
    assert a["can_finish_there"] is True and a["status"] == "apply_yourself"
    assert (await view(ada))["current"]["stage"] == "Waiting for you"
    r = await ada.post(f"{API}/applications/{a['id']}/applied")
    assert r.json()["status"] == "applied_by_you"
    assert (await ada.get(f"{API}/dashboard")).json()["checks"] == []
    await tick()
    assert form.calls == 0


async def test_one_email_a_day_at_most_and_only_for_something_new(
    ada, discovery_source, tick, form, maker, settings, clock
):
    mail = Mail()
    notifier = Notifier(maker, settings, mail)
    discovery_source.postings = [job(1)]
    await start(ada)
    form.mode = "captcha"
    await tick()

    async def began(when):
        async with maker() as db:
            await db.execute(update(ApplicationEvent).values(created_at=when))
            await db.commit()

    t = clock.now
    await began(t)
    assert await waiting.remind(maker, notifier, t + timedelta(minutes=10)) == 0  # they may be here
    assert await waiting.remind(maker, notifier, t + timedelta(hours=2)) == 1
    (m,) = mail.sent
    assert m.kind == "needs_you" and m.to == "ada@example.com"
    assert "Acme" not in m.subject + m.text
    assert await waiting.remind(maker, notifier, t + timedelta(hours=3)) == 0
    assert await waiting.remind(maker, notifier, t + timedelta(hours=30)) == 0  # nothing new
    await began(t + timedelta(hours=4))
    assert await waiting.remind(maker, notifier, t + timedelta(hours=20)) == 0  # not a day yet
    assert await waiting.remind(maker, notifier, t + timedelta(hours=30)) == 1


async def test_what_is_not_known_to_have_arrived_is_never_counted_as_sent(
    ada, discovery_source, tick, form
):
    discovery_source.postings = [job(1)]
    await start(ada)
    form.mode = "timeout_after"
    await tick()
    assert len(await apps(ada, "confirmation_pending")) == 1
    d = (await ada.get(f"{API}/dashboard")).json()
    assert sum(x["sent"] for x in d["daily"]) == 0
    digest = (await ada.get(f"{API}/digest?hours=8760")).json()
    assert digest["sent"] == 0 and digest["checking"] == 1
    v = await view(ada)
    assert v["counters"]["verified"] == 0 and v["current"]["stage"] == "Checking it arrived"
