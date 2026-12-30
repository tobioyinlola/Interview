"""Taking money for the wallet, through Bachs. Nothing a browser or a webhook says is believed:
a top-up reaches the wallet only after Bachs's own API, asked by us, confirms the payment went
through with the amount and currency we asked for."""

import hashlib
import hmac
import logging
import re
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any, Protocol

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import Settings
from app.models import Payment
from app.services import plans
from app.services.events import record_from

log = logging.getLogger("app.payments")
GIVE_UP = timedelta(hours=48)


class PaymentError(Exception):
    """The payment company could not be reached or refused the request."""


@dataclass(frozen=True)
class Page:
    """Where the person pays, and the payment company's own number for it."""

    url: str
    checkout_id: str


class Gateway(Protocol):
    async def start(
        self, *, email: str, amount: int, currency: str, reference: str, back_to: str
    ) -> Page:
        """Begin a payment."""

    async def check(self, checkout_id: str) -> dict[str, Any]:
        """The payment as the company has it: status (open, success, failed or refunded), amount
        (kobo or cents), currency."""

    async def charge(self, charge_id: str) -> dict[str, Any]:
        """The one payment behind a refund or dispute: checkout_id, and refunded when all of it
        went back."""


def minor(amount: Any) -> int:
    """ "5000.00" as kobo or cents. Anything that is not an amount never matches a price."""
    try:
        cents = Decimal(str(amount)) * 100
        return int(cents) if cents == cents.to_integral_value() else -1
    except (ArithmeticError, ValueError):
        return -1


class Bachs:
    """Naira by card, bank transfer or OPay, and cards from other countries. Which of them people
    see is chosen in the Bachs dashboard."""

    def __init__(self, settings: Settings, transport: httpx.AsyncBaseTransport | None = None):
        self._s = settings
        self._transport = transport

    async def _call(self, method: str, path: str, body: Any = None, once: str = "") -> Any:
        key = self._s.bachs_secret_key.get_secret_value()
        headers = {"authorization": f"Bearer {key}"}
        if once:
            headers["idempotency-key"] = once
        # a key only works in its own environment
        base = "https://api.bachs.io" if live(self._s) else "https://sandbox-api.bachs.io"
        try:
            async with httpx.AsyncClient(timeout=15, transport=self._transport) as c:
                r = await c.request(method, f"{base}{path}", json=body, headers=headers)
            out = r.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise PaymentError(type(exc).__name__) from None
        if not isinstance(out, dict):
            raise PaymentError(f"HTTP {r.status_code}")
        if r.status_code >= 400:
            raise PaymentError(f"HTTP {r.status_code} {str(out.get('error_code') or '')[:60]}")
        return out

    async def start(
        self, *, email: str, amount: int, currency: str, reference: str, back_to: str
    ) -> Page:
        out = await self._call(
            "POST",
            "/v1/checkout-sessions",
            {
                "pricing": {
                    "currency": currency,
                    "amount": f"{Decimal(amount) / 100:.2f}",
                    "price_type": "fixed",
                },
                # the page would otherwise open in the currency of wherever it thinks they are
                "billing_currency": currency,
                "customer": {"email": email},
                "reference": reference,
                # paid on our own page: Bachs's page and its thanks carry the account's name
                "ui_mode": "embedded",
                "success_url": back_to,
            },
            once=reference,
        )
        # the secret lets a browser pay this one checkout. After the "#" it stays in the browser.
        secret, checkout_id = str(out.get("client_secret") or ""), str(out.get("checkout_id") or "")
        if not _ID.fullmatch(secret) or not _ID.fullmatch(checkout_id):
            raise PaymentError("no payment page")
        return Page(f"{back_to}#{'live' if live(self._s) else 'test'}.{secret}", checkout_id)

    async def check(self, checkout_id: str) -> dict[str, Any]:
        """The amount here is our price in our currency, whatever currency the person paid in."""
        if not _ID.fullmatch(checkout_id):
            raise PaymentError("no such payment")
        out = await self._call("GET", f"/v1/checkout-sessions/{checkout_id}")
        charge = out.get("charge") or {}
        status = "open"
        if charge.get("status") in _ALL_BACK:
            status = "refunded"
        elif out.get("status") == "completed" and out.get("payment_status") in _PAID:
            status = "success"
        elif out.get("status") in ("expired", "cancelled"):
            status = "failed"
        return {
            "status": status,
            "amount": minor(out.get("amount")),
            "currency": out.get("currency"),
        }

    async def charge(self, charge_id: str) -> dict[str, Any]:
        if not _ID.fullmatch(charge_id):
            raise PaymentError("no such payment")
        out = await self._call("GET", f"/v1/payments/{charge_id}")
        return {
            "checkout_id": out.get("checkout_id"),
            "refunded": out.get("status") in _ALL_BACK,
        }


