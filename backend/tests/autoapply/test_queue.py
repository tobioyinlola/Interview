"""The queue: what goes first, how many wait, what is kept back once the day is used up, and how the
person hears that something needs them."""

from datetime import timedelta

import pytest
from sqlalchemy import update

from app.autoapply import pipeline, waiting
from app.models import Application, ApplicationEvent, JobPosting, User, Wallet
from app.services.notify import Notifier

from .conftest import FIXTURE_HOST, apps, job, start

API = "/api/autoapply"


@pytest.fixture(autouse=True)
def plans_on(settings, monkeypatch):
    settings.plans_enabled, settings.free_application_days = True, 0
    settings.free_daily_applications = 1
    monkeypatch.setattr(pipeline, "fit_settings", lambda: settings)


def many(n: int, **last):
    """n jobs at different companies; the last one takes the given changes."""
    return [
        job(
            i,
            company=f"Co{i}",
            description=f"Lead product {i}. Write to jobs@co{i}.com or see https://co{i}.com/apply",
            **(last if i == n else {}),
        )
        for i in range(1, n + 1)
    ]


async def dash(c):
    return (await c.get(f"{API}/dashboard")).json()


async def pick_all(c):
    for a in await apps(c, "available"):
        r = await c.post(f"{API}/applications/{a['id']}/choose", json={"choice": "apply"})
        assert r.json()["in_queue"] is True


async def test_a_swipe_joins_the_queue_and_the_numbers_follow(ada, discovery_source, tick):
    discovery_source.postings = many(3)
    await start(ada, pick_first=True)
    await tick()
    d = await dash(ada)
    assert (d["queue"], d["to_choose"], d["used_up"]) == (0, 3, None)
    assert len(await apps(ada, "available")) == 3 and await apps(ada, "queue") == []
    await pick_all(ada)
    d = await dash(ada)
    assert (d["queue"], d["to_choose"]) == (3, 0)
    assert len(await apps(ada, "queue")) == 3 and await apps(ada, "available") == []
    await tick()
    d = await dash(ada)
    assert (d["queue"], d["used_up"]) == (2, "tomorrow")


async def test_the_one_about_to_close_goes_first(ada, discovery_source, tick, clock):
    discovery_source.postings = many(5, expires_at=clock.now + timedelta(days=3))
    await start(ada)
    await tick()
    (first,) = await apps(ada, "submitted")
    await tick()  # room for one more: not the best match, the one about to close
    clock.now += timedelta(days=1)
    await tick()
    (second,) = [a for a in await apps(ada, "submitted") if a["id"] != first["id"]]
    assert "Co5" in (first["posting"]["company"], second["posting"]["company"])


async def test_one_that_closes_tomorrow_is_prepared_even_with_no_room(
    ada, discovery_source, tick, maker, clock, settings
):
    settings.free_daily_applications = 0
    discovery_source.postings = many(4)
    await start(ada)
    await tick()
    settings.free_daily_applications = 1
    settings.autoapply_prepare_ahead = 1
    await tick()  # one is prepared and sent, the next is prepared when there is room
    left = await apps(ada, "eligible")
    assert left
    async with maker() as db:
        await db.execute(
            update(JobPosting)
            .where(JobPosting.company == left[-1]["posting"]["company"])
            .values(expires_at=clock.now + timedelta(days=1))
        )
        await db.commit()
        c = await pipeline_context(db, ada, clock, settings)
        c.prepare_room, c.daily = 0, 1
        assert await pipeline.prepare_waiting(db, c) == 1
        c.prepare_room = 0
        assert await pipeline.prepare_waiting(db, c) == 0  # a day's worth at most


async def pipeline_context(db, ada, clock, settings):
    import uuid

    from app.adapters.fakes import FakeLlmProvider
    from app.autoapply import campaign as camp
    from app.autoapply.fixtures import FixtureForm

    uid = uuid.UUID((await ada.get("/api/me")).json()["id"])
    return await pipeline.load_context(
        db, uid, await camp.current(db, uid), await camp.get_profile(db, uid),
        llm=FakeLlmProvider(), form=FixtureForm(), now=clock.now,
    )  # fmt: skip


async def test_the_way_to_the_employer_is_kept_back_until_tomorrow_or_credits(
    ada, discovery_source, tick, maker, clock
):
    discovery_source.postings = many(3)
    await start(ada)
    before = await apps(ada)
    assert not before or all(a["locked"] is None for a in before)
    await tick()
    (sent,) = await apps(ada, "submitted")
    assert sent["locked"] is None and FIXTURE_HOST in sent["posting"]["application_url"]
    rest = await apps(ada, "queue")
    assert len(rest) == 2
    for a in rest:
        assert a["locked"] == "tomorrow" and a["posting"]["application_url"] is None
        full = (await ada.get(f"{API}/applications/{a['id']}")).text
        for way in (FIXTURE_HOST, "co2.com", "co3.com", "jobs@"):
            assert way not in full
        assert "Lead product" in full

    async with maker() as db:  # credits open it at once
        uid = (await db.execute(User.__table__.select())).first().id
        db.add(Wallet(user_id=uid, credits=5, reminded=0, updated_at=clock.now))
        await db.commit()
    assert all(a["posting"]["application_url"] for a in await apps(ada, "queue"))
    async with maker() as db:
        await db.execute(update(Wallet).values(credits=0))
        await db.commit()
    assert all(a["locked"] for a in await apps(ada, "queue"))
    clock.now += timedelta(days=1)  # and so does the next day
    assert all(a["posting"]["application_url"] for a in await apps(ada, "queue"))


class Mail:
    def __init__(self):
        self.sent = []

    async def send(self, message):
        self.sent.append(message)


async def test_a_waiting_question_is_emailed_with_a_way_straight_to_it(
    ada, discovery_source, tick, maker, settings, clock
):
    discovery_source.postings = many(2)
    await start(ada)
    await tick()
    ask = {"kind": "answer", "field": "q1", "question": "Do you own a drone?", "options": []}
    async with maker() as db:
        await db.execute(
            update(Application)
            .where(Application.status != "submitted")
            .values(status="needs_answer", needs_input=[ask])
        )
        db.add(
            ApplicationEvent(
                application_id=(
                    await db.execute(
                        Application.__table__.select().where(Application.status == "needs_answer")
                    )
                ).first().id,
                kind="needs_answer", detail={}, created_at=clock.now,
            )
        )  # fmt: skip
        await db.commit()
    mail = Mail()
    told = Notifier(maker, settings, mail)
    assert await waiting.remind(maker, told, clock.now + timedelta(minutes=5)) == 0
    assert await waiting.remind(maker, told, clock.now + timedelta(minutes=20)) == 1
    (m,) = mail.sent
    assert m.subject == "Answer 1 question, unlock 1 job"
    assert f"{settings.web_origin.rstrip('/')}/questions" in m.text
    assert await waiting.remind(maker, told, clock.now + timedelta(hours=2)) == 0


async def test_one_human_check_opens_that_very_application(
    ada, discovery_source, tick, form, maker, settings, clock
):
    discovery_source.postings = many(1)
    await start(ada)
    form.mode = "captcha"
    await tick()
    (a,) = (await dash(ada))["checks"]
    assert a["in_queue"] is False
    async with maker() as db:
        await db.execute(update(ApplicationEvent).values(created_at=clock.now))
        await db.commit()
    mail = Mail()
    told = Notifier(maker, settings, mail)
    assert await waiting.remind(maker, told, clock.now + timedelta(minutes=20)) == 1
    assert f"/auto-apply/applications/{a['id']}" in mail.sent[0].text
