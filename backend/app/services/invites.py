"""When an invited friend counts. Opening an account is easy to do five times, so it is not enough:
the friend counts when they switch on Auto-Apply (which needs their own CV and job preferences),
and only if nothing says they are the inviter or someone who already has an account."""

import uuid
from datetime import datetime, timedelta

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings
from app.models import Campaign, Referral, User
from app.services import people

# Mailboxes anyone can open without signing up. Accounts may use them; they never earn a reward.
THROWAWAY = {
    "10minutemail.com", "dispostable.com", "emailondeck.com", "fakeinbox.com", "getnada.com",
    "guerrillamail.com", "maildrop.cc", "mailinator.com", "mailnesia.com", "mintemail.com",
    "mohmal.com", "sharklasers.com", "temp-mail.org", "tempmail.com", "tempmailo.com",
    "throwawaymail.com", "trashmail.com", "yopmail.com",
}  # fmt: skip


async def running_elsewhere(
    db: AsyncSession, user_id: uuid.UUID, keys: list[str], now: datetime
) -> bool:
    """Is Auto-Apply on, or was it in the last day, on another account of the same person? One
    person gets one free allowance, and an employer never gets the same person twice."""
    others = await people.same_person(db, user_id, keys)
    if not others:
        return False
    q = select(Campaign.id).where(
        Campaign.user_id.in_(others),
        or_(Campaign.status == "active", Campaign.ended_at > now - timedelta(days=1)),
    )
    return (await db.execute(q.limit(1))).first() is not None


async def qualify(
    db: AsyncSession, friend_id: uuid.UUID, settings: Settings
) -> tuple[uuid.UUID, str] | None:
    """The friend has started: decide whether they count. Returns (inviter, "counted" | "held"),
    or None when there is nothing to decide. Commits."""
    row = (
        await db.execute(
            select(Referral)
            .where(Referral.referred_id == friend_id, Referral.status == "pending")
            .with_for_update()
        )
    ).scalar_one_or_none()
    if row is None:
        return None
    # the inviter may never have started Auto-Apply: make sure there is something to compare with
    await people.remember(db, row.referrer_id, settings)
    keys = await people.remember(db, friend_id, settings)
    friend = await db.get(User, friend_id)
    if await people.same_person(db, friend_id, keys):
        row.status, row.held_reason = "held", "same_person"
    elif friend is not None and friend.email.rpartition("@")[2].lower() in THROWAWAY:
        row.status, row.held_reason = "held", "throwaway_email"
    else:
        row.status = "counted"
    out = (row.referrer_id, row.status)
    await db.commit()
    return out
