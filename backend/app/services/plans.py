"""Auto-Apply plans. Free sends a few applications a day. Pro sends more and is paid a day at a
time from the person's wallet: one day for each calendar day, in their own time zone, that their
Auto-Apply is on. Days it is paused, stopped or finished cost nothing. Free days (from inviting
friends) are used before money."""

import uuid
from dataclasses import dataclass
from datetime import date, datetime

from sqlalchemy import func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.autoapply.clock import local_day
from app.config import Settings
from app.models import Campaign, Referral, RunState, SearchProfile, User, Wallet, WalletEntry

OFFERS = (7, 14, 30)  # days; the first is the least anyone can buy
MAX_DAYS = 365
REMIND_AT = (0, 1, 3)  # days left after today at which an email goes out


def day_price(s: Settings) -> int:
    """One day in kobo, rounded down so a week's money always covers a full week."""
    return max(1, s.pro_week_kobo // 7)


def price_for(s: Settings, days: int) -> int:
    """What `days` cost in kobo: the weekly price in proportion, rounded up to 10 naira."""
    return -(-s.pro_week_kobo * days // 7 // 1000) * 1000


def days_left(w: Wallet | None, s: Settings) -> int:
    """Whole days still to come, not counting the day already covered."""
    if w is None:
        return 0
    return w.free_days + w.balance_kobo // day_price(s) + (1 if w.start_free else 0)


async def get_wallet(db: AsyncSession, user_id: uuid.UUID, *, lock: bool = False) -> Wallet | None:
    q = select(Wallet).where(Wallet.user_id == user_id)
    if lock:
        q = q.with_for_update().execution_options(populate_existing=True)
    return (await db.execute(q)).scalar_one_or_none()


def is_pro(w: Wallet | None, today: date, s: Settings) -> bool:
    return w is not None and (w.paid_day == today or days_left(w, s) > 0)


async def daily_limit(
    db: AsyncSession, user_id: uuid.UUID, chosen: int, today: date, s: Settings
) -> int:
    """The most applications that may go out today: what the person chose, within their plan."""
    if not s.plans_enabled:
        return chosen
    pro = is_pro(await get_wallet(db, user_id), today, s)
    return min(chosen, s.pro_daily_applications if pro else s.free_daily_applications)


async def today_for(db: AsyncSession, user_id: uuid.UUID, now: datetime) -> date:
    tz = (
        await db.execute(select(SearchProfile.timezone).where(SearchProfile.user_id == user_id))
    ).scalar()
    return local_day(now, tz or "UTC")


async def _add(
    db: AsyncSession,
    user_id: uuid.UUID,
    *,
    kind: str,
    reference: str,
    now: datetime,
    s: Settings,
    kobo: int = 0,
    days: int = 0,
) -> bool:
    """Put money or free days in the wallet, once per reference. The caller commits."""
    await db.execute(
        insert(Wallet)
        .values(
            user_id=user_id, balance_kobo=0, free_days=0, start_free=False, reminded=99,
            updated_at=now,
        )
        .on_conflict_do_nothing()
    )  # fmt: skip
    w = await get_wallet(db, user_id, lock=True)
    assert w is not None
    seen = await db.execute(select(WalletEntry.id).where(WalletEntry.reference == reference))
    if seen.first() is not None:
        return False
    if days_left(w, s) == 0 and w.paid_day != await today_for(db, user_id, now):
        w.start_free = True
    w.balance_kobo += kobo
    w.free_days += days
    w.reminded = 99
    db.add(
        WalletEntry(
            user_id=user_id, kind=kind, amount_kobo=kobo, days=days, reference=reference,
            created_at=now,
        )
    )  # fmt: skip
    # They paid for the higher limit, so use it. They can lower it again in their settings.
    for model in (SearchProfile, Campaign):
        await db.execute(
            update(model)
            .where(
                model.user_id == user_id,
                model.daily_application_cap < s.pro_daily_applications,
                *([Campaign.status == "active"] if model is Campaign else []),
            )
            .values(daily_application_cap=s.pro_daily_applications)
        )
    return True


async def add_topup(
    db: AsyncSession, user_id: uuid.UUID, kobo: int, reference: str, now: datetime, s: Settings
) -> bool:
    return await _add(
        db, user_id, kind="topup", reference=f"pay:{reference}", kobo=kobo, now=now, s=s
    )


@dataclass(frozen=True)
class Invites:
    counted: int
    pending: int
    held: int
    redeemed: int


async def invites(db: AsyncSession, user_id: uuid.UUID) -> Invites:
    rows = await db.execute(
        select(Referral.status, func.count())
        .where(Referral.referrer_id == user_id)
        .group_by(Referral.status)
    )
    n = {status: int(c) for status, c in rows.all()}
    redeemed = (
        await db.execute(
            select(func.count())
            .select_from(WalletEntry)
            .where(WalletEntry.user_id == user_id, WalletEntry.kind == "referral")
        )
    ).scalar_one()
    return Invites(n.get("counted", 0), n.get("pending", 0), n.get("held", 0), int(redeemed))


async def redeem_invites(db: AsyncSession, user_id: uuid.UUID, now: datetime, s: Settings) -> bool:
    """Turn one full set of invited friends into free days. The user's row is locked and the
    reference numbered, so a double click cannot redeem twice."""
    await db.execute(select(User.id).where(User.id == user_id).with_for_update())
    i = await invites(db, user_id)
    if i.counted // max(1, s.referrals_per_reward) <= i.redeemed:
        await db.rollback()
        return False
    await _add(
        db, user_id, kind="referral", reference=f"ref:{user_id}:{i.redeemed + 1}",
        days=s.referral_reward_days, now=now, s=s,
    )  # fmt: skip
    await db.commit()
    return True


def _due(now: datetime, s: Settings):  # type: ignore[no-untyped-def]
    """Wallets whose Auto-Apply is on and whose day has not been taken yet."""
    today = func.date(func.timezone(Campaign.timezone, now))
    return (
        select(Wallet.user_id)
        .join(Campaign, Campaign.user_id == Wallet.user_id)
        .join(SearchProfile, SearchProfile.user_id == Wallet.user_id)
        .outerjoin(RunState, RunState.user_id == Wallet.user_id)
        .where(
            Campaign.status == "active",
            Campaign.ends_at > now,
            SearchProfile.paused.is_(False),
            func.coalesce(RunState.stopped, False).is_(False),
            or_(Wallet.paid_day.is_(None), Wallet.paid_day < today),
            or_(
                Wallet.start_free.is_(True),
                Wallet.free_days > 0,
                Wallet.balance_kobo >= day_price(s),
            ),
        )
    )


async def due(db: AsyncSession, now: datetime, s: Settings, limit: int) -> list[uuid.UUID]:
    rows = await db.execute(_due(now, s).order_by(Wallet.user_id).limit(limit))
    return list(rows.scalars().all())


async def take_day(db: AsyncSession, user_id: uuid.UUID, now: datetime, s: Settings) -> int | None:
    """Take today from the wallet, if today is still due. Returns the days left after it, or None
    when nothing was taken. Commits."""
    w = await get_wallet(db, user_id, lock=True)
    still_due = (await db.execute(_due(now, s).where(Wallet.user_id == user_id))).first()
    if w is None or still_due is None:
        await db.rollback()
        return None
    tz = (
        await db.execute(
            select(Campaign.timezone).where(
                Campaign.user_id == user_id, Campaign.status == "active"
            )
        )
    ).scalar_one()
    today = local_day(now, tz)
    kobo, days, kind = 0, 0, "start"
    if w.start_free:
        w.start_free = False
    elif w.free_days > 0:
        w.free_days -= 1
        days, kind = -1, "free_day"
    else:
        w.balance_kobo -= day_price(s)
        kobo, kind = -day_price(s), "day"
    w.paid_day = today
    db.add(
        WalletEntry(
            user_id=user_id, kind=kind, amount_kobo=kobo, days=days,
            reference=f"day:{user_id}:{today}", created_at=now,
        )
    )  # fmt: skip
    left = days_left(w, s)
    await db.commit()
    return left


def reminder_mark(left: int) -> int:
    """Which reminder these days left call for (99: none yet)."""
    return next((m for m in REMIND_AT if left <= m), 99)