_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")
_PAID = ("succeeded", "paid")
_ALL_BACK = ("refunded", "auto_refunded")


def live(settings: Settings) -> bool:
    return settings.bachs_secret_key.get_secret_value().startswith("sk_live_")


def payments_on(settings: Settings) -> bool:
    """A sandbox key takes pretend cards, so on the real platform it would give credits away."""
    has_key = bool(settings.bachs_secret_key.get_secret_value())
    return (
        settings.plans_enabled
        and has_key
        and (live(settings) or settings.environment != "production")
    )


def signed_by_bachs(raw: bytes, header: str, settings: Settings) -> bool:
    """The "t=...,v1=..." header: any one of its signatures, as there are two while the secret is
    being changed. How old it is does not matter: a notice only makes us look the payment up, and
    one sent again does nothing twice."""
    secret = settings.bachs_webhook_secret.get_secret_value()
    parts = [p.strip().split("=", 1) for p in header.split(",") if "=" in p]
    at = next((v for k, v in parts if k == "t"), "")
    if not secret or not at:
        return False
    want = hmac.new(secret.encode(), at.encode() + b"." + raw, hashlib.sha256).hexdigest()
    return any(k == "v1" and hmac.compare_digest(want.encode(), v.encode()) for k, v in parts)


async def settle(
    db: AsyncSession, gateway: Gateway, reference: str, now: datetime, settings: Settings
) -> str:
    """Ask the payment company about this top-up and, if it was paid, put it in the wallet once.
    Returns the payment's status: pending, paid or failed."""
    found = (
        await db.execute(select(Payment).where(Payment.reference == reference))
    ).scalar_one_or_none()
    if found is None:
        return "unknown"
    if found.status in ("paid", "refunded"):
        return found.status
    checkout_id = found.checkout_id
    if not checkout_id:
        raise PaymentError("never started")
    await db.rollback()  # hold no lock or connection while waiting for the other side
    seen = await gateway.check(checkout_id)
    pay = (
        await db.execute(
            select(Payment)
            .where(Payment.reference == reference)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).scalar_one()
    if pay.status in ("paid", "refunded"):
        already = pay.status
        await db.rollback()
        return already
    status = str(seen.get("status"))
    if status == "success":
        if seen.get("amount") != pay.amount or seen.get("currency") != pay.currency:
            log.error("payment does not match", extra={"fields": {"payment": str(pay.id)}})
            pay.status = "failed"
        else:
            pay.status, pay.paid_at = "paid", now
            await plans.add_topup(db, pay, now, settings)
    elif status in ("failed", "refunded"):
        pay.status = "failed"
    out, user_id = pay.status, pay.user_id
    paid: dict[str, Any] = {
        "credits": pay.credits,
        "amount": pay.amount / 100,
        "currency": pay.currency,
    }
    await db.commit()
    if out == "paid":
        await record_from(db, "wallet.topped_up", user_id=user_id, **paid)
    return out


async def take_back(
    db: AsyncSession, gateway: Gateway, charge_id: str, now: datetime, *, lost: bool = False
) -> str:
    """The money went back: all of it refunded, or a dispute lost. The credits it bought go too, as
    far as they are still there. A refund of part of it changes nothing."""
    seen = await gateway.charge(charge_id)
    if not (lost or seen["refunded"]) or not seen["checkout_id"]:
        return "ignored"
    pay = (
        await db.execute(
            select(Payment).where(Payment.checkout_id == seen["checkout_id"]).with_for_update()
        )
    ).scalar_one_or_none()
    if pay is None:
        return "unknown"
    if pay.status == "paid":
        taken = await plans.take_topup_back(db, pay, now)
        fields = {"payment": str(pay.id), "credits": taken, "of": pay.credits}
        log.warning("payment returned, credits taken back", extra={"fields": fields})
    pay.status = "refunded"
    await db.commit()
    return "refunded"


async def recheck_open(
    maker: async_sessionmaker[AsyncSession], gateway: Gateway, now: datetime, settings: Settings
) -> None:
    """Top-ups nobody came back from: the person closed the page and no notice arrived."""
    async with maker() as db:
        refs = (
            (
                await db.execute(
                    select(Payment.reference)
                    .where(
                        Payment.status == "pending",
                        Payment.checkout_id.is_not(None),
                        Payment.created_at < now - timedelta(minutes=5),
                        Payment.created_at > now - GIVE_UP,
                    )
                    .order_by(Payment.created_at.desc())
                    .limit(100)
                )
            )
            .scalars()
            .all()
        )
    for ref in refs:
        try:
            async with maker() as db:
                await settle(db, gateway, ref, now, settings)
        except PaymentError:
            continue  # unreachable: asked again next time


def new_reference(credits: int) -> str:
    """Unique, and readable: the payment page shows it as what is being bought."""
    return f"RoleQuiver-{credits}-credits-{uuid.uuid4().hex[:16]}"
