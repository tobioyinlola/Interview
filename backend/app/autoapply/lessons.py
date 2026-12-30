"""Learning from failures: nobody has to notice a problem for the next application to go better.

Three things happen by themselves:

1. **The way that works comes first.** Each application counts which way of pressing a kind of box
   worked on that hiring system (`ways.py`). The next one starts with the best.
2. **Every failure has a cause, and a cause is tried again.** What stopped an application is filed
   under its hiring system and its cause (the same message about another job is the same cause).
   When the form filler itself has changed since, or after a growing pause, one or two of the
   stopped applications go out again as a test.
3. **A test that goes through frees the rest.** Every application that stopped for that cause goes
   back in the queue. A test that fails costs nothing else: the others stay where they are.

Only applications that certainly never reached the employer come here, each at most twice, only
while the job is open and the person's search is running, and within their daily limit like any
other. An unclear outcome is never repeated. A cause that keeps failing its tests is shown to staff
as needing a look: this can choose, wait and try again, but it cannot write new code."""

import hashlib
import logging
import re
import uuid
from datetime import datetime, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Any

from sqlalchemy import func, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.autoapply import ats, repair
from app.autoapply.meaning import Question, understand
from app.autoapply.ways import Count, Ways
from app.models import (
    Application,
    Campaign,
    FormLesson,
    FormTemplate,
    FormWay,
    JobPosting,
    SubmissionAttempt,
)

log = logging.getLogger("app.autoapply.lessons")

CHANCES = 2  # how often one application may be tried again because of what was learned
TESTS = 2  # applications sent out as the test of one cause
MOST_TESTS = 4  # rounds of tests before a cause is left to staff
PAUSE = timedelta(hours=12)  # before the first test of an unchanged form filler; doubles each time
RECENT = timedelta(days=45)  # how far back a stopped application is still worth sending
AT_ONCE = 100  # applications freed in one go
OFTEN = 200  # above this the counts are halved, so that a page that changed is noticed soon

# What decides how a form is read and filled in. Any change to it is a new version by itself.
ENGINE_FILES = (
    "browserform.py", "formfill.py", "ways.py", "choose.py", "planner.py", "meaning.py",
    "answers.py", "judge.py", "judge_words.json", "scan_form.js", "choices.js", "verify_form.js",
    "validate_form.js", "settle_form.js", "submit_button.js", "next_button.js", "banner.js",
    "page_state.js", "countries.json",
)  # fmt: skip


@lru_cache(maxsize=1)
def engine() -> str:
    """The version of the form filler that is running: a checksum of what it is made of."""
    digest = hashlib.sha256()
    for name in ENGINE_FILES:
        digest.update(Path(__file__).with_name(name).read_bytes())
    return digest.hexdigest()[:12]


QUOTED = re.compile(r"'([^']{1,1000})'(?=\s|[.,:;]|$)")


def cause_of(message: str) -> str:
    """One value for the same trouble on any form: the message without the question's own words,
    and what kind of question it was."""
    asked = QUOTED.search(message)
    plain = QUOTED.sub("*", message)
    if ": " in plain:  # what the page said comes after it, in the page's words
        plain = plain.split(": ", 1)[0]
    plain = re.sub(r"\d+", "#", " ".join(plain.split())).strip(" .").lower()[:110]
    if not asked:
        return plain
    topic = understand(Question(asked[1])).topic or "own question"
    return f"{plain} [{topic}]"[:160]


# ------------------------------------------------------------------------------ the best way


async def ways_for(db: AsyncSession, url: str) -> Ways:
    """What has worked on this hiring system so far."""
    system = ats.detect(url).key[:20]
    known: dict[str, dict[str, Count]] = {}
    for r in (await db.execute(select(FormWay).where(FormWay.system == system))).scalars():
        known.setdefault(r.control, {})[r.way] = Count(r.worked, r.failed, r.in_a_row)
    return Ways(known)


