"""What asking a model to answer forms may cost in a day, and what happens when it is spent."""

import json
from datetime import timedelta

from sqlalchemy import select, update

from app.autoapply import answers
from app.models import Usage, User
from app.repositories import UsageRepo
from tests.autoapply.conftest import apps, job, start, user_id


def asks(n: int, label: str, *, required: bool = True):
    q = {"field": f"q{n}", "label": label, "required": required, "type": "text"}
    return job(n, questions=[q])


async def spent(maker) -> int:
    async with maker() as db:
        return sum((await db.execute(select(Usage.answer_calls))).scalars())


async def test_the_limit_is_exact_and_shared_by_everybody(ada, maker):
    uid = await user_id(maker)
    async with maker() as db:
        other = User(email="bola@example.com")
        db.add(other)
        await db.commit()
        mine, theirs = UsageRepo(db, uid), UsageRepo(db, other.id)
        assert [await mine.consume_answer_call(2, 0) for _ in range(3)] == [True, True, False]
        assert [await theirs.consume_answer_call(2, 3) for _ in range(2)] == [True, False]
        assert await mine.consume_answer_call(0, 0)  # 0: no limit


async def test_a_job_that_needs_a_new_answer_waits_and_the_others_still_go(
    ada, maker, settings, discovery_source, form, tick, clock, cv_llm, monkeypatch
):
    await start(ada, daily_application_cap=3)
    today = []

    async def allow() -> bool:
        today.append(1)
        return len(today) > 1  # the first time there is nothing left

    monkeypatch.setattr(answers, "allowance", lambda *a, **k: allow)
    discovery_source.postings = [asks(1, "What is your favourite payments product?"), job(2)]
    await tick()
    assert form.calls == 1  # one went, and the other waits: it is not given up
    assert sorted(a["status"] for a in await apps(ada)) == ["eligible", "submitted"]
    n = len(today)
    clock.now += timedelta(hours=1)
    await tick()
    assert len(today) == n  # and it is not asked again until the count starts over
    cv_llm.json_reply = json.dumps(
        {
            "answers": [
                {
                    "field": "q1",
                    "value": "Mobile transfers",
                    "confident": True,
                    "based_on": "Acme",  # it has to name what in the CV or the job it rests on
                }
            ]
        }
    )
    clock.now += timedelta(days=1)
    await tick()
    await tick()
    assert form.calls == 2


async def test_a_person_gets_so_many_for_each_application_a_day(ada, maker, settings, clock):
    await start(ada, daily_application_cap=3)
    uid = await user_id(maker)
    settings.autoapply_ai_answers_per_application = 2
    settings.plans_enabled = False
    allow = answers.allowance(maker, uid, clock.now, settings)
    assert [await allow() for _ in range(7)] == [True] * 6 + [False]
    async with maker() as db:
        await db.execute(update(Usage).values(answer_calls=0))
        await db.commit()
    settings.autoapply_ai_answers_daily_total = 1
    assert [await allow() for _ in range(2)] == [True, False]
    assert await spent(maker) == 1


def test_a_long_history_does_not_make_the_request_longer():
    saved = {f"qa_{i}": {"value": "x"} for i in range(500)} | {"city": {"value": "Lagos"}}
    assert answers._on_file_for_prompt(saved) == {"city": "Lagos"}
