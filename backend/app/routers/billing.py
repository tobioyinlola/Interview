"""The person's plan and wallet, topping it up, and the reward for inviting friends."""

import json
import logging

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.autoapply.clock import utcnow
from app.config import Settings, get_settings
from app.db import get_db
from app.deps import current_user
from app.errors import ApiError
from app.models import Payment, User, WalletEntry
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
from app.services import payments, plans
from app.services.events import record_from

router = APIRouter(prefix="/api", tags=["billing"])
log = logging.getLogger("app.billing")

OPEN_TOPUPS = 10  # unfinished top-ups one person may start in an hour


def get_gateway(settings: Settings = Depends(get_settings)) -> payments.Gateway:  # noqa: B008
    return payments.Paystack(settings)


def payments_on(settings: Settings) -> bool:
    return settings.plans_enabled and bool(settings.paystack_secret_key.get_secret_value())


def price_list(settings: Settings) -> list[PlanPrice]:
    return [
        PlanPrice(
            currency=c,
            offers=[
                PlanOffer(days=d, amount=plans.price_for(settings, d, c)) for d in plans.OFFERS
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
        payments_enabled=payments_on(settings),
        free_daily_applications=settings.free_daily_applications,
        pro_daily_applications=settings.pro_daily_applications,
        referrals_per_reward=max(1, settings.referrals_per_reward),
        referral_reward_days=settings.referral_reward_days,
        prices=price_list(settings),
    )


async def billing_out(db: AsyncSession, user: User, settings: Settings) -> BillingOut:
    per = max(1, settings.referrals_per_reward)
    s = await BillingRepo(db, user).summary()
    i = await plans.invites(db, user.id)
    w = await plans.get_wallet(db, user.id)
    pro = plans.is_pro(w, await plans.today_for(db, user.id, utcnow()))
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
        payments_enabled=payments_on(settings),
        sessions_free=not settings.enforce_session_credits,
        referral_code=user.referral_code or "",
        referrals_qualified=i.counted,
        referrals_pending=i.pending,
        referrals_held=i.held,
        referrals_per_reward=per,
        referrals_to_next_reward=per - (i.counted % per),
        referral_reward_days=settings.referral_reward_days,
        rewards_earned=i.counted // per,
        rewards_redeemable=max(0, i.counted // per - i.redeemed),
        plan="pro" if pro else "free",
        plans_enabled=settings.plans_enabled,
        free_daily_applications=settings.free_daily_applications,
        pro_daily_applications=settings.pro_daily_applications,
        daily_applications=settings.pro_daily_applications
        if pro
        else settings.free_daily_applications,
        days_left=w.days if w else 0,
        prices=price_list(settings),
        currency=last_paid.scalar(),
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
    """What went into the wallet, newest first. The daily use is not listed: days left says it."""
    rows = await db.execute(
        select(WalletEntry)
        .where(WalletEntry.user_id == user.id, WalletEntry.kind.in_(("topup", "referral")))
        .order_by(WalletEntry.created_at.desc())
        .limit(100)
    )
    return [
        WalletLine(
            at=e.created_at.isoformat(),
            kind=e.kind,
            amount=e.amount,
            currency=e.currency,
            days=e.days,
        )
        for e in rows.scalars()
    ]


@router.post("/billing/redeem")
async def redeem_reward(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> BillingOut:
    """Claim the free Pro days earned by a full set of invited friends."""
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
    """Start paying for a number of days. Returns the payment company's page to open."""
    if not payments_on(settings):
        raise ApiError(503, "payments_off", "Payments are not open yet.")
    if body.currency not in plans.currencies(settings):
        raise ApiError(422, "currency_not_available", "You can't pay in that currency yet.")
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
    ref = payments.new_reference()
    amount = plans.price_for(settings, body.days, body.currency)
    db.add(
        Payment(
            user_id=user.id,
            reference=ref,
            days=body.days,
            amount=amount,
            currency=body.currency,
        )
    )
    email = user.email
    await db.commit()  # recorded first: money can never arrive for a payment we do not know
    try:
        url = await gateway.start(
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
    return TopUpOut(reference=ref, pay_url=url)


@router.post("/billing/topup/{reference}/check")
async def check_topup(
    reference: str,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    gateway: payments.Gateway = Depends(get_gateway),  # noqa: B008
) -> TopUpStatus:
    """Back from the payment page: ask the payment company whether it went through."""
    mine = await db.execute(
        select(Payment.id).where(Payment.reference == reference, Payment.user_id == user.id)
    )
    if mine.first() is None:
        raise ApiError(404, "not_found", "Not found.")
    user_id = user.id
    try:
        status = await payments.settle(db, gateway, reference, utcnow(), settings)
    except payments.PaymentError:
        status = "pending"  # not answered yet; asked again by the page and by the worker
    fresh = await db.get(User, user_id, populate_existing=True)
    assert fresh is not None
    return TopUpStatus(status=status, billing=await billing_out(db, fresh, settings))


@router.post("/billing/paystack/webhook")
async def paystack_webhook(
    request: Request,
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    gateway: payments.Gateway = Depends(get_gateway),  # noqa: B008
) -> StatusOut:
    """Paystack saying a payment changed. Only a nudge: the payment is then looked up with them."""
    raw = await request.body()
    signature = request.headers.get("x-paystack-signature", "")
    if not payments.signed_by_paystack(raw, signature, settings):
        raise ApiError(401, "bad_signature", "Not signed.")
    try:
        reference = str(json.loads(raw)["data"]["reference"])
    except (ValueError, KeyError, TypeError):
        return StatusOut(status="ignored")
    try:
        return StatusOut(status=await payments.settle(db, gateway, reference, utcnow(), settings))
    except payments.PaymentError:
        # not a success answer, so Paystack sends it again
        raise ApiError(503, "try_again", "Could not check the payment.") from None