async def keep_ways(
    maker: async_sessionmaker[AsyncSession], url: str, ways: Ways, now: datetime
) -> None:
    """Add what one application saw. Never decides how it ended."""
    if not ways.seen:
        return
    system = ats.detect(url).key[:20]
    try:
        async with maker() as db:
            for (control, way), seen in sorted(ways.seen.items()):
                worked, failed = sum(seen), len(seen) - sum(seen)
                last = next((i for i, ok in enumerate(reversed(seen)) if ok), None)
                row = pg_insert(FormWay).values(
                    system=system,
                    control=control[:20],
                    way=way,
                    worked=worked,
                    failed=failed,
                    in_a_row=len(seen) if last is None else last,
                    updated_at=now,
                )
                await db.execute(
                    row.on_conflict_do_update(
                        index_elements=["system", "control", "way"],
                        set_={
                            "worked": FormWay.worked + worked,
                            "failed": FormWay.failed + failed,
                            "in_a_row": FormWay.in_a_row + failed if last is None else last,
                            "updated_at": now,
                        },
                    )
                )
            await db.execute(
                update(FormWay)
                .where(FormWay.system == system, FormWay.worked + FormWay.failed > OFTEN)
                .values(worked=FormWay.worked / 2, failed=FormWay.failed / 2)
            )
            await db.commit()
    except Exception:  # noqa: BLE001
        log.exception("ways not kept")


# --------------------------------------------------------------------------------- the causes


async def _lesson(db: AsyncSession, system: str, message: str, now: datetime) -> FormLesson:
    cause = cause_of(message)
    await db.execute(
        pg_insert(FormLesson)
        .values(
            id=uuid.uuid4(),
            system=system,
            cause=cause,
            sample=message[:300],
            times=0,
            engine=engine(),
            first_at=now,
            last_at=now,
            try_at=now + PAUSE,
        )
        .on_conflict_do_nothing(constraint="uq_aa_form_lessons_cause")
    )
    return (
        await db.execute(
            select(FormLesson)
            .where(FormLesson.system == system, FormLesson.cause == cause)
            .with_for_update()
        )
    ).scalar_one()


async def failed(
    db: AsyncSession, app: Application, url: str | None, message: str, now: datetime
) -> None:
    """An application stopped before anything reached the employer: file why. The caller commits."""
    if not message or repair.FINAL.search(message):
        return  # the job closed, a file is too large: nothing to learn
    row = await _lesson(db, ats.detect(url or "").key[:20], message, now)
    row.times, row.last_at, row.sample = row.times + 1, now, message[:300]
    if row.solved_at is not None:  # it is back
        row.solved_at, row.tries = None, 0
        row.engine, row.try_at = engine(), now + PAUSE
    app.match = {**(app.match or {}), "lesson": str(row.id)}


async def worked(db: AsyncSession, app: Application, now: datetime) -> None:
    """The employer has it. If it had been stopped by a cause, that cause is behind us. The caller
    commits."""
    stopped = (app.match or {}).get("lesson")
    if not stopped:
        return
    row = await db.get(FormLesson, uuid.UUID(str(stopped)), with_for_update=True)
    if row is not None and row.solved_at is None:
        row.solved_at = now
        log.info("lesson learned", extra={"fields": {"system": row.system, "cause": row.cause}})


# ---------------------------------------------------------------------------- trying them again


def _stopped(now: datetime) -> list[Any]:
    """Applications that failed on a form, never reached the employer, and can still go."""
    return [
        Application.status == "failed",
        Application.channel == "form",
        Application.updated_at > now - RECENT,
        or_(JobPosting.expires_at.is_(None), JobPosting.expires_at > now),
        func.coalesce(Application.match["chances"].as_integer(), 0) < CHANCES,
        Application.user_id.in_(select(Campaign.user_id).where(Campaign.status == "active")),
    ]


async def _again(db: AsyncSession, app: Application, reason: str) -> None:
    from app.autoapply import pipeline

    before = app.match or {}
    app.match = {
        **{k: v for k, v in before.items() if k != "repair_tried"},
        "chances": int(before.get("chances") or 0) + 1,
    }
    app.status, app.not_before, app.skip_reason = "queued", None, None
    await pipeline.log(db, app, "repair", reason=reason, fix="tried again after a fix")


