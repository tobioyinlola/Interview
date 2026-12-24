"""How the scheduler and the queue behave with a very large number of people.

Fills a SCRATCH database (its name must contain "scale") with people, active campaigns, a waiting
queue and a history of finished tasks, then times the real scheduler and queue functions under the
database's own statement timeout.

  DATABASE_URL=postgresql+asyncpg://.../scale python scripts/bench_scale.py --people 100000
"""

import argparse
import asyncio
import time
from collections.abc import Awaitable, Callable
from datetime import timedelta
from typing import Any

from sqlalchemy import select, text

from app.autoapply.clock import utcnow
from app.config import get_settings
from app.db import get_sessionmaker
from app.models import Campaign
from app.workers import queue, schedule

FILL = (
    "truncate users cascade",
    "truncate bg_tasks",
    "set local session_replication_role = replica",
    """insert into users (id, email, created_at, referral_code)
       select gen_random_uuid(), 'p'||g||'@scale.test', now(), 's'||g
       from generate_series(1, :people) g""",
    """insert into aa_campaigns (id, user_id, profile_id, timezone, activated_at, ends_at, status,
         daily_application_cap, daily_outreach_cap, channels, policy_version, "authorization")
       select gen_random_uuid(), id, gen_random_uuid(), 'UTC', now(), now() + interval '30 days',
         'active', 10, 3, '{}', 'x', '{}' from users""",
    """insert into bg_tasks (id, kind, priority, status, resource, user_id, idempotency_key,
         payload, run_at, attempts, max_attempts, timeout_seconds, created_at, finished_at,
         run_seconds)
       select gen_random_uuid(), 'autoapply.prepare', 50, 'done', 'http', id, null, '{}', t, 1, 3,
         60, t, t, 1
       from users, generate_series(1, :history) h,
         lateral (select now() - interval '40 minutes' - h * interval '4 hours') x(t)""",
    """insert into bg_tasks (id, kind, priority, status, resource, user_id, idempotency_key,
         payload, run_at, attempts, max_attempts, timeout_seconds, created_at)
       select gen_random_uuid(), 'bench.waiting', 50, 'queued', 'http', id, 'w:'||id, '{}', now(),
         0, 3, 60, now() from users limit :waiting""",
)


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--people", type=int, default=100_000)
    ap.add_argument("--history", type=int, default=30, help="finished tasks per person")
    ap.add_argument("--waiting", type=int, default=50_000)
    ap.add_argument("--keep", action="store_true", help="use what the last run filled in")
    a = ap.parse_args()
    s = get_settings()
    if "scale" not in s.database_url.rsplit("/", 1)[-1]:
        raise SystemExit("Refusing: the database name must contain 'scale'.")
    maker = get_sessionmaker()
    if not a.keep:
        async with maker() as db:
            await db.execute(text("set statement_timeout = 0"))
            for stmt in FILL:
                await db.execute(text(stmt), vars(a) if ":" in stmt else {})
            await db.commit()
        async with maker() as db:
            await db.execute(text("set statement_timeout = 0"))
            await db.execute(text("analyze"))
            await db.commit()
    now = utcnow()

    async def timed(what: str, work: Callable[[], Awaitable[Any]], times: int = 1) -> None:
        t = time.perf_counter()
        try:
            out: Any = None
            for _ in range(times):
                out = await work()
            took = f"{(time.perf_counter() - t) * 1000 / times:8.1f} ms"
        except Exception as e:  # noqa: BLE001 - a query that is cut off is the finding
            out, took = str(e).splitlines()[0][:90], "  FAILED"
        size = f"{len(out)} rows" if isinstance(out, list) else out
        print(f"{what:<34} {took}  {size}")

    async def searchers() -> Any:
        people = select(Campaign.user_id).where(Campaign.status == "active")
        async with maker() as db:
            since = now - timedelta(minutes=s.autoapply_prepare_minutes)
            return await schedule._rested(
                db, people, "autoapply.prepare", since, s.worker_fanout_per_tick
            )

    async def senders() -> Any:
        async with maker() as db:
            return await schedule._due_senders(db, now, s.worker_fanout_per_tick)

    async def claim() -> Any:
        return await queue.claim(
            maker, worker="bench", now=utcnow(), limit=1, resources=("http", "email", "db"),
            lease=timedelta(seconds=90), aging_seconds=s.worker_aging_seconds,
        )  # fmt: skip

    async def purge() -> Any:
        async with maker() as db:
            n = await queue.purge_finished(db, now + timedelta(days=4))
            await db.commit()
            return n

    async def stats() -> Any:
        async with maker() as db:
            return len(await queue.stats(db, now))

    await timed("who is due a job search", searchers)
    await timed("who has something to send", senders)
    await timed("claim one task", claim, 20)
    await timed("back office queue numbers", stats)
    await timed("clear old history", purge)


if __name__ == "__main__":
    asyncio.run(main())
