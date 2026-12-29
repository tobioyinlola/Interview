"""Handing an application to the person, and getting it back: a human check waits at their computer
without holding up the others, a question from the live form is asked once and not in a loop, and
nothing that may have arrived is ever sent again."""

from datetime import timedelta

import pytest
from sqlalchemy import select, update

from app.autoapply import outbox
from app.autoapply.adapters import AdapterError
from app.models import Application, SubmissionAttempt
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
    code, ada, discovery_source, tick, form, monkeypatch, maker
):
    async def submit(*a, **k):
        raise AdapterError(code, "The form asks for a human check (CAPTCHA) before it sends.")

    monkeypatch.setattr(form, "submit", submit)
    discovery_source.postings = [job(1)]
    await start(ada)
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


async def test_a_question_from_the_live_form_is_not_asked_over_and_over(
    ada, discovery_source, tick, form, monkeypatch, maker, clock
):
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
    (a,) = await apps(ada, "needs_input")
    assert a["needs_input"][0]["question"] == "Why us, in your words?"
    # an answer the form does not take is asked for again, not sent again and again
    path = f"{API}/applications/{a['id']}/answer"
    assert (await ada.post(path, json={"field": "why_us", "value": "No"})).status_code == 200
    for _ in range(3):
        clock.now += timedelta(minutes=31)
        await tick()
    assert len(given) == 2 and len(await apps(ada, "needs_input")) == 1
    await ada.post(path, json={"field": "why_us", "value": "I use it daily"})
    clock.now += timedelta(minutes=31)
    await tick()
    assert len(given) == 3 and len(await apps(ada, "submitted")) == 1