async def _file_old(db: AsyncSession, now: datetime) -> int:
    """Failures from before their cause was kept are filed too."""
    rows = (
        await db.execute(
            select(Application, JobPosting.application_url)
            .join(JobPosting, JobPosting.id == Application.posting_id)
            .where(*_stopped(now), Application.match["lesson"].as_string().is_(None))
            .with_for_update(of=Application, skip_locked=True)
            .limit(AT_ONCE)
        )
    ).all()
    n = 0
    for app, url in rows:
        last = (
            await db.execute(
                select(SubmissionAttempt)
                .where(SubmissionAttempt.application_id == app.id)
                .order_by(SubmissionAttempt.claimed_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        # certain that nothing arrived: it failed, and was not left unclear
        if last is None or last.state != "failed" or not last.failure_message:
            app.match = {**(app.match or {}), "lesson": "", "chances": CHANCES}
            continue
        when = app.updated_at
        await failed(db, app, url, last.failure_message, last.finished_at or now)
        if app.match.get("lesson"):
            row = await db.get(FormLesson, uuid.UUID(app.match["lesson"]))
            assert row is not None
            row.engine = ""  # an earlier version met it: this one may do better
            n += 1
        else:
            app.match = {**(app.match or {}), "lesson": "", "chances": CHANCES}
        app.updated_at = when
    return n


async def improve(maker: async_sessionmaker[AsyncSession], now: datetime) -> dict[str, int]:
    """One round: file what was not filed, free what is solved, test what may be. Each step is its
    own short transaction."""
    stats = {"filed": 0, "freed": 0, "tested": 0, "forms": 0}
    async with maker() as db:
        stats["filed"] = await _file_old(db, now)
        await db.commit()
    async with maker() as db:
        # a changed form filler meets every open cause afresh
        changed = (
            (
                await db.execute(
                    select(FormLesson)
                    .where(FormLesson.engine != engine(), FormLesson.solved_at.is_(None))
                    .with_for_update(skip_locked=True)
                )
            )
            .scalars()
            .all()
        )
        for row in changed:
            row.engine, row.tries, row.try_at = engine(), 0, now
        if changed:  # and so do the forms it had been stopped from using (never one staff stopped)
            for form in (
                await db.execute(
                    select(FormTemplate)
                    .where(FormTemplate.status == "suspended", FormTemplate.off.is_(False))
                    .with_for_update(skip_locked=True)
                )
            ).scalars():
                form.status, form.held_at = "trial", None
                form.refused_in_a_row = 3  # two more, and it is stopped again
                stats["forms"] += 1
        await db.commit()
    async with maker() as db:
        freeing = select(FormLesson).where(FormLesson.solved_at.is_not(None))
        for row in (await db.execute(freeing)).scalars().all():
            n = await _send_again(
                db, row, AT_ONCE, now, "We fixed what stopped this one, so it goes out again."
            )
            row.released += n
            stats["freed"] += n
        await db.commit()
    async with maker() as db:
        due = (
            select(FormLesson)
            .where(
                FormLesson.solved_at.is_(None),
                FormLesson.try_at <= now,
                FormLesson.tries < MOST_TESTS,
            )
            .with_for_update(skip_locked=True)
        )
        for row in (await db.execute(due)).scalars().all():
            n = await _send_again(
                db, row, TESTS, now, "We changed how this form is filled in and are trying it."
            )
            if n:
                row.tries += 1
                row.try_at = now + PAUSE * 2**row.tries
                stats["tested"] += n
        await db.commit()
    return stats


async def _send_again(
    db: AsyncSession, row: FormLesson, most: int, now: datetime, reason: str
) -> int:
    rows = (
        (
            await db.execute(
                select(Application)
                .join(JobPosting, JobPosting.id == Application.posting_id)
                .where(*_stopped(now), Application.match["lesson"].as_string() == str(row.id))
                .order_by(Application.score.desc(), Application.created_at)
                .with_for_update(of=Application, skip_locked=True)
                .limit(most)
            )
        )
        .scalars()
        .all()
    )
    for app in rows:
        await _again(db, app, reason)
    return len(rows)


def state_of(row: FormLesson) -> str:
    """solved | testing | waiting | look (its tests keep failing: a person should look)."""
    if row.solved_at is not None:
        return "solved"
    if row.tries >= MOST_TESTS or (row.tries >= 2 and row.times >= 5):
        return "look"
    return "testing" if row.tries else "waiting"
