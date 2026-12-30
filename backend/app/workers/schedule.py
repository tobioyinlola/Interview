"""The scheduler inside the unified worker. Recurring jobs live in bg_schedules with the time each
next falls due, so a restart neither skips nor repeats one. A due row is locked (SKIP LOCKED) while
it fires, so with several workers only one fires it. Firing only adds tasks to the queue; with a
key per person, a person whose previous pass is still waiting is not queued twice."""

import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import Select, func, or_, select, true, union
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.autoapply.scheduler import in_shard
from app.models import (
    Application,
    BgSchedule,
    BgTask,
    Campaign,
    HuntSettings,
    MailboxConnection,
    Outreach,
)
from app.services import marketing_mail
from app.workers import queue, registry
from app.workers.context import WorkerContext


def schedules(ctx: WorkerContext) -> dict[str, int]:
    s = ctx.settings
    tick = max(15, s.autoapply_tick_seconds or 60)
    out = {"maintenance": 3600, "marketing.tags": 900, "marketing.emails": 60}
    if s.autoapply_enabled:
        out["autoapply"] = tick
        out["autoapply.waiting"] = 900
        out["autoapply.improve"] = 1800  # try again what was learned from (autoapply/lessons.py)
        if s.autoapply_readahead and getattr(ctx.form, "real", False):
            out["autoapply.forms"] = 60
        if s.plans_enabled:
            out["billing"] = 300
    if s.startup_outreach_enabled:
        out["hunt"] = tick
    if s.autoapply_enabled and s.autoapply_discovery_mode == "central":
        out["discovery"] = 300  # boards that are due
        out["discovery.registry"] = 3600  # new boards from the settings and startups
    return out


async def due(ctx: WorkerContext, now: datetime) -> list[str]:
    """Take the schedules that are due (and move their next time on), in one short transaction."""
    wanted = schedules(ctx)
    async with ctx.maker() as db:
        for name, every in wanted.items():
            await db.execute(
                insert(BgSchedule)
                .values(name=name, every_seconds=every, next_run_at=now)
                .on_conflict_do_update(index_elements=["name"], set_={"every_seconds": every})
            )
        rows = (
            (
                await db.execute(
                    select(BgSchedule)
                    .where(BgSchedule.name.in_(wanted), BgSchedule.next_run_at <= now)
                    .with_for_update(skip_locked=True)
                )
            )
            .scalars()
            .all()
        )
        for r in rows:
            r.last_run_at = now
            r.next_run_at = now + timedelta(seconds=r.every_seconds)
        names = [r.name for r in rows]
        await db.commit()
    return names


async def next_due_in(ctx: WorkerContext, now: datetime) -> float:
    """Seconds until the next schedule falls due, so an idle worker sleeps instead of polling."""
    async with ctx.maker() as db:
        nxt = (await db.execute(select(func.min(BgSchedule.next_run_at)))).scalar_one()
    return max(1.0, min(60.0, (nxt - now).total_seconds())) if nxt else 5.0


def _new(ctx: WorkerContext, kind: str, *, key: str, user: uuid.UUID | None = None,
         resource: str | None = None) -> queue.NewTask:  # fmt: skip
    spec = registry.spec(kind)
    assert spec is not None, kind
    prio = registry.priorities(ctx.settings.worker_priorities).get(kind, spec.priority)
    return queue.NewTask(
        kind=kind,
        priority=prio,
        resource=resource or spec.resource,
        user_id=user,
        key=key,
        max_attempts=spec.max_attempts,
        timeout_seconds=spec.timeout_seconds,
    )


async def send_now(db: AsyncSession, settings: Any, user_id: uuid.UUID, now: datetime) -> None:
    """A send pass for someone waiting at their screen, without the wait for the next round. The
    same key as the round's own, so never two at once. The caller commits."""
    import app.workers.handlers.autoapply  # noqa: F401 - it registers the task

    spec = registry.spec("autoapply.send")
    assert spec is not None
    browser = settings.autoapply_form_adapter == "browser"
    await queue.enqueue(
        db,
        queue.NewTask(
            kind="autoapply.send",
            priority=queue.CRITICAL,
            resource="browser" if browser else "email",
            user_id=user_id,
            key=f"aa.send:{user_id}",
            max_attempts=spec.max_attempts,
            timeout_seconds=spec.timeout_seconds,
        ),
        now,
    )


async def _rested(
    db: AsyncSession, people: Select[Any], kind: str, since: datetime, limit: int
) -> list[uuid.UUID]:
    """The people in `people` whose last `kind` task finished before `since` (or never ran), the
    longest-waiting first, at most `limit`: everyone gets a turn, nobody more often than needed."""
    who = people.subquery()
    uid = list(who.c)[0]
    # one look-up per person in (kind, user_id, finished_at), so it does not slow down as the
    # history of finished tasks grows
    last = (
        select(BgTask.finished_at)
        .where(BgTask.kind == kind, BgTask.user_id == uid, BgTask.finished_at.is_not(None))
        .order_by(BgTask.finished_at.desc())
        .limit(1)
        .lateral()
    )
    rows = await db.execute(
        select(uid)
        .outerjoin(last, true())
        .where(or_(last.c.finished_at.is_(None), last.c.finished_at <= since))
        .order_by(last.c.finished_at.asc().nulls_first())
        .limit(max(1, limit))
    )
    return list(rows.scalars().all())


