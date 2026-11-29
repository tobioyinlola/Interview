"""In-app announcements: a message shown inside the app, on every device, to everyone or to a
segment, between two dates, for a number of days after each person first sees it.

The app asks for what is active for the signed-in person (so the same account sees the same notice
on the website, the desktop apps and the phone apps), and reports when it was seen, closed or used.
Nothing here is sent to anyone's inbox."""

import re
import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Announcement, AnnouncementReceipt, Segment, User
from app.services import segments
from app.services.analytics import PLATFORMS

KINDS = ("info", "success", "warning", "promo")
MAX_SHOWN = 5
URL_OK = re.compile(r"^(/[A-Za-z0-9_\-./?=&%#]*|https://[^\s]+)$")


def status(a: Announcement, now: datetime) -> str:
    """draft is not a thing here: it is paused, waiting for its start, on the air, or over."""
    if a.paused:
        return "paused"
    if a.starts_at > now:
        return "scheduled"
    if a.ends_at is not None and a.ends_at <= now:
        return "ended"
    return "live"


def clean(raw: dict[str, Any], now: datetime) -> dict[str, Any]:
    """The announcement's fields, checked; ValueError with a plain message if something is off."""
    title = str(raw.get("title") or "").strip()
    body = str(raw.get("body") or "").strip()
    if not title:
        raise ValueError("Give the announcement a headline.")
    if len(title) > 100 or len(body) > 500:
        raise ValueError("Keep the headline under 100 characters and the message under 500.")
    kind = raw.get("kind") or "info"
    if kind not in KINDS:
        raise ValueError("Pick a style: info, success, warning or promo.")
    label = str(raw.get("cta_label") or "").strip() or None
    url = str(raw.get("cta_url") or "").strip() or None
    if bool(label) != bool(url):
        raise ValueError("A button needs both its words and where it goes.")
    if url and (not URL_OK.match(url) or url.startswith("//") or len(url) > 300):
        raise ValueError(
            "The button should go to a page in the app (like /settings) or an https:// link."
        )
    if label and len(label) > 30:
        raise ValueError("Keep the button's words under 30 characters.")
    platforms = [p for p in (raw.get("platforms") or []) if p in PLATFORMS]
    if len(platforms) != len(raw.get("platforms") or []):
        raise ValueError("Pick devices from the list.")
    starts = raw.get("starts_at") or now
    ends = raw.get("ends_at")
    if ends is not None and ends <= starts:
        raise ValueError("It has to end after it starts.")
    days = raw.get("show_days")
    if days is not None and not (1 <= int(days) <= 365):
        raise ValueError("“Keep showing for” is between 1 and 365 days.")
    return {
        "title": title,
        "body": body,
        "kind": kind,
        "cta_label": label,
        "cta_url": url,
        "segment_id": raw.get("segment_id"),
        "platforms": sorted(set(platforms)),
        "starts_at": starts,
        "ends_at": ends,
        "show_days": int(days) if days is not None else None,
        "dismissible": bool(raw.get("dismissible", True)),
    }


async def audience(db: AsyncSession, a: Announcement, now: datetime) -> int:
    """How many people it is meant for right now (everyone, or the segment's size)."""
    if a.segment_id is None:
        return int((await db.execute(select(func.count()).select_from(User))).scalar() or 0)
    seg = await db.get(Segment, a.segment_id)
    return await segments.count(db, seg.rules, now) if seg else 0


async def stats(db: AsyncSession, a: Announcement, now: datetime) -> dict[str, Any]:
    row = (
        await db.execute(
            select(
                func.count(),
                func.coalesce(func.sum(AnnouncementReceipt.views), 0),
                func.count(AnnouncementReceipt.dismissed_at),
                func.count(AnnouncementReceipt.clicked_at),
            ).where(AnnouncementReceipt.announcement_id == a.id)
        )
    ).one()
    by_platform = {
        p: int(n)
        for p, n in (
            await db.execute(
                text(
                    "select p, count(*) from announcement_receipts r, "
                    "jsonb_array_elements_text(r.platforms) p "
                    "where r.announcement_id = :id group by p"
                ),
                {"id": a.id},
            )
        ).all()
    }
    return {
        "audience": await audience(db, a, now),
        "reached": int(row[0]),
        "views": int(row[1]),
        "dismissed": int(row[2]),
        "clicked": int(row[3]),
        "by_platform": by_platform,
    }


async def active_for(
    db: AsyncSession, user_id: uuid.UUID, platform: str, now: datetime
) -> list[Announcement]:
    """What this person should see now on this kind of device, newest first."""
    platform = platform if platform in PLATFORMS else "web"
    q = (
        select(Announcement)
        .where(
            Announcement.paused.is_(False),
            Announcement.starts_at <= now,
            or_(Announcement.ends_at.is_(None), Announcement.ends_at > now),
        )
        .order_by(Announcement.starts_at.desc())
    )
    receipts = {
        r.announcement_id: r
        for r in (
            await db.execute(
                select(AnnouncementReceipt).where(AnnouncementReceipt.user_id == user_id)
            )
        ).scalars()
    }
    out: list[Announcement] = []
    for a in (await db.execute(q)).scalars():
        if a.platforms and platform not in a.platforms:
            continue
        r = receipts.get(a.id)
        if r is not None and r.dismissed_at is not None:
            continue
        if r is not None and a.show_days and now > r.first_seen_at + timedelta(days=a.show_days):
            continue
        if a.segment_id is not None:
            seg = await db.get(Segment, a.segment_id)
            if seg is None or not await segments.is_member(db, user_id, seg.rules, now):
                continue
        out.append(a)
        if len(out) >= MAX_SHOWN:
            break
    return out


async def _touch(
    db: AsyncSession,
    a_id: uuid.UUID,
    user_id: uuid.UUID,
    platform: str,
    now: datetime,
    **fields: Any,
) -> bool:
    if await db.get(Announcement, a_id) is None:
        return False
    platform = platform if platform in PLATFORMS else "web"
    row = await db.get(AnnouncementReceipt, (a_id, user_id))
    if row is None:
        db.add(
            AnnouncementReceipt(
                announcement_id=a_id,
                user_id=user_id,
                first_seen_at=now,
                last_seen_at=now,
                views=0,
                platforms=[platform],
                **fields,
            )
        )
    else:
        row.last_seen_at = now
        row.platforms = sorted({*row.platforms, platform})
        for k, v in fields.items():
            if getattr(row, k) is None:
                setattr(row, k, v)
    return True


async def seen(
    db: AsyncSession, a_id: uuid.UUID, user_id: uuid.UUID, platform: str, now: datetime
) -> bool:
    ok = await _touch(db, a_id, user_id, platform, now)
    if ok:
        await db.flush()
        row = await db.get(AnnouncementReceipt, (a_id, user_id))
        assert row is not None
        row.views += 1
    return ok


async def dismissed(
    db: AsyncSession, a_id: uuid.UUID, user_id: uuid.UUID, platform: str, now: datetime
) -> bool:
    return await _touch(db, a_id, user_id, platform, now, dismissed_at=now)


async def clicked(
    db: AsyncSession, a_id: uuid.UUID, user_id: uuid.UUID, platform: str, now: datetime
) -> bool:
    return await _touch(db, a_id, user_id, platform, now, clicked_at=now)
