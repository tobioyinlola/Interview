"""Watching an application as it is filled in, from the website or a phone.

While the candidate has the screen open, the worker keeps one small picture of the employer's page,
theirs alone, replaced every second or two. Nobody watching: no pictures are taken. It is removed
when the application ends, and never kept as a record.

When the page stops at a check only a person can pass, the same picture shows just that check, and
its owner taps on it themselves: each tap is passed on to the page as it is. Nothing here works out
an answer, and without a person the check stays as it is and the application is not sent."""

import uuid
from collections.abc import Awaitable, Callable
from dataclasses import asdict, dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import Application, LiveView

WATCHING = timedelta(seconds=15)  # how long one look counts as still watching
FRESH = timedelta(seconds=25)  # an older picture is not "now"
MAX_BYTES = 400_000
CHECK_FOR = timedelta(minutes=3)  # how long a check waits for its person
MOST_TAPS = 20  # waiting at once


@dataclass(frozen=True)
class Tap:
    """Where the person tapped, as a share of the picture they were looking at."""

    x: float
    y: float
    at: int  # that picture


def stamp(at: datetime) -> int:
    """How a picture is named: milliseconds, just after it was taken."""
    return int(at.timestamp() * 1000) + 1


async def open_check(
    db: AsyncSession, user_id: uuid.UUID, application_id: uuid.UUID
) -> datetime | None:
    """Until when this application's page waits for its person to pass a check, if it does now."""
    return await db.scalar(
        select(LiveView.check_until).where(
            LiveView.user_id == user_id,
            LiveView.application_id == application_id,
            LiveView.check_until > datetime.now(UTC),
        )
    )


async def tap(db: AsyncSession, user_id: uuid.UUID, application_id: uuid.UUID, t: Tap) -> bool:
    """Pass a tap on to the page. False when no check of this application is open."""
    v = await db.get(LiveView, user_id, with_for_update=True)
    open_now = (
        v is not None
        and v.application_id == application_id
        and v.check_until is not None
        and v.check_until > datetime.now(UTC)
    )
    if v is None or not open_now or len(v.taps or []) >= MOST_TAPS:
        await db.rollback()
        return False
    v.taps = [*(v.taps or []), asdict(t)]
    await db.commit()
    return True


async def look(
    db: AsyncSession, user_id: uuid.UUID, after: datetime | None
) -> tuple[bytes, datetime] | None:
    """The latest picture, when there is one newer than `after`. Also says someone is watching."""
    now = datetime.now(UTC)
    until = now + WATCHING
    row = insert(LiveView).values(user_id=user_id, watching_until=until)
    await db.execute(
        row.on_conflict_do_update(index_elements=["user_id"], set_={"watching_until": until})
    )
    await db.commit()
    v = (
        await db.execute(
            select(LiveView.image, LiveView.at).where(
                LiveView.user_id == user_id, LiveView.at > now - FRESH
            )
        )
    ).one_or_none()
    if v is None or not v[0] or v[1] is None or (after is not None and v[1] <= after):
        return None
    return v[0], v[1]


class DbWatcher:
    """The worker's side: is the candidate looking, what do they see, and where do they tap."""

    def __init__(
        self,
        maker: async_sessionmaker[AsyncSession],
        user_id: uuid.UUID,
        application_id: uuid.UUID | None = None,
        alive: Callable[[], Awaitable[None]] | None = None,
    ) -> None:
        self.maker, self.user_id, self.application_id = maker, user_id, application_id
        self.alive = alive  # still at it: nobody takes it over, and "stop" is heard
        self.checking = False  # the picture shows a check now, not the whole page
        self.wait = CHECK_FOR.total_seconds()

    async def open(self) -> None:
        self.checking = True
        until = datetime.now(UTC) + timedelta(seconds=self.wait)
        new = {"application_id": self.application_id, "check_until": until, "taps": None}
        row = insert(LiveView).values(user_id=self.user_id, watching_until=datetime.now(UTC), **new)
        async with self.maker() as db:
            await db.execute(row.on_conflict_do_update(index_elements=["user_id"], set_=new))
            await db.commit()

    async def taps(self) -> list[Tap]:
        """The taps since the last look, in order."""
        async with self.maker() as db:
            v = await db.get(LiveView, self.user_id, with_for_update=True)
            if v is None or not v.taps:
                return []
            got, v.taps = [Tap(**t) for t in v.taps], None
            await db.commit()
        return got

    async def close(self) -> None:
        """The check is over: the picture shows the whole page again."""
        self.checking = False
        async with self.maker() as db:
            await db.execute(
                update(LiveView)
                .where(LiveView.user_id == self.user_id)
                .values(check_until=None, taps=None, image=None, at=None)
            )
            await db.commit()

    async def wanted(self) -> bool:
        async with self.maker() as db:
            until = await db.scalar(
                select(LiveView.watching_until).where(LiveView.user_id == self.user_id)
            )
        return until is not None and until > datetime.now(UTC)

    async def moved_on(self) -> bool:
        """They pressed Start on another one since: this page is not what they look at any more."""
        mine = (
            select(Application.match["code_now"].as_string())
            .where(Application.id == self.application_id)
            .scalar_subquery()
        )
        async with self.maker() as db:
            other = await db.scalar(
                select(Application.id)
                .where(
                    Application.user_id == self.user_id,
                    Application.id != self.application_id,
                    Application.status == "queued",
                    Application.match["code_now"].as_string() > func.coalesce(mine, ""),
                )
                .limit(1)
            )
        return other is not None

    async def show(self, image: bytes) -> int:
        """Show this picture. Returns its name, for the taps on it."""
        if len(image) > MAX_BYTES:
            return 0
        now = datetime.now(UTC)
        async with self.maker() as db:
            v = await db.get(LiveView, self.user_id)
            if v is not None:
                v.image, v.at = image, now
                await db.commit()
        return stamp(now)

    async def end(self) -> None:
        async with self.maker() as db:
            v = await db.get(LiveView, self.user_id)
            if v is not None:
                v.image, v.at = None, None
                v.application_id, v.check_until, v.taps = None, None, None
                await db.commit()


async def clear_old(db: AsyncSession, now: datetime) -> None:
    """Whatever a stopped worker left behind."""
    await db.execute(delete(LiveView).where(LiveView.watching_until < now - timedelta(hours=1)))
