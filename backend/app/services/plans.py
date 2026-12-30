"""Credits. In a person's first days the first few applications each day are free; any other costs
one credit, up to a daily ceiling. A credit is taken when an application starts going out and is
given back by itself if nothing was sent, so people only ever pay for applications that went.

Every change is a line in the wallet's history (WalletEntry) with a unique reference, and the lines
always add up to the balance."""

import uuid
from dataclasses import dataclass
from datetime import date, datetime

from sqlalchemy import ColumnElement, and_, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.autoapply.clock import local_day
from app.config import Settings
from app.models import (
    Campaign,
    Payment,
    Referral,
    SearchProfile,
    SubmissionAttempt,
    User,
    Wallet,
    WalletEntry,
)
from app.services import shares

# Accounts older than the limit on free days had theirs start the day it came in.
FREE_DAYS_SINCE = date(2026, 12, 26)
REMIND_AT = (0, 10)  # credits left at which an email goes out
NOT_REMINDED = 9999
USUAL_CAP = 10  # what a person's own daily limit becomes when it would leave their credits unused


def currencies(s: Settings) -> list[str]:
    """What people can pay in, in the order it is offered."""
    return [c for c in s.pay_currencies.replace(" ", "").upper().split(",") if c in ("NGN", "USD")]


def packs(s: Settings, currency: str) -> dict[int, int]:
    """The packs on sale: how many credits, and the price in kobo or cents. Smallest first."""
    text = s.credit_packs_kobo if currency == "NGN" else s.credit_packs_usd_cents
    pairs = (p.split(":") for p in text.replace(" ", "").split(",") if p)
    return dict(sorted((int(n), int(price)) for n, price in pairs))


async def get_wallet(db: AsyncSession, user_id: uuid.UUID, *, lock: bool = False) -> Wallet | None:
    q = select(Wallet).where(Wallet.user_id == user_id)
    if lock:
        q = q.with_for_update().execution_options(populate_existing=True)
    return (await db.execute(q)).scalar_one_or_none()


async def balance(db: AsyncSession, user_id: uuid.UUID) -> int:
    q = select(Wallet.credits).where(Wallet.user_id == user_id)
    return int((await db.execute(q)).scalar() or 0)


@dataclass(frozen=True)
class Used:
    """Applications that count today: in progress, sent, or possibly sent."""

    free: int
    paid: int


async def used(db: AsyncSession, user_id: uuid.UUID, today: date) -> Used:
    a = SubmissionAttempt
    rows = await db.execute(
        select(a.credit, func.count())
        .where(
            a.user_id == user_id,
            a.channel.in_(("form", "email")),
            or_(
                a.state.in_(("claimed", "dispatched")),
                and_(a.state.in_(("confirmed", "ambiguous")), a.local_day == today),
            ),
        )
        .group_by(a.credit)
    )
    n = {bool(paid): int(c) for paid, c in rows.all()}
    return Used(n.get(False, 0), n.get(True, 0))


def _free_from() -> ColumnElement[date]:
    """The day someone signed up, in their own time zone: the first of their free days."""
    here = func.timezone(func.coalesce(SearchProfile.timezone, "UTC"), User.created_at)
    return func.greatest(func.date(here), FREE_DAYS_SINCE)


async def free_days_left(db: AsyncSession, user_id: uuid.UUID, today: date, s: Settings) -> int:
    """How many free days remain, today included."""
    began = (
        await db.execute(
            select(_free_from())
            .select_from(User)
            .outerjoin(SearchProfile, SearchProfile.user_id == User.id)
            .where(User.id == user_id)
        )
    ).scalar_one()
    days = s.free_application_days
    return min(days, max(0, days - (today - began).days))


async def free_today(db: AsyncSession, user_id: uuid.UUID, today: date, s: Settings) -> int:
    """How many applications are free today: none before they have shared, or once the free days
    are over."""
    if await shares.is_locked(db, user_id, s):
        return 0
    if s.free_application_days > 0 and await free_days_left(db, user_id, today, s) == 0:
        return 0
    return s.free_daily_applications


