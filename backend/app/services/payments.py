"""Taking money for the wallet, through Paystack. Nothing a browser or a webhook says is believed:
a top-up reaches the wallet only after Paystack's own API, asked by us, confirms the payment went
through with the amount and currency we asked for."""

import hashlib
import hmac
import logging
import uuid
from datetime import datetime, timedelta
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


class Gateway(Protocol):
    async def start(
        self, *, email: str, amount: int, currency: str, reference: str, back_to: str
    ) -> str:
        """Begin a payment and return the page where the person pays."""

    async def check(self, reference: str) -> dict[str, Any]:
        """The payment as the company has it: status, amount (kobo or cents), currency."""


class Paystack:
    def __init__(self, settings: Settings, transport: httpx.AsyncBaseTransport | None = None):
        self._s = settings
        self._transport = transport

    async def _call(self, method: str, path: str, body: Any = None) -> dict[str, Any]:
        key = self._s.paystack_secret_key.get_secret_value()
        try:
            async with httpx.AsyncClient(timeout=15, transport=self._transport) as c:
                r = await c.request(
                    method,
                    f"{self._s.paystack_url}{path}",
                    json=body,
                    headers={"authorization": f"Bearer {key}"},
                )
            out = r.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise PaymentError(type(exc).__name__) from None
        if r.status_code >= 400 or not isinstance(out, dict) or not out.get("status"):
            raise PaymentError(f"HTTP {r.status_code}")
        data = out.get("data")
        return data if isinstance(data, dict) else {}

    async def start(
        self, *, email: str, amount: int, currency: str, reference: str, back_to: str
    ) -> str:
        data = await self._call(
            "POST",
            "/transaction/initialize",
            {
                "email": email,
                "amount": amount,
                "currency": currency,
                "reference": reference,
                "callback_url": back_to,
            },
        )
        url = str(data.get("authorization_url") or "")
        if not url.startswith("https://"):
            raise PaymentError("no payment page")
        return url

    async def check(self, reference: str) -> dict[str, Any]:
        return await self._call("GET", f"/transaction/verify/{reference}")


def signed_by_paystack(raw: bytes, signature: str, settings: Settings) -> bool:
    key = settings.paystack_secret_key.get_secret_value()
    if not key:
        return False
    want = hmac.new(key.encode(), raw, hashlib.sha512).hexdigest()
    return hmac.compare_digest(want.encode(), signature.encode())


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
    if found.status == "paid":
        return "paid"
    await db.rollback()  # hold no lock or connection while waiting for the other side
    seen = await gateway.check(reference)
    pay = (
        await db.execute(
            select(Payment)
            .where(Payment.reference == reference)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).scalar_one()
    if pay.status == "paid":
        await db.rollback()
        return "paid"
    status = str(seen.get("status"))
    if status == "success":
        if seen.get("amount") != pay.amount or seen.get("currency") != pay.currency:
            log.error("payment does not match", extra={"fields": {"payment": str(pay.id)}})
            pay.status = "failed"
        else:
            pay.status, pay.paid_at = "paid", now
            await plans.add_topup(db, pay, now, settings)
    elif status in ("failed", "reversed"):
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
            continue  # not started on their side, or unreachable: asked again next time


def new_reference() -> str:
    return f"im-{uuid.uuid4().hex}"
