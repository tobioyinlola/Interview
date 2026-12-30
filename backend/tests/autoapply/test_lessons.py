"""Learning from failures: the way that works comes first, a cause is tried again when the form
filler has changed, and a try that goes through frees the others."""

from datetime import timedelta

import pytest
from sqlalchemy import select

from app.autoapply import formbook, lessons
from app.autoapply.lessons import cause_of
from app.autoapply.ways import Count, Ways
from app.models import Application, FormLesson, FormTemplate, SubmissionAttempt
from tests.autoapply.conftest import apps, job, start


def test_the_same_trouble_is_one_cause_whatever_the_question():
    a = cause_of("'Location' could not be filled in.")
    assert a == cause_of("'Current location' could not be filled in.")
    assert a != cause_of("'Do you need sponsorship?' could not be filled in.")
    assert cause_of("The form did not accept it: Enter a valid phone") == cause_of(
        "The form did not accept it: Something else"
    )


def test_the_way_that_works_comes_first():
    fresh = Ways()
    assert fresh.order("combo") == ["mouse", "keys", "script"]
    w = Ways({"combo": {"mouse": Count(50, 3, 3), "keys": Count(4, 0, 0)}})
    assert w.order("combo") == ["keys", "script", "mouse"]  # it failed three times running
    assert w.order("group")[0] == "mouse"  # another kind of box
    w.note("combo", "mouse", True)
    assert w.order("combo")[-1] == "script"


async def test_ways_are_kept_for_the_next_application(maker, clock):
    url = "https://jobs.ashbyhq.com/acme/1"
    for _ in range(3):
        w = Ways()
        w.note("group", "mouse", False)
        w.note("group", "keys", True)
        await lessons.keep_ways(maker, url, w, clock.now)
    async with maker() as db:
        known = await lessons.ways_for(db, url)
        assert known.known["group"]["mouse"] == Count(0, 3, 3)
        assert known.order("group")[0] == "keys"
        assert (await lessons.ways_for(db, "https://jobs.lever.co/a/1")).known == {}


@pytest.fixture(autouse=True)
def one_form_for_all(monkeypatch):
    """The test site has one form: here it is not stopped after a few refusals."""
    monkeypatch.setattr(formbook, "SUSPENDED_AFTER", 99)


async def fail_all(ada, discovery_source, form, tick, clock, n):
    discovery_source.postings = [
        job(i, company=f"Company {i}", title=f"Product Manager {i}") for i in range(1, n + 1)
    ]
    await start(ada, daily_application_cap=20)
    form.mode = "fail"
    for _ in range(6):
        await tick()
        clock.now += timedelta(minutes=11)
    assert {a["status"] for a in await apps(ada)} == {"failed"}


async def left(ada):
    out = [a["status"] for a in await apps(ada)]
    return out.count("failed"), out.count("submitted")


async def test_a_fix_is_tried_on_a_few_and_then_frees_the_rest(
    ada, discovery_source, form, tick, clock, maker, monkeypatch
):
    await fail_all(ada, discovery_source, form, tick, clock, 5)
    async with maker() as db:
        lesson = (await db.execute(select(FormLesson))).scalar_one()
        assert (lesson.times, lesson.tries) == (5, 0) and lessons.state_of(lesson) == "waiting"
        db.add(FormTemplate(system="x", host="h", signature="s", status="suspended"))
        await db.commit()
    assert (await lessons.improve(maker, clock.now))["tested"] == 0  # nothing has changed yet
    monkeypatch.setattr(lessons, "engine", lambda: "newer")
    got = await lessons.improve(maker, clock.now)
    assert got["tested"] == lessons.TESTS and got["forms"] == 1
    form.mode = "ok"
    await tick()
    assert await left(ada) == (3, 2)
    assert (await lessons.improve(maker, clock.now))["freed"] == 3
    await tick()
    assert await left(ada) == (0, 5)
    async with maker() as db:
        lesson = (await db.execute(select(FormLesson))).scalar_one()
        assert lessons.state_of(lesson) == "solved" and lesson.released == 3


async def test_a_try_that_fails_leaves_the_others_alone_and_waits_longer(
    ada, discovery_source, form, tick, clock, maker, monkeypatch
):
    await fail_all(ada, discovery_source, form, tick, clock, 4)
    monkeypatch.setattr(lessons, "engine", lambda: "newer")
    await lessons.improve(maker, clock.now)
    for _ in range(3):
        await tick()
        clock.now += timedelta(minutes=11)
    assert await left(ada) == (4, 0)
    calls = form.calls
    assert (await lessons.improve(maker, clock.now))["tested"] == 0
    async with maker() as db:
        lesson = (await db.execute(select(FormLesson))).scalar_one()
        assert lesson.try_at - clock.now > timedelta(hours=20)
    for _ in range(30):  # it never goes on for ever
        clock.now += timedelta(days=2) if clock.now.day < 14 else timedelta(minutes=11)
        await lessons.improve(maker, clock.now)
        await tick()
    assert form.calls - calls <= 4 * lessons.CHANCES * 2


async def test_what_may_have_arrived_is_never_tried_again(
    ada, discovery_source, form, tick, clock, maker, monkeypatch
):
    await fail_all(ada, discovery_source, form, tick, clock, 1)
    async with maker() as db:
        app = (await db.execute(select(Application))).scalar_one()
        app.match = {k: v for k, v in app.match.items() if k != "lesson"}  # from before lessons
        last = (
            (
                await db.execute(
                    select(SubmissionAttempt).order_by(SubmissionAttempt.claimed_at.desc())
                )
            )
            .scalars()
            .first()
        )
        last.state = "ambiguous"
        await db.commit()
    monkeypatch.setattr(lessons, "engine", lambda: "newer")
    got = await lessons.improve(maker, clock.now)
    assert (got["filed"], got["tested"], got["freed"]) == (0, 0, 0)


async def test_old_failures_are_filed_and_tried(ada, discovery_source, form, tick, clock, maker):
    await fail_all(ada, discovery_source, form, tick, clock, 1)
    async with maker() as db:
        app = (await db.execute(select(Application))).scalar_one()
        app.match = {k: v for k, v in app.match.items() if k != "lesson"}
        await db.delete((await db.execute(select(FormLesson))).scalar_one())
        await db.commit()
    got = await lessons.improve(maker, clock.now)
    assert (got["filed"], got["tested"]) == (1, 1)  # an earlier version met it


@pytest.fixture
async def boss(new_client, staff_sign_in, settings):
    settings.admin_emails = "boss@example.com"
    async with new_client() as c:
        await staff_sign_in(c, "boss@example.com")
        yield c


async def test_staff_see_what_was_learned(ada, boss, discovery_source, form, tick, clock, maker):
    await fail_all(ada, discovery_source, form, tick, clock, 2)
    assert (await ada.get("/api/admin/autoapply/lessons")).status_code in (401, 403)
    out = (await boss.get("/api/admin/autoapply/lessons")).json()
    assert out["failed_week"] == 2 and out["lessons"][0]["times"] == 2