async def _due_senders(db: AsyncSession, now: datetime, limit: int) -> list[uuid.UUID]:
    """People with an active search and something due to go: an application ready to send, or a
    note to a hiring manager waiting."""
    active = select(Campaign.user_id).where(Campaign.status == "active")
    apps = (
        select(Application.user_id)
        .where(
            Application.status == "queued",
            or_(Application.not_before.is_(None), Application.not_before <= now),
            Application.user_id.in_(active),
        )
        .distinct()
    )
    notes = (
        select(Outreach.user_id)
        .where(Outreach.status == "queued", Outreach.user_id.in_(active))
        .distinct()
    )
    rows = await db.execute(union(apps, notes).limit(max(1, limit)))
    return list(rows.scalars().all())


async def _add(db: AsyncSession, task: queue.NewTask, now: datetime) -> int:
    return 1 if await queue.enqueue(db, task, now) else 0


async def fire(ctx: WorkerContext, name: str, now: datetime) -> int:
    """Queue what a schedule stands for. Returns how many tasks were added."""
    s = ctx.settings
    added = 0
    async with ctx.maker() as db:
        if name == "maintenance":
            added += await _add(db, _new(ctx, "maintenance.housekeeping", key="maintenance"), now)
        elif name == "billing":
            added += await _add(db, _new(ctx, "billing.wallets", key="billing.wallets"), now)
        elif name == "autoapply.waiting":
            added += await _add(db, _new(ctx, "autoapply.remind", key="autoapply.remind"), now)
        elif name == "autoapply.improve":
            added += await _add(db, _new(ctx, "autoapply.improve", key="autoapply.improve"), now)
        elif name == "marketing.tags":
            added += await _add(db, _new(ctx, "marketing.tags", key="marketing.tags"), now)
        elif name == "marketing.emails":
            if await marketing_mail.waiting(db, now):
                added += await _add(db, _new(ctx, "marketing.emails", key="marketing.emails"), now)
        elif name == "autoapply":
            for kind in ("autoapply.campaigns", "autoapply.reconcile", "autoapply.observe"):
                added += await _add(db, _new(ctx, kind, key=kind), now)
            # a job search for each person at most every so often, the longest-waiting first
            searchers = await _rested(
                db,
                select(Campaign.user_id).where(Campaign.status == "active"),
                "autoapply.prepare",
                now - timedelta(minutes=s.autoapply_prepare_minutes),
                s.worker_fanout_per_tick,
            )
            # a send pass only for people with something due to go
            senders = await _due_senders(db, now, s.worker_fanout_per_tick)
            send_on = "browser" if getattr(ctx.form, "name", "") == "browser" else "email"
            batch = [
                _new(ctx, "autoapply.prepare", key=f"aa.prepare:{uid}", user=uid)
                for uid in searchers
                if in_shard(uid, now, s.autoapply_shards)
            ] + [
                _new(ctx, "autoapply.send", key=f"aa.send:{uid}", user=uid, resource=send_on)
                for uid in senders
                if in_shard(uid, now, s.autoapply_shards)
            ]
            added += await queue.enqueue_many(db, batch, now)
            last = MailboxConnection.last_synced_at
            readers = (
                (
                    await db.execute(
                        select(MailboxConnection.user_id)
                        .where(
                            MailboxConnection.status == "connected",
                            or_(
                                last.is_(None),
                                last <= now - timedelta(minutes=s.mailbox_sync_minutes),
                            ),
                        )
                        .order_by(last.asc().nulls_first())
                        .limit(s.mailbox_sync_batch)
                    )
                )
                .scalars()
                .all()
            )
            added += await queue.enqueue_many(
                db, [_new(ctx, "mailbox.sync", key=f"mail:{uid}", user=uid) for uid in readers], now
            )
        elif name == "autoapply.forms":
            for kind in ("autoapply.forms", "autoapply.pages"):
                added += await _add(db, _new(ctx, kind, key=kind), now)
        elif name == "discovery.registry":
            added += await _add(db, _new(ctx, "discovery.registry", key="discovery.registry"), now)
        elif name == "discovery":
            from app.autoapply import registry as boards

            for sid in await boards.due(db, now):
                task = _new(ctx, "discovery.sync_source", key=f"src:{sid}")
                task.payload = {"source": str(sid)}
                added += await _add(db, task, now)
        elif name == "hunt":
            kinds = ["hunt.reconcile"]
            if s.startup_research_enabled:
                kinds += ["hunt.directories", "hunt.research"]
            for kind in kinds:
                added += await _add(db, _new(ctx, kind, key=kind), now)
            users = await _rested(
                db,
                select(HuntSettings.user_id).where(HuntSettings.enabled.is_(True)),
                "hunt.user_pass",
                now - timedelta(minutes=s.hunt_pass_minutes),
                s.worker_fanout_per_tick,
            )
            added += await queue.enqueue_many(
                db,
                [
                    _new(ctx, "hunt.user_pass", key=f"hunt:{uid}", user=uid)
                    for uid in users
                    if in_shard(uid, now, s.autoapply_shards)
                ],
                now,
            )
        await db.commit()
    return added
