"""Outreach that stays polite across everyone on the platform.

Each person has their own daily limit, but a startup founder or a hiring manager must not hear
from hundreds of InterviewMeet users in the same week. Before an outreach email goes out (a startup
pitch or a note to a hiring manager), it is held back while:

* the same address heard from someone else on the platform within the cooldown (14 days), or
* the same startup already had its weekly share of first notes from the platform (3).

Held notes are not dropped: they wait, and go when the address or startup is free again. A
person's own follow-up to their own first note is never held by this."""

from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select

from app.models import HuntTarget, Outreach, StartupContact


async def crowded(
    db: Any,
    *,
    email: str,
    user_id: Any,
    now: datetime,
    cooldown_days: int,
    startup_id: Any = None,
    startup_weekly_cap: int = 0,
    first_note: bool = True,
) -> str | None:
    """Why this note waits, or None when it may go now."""
    if not first_note:
        return None  # a follow-up to one's own first note
    address = (email or "").strip().lower()
    cut = now - timedelta(days=max(1, cooldown_days))
    pitched = (
        await db.execute(
            select(HuntTarget.id)
            .join(StartupContact, StartupContact.id == HuntTarget.contact_id)
            .where(
                func.lower(StartupContact.email) == address,
                HuntTarget.sent_at >= cut,
                HuntTarget.user_id != user_id,
            )
            .limit(1)
        )
    ).first()
    noted = (
        await db.execute(
            select(Outreach.id)
            .where(
                func.lower(Outreach.recipient) == address,
                Outreach.sent_at >= cut,
                Outreach.user_id != user_id,
            )
            .limit(1)
        )
    ).first()
    if pitched is not None or noted is not None:
        return "Someone else on InterviewMeet wrote to this address recently; it waits its turn."
    if startup_id is not None and startup_weekly_cap > 0:
        week = (
            await db.execute(
                select(func.count())
                .select_from(HuntTarget)
                .where(
                    HuntTarget.startup_id == startup_id,
                    HuntTarget.step == 1,
                    HuntTarget.sent_at >= now - timedelta(days=7),
                    HuntTarget.user_id != user_id,
                )
            )
        ).scalar_one()
        if int(week) >= startup_weekly_cap:
            return "This startup heard from enough people on InterviewMeet this week; it waits."
    return None
