"""Watching an application on the web: the worker's picture reaches its owner and nobody else."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.autoapply.live import DbWatcher, clear_old
from app.models import LiveView, User

URL = "/api/autoapply/run/live.jpg"


async def test_the_owner_sees_it_and_nobody_else(new_client, sign_in, settings, engine):
    settings.autoapply_enabled = True
    maker = async_sessionmaker(engine, expire_on_commit=False)
    async with new_client() as me, new_client() as other, new_client() as out:
        await sign_in(me, "a@example.com")
        await sign_in(other, "b@example.com")
        async with maker() as db:
            uid = await db.scalar(select(User.id).where(User.email == "a@example.com"))
        w = DbWatcher(maker, uid)
        assert not await w.wanted()  # nobody is looking: no pictures
        await w.show(b"x")
        assert (await me.get(URL)).status_code == 204
        assert await w.wanted()  # they are now
        await w.show(b"\xff\xd8one")
        r = await me.get(URL)
        assert r.content == b"\xff\xd8one" and "no-store" in r.headers["cache-control"]
        seen = r.headers["x-taken-at"]
        assert (await me.get(URL, params={"after": seen})).status_code == 204  # nothing newer
        assert (await other.get(URL)).status_code == 204
        assert (await out.get(URL)).status_code == 401
        await w.show(b"\xff\xd8two")
        assert (await me.get(URL, params={"after": seen})).content.endswith(b"two")
        await w.end()
        assert (await me.get(URL)).status_code == 204


async def test_a_picture_left_behind_is_removed(db):
    now = datetime.now(UTC)
    u = User(email="c@example.com")
    db.add(u)
    await db.flush()
    db.add(LiveView(user_id=u.id, watching_until=now - timedelta(hours=2), image=b"x", at=now))
    await db.commit()
    await clear_old(db, now)
    await db.commit()
    assert (await db.scalar(select(LiveView.user_id))) is None
