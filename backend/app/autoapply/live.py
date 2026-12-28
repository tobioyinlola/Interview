"""Watching an application as it is filled in, from the website or a phone.

While the candidate has the screen open, the worker keeps one small picture of the employer's page,
theirs alone, replaced every second or two. Nobody watching: no pictures are taken. It is removed
when the application ends, and never kept as a record."""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models import LiveView

WATCHING = timedelta(seconds=15)  # how long one look counts as still watching
FRESH = timedelta(seconds=25)  # an older picture is not "now"
MAX_BYTES = 400_000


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
    """The worker's side: is the candidate looking, and what do they see."""

    def __init__(self, maker: async_sessionmaker[AsyncSession], user_id: uuid.UUID) -> None:
        self.maker, self.user_id = maker, user_id

    async def wanted(self) -> bool:
        async with self.maker() as db:
            until = await db.scalar(
                select(LiveView.watching_until).where(LiveView.user_id == self.user_id)
            )
        return until is not None and until > datetime.now(UTC)

    async def show(self, image: bytes) -> None:
        if len(image) > MAX_BYTES:
            return
        async with self.maker() as db:
            v = await db.get(LiveView, self.user_id)
            if v is not None:
                v.image, v.at = image, datetime.now(UTC)
                await db.commit()

    async def end(self) -> None:
        async with self.maker() as db:
            v = await db.get(LiveView, self.user_id)
            if v is not None:
                v.image, v.at = None, None
                await db.commit()


async def clear_old(db: AsyncSession, now: datetime) -> None:
    """Whatever a stopped worker left behind."""
    await db.execute(delete(LiveView).where(LiveView.watching_until < now - timedelta(hours=1)))
