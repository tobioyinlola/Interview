"""What waits for the person: a human check only they can pass, or a question only they can answer.
The app's notices read `checks`; one email a day at most sums it all up (`remind`)."""

import logging
import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.autoapply import codes, gaps
from app.autoapply.outbox import NEEDS_DESKTOP
from app.models import Application, ApplicationEvent, Campaign, Event, JobPosting
from app.services.email_templates import Waiting
from app.services.notify import Notifier

log = logging.getLogger("app.autoapply.waiting")

RECENT = timedelta(days=3)  # an application handed to them stops asking for attention after this
SETTLE = timedelta(minutes=15)  # then it is worth an email: they may be right here
EVERY = timedelta(hours=24)
BATCH = 200
REMINDED = "autoapply.reminded"
# the lines in an application's history that say it began to wait for the person
BEGAN = ("waiting_for_desktop", "handed_over", "needs_input", gaps.WAITING)


def _check(now: datetime) -> Any:
    """Prepared, and stopped only by something a person has to do on the employer's page."""
    turn = Application.match["your_turn"].as_string()
    return or_(
        and_(Application.status == "queued", NEEDS_DESKTOP == "true"),
        and_(Application.status == "apply_yourself", turn >= (now - RECENT).isoformat()),
    )


async def checks(
    db: AsyncSession, user_id: uuid.UUID, now: datetime, limit: int = 5
) -> list[tuple[Application, JobPosting]]:
    """The applications that need the person for a moment, the best first."""
    rows = await db.execute(
        select(Application, JobPosting)
        .join(JobPosting, JobPosting.id == Application.posting_id)
        .where(Application.user_id == user_id, _check(now))
        .order_by(Application.score.desc(), Application.created_at)
        .limit(limit)
    )
    return [(a, p) for a, p in rows.all()]


async def quick(
    db: AsyncSession, user_id: uuid.UUID, now: datetime, limit: int = 50
) -> list[tuple[Application, JobPosting]]:
    """What a person can finish at a screen now (outbox.quick, outbox.by_hand), while the job is
    still open."""
    rows = await db.execute(
        select(Application, JobPosting)
        .join(JobPosting, JobPosting.id == Application.posting_id)
        .where(
            Application.user_id == user_id,
            or_(
                and_(Application.status == "queued", NEEDS_DESKTOP == "true"),
                and_(
                    Application.status == "apply_yourself",
                    or_(
                        Application.match["check"].as_string() == "true",
                        Application.match["refused"].as_string() == "true",
                    ),
                ),
                and_(
                    Application.status == "needs_input",
                    Application.needs_input[0]["kind"].as_string() == codes.ASKED,
                ),
            ),
            or_(JobPosting.expires_at.is_(None), JobPosting.expires_at > now),
        )
        .order_by(Application.score.desc(), Application.created_at)
        .limit(limit)
    )
    return [(a, p) for a, p in rows.all()]


async def _to_tell(db: AsyncSession, now: datetime) -> list[uuid.UUID]:
    """People with a running search and something that began to wait since they were last told,
    who have not been written to in the last day."""
    told = (
        select(func.max(Event.created_at))
        .where(Event.user_id == Application.user_id, Event.kind == REMINDED)
        .correlate(Application)
        .scalar_subquery()
    )
    began = exists().where(
        ApplicationEvent.application_id == Application.id,
        ApplicationEvent.kind.in_(BEGAN),
        ApplicationEvent.created_at <= now - SETTLE,
        ApplicationEvent.created_at >= now - RECENT,
        or_(told.is_(None), ApplicationEvent.created_at > told),
    )
    rows = await db.execute(
        select(Application.user_id)
        .join(Campaign, Campaign.user_id == Application.user_id)
        .where(
            Campaign.status == "active",
            or_(Application.status.in_(("needs_input", gaps.WAITING)), _check(now)),
            began,
            or_(told.is_(None), told <= now - EVERY),
        )
        .distinct()
        .limit(BATCH)
    )
    return list(rows.scalars())


async def _what(db: AsyncSession, user_id: uuid.UUID, now: datetime) -> Waiting:
    """What to say, and the application to open when there is just the one."""
    asked = await gaps.listing(db, user_id, now, gaps.AT_ONCE)
    ready = [a.id for a, _ in await checks(db, user_id, now, limit=BATCH)]
    rows = await db.execute(
        select(Application.id, Application.needs_input)
        .join(JobPosting, JobPosting.id == Application.posting_id)
        .where(
            Application.user_id == user_id,
            Application.status == "needs_input",
            or_(JobPosting.expires_at.is_(None), JobPosting.expires_at > now),
        )
        .limit(BATCH)
    )
    # the ones the shared questions do not cover: something about that one job
    own = [i for i, needs in rows.all() if not gaps.answerable(needs or [])]
    each = ready + own
    return Waiting(
        questions=len(asked["questions"]),
        jobs=int(asked["waiting"]),
        checks=len(ready),
        decisions=len(own),
        one=str(each[0]) if len(each) == 1 else None,
    )


async def tell_of_codes(
    maker: async_sessionmaker[AsyncSession], notifier: Notifier, now: datetime, user_id: uuid.UUID
) -> int:
    """An employer emailed a code: say so at once, about that one job, and only once."""
    async with maker() as db:
        rows = (
            await db.execute(
                select(Application, JobPosting)
                .join(JobPosting, JobPosting.id == Application.posting_id)
                .where(Application.user_id == user_id, Application.status == "needs_input")
                .with_for_update(of=Application, skip_locked=True)
            )
        ).all()
        tell = [(a, p) for a, p in rows if codes.waits(a) and not (a.match or {}).get("code_told")]
        for a, _ in tell:  # noted first: never twice
            a.match = {**(a.match or {}), "code_told": now.isoformat()}
        found = [(str(a.id), p.title, p.company) for a, p in tell]
        await db.commit()
    return sum([await notifier.code_needed(user_id, *one) for one in found])


async def remind(maker: async_sessionmaker[AsyncSession], notifier: Notifier, now: datetime) -> int:
    """One email to each person with something new waiting, at most once a day. It is noted before
    it is sent, so a mail server in trouble can never turn it into many."""
    async with maker() as db:
        people = await _to_tell(db, now)
    sent = 0
    for uid in people:
        async with maker() as db:
            what = await _what(db, uid, now)
            if not what:
                continue  # answered in the meantime
            db.add(Event(kind=REMINDED, user_id=uid, created_at=now, data={}))
            await db.commit()
        sent += await notifier.needs_you(uid, what)
    return sent
