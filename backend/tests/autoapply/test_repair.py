"""A failed application is not simply skipped: the reason is read, and when something can be done
about it, it goes back in the queue once with that fix. It never loops, and something that may have
reached the employer is never repeated."""

from datetime import timedelta

from app.autoapply import repair
from tests.autoapply.conftest import apps, job, start


def test_each_reason_has_its_fix_and_final_ones_have_none():
    assert "choices" in repair.plan("'Gender' has no choice matching your answer.")
    assert "answered" in repair.plan("The form still needs 'Portfolio', which cannot be filled.")
    assert "another way" in repair.plan("'Phone' could not be filled in.")
    assert "longer" in repair.plan("The form did not move on to its next step.")
    assert "Apply" in repair.plan("No application form was found on that page.")
    assert repair.plan("This job is no longer open.") is None
    assert repair.plan("The employer's site flagged the submission as automated.") is None
    assert repair.plan("") is None


async def states(c):
    return sorted(a["status"] for a in await apps(c))


async def test_a_failure_is_fixed_and_tried_once_more_then_reported(
    ada, discovery_source, form, tick, clock
):
    discovery_source.postings = [job(1)]
    await start(ada, daily_application_cap=5)
    form.mode = "fail"  # "The form refused the application."
    await tick()
    assert await states(ada) == ["queued"]  # not failed: it will be tried again after its fix
    run = (await ada.get("/api/autoapply/run")).json()
    assert any(
        e["kind"] == "application_retrying" and "Trying again" in e["data"]["reason"]
        for e in run["events"]
    )
    await tick()
    assert form.calls == 1  # not before its time
    clock.now += timedelta(minutes=11)
    await tick()
    assert form.calls == 2
    assert await states(ada) == ["failed"]  # the same failure again: reported, never a loop


async def test_after_the_fix_it_goes_through(ada, discovery_source, form, tick, clock):
    discovery_source.postings = [job(1)]
    await start(ada)
    form.mode = "fail"
    await tick()
    form.mode = "ok"
    clock.now += timedelta(minutes=11)
    await tick()
    assert await states(ada) == ["submitted"]
