"""The person's wallet, topping it up, and the reward for inviting friends."""

import json
import logging

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.autoapply.clock import utcnow
from app.config import Settings, get_settings
from app.db import get_db
from app.deps import current_user
from app.errors import ApiError
from app.models import Payment, SearchProfile, User, WalletEntry
from app.repositories import BillingRepo
from app.schemas.api import (
    BillingOut,
    PlanOffer,
    PlanPrice,
    PlansOut,
    StatusOut,
    TopUpIn,
    TopUpOut,
    TopUpStatus,
    WalletLine,
)
from app.services import payments, plans, shares
from app.services.events import record_from

router = APIRouter(prefix="/api", tags=["billing"])
log = logging.getLogger("app.billing")

OPEN_TOPUPS = 10  # unfinished top-ups one person may start in an hour


def get_gateway(settings: Settings = Depends(get_settings)) -> payments.Gateway:  # noqa: B008
    return payments.Bachs(settings)


def price_list(settings: Settings) -> list[PlanPrice]:
    return [
        PlanPrice(
            currency=c,
            offers=[
                PlanOffer(credits=n, amount=price) for n, price in plans.packs(settings, c).items()
            ],
        )
        for c in plans.currencies(settings)
    ]


@router.get("/plans")
async def public_plans(
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> PlansOut:
    """What the home page says the plans are, for anyone. Nothing about a person."""
    return PlansOut(
        plans_enabled=settings.plans_enabled,
        payments_enabled=payments.payments_on(settings),
        free_daily_applications=settings.free_daily_applications,
        free_application_days=settings.free_application_days,
        sessions_free=not settings.enforce_session_credits,
        max_daily_applications=settings.max_daily_applications,
        referrals_per_reward=max(1, settings.referrals_per_reward),
        referral_reward_credits=settings.referral_reward_credits,
        prices=price_list(settings),
    )


def home_currency(country: str | None) -> str | None:
    """Naira for people who said they live in Nigeria, dollars for everybody else who said. The app
    guesses for the rest."""
    return None if not country else "NGN" if country == "Nigeria" else "USD"


async def billing_out(db: AsyncSession, user: User, settings: Settings) -> BillingOut:
    per = max(1, settings.referrals_per_reward)
    s = await BillingRepo(db, user).summary()
    i = await plans.invites(db, user.id)
    today = await plans.today_for(db, user.id, utcnow())
    most = settings.max_daily_applications
    waits = await shares.is_locked(db, user.id, settings)
    last_paid = await db.execute(
        select(Payment.currency)
        .where(Payment.user_id == user.id, Payment.status == "paid")
        .order_by(Payment.paid_at.desc())
        .limit(1)
    )
    return BillingOut(
        sessions_available=s.trial_available
        + s.referral_available
        + s.paid_available
        + s.granted_available,
        trial_available=s.trial_available > 0,
        referral_credits_available=s.referral_available,
        paid_credits_available=s.paid_available,
        gifted_credits_available=s.granted_available,
        payments_enabled=payments.payments_on(settings),
        sessions_free=not settings.enforce_session_credits,
        referral_code=user.referral_code or "",
        referrals_qualified=i.counted,
        referrals_pending=i.pending,
        referrals_held=i.held,
        referrals_per_reward=per,
        referrals_to_next_reward=per - (i.counted % per),
        referral_reward_credits=settings.referral_reward_credits,
        rewards_earned=i.counted // per,
        rewards_redeemable=max(0, i.counted // per - i.redeemed),
        plans_enabled=settings.plans_enabled,
        free_daily_applications=settings.free_daily_applications  # what the shares will open
        if waits
        else await plans.free_today(db, user.id, today, settings),
        free_application_days=settings.free_application_days,
        free_days_left=await plans.free_days_left(db, user.id, today, settings),
        max_daily_applications=settings.max_daily_applications,
        daily_applications=await plans.daily_limit(db, user.id, most, today, settings),
        credits=await plans.balance(db, user.id),
        share_locked=waits,
        prices=price_list(settings),
        currency=last_paid.scalar() or home_currency(user.country),
    )


@router.get("/billing")
async def get_billing(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> BillingOut:
    return await billing_out(db, user, settings)


@router.get("/billing/history")
async def wallet_history(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> list[WalletLine]:
    """What went in and what was used, newest first. A day's applications are one line, without the
    credits that came back because nothing was sent."""
    e = WalletEntry
    added = await db.execute(
        select(e)
        .where(
            e.user_id == user.id,
            e.kind.in_(("topup", "referral", "moved", "refund")),
            e.credits != 0,
        )
        .order_by(e.created_at.desc())
        .limit(100)
    )
    lines = [
        (
            x.created_at,
            WalletLine(
                at=x.created_at.isoformat(),
                kind=x.kind,
                amount=x.amount,
                currency=x.currency,
                credits=x.credits,
            ),
        )
        for x in added.scalars()
    ]
    tz = (
        await db.execute(select(SearchProfile.timezone).where(SearchProfile.user_id == user.id))
    ).scalar() or "UTC"
    day = func.date(func.timezone(tz, e.created_at))
    spent = await db.execute(
        select(func.max(e.created_at), func.sum(e.credits))
        .where(e.user_id == user.id, e.kind.in_(("used", "back")))
        .group_by(day)
        .having(func.sum(e.credits) != 0)
        .order_by(func.max(e.created_at).desc())
        .limit(100)
    )
    for at, total in spent.all():
        lines.append(
            (
                at,
                WalletLine(
                    at=at.isoformat(), kind="used", amount=0, currency="", credits=int(total)
                ),
            )
        )
    return [line for _, line in sorted(lines, key=lambda x: x[0], reverse=True)[:100]]


@router.post("/billing/redeem")
async def redeem_reward(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> BillingOut:
    """Claim the credits earned by a full set of invited friends."""
    if not await plans.redeem_invites(db, user.id, utcnow(), settings):
        raise ApiError(409, "nothing_to_redeem", "You have no invite reward to claim yet.")
    await record_from(db, "reward.redeemed", user_id=user.id)
    return await billing_out(db, user, settings)


@router.post("/billing/topup", status_code=201)
async def start_topup(
    body: TopUpIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    gateway: payments.Gateway = Depends(get_gateway),  # noqa: B008
) -> TopUpOut:
    """Start paying for a pack of credits. Returns the payment company's page to open."""
    if not payments.payments_on(settings):
        raise ApiError(503, "payments_off", "Payments are not open yet.")
    if body.currency not in plans.currencies(settings):
        raise ApiError(422, "currency_not_available", "You can't pay in that currency yet.")
    amount = plans.packs(settings, body.currency).get(body.credits)
    if amount is None:
        raise ApiError(422, "no_such_pack", "That pack is not on sale. Pick another one.")
    recent = await db.execute(
        select(func.count())
        .select_from(Payment)
        .where(
            Payment.user_id == user.id,
            Payment.status == "pending",
            Payment.created_at > func.now() - func.make_interval(0, 0, 0, 0, 1),
        )
    )
    if int(recent.scalar_one()) >= OPEN_TOPUPS:
        raise ApiError(429, "rate_limited", "Too many payments started. Try again in an hour.")
    ref = payments.new_reference(body.credits)
    db.add(
        Payment(
            user_id=user.id,
            reference=ref,
            credits=body.credits,
            amount=amount,
            currency=body.currency,
        )
    )
    email = user.email
    await db.commit()  # recorded first: money can never arrive for a payment we do not know
    try:
        page = await gateway.start(
            email=email,
            amount=amount,
            currency=body.currency,
            reference=ref,
            back_to=f"{settings.web_origin}/plans",
        )
    except payments.PaymentError as exc:
        log.warning("payment not started", extra={"fields": {"error": str(exc)}})
        raise ApiError(
            502, "payment_unavailable", "The payment page could not be opened. Try again."
        ) from None
    await db.execute(
        update(Payment).where(Payment.reference == ref).values(checkout_id=page.checkout_id)
    )
    await db.commit()
    return TopUpOut(reference=ref, pay_url=page.url)


@router.post("/billing/topup/{reference}/check")
async def check_topup(
    reference: str,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    gateway: payments.Gateway = Depends(get_gateway),  # noqa: B008
) -> TopUpStatus:
    """Back from the payment page: ask the payment company whether it went through. The page brings
    people back with its own number for the payment, so that is taken too."""
    mine = await db.execute(
        select(Payment.reference).where(
            or_(Payment.reference == reference, Payment.checkout_id == reference),
            Payment.user_id == user.id,
        )
    )
    ours = mine.scalar()
    if ours is None:
        raise ApiError(404, "not_found", "Not found.")
    user_id = user.id
    try:
        status = await payments.settle(db, gateway, ours, utcnow(), settings)
    except payments.PaymentError:
        status = "pending"  # not answered yet; asked again by the page and by the worker
    fresh = await db.get(User, user_id, populate_existing=True)
    assert fresh is not None
    return TopUpStatus(status=status, billing=await billing_out(db, fresh, settings))


@router.post("/billing/bachs/webhook")
async def bachs_webhook(
    request: Request,
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    gateway: payments.Gateway = Depends(get_gateway),  # noqa: B008
) -> StatusOut:
    """Bachs saying a payment changed. Only a nudge: the payment is then looked up with them."""
    raw = await request.body()
    if not payments.signed_by_bachs(raw, request.headers.get("x-bachs-signature-v2", ""), settings):
        raise ApiError(401, "bad_signature", "Not signed.")
    try:
        event = json.loads(raw)
        kind, data = str(event["type"]), dict(event["data"])
    except (ValueError, KeyError, TypeError):
        return StatusOut(status="ignored")
    now = utcnow()
    try:
        if kind in ("refund.paid", "dispute.lost") and data.get("charge_id"):
            lost = kind == "dispute.lost" and not data.get("inquiry")
            out = await payments.take_back(db, gateway, str(data["charge_id"]), now, lost=lost)
        elif kind.startswith(("checkout.", "collection.")) and data.get("reference"):
            out = await payments.settle(db, gateway, str(data["reference"]), now, settings)
        else:
            out = "ignored"
    except payments.PaymentError:
        # not a success answer, so Bachs sends it again
        raise ApiError(503, "try_again", "Could not check the payment.") from None
    return StatusOut(status=out)