async def daily_limit(
    db: AsyncSession, user_id: uuid.UUID, chosen: int, today: date, s: Settings
) -> int:
    """The most applications that may go out today: what the person chose, within the free ones and
    what their credits cover (counting the ones already used today)."""
    if not s.plans_enabled:
        return 0 if await shares.is_locked(db, user_id, s) else chosen
    paid = (await used(db, user_id, today)).paid
    free = await free_today(db, user_id, today, s)
    covered = free + paid + await balance(db, user_id)
    return min(chosen, s.max_daily_applications, covered)


async def used_up(db: AsyncSession, user_id: uuid.UUID, now: datetime, s: Settings) -> str | None:
    """Why nothing more can go out for this person now, or None while something can: "share" (they
    have not shared yet), "tomorrow" (today's free ones are used) or "credits" (no free ones are
    left at all). Their own lower daily limit does not count: raising it is up to them."""
    if await shares.is_locked(db, user_id, s):
        return "share"
    if not s.plans_enabled or await balance(db, user_id) > 0:
        return None
    today = await today_for(db, user_id, now)
    free = await free_today(db, user_id, today, s)
    if (await used(db, user_id, today)).free < free:
        return None
    return "tomorrow" if free else "credits"


async def today_for(db: AsyncSession, user_id: uuid.UUID, now: datetime) -> date:
    tz = (
        await db.execute(select(SearchProfile.timezone).where(SearchProfile.user_id == user_id))
    ).scalar()
    return local_day(now, tz or "UTC")


# ---------------------------------------------------------------------------- using credits


async def cover(db: AsyncSession, attempt: SubmissionAttempt, now: datetime, s: Settings) -> bool:
    """Pay for an application that is about to start: one of today's free ones, else a credit.
    False when there is neither. Call it before the attempt is counted, holding the campaign lock
    that makes one person's claims go one at a time. The caller commits."""
    attempt.credit = False
    if not s.plans_enabled:
        return not await shares.is_locked(db, attempt.user_id, s)
    free = await free_today(db, attempt.user_id, attempt.local_day, s)
    if (await used(db, attempt.user_id, attempt.local_day)).free < free:
        return True
    if not await _move(db, attempt.user_id, -1, "used", f"use:{attempt.id}", now):
        return False
    attempt.credit = True
    return True


async def give_back(db: AsyncSession, attempt: SubmissionAttempt, now: datetime) -> None:
    """Nothing was sent, so its credit returns. Safe to call for any attempt, any number of times.
    The caller holds the attempt and commits."""
    if attempt.credit:
        attempt.credit = False
        await _move(db, attempt.user_id, 1, "back", f"back:{attempt.id}", now)


async def _move(
    db: AsyncSession, user_id: uuid.UUID, credits: int, kind: str, reference: str, now: datetime
) -> bool:
    """Change the balance and write the line that says why. Never below zero."""
    done = await db.execute(
        update(Wallet)
        .where(Wallet.user_id == user_id, Wallet.credits + credits >= 0)
        .values(credits=Wallet.credits + credits, updated_at=now)
        .returning(Wallet.user_id)
        .execution_options(synchronize_session=False)
    )
    if done.first() is None:
        return False
    db.add(
        WalletEntry(
            user_id=user_id, kind=kind, amount=0, credits=credits, reference=reference,
            created_at=now,
        )
    )  # fmt: skip
    return True


# ---------------------------------------------------------------------------- adding credits


