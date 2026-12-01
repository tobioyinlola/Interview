"""What the scheduler does for startup outreach on each pass."""

import logging
import uuid
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.adapters.interfaces import LlmProvider
from app.autoapply.adapters import MailboxAdapter
from app.config import Settings
from app.hunt import directory, engine, research
from app.models import HuntSettings, Startup
from app.services.fetcher import Fetcher

log = logging.getLogger("app.hunt")
RESEARCH_PER_PASS = 4


async def read_directories(
    maker: async_sessionmaker[AsyncSession], fetcher: Fetcher, llm: LlmProvider, now: datetime
) -> None:
    """Read the directories that are due, and look for new ones. Each read is model calls, so it
    only happens while somebody has startup outreach switched on."""
    async with maker() as db:
        if not await wanted_regions(db):
            return
        await directory.refresh_due(db, fetcher, llm, now)
        await directory.scout(db, fetcher, llm, now)


async def wanted_regions(db: AsyncSession) -> set[str]:
    """The regions somebody who has startup outreach switched on has chosen to write to. Empty:
    nobody is using it, so nothing needs researching."""
    rows = (
        await db.execute(select(HuntSettings.regions).where(HuntSettings.enabled.is_(True)))
    ).scalars()
    out: set[str] = set()
    for regions in rows:
        out.update(r for r in (regions or []) if isinstance(r, str))
    return out


async def research_pending(
    maker: async_sessionmaker[AsyncSession],
    fetcher: Fetcher,
    llm: LlmProvider,
    now: datetime,
    limit: int = RESEARCH_PER_PASS,
    *,
    only_wanted: bool = False,
    daily_cap: int | None = None,
) -> int:
    """Read the next startups' own sites (a model call each). With `only_wanted`, only for the
    regions somebody is actually writing to, and not at all when nobody is; with `daily_cap`, at
    most that many a day. Without either, every new startup in turn (tests, one-off runs)."""
    done = 0
    async with maker() as db:
        query = select(Startup).where(Startup.status == "new")
        if only_wanted:
            regions = await wanted_regions(db)
            if not regions:
                return 0
            query = query.where(Startup.region.in_(regions))
        if daily_cap is not None:
            today = now.replace(hour=0, minute=0, second=0, microsecond=0)
            spent = (
                await db.execute(
                    select(func.count()).select_from(Startup).where(Startup.researched_at >= today)
                )
            ).scalar_one()
            limit = min(limit, max(0, daily_cap - int(spent)))
            if limit <= 0:
                return 0
        rows = (
            (
                await db.execute(
                    query.order_by((Startup.region == "other"), Startup.created_at).limit(limit)
                )
            )
            .scalars()
            .all()
        )
        for s in rows:
            try:
                await research.research(db, fetcher, llm, s, now)
                done += 1
            except Exception:  # noqa: BLE001 - one site must not stop the rest
                await db.rollback()
                log.exception("research failed", extra={"fields": {"startup": str(s.id)}})
    return done


async def run(
    maker: async_sessionmaker[AsyncSession],
    now: datetime,
    *,
    settings: Settings,
    adapter: MailboxAdapter,
    llm: LlmProvider,
    fetcher: Fetcher | None = None,
) -> dict[str, int]:
    fetcher = fetcher or directory.page_reader()
    try:
        await read_directories(maker, fetcher, llm, now)
    except Exception:  # noqa: BLE001 - a directory being down must not stop the rest
        log.exception("directory refresh failed")
    researched = await research_pending(
        maker, fetcher, llm, now, only_wanted=True, daily_cap=settings.hunt_research_per_day
    )
    await engine.reconcile(maker, adapter, settings, now)
    async with maker() as db:
        users = (
            (await db.execute(select(HuntSettings.user_id).where(HuntSettings.enabled.is_(True))))
            .scalars()
            .all()
        )
    from app.autoapply.scheduler import for_each, in_shard

    mine = [u for u in users if in_shard(u, now, settings.autoapply_shards)]
    sent = 0

    async def one(uid: uuid.UUID) -> None:
        nonlocal sent
        out = await engine.tick_user(maker, uid, adapter, settings, now)
        sent += 1 if out["sent"] == "sent" else 0

    await for_each(
        mine, one, limit=settings.autoapply_concurrency, what="startup outreach pass failed"
    )
    return {"researched": researched, "users": len(mine), "sent": sent}