async def _add(
    db: AsyncSession,
    user_id: uuid.UUID,
    *,
    kind: str,
    reference: str,
    now: datetime,
    s: Settings,
    credits: int,
    amount: int = 0,
    currency: str = "NGN",
) -> bool:
    """Put credits in the wallet, once per reference. The caller commits."""
    # Credits would never be used under a daily limit the free ones already fill, so it goes up to
    # the usual one. A higher limit is the person's own choice and stays. (Before the wallet's lock:
    # an application starting locks in the same order.)
    free = await free_today(db, user_id, await today_for(db, user_id, now), s)
    for model in (SearchProfile, Campaign):
        await db.execute(
            update(model)
            .where(
                model.user_id == user_id,
                model.daily_application_cap <= free,
                *([Campaign.status == "active"] if model is Campaign else []),
            )
            .values(daily_application_cap=USUAL_CAP)
        )
    await db.execute(
        insert(Wallet)
        .values(user_id=user_id, credits=0, reminded=NOT_REMINDED, updated_at=now)
        .on_conflict_do_nothing()
    )
    w = await get_wallet(db, user_id, lock=True)
    assert w is not None
    seen = await db.execute(select(WalletEntry.id).where(WalletEntry.reference == reference))
    if seen.first() is not None:
        return False
    w.credits += credits
    w.reminded = NOT_REMINDED
    db.add(
        WalletEntry(
            user_id=user_id, kind=kind, amount=amount, currency=currency, credits=credits,
            reference=reference, created_at=now,
        )
    )  # fmt: skip
    return True


async def add_topup(db: AsyncSession, pay: Payment, now: datetime, s: Settings) -> bool:
    return await _add(
        db, pay.user_id, kind="topup", reference=f"pay:{pay.reference}", credits=pay.credits,
        amount=pay.amount, currency=pay.currency, now=now, s=s,
    )  # fmt: skip


async def take_topup_back(db: AsyncSession, pay: Payment, now: datetime) -> int:
    """Take out what a returned payment bought, never more than is left. The caller commits."""
    w = await get_wallet(db, pay.user_id, lock=True)
    n = min(pay.credits, w.credits) if w else 0
    if w and n > 0:
        w.credits -= n
        db.add(
            WalletEntry(
                user_id=pay.user_id, kind="refund", amount=pay.amount, currency=pay.currency,
                credits=-n, reference=f"back:{pay.reference}", created_at=now,
            )
        )  # fmt: skip
    return n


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
    """Turn one full set of invited friends into credits. The user's row is locked and the
    reference numbered, so a double click cannot redeem twice."""
    await db.execute(select(User.id).where(User.id == user_id).with_for_update())
    i = await invites(db, user_id)
    if i.counted // max(1, s.referrals_per_reward) <= i.redeemed:
        await db.rollback()
        return False
    await _add(
        db, user_id, kind="referral", reference=f"ref:{user_id}:{i.redeemed + 1}",
        credits=s.referral_reward_credits, now=now, s=s,
    )  # fmt: skip
    await db.commit()
    return True


# ---------------------------------------------------------------------------- running low


def reminder_mark(left: int) -> int:
    """Which reminder these credits left call for."""
    return next((m for m in REMIND_AT if left <= m), NOT_REMINDED)


async def running_low(db: AsyncSession, limit: int) -> list[uuid.UUID]:
    """Wallets that reached a reminder they have not had. A credit held by an application still
    going out may come back, so those wait."""
    a = SubmissionAttempt
    busy = select(a.id).where(
        a.user_id == Wallet.user_id, a.credit.is_(True), a.state.in_(("claimed", "dispatched"))
    )
    rows = await db.execute(
        select(Wallet.user_id)
        .where(
            or_(*(and_(Wallet.credits <= m, Wallet.reminded > m) for m in REMIND_AT)),
            ~busy.exists(),
        )
        .order_by(Wallet.updated_at)
        .limit(limit)
    )
    return list(rows.scalars().all())


async def free_days_over(
    db: AsyncSession, now: datetime, s: Settings, limit: int
) -> list[uuid.UUID]:
    """People whose free days have ended, in their own time zone, who used Auto-Apply and
    have not been told."""
    if s.free_application_days <= 0:
        return []
    today = func.date(func.timezone(func.coalesce(SearchProfile.timezone, "UTC"), now))
    rows = await db.execute(
        select(User.id)
        .outerjoin(SearchProfile, SearchProfile.user_id == User.id)
        .where(
            User.free_end_told.is_(False),
            _free_from() + s.free_application_days <= today,
            select(Campaign.id).where(Campaign.user_id == User.id).exists(),
        )
        .order_by(User.created_at)
        .limit(limit)
    )
    return list(rows.scalars().all())
