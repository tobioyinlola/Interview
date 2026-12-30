"""Credits: how many applications go out, how credits are used and returned, how money gets in, and that one person cannot hold several allowances."""

import asyncio
import hashlib
import hmac
import json
import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import func, select, update

from app.autoapply import outbox, pipeline
from app.autoapply.adapters import AdapterError
from app.config import Settings
from app.models import (
    Application,
    Note,
    Payment,
    SubmissionAttempt,
    User,
    Wallet,
    WalletEntry,
)
from app.routers.billing import get_gateway
from app.services import payments, plans
from app.services.notify import Notifier
from app.workers.context import WorkerContext
from app.workers.handlers import billing as handler

from .conftest import CV, job, start

S = Settings(environment="local")  # type: ignore[call-arg]
KEY = "sk_sandbox_x"
HOOK_KEY = "whsec_x"


class FakeGateway:
    """The payment company: what it says about each payment is set by the test."""

    def __init__(self) -> None:
        self.started: list[dict] = []
        self.answers: dict[str, dict] = {}
        self.down = False

    async def start(self, **kw) -> payments.Page:
        if self.down:
            raise payments.PaymentError("down")
        self.started.append(kw)
        return payments.Page("https://checkout.example.com/x", f"chk_{kw['reference']}")

    async def check(self, checkout_id: str) -> dict:
        if self.down:
            raise payments.PaymentError("down")
        return self.answers.get(checkout_id.removeprefix("chk_"), {"status": "open"})

    async def charge(self, charge_id: str) -> dict:
        ref = charge_id.removeprefix("ch_")
        back = self.answers.get(ref, {}).get("status") == "refunded"
        return {"checkout_id": f"chk_{ref}", "refunded": back}

    def pay(self, reference: str, paid: int, **over) -> None:
        self.answers[reference] = {
            "status": "success", "amount": paid, "currency": "NGN", **over,
        }  # fmt: skip


@pytest.fixture(autouse=True)
def plans_on(settings, monkeypatch):
    settings.plans_enabled = True
    settings.bachs_secret_key = SecretStr(KEY)
    settings.bachs_webhook_secret = SecretStr(HOOK_KEY)
    monkeypatch.setattr(pipeline, "fit_settings", lambda: settings)


@pytest.fixture(autouse=True)
def gateway(app) -> FakeGateway:
    g = FakeGateway()
    app.dependency_overrides[get_gateway] = lambda: g
    return g


async def me(maker, email="ada@example.com") -> uuid.UUID:
    async with maker() as db:
        return (await db.execute(select(User.id).where(User.email == email))).scalar_one()


async def topup(c, gateway, credits=50, currency="NGN") -> dict:
    r = await c.post("/api/billing/topup", json={"credits": credits, "currency": currency})
    assert r.status_code == 201, r.text
    ref = r.json()["reference"]
    gateway.pay(ref, gateway.started[-1]["amount"], currency=currency)
    return (await c.post(f"/api/billing/topup/{ref}/check")).json()


async def entries(maker) -> list[tuple[str, int, int]]:
    async with maker() as db:
        rows = await db.execute(select(WalletEntry).order_by(WalletEntry.created_at))
        return [(e.kind, e.amount, e.credits) for e in rows.scalars()]


async def held(maker, uid) -> tuple[int, int]:
    """The balance, and what the history adds up to. They must always be the same."""
    async with maker() as db:
        lines = await db.execute(
            select(func.coalesce(func.sum(WalletEntry.credits), 0)).where(
                WalletEntry.user_id == uid
            )
        )
        return await plans.balance(db, uid), int(lines.scalar_one())


# ------------------------------------------------------------------ price


def test_the_packs_on_sale() -> None:
    assert plans.packs(S, "NGN") == {50: 500_000, 110: 1_000_000, 250: 2_100_000}
    assert plans.packs(S, "USD") == {50: 500, 110: 1000, 250: 2100}


# ------------------------------------------------------------------ the limit


async def test_the_limit_is_the_free_ones_and_what_credits_cover(
    ada, maker, gateway, clock, settings
) -> None:
    await start(ada, daily_application_cap=10)
    uid, today = await me(maker), clock.now.date()
    async with maker() as db:
        assert await plans.daily_limit(db, uid, 10, today, settings) == 3
        assert await plans.daily_limit(db, uid, 2, today, settings) == 2  # their own choice holds
    out = await topup(ada, gateway)
    assert out["status"] == "paid" and out["billing"]["credits"] == 50
    assert out["billing"]["daily_applications"] == 20
    # credits never change the limit someone chose for themselves
    assert (await ada.get("/api/autoapply/dashboard")).json()["usage"]["applications_cap"] == 10


async def test_a_limit_that_would_leave_credits_unused_goes_up(ada, gateway) -> None:
    await start(ada, daily_application_cap=2)
    await topup(ada, gateway)
    assert (await ada.get("/api/autoapply/dashboard")).json()["usage"]["applications_cap"] == 10


# ------------------------------------------------------------------ using credits


async def test_three_are_free_and_each_one_after_that_uses_a_credit(
    ada, maker, discovery_source, form, tick, gateway
) -> None:
    discovery_source.postings = [job(i) for i in range(1, 7)]
    await start(ada, daily_application_cap=10)
    uid = await me(maker)
    await tick()
    await tick()
    assert form.calls == 3
    await topup(ada, gateway)
    await tick()
    assert form.calls == 6
    assert await held(maker, uid) == (47, 47)
    lines = (await ada.get("/api/billing/history")).json()
    assert sorted((x["kind"], x["credits"]) for x in lines) == [("topup", 50), ("used", -3)]


async def test_the_free_ones_last_seven_days_from_sign_up(
    ada, maker, discovery_source, form, tick, gateway, clock, settings, sender, monkeypatch
) -> None:
    settings.free_application_days = 7  # for good unless this is set
    await start(ada, daily_application_cap=10)
    uid = await me(maker)

    async def plan() -> tuple[int, int, int]:
        b = (await ada.get("/api/billing")).json()
        return b["free_daily_applications"], b["free_days_left"], b["daily_applications"]

    async def today() -> tuple[int, int, int]:
        async with maker() as db:
            day = clock.now.date()
            return (
                await plans.free_today(db, uid, day, settings),
                await plans.free_days_left(db, uid, day, settings),
                await plans.daily_limit(db, uid, 10, day, settings),
            )

    assert await plan() == (3, 7, 3)  # signed up just now
    monkeypatch.setattr(plans, "FREE_DAYS_SINCE", clock.now.date() - timedelta(days=30))
    async with maker() as db:
        await db.execute(update(User).values(created_at=clock.now))
        await db.commit()
    began = clock.now
    assert await today() == (3, 7, 3)
    clock.now = began + timedelta(days=3)  # they count even when nothing has been sent
    assert await today() == (3, 4, 3)
    discovery_source.postings = [job(i) for i in range(1, 12)]
    await tick()
    assert form.calls == 3
    clock.now = began + timedelta(days=6)
    assert await today() == (3, 1, 3)
    clock.now = began + timedelta(days=7)
    assert await today() == (0, 0, 0)
    await tick()
    assert form.calls == 3  # nothing more goes out for free
    async with maker() as db:  # and it is said once, by email
        assert await plans.free_days_over(db, clock.now - timedelta(days=1), settings, 9) == []
        assert await plans.free_days_over(db, clock.now, settings, 9) == [uid]
        await db.execute(update(User).values(created_at=clock.now - timedelta(days=400)))
        await db.commit()
    ctx = WorkerContext(maker, settings, extra={"gateway": gateway})
    ctx.extra["notifier"] = Notifier(maker, settings, sender)
    for _ in range(2):
        await handler.look_after_wallets(ctx, None)  # type: ignore[arg-type]
    kinds = [m.kind for m in sender.messages]
    assert kinds.count("free_days_over") == 1 and "wallet_low" not in kinds
    # an account older than the limit had its days start when the limit came in
    monkeypatch.setattr(plans, "FREE_DAYS_SINCE", clock.now.date())
    assert await today() == (3, 7, 3)
    monkeypatch.setattr(plans, "FREE_DAYS_SINCE", clock.now.date() - timedelta(days=30))
    await topup(ada, gateway)
    async with maker() as db:
        assert await plans.daily_limit(db, uid, 10, clock.now.date(), settings) == 10
        assert await plans.free_today(db, uid, clock.now.date(), settings) == 0


async def test_it_stops_when_the_credits_run_out(
    ada, maker, discovery_source, form, tick, gateway, settings, monkeypatch
) -> None:
    monkeypatch.setattr(settings, "credit_packs_kobo", "2:500000")
    discovery_source.postings = [job(i) for i in range(1, 9)]
    await start(ada, daily_application_cap=10)
    await topup(ada, gateway, 2)
    for _ in range(3):
        await tick()
    assert form.calls == 5
    assert await held(maker, await me(maker)) == (0, 0)
    assert (await ada.get("/api/autoapply/dashboard")).json()["usage"]["applications_cap"] == 5


@pytest.mark.parametrize("what", ["failed", "cancelled"])
async def test_a_credit_comes_back_when_nothing_was_sent(
    ada, maker, discovery_source, form, tick, gateway, settings, monkeypatch, what
) -> None:
    monkeypatch.setattr(settings, "free_daily_applications", 0)  # every one needs a credit
    discovery_source.postings = [job(1)]
    await start(ada, daily_application_cap=10)
    await topup(ada, gateway)
    broken = AdapterError(
        "form_error" if what == "failed" else "timeout", "no", transient=what == "cancelled"
    )
    monkeypatch.setattr(form, "submit", AsyncMock(side_effect=broken))
    await tick()
    uid = await me(maker)
    async with maker() as db:
        tries = (await db.execute(select(SubmissionAttempt))).scalars().all()
    assert tries and all(a.state == what and not a.credit for a in tries)
    assert await held(maker, uid) == (50, 50)
    kinds = [k for k, _, _ in await entries(maker)]
    assert kinds.count("used") == kinds.count("back") == len(tries)
    # the person sees no line for something that cost nothing
    lines = (await ada.get("/api/billing/history")).json()
    assert [x["kind"] for x in lines] == ["topup"]


async def test_an_unclear_one_keeps_its_credit_until_the_person_says_it_did_not_go(
    ada, maker, discovery_source, form, tick, gateway, settings, monkeypatch, clock
) -> None:
    monkeypatch.setattr(settings, "free_daily_applications", 0)
    discovery_source.postings = [job(1)]
    await start(ada, daily_application_cap=10)
    await topup(ada, gateway)
    monkeypatch.setattr(form, "submit", AsyncMock(side_effect=AdapterError("ambiguous", "?")))
    await tick()
    uid = await me(maker)
    assert await held(maker, uid) == (49, 49)
    async with maker() as db:
        app = (await db.execute(select(Application))).scalar_one()
        await outbox.resolve_by_candidate(db, app, sent=False, now=clock.now)
    assert await held(maker, uid) == (50, 50)


async def test_the_last_credit_cannot_be_used_twice_or_returned_twice(
    ada, maker, gateway, clock, settings, monkeypatch
) -> None:
    monkeypatch.setattr(settings, "credit_packs_kobo", "1:500000")
    monkeypatch.setattr(settings, "free_daily_applications", 0)
    await topup(ada, gateway, 1)
    uid = await me(maker)

    async def take() -> SubmissionAttempt:
        a = SubmissionAttempt(id=uuid.uuid4(), user_id=uid, local_day=clock.now.date())
        async with maker() as db:
            await plans.cover(db, a, clock.now, settings)
            await db.commit()
        return a

    both = await asyncio.gather(*(take() for _ in range(5)))
    paid = [a for a in both if a.credit]
    assert len(paid) == 1 and await held(maker, uid) == (0, 0)
    async with maker() as db:
        await plans.give_back(db, paid[0], clock.now)
        await plans.give_back(db, paid[0], clock.now)
        await db.commit()
    assert await held(maker, uid) == (1, 1)


async def test_paying_in_dollars_buys_the_same_credits(ada, gateway) -> None:
    b = (await ada.get("/api/billing")).json()
    assert [p["currency"] for p in b["prices"]] == ["NGN", "USD"] and b["currency"] is None
    out = await topup(ada, gateway, 110, "USD")
    assert (gateway.started[0]["amount"], gateway.started[0]["currency"]) == (1000, "USD")
    assert out["status"] == "paid" and out["billing"]["credits"] == 110
    assert out["billing"]["currency"] == "USD"  # offered first next time
    await topup(ada, gateway, 50)  # both kinds of money add up, because the wallet holds credits
    assert (await ada.get("/api/billing")).json()["credits"] == 160
    lines = (await ada.get("/api/billing/history")).json()
    assert [(x["amount"], x["currency"], x["credits"]) for x in lines] == [
        (500_000, "NGN", 50), (1000, "USD", 110),
    ]  # fmt: skip


async def test_the_dollar_price_cannot_be_paid_in_naira(ada, gateway) -> None:
    body = {"credits": 50, "currency": "USD"}
    ref = (await ada.post("/api/billing/topup", json=body)).json()["reference"]
    gateway.pay(ref, 500, currency="NGN")  # 5 naira
    out = (await ada.post(f"/api/billing/topup/{ref}/check")).json()
    assert out["status"] == "failed" and out["billing"]["credits"] == 0


async def test_a_currency_that_is_switched_off_is_not_offered(ada, settings, monkeypatch) -> None:
    monkeypatch.setattr(settings, "pay_currencies", "NGN")
    assert len((await ada.get("/api/billing")).json()["prices"]) == 1
    r = await ada.post("/api/billing/topup", json={"credits": 50, "currency": "USD"})
    assert r.status_code == 422


async def test_an_email_goes_out_once_at_ten_credits_and_once_at_none(
    ada, maker, gateway, clock, settings, sender
) -> None:
    await start(ada)
    await topup(ada, gateway)
    uid = await me(maker)
    ctx = WorkerContext(maker, settings, extra={"gateway": gateway})
    ctx.extra["notifier"] = Notifier(maker, settings, sender)

    async def told(left: int) -> list[str]:
        async with maker() as db:
            await db.execute(update(Wallet).where(Wallet.user_id == uid).values(credits=left))
            await db.commit()
        for _ in range(2):  # and again five minutes later
            await handler.look_after_wallets(ctx, None)  # type: ignore[arg-type]
        return [m.subject for m in sender.messages if m.kind == "wallet_low"]

    assert await told(11) == []
    assert await told(9) == ["9 credits left"]
    assert await told(4) == ["9 credits left"]
    assert await told(0) == ["9 credits left", "You're out of credits"]
    await topup(ada, gateway)  # topping up starts the reminders again
    assert (await told(10))[-1] == "10 credits left"


# ------------------------------------------------------------------ money


async def test_only_the_packs_on_sale_can_be_bought(ada, gateway) -> None:
    for n in (0, 1, 51, 100_000):
        assert (await ada.post("/api/billing/topup", json={"credits": n})).status_code == 422
    assert gateway.started == []


async def notice(client, kind: str, data: dict, key: str = HOOK_KEY, extra: str = ""):  # type: ignore[no-untyped-def]
    """What Bachs sends: signed over the time and the exact body, and no header of ours."""
    client.headers.pop("x-requested-with", None)
    raw = json.dumps({"id": "evt_1", "type": kind, "data": data}).encode()
    sig = hmac.new(key.encode(), b"1700000000." + raw, hashlib.sha256).hexdigest()
    head = {"x-bachs-signature-v2": f"t=1700000000,{extra}v1={sig}"}
    return await client.post("/api/billing/bachs/webhook", content=raw, headers=head)


async def test_only_a_notice_signed_with_our_secret_is_read(ada, settings, new_client) -> None:
    async with new_client() as c:
        assert (await notice(c, "x", {}, key="another")).status_code == 401
        assert (await c.post("/api/billing/bachs/webhook", content=b"{}")).status_code == 401
        # two signatures while the secret is being changed: ours may be the second
        assert (await notice(c, "x", {}, extra=f"v1={'0' * 64},")).json()["status"] == "ignored"
        assert (await notice(c, "checkout.completed", {"reference": "im-nope"})).json() == {
            "status": "unknown"
        }
        settings.bachs_webhook_secret = SecretStr("")
        assert (await notice(c, "x", {}, key="")).status_code == 401


@pytest.mark.parametrize("kind", ["refund.paid", "dispute.lost"])
async def test_money_that_went_back_takes_its_credits_along_once(
    ada, maker, gateway, new_client, kind
) -> None:
    await start(ada)
    await topup(ada, gateway, 110)
    ref = gateway.started[0]["reference"]
    uid = await me(maker)
    async with maker() as db:  # ten were used already
        await db.execute(update(Wallet).values(credits=100))
        db.add(WalletEntry(user_id=uid, kind="used", credits=-10, reference="t"))
        await db.commit()
    data = {"charge_id": f"ch_{ref}", "reference": None}
    async with new_client() as bachs:
        if kind == "refund.paid":  # only part of it went back: nothing is taken
            assert (await notice(bachs, kind, data)).json()["status"] == "ignored"
            assert (await held(maker, uid))[0] == 100
            gateway.pay(ref, 1_000_000, status="refunded")
        else:  # the bank only asking a question is not a loss
            r = await notice(bachs, kind, {**data, "inquiry": True})
            assert r.json()["status"] == "ignored"
        for _ in range(2):
            assert (await notice(bachs, kind, data)).json()["status"] == "refunded"
        # and a late notice of the first payment does not put them back
        gateway.pay(ref, 1_000_000)
        r = await notice(bachs, "checkout.completed", {"reference": ref})
        assert r.json()["status"] == "refunded"
    assert await held(maker, uid) == (0, 0)
    lines = (await ada.get("/api/billing/history")).json()
    assert ("refund", -100) in [(x["kind"], x["credits"]) for x in lines]


async def test_the_payment_pages_own_number_finds_the_payment(ada, gateway) -> None:
    ref = (await ada.post("/api/billing/topup", json={"credits": 50})).json()["reference"]
    gateway.pay(ref, 500_000)
    assert (await ada.post(f"/api/billing/topup/chk_{ref}/check")).json()["status"] == "paid"


async def test_naira_first_in_nigeria_and_dollars_elsewhere(ada, maker, gateway) -> None:
    async def first(country):  # type: ignore[no-untyped-def]
        async with maker() as db:
            await db.execute(update(User).values(country=country))
            await db.commit()
        return (await ada.get("/api/billing")).json()["currency"]

    assert [await first(c) for c in ("Nigeria", "Germany", None)] == ["NGN", "USD", None]
    await topup(ada, gateway, 50, "USD")
    assert await first("Nigeria") == "USD"  # what they paid in before


def bachs(answers: dict, seen: list, key: str = KEY) -> payments.Bachs:
    def handle(r: httpx.Request) -> httpx.Response:
        seen.append(r)
        code, body = answers[r.url.path]
        return httpx.Response(code, json=body)

    s = Settings(environment="local", bachs_secret_key=key)  # type: ignore[call-arg,arg-type]
    return payments.Bachs(s, httpx.MockTransport(handle))


async def test_what_bachs_is_asked_for() -> None:
    seen: list[httpx.Request] = []
    page = {"checkout_id": "chk_1", "client_secret": "s3cret", "checkout_url": None}
    path = "/v1/checkout-sessions"
    buy = {"email": "a@b.co", "reference": "im-1", "back_to": "https://x.co/pay"}
    g = bachs({path: (201, page)}, seen)
    got = await g.start(amount=2150, currency="USD", **buy)
    assert got == payments.Page("https://x.co/pay#test.s3cret", "chk_1")
    body = json.loads(seen[0].content)
    assert body["ui_mode"] == "embedded"  # our own page, never one with the account's name
    assert body["pricing"] == {"currency": "USD", "amount": "21.50", "price_type": "fixed"}
    assert (body["reference"], body["customer"]) == ("im-1", {"email": "a@b.co"})
    assert body["billing_currency"] == "USD"  # wherever they are, it opens in what they picked
    assert seen[0].headers["idempotency-key"] == "im-1"
    assert seen[0].url.host == "sandbox-api.bachs.io"
    paid = await bachs({path: (201, page)}, seen, "sk_live_x").start(
        amount=1, currency="NGN", **buy
    )
    assert paid.url == "https://x.co/pay#live.s3cret"
    assert seen[1].url.host == "api.bachs.io"
    for bad in ((422, {"error_code": "ACCOUNT_NOT_ACTIVATED"}), (201, {}), (500, [])):
        with pytest.raises(payments.PaymentError):
            await bachs({path: bad}, seen).start(amount=1, currency="NGN", **buy)


@pytest.mark.parametrize(
    ("said", "status"),
    [
        ({"status": "open", "payment_status": "processing"}, "open"),
        ({"status": "completed", "payment_status": "succeeded"}, "success"),
        ({"status": "completed", "payment_status": "processing"}, "open"),
        ({"status": "expired"}, "failed"),
        ({"status": "cancelled"}, "failed"),
        (
            {
                "status": "completed", "payment_status": "succeeded",
                "charge": {"status": "auto_refunded"},
            },
            "refunded",
        ),
    ],
)  # fmt: skip
async def test_how_bachs_answers_are_read(said, status) -> None:
    # paid in pounds: the price is still ours, in our currency
    out = {"amount": "10.00", "currency": "USD", "charge": {"status": "succeeded"}, **said}
    g = bachs({"/v1/checkout-sessions/chk_1": (200, out)}, [])
    assert await g.check("chk_1") == {"status": status, "amount": 1000, "currency": "USD"}
    with pytest.raises(payments.PaymentError):
        await g.check("../accounts")


def test_amounts_are_read_exactly() -> None:
    assert [payments.minor(x) for x in ("5000.00", "21.5", "0.07")] == [500_000, 2150, 7]
    assert [payments.minor(x) for x in ("1.005", None, "NaN", "x", "Infinity")] == [-1] * 5


def test_a_sandbox_key_never_sells_on_the_real_platform() -> None:
    def on(environment: str, key: str) -> bool:
        s = Settings(environment=environment, plans_enabled=True, bachs_secret_key=key)  # type: ignore
        return payments.payments_on(s)

    assert on("local", KEY) and on("production", "sk_live_x")
    assert not on("production", KEY) and not on("production", "")


async def test_a_payment_is_added_once_however_often_it_is_reported(
    ada, maker, gateway, new_client
) -> None:
    ref = (await ada.post("/api/billing/topup", json={"credits": 110})).json()["reference"]
    assert gateway.started[0]["amount"] == 1_000_000
    assert ref.startswith("RoleQuiver-110-credits-")  # what the payment page says is bought
    r = await ada.post(f"/api/billing/topup/{ref}/check")
    assert r.json()["status"] == "pending" and r.json()["billing"]["credits"] == 0
    gateway.pay(ref, 1_000_000)
    kinds = ("checkout.completed", "collection.succeeded")
    async with new_client() as bachs:
        rs = await asyncio.gather(
            *(notice(bachs, k, {"reference": ref}) for k in kinds),
            ada.post(f"/api/billing/topup/{ref}/check"),
        )
    assert [r.status_code for r in rs] == [200, 200, 200]
    assert (await ada.get("/api/billing")).json()["credits"] == 110
    assert await entries(maker) == [("topup", 1_000_000, 110)]


@pytest.mark.parametrize("lie", [{"amount": 100}, {"currency": "GHS"}, {"status": "failed"}])
async def test_a_payment_that_does_not_match_adds_nothing(ada, gateway, lie) -> None:
    ref = (await ada.post("/api/billing/topup", json={"credits": 50})).json()["reference"]
    gateway.pay(ref, 500_000, **lie)
    out = (await ada.post(f"/api/billing/topup/{ref}/check")).json()
    assert out["status"] == "failed" and out["billing"]["credits"] == 0


async def test_someone_elses_payment_cannot_be_looked_up(ada, gateway, new_client, sign_in) -> None:
    ref = (await ada.post("/api/billing/topup", json={"credits": 50})).json()["reference"]
    async with new_client() as other:
        await sign_in(other, "other@example.com")
        assert (await other.post(f"/api/billing/topup/{ref}/check")).status_code == 404


async def test_a_payment_whose_page_was_closed_is_found_by_the_worker(
    ada, maker, gateway, settings
) -> None:
    ref = (await ada.post("/api/billing/topup", json={"credits": 50})).json()["reference"]
    gateway.pay(ref, 500_000)
    async with maker() as db:
        await db.execute(
            update(Payment).values(created_at=datetime.now(UTC) - timedelta(minutes=10))
        )
        await db.commit()
    await payments.recheck_open(maker, gateway, datetime.now(UTC), settings)
    assert (await ada.get("/api/billing")).json()["credits"] == 50


async def test_without_a_key_nobody_can_pay_and_the_app_says_so(ada, settings) -> None:
    settings.bachs_secret_key = SecretStr("")
    assert (await ada.get("/api/billing")).json()["payments_enabled"] is False
    assert (await ada.post("/api/billing/topup", json={"credits": 50})).status_code == 503


async def test_the_payment_company_being_down_is_said_plainly(ada, gateway) -> None:
    gateway.down = True
    r = await ada.post("/api/billing/topup", json={"credits": 50})
    assert r.status_code == 502 and r.json()["error"]["code"] == "payment_unavailable"


# ------------------------------------------------------------------ one person, one allowance

LONG_CV = CV + (
    " Ran discovery with forty merchants, set pricing, launched card payouts in three countries,"
    " rebuilt the dispute flow with support and risk, and coached four junior product managers."
)


async def second_account(
    new_client, sign_in, maker, email, cv, facts=None, ref=None, ref_sender=None
):  # type: ignore[no-untyped-def]
    c = new_client()
    client = await c.__aenter__()
    if ref:
        await client.post("/api/auth/request-link", json={"email": email, "ref": ref})
        token = ref_sender.token_for(email)
        await client.post("/api/auth/verify", json={"token": token})
    else:
        await sign_in(client, email)
    async with maker() as db:
        uid = (await db.execute(select(User.id).where(User.email == email))).scalar_one()
        db.add(Note(user_id=uid, content=cv, role="PM"))
        await db.commit()
    from .conftest import FACTS, PROFILE

    data = {**FACTS, "links": [], "contact": {**FACTS["contact"], "phone": ""}, **(facts or {})}
    await client.put("/api/autoapply/profile", json=PROFILE)
    await client.put("/api/autoapply/facts", json={"data": data, "verified": True})
    r = await client.post(
        "/api/autoapply/campaign/enable", json={"policy_version": "2026-12", "accept": True}
    )
    await c.__aexit__(None, None, None)
    return r


OTHER_CV = " ".join(f"nurse ward shift patient care team {w}" for w in "abcdefghij") + " lagos"


@pytest.mark.parametrize(
    ("cv", "facts"),
    [
        (LONG_CV.replace("ada@example.com", "ada.two@example.org"), None),  # the same CV
        (OTHER_CV, {"contact": {"name": "A", "email": "z@x.com", "phone": "0801 234 5678"}}),
        (OTHER_CV, {"links": ["https://www.linkedin.com/in/AdaOkoye/"]}),
    ],
    ids=["same CV", "same phone", "same LinkedIn"],
)
async def test_the_same_person_cannot_run_a_second_account(
    ada, maker, new_client, sign_in, cv, facts
) -> None:
    async with maker() as db:
        await db.execute(update(Note).values(content=LONG_CV))
        await db.commit()
    await start(ada)
    r = await second_account(new_client, sign_in, maker, "ada.two@example.org", cv, facts)
    assert r.status_code == 409 and r.json()["error"]["code"] == "another_account"


async def test_a_different_person_is_not_stopped(ada, maker, new_client, sign_in) -> None:
    await start(ada)
    r = await second_account(new_client, sign_in, maker, "bola@example.org", OTHER_CV)
    assert r.status_code == 201, r.text


async def test_a_friend_counts_on_starting_and_the_inviter_is_told(
    ada, maker, new_client, sign_in, sender
) -> None:
    code = (await ada.get("/api/billing")).json()["referral_code"]
    r = await second_account(
        new_client, sign_in, maker, "bola@example.org", OTHER_CV, ref=code, ref_sender=sender
    )  # fmt: skip
    assert r.status_code == 201, r.text
    b = (await ada.get("/api/billing")).json()
    assert (b["referrals_qualified"], b["referrals_pending"], b["referrals_held"]) == (1, 0, 0)
    assert [m.to for m in sender.messages if m.kind == "friend_joined"] == ["ada@example.com"]


async def test_the_inviter_on_a_second_phone_with_the_same_cv_is_held(
    ada, maker, new_client, sign_in, sender
) -> None:
    async with maker() as db:
        await db.execute(update(Note).values(content=LONG_CV))
        await db.commit()
    code = (await ada.get("/api/billing")).json()["referral_code"]
    # the inviter never started Auto-Apply, so nothing blocks the second account itself
    r = await second_account(
        new_client, sign_in, maker, "ada.two@example.org", LONG_CV, ref=code, ref_sender=sender
    )
    assert r.status_code == 201, r.text
    b = (await ada.get("/api/billing")).json()
    assert (b["referrals_qualified"], b["referrals_held"]) == (0, 1)
    assert "friend_joined" not in [m.kind for m in sender.messages]


# ------------------------------------------------------------------ the code at sign-up


async def test_a_wrong_code_is_said_at_sign_up_and_a_right_one_is_kept(
    ada, new_client, sender
) -> None:
    body = {
        "email": "new@example.org", "password": "Correct-horse-9battery", "full_name": "New Person",
    }  # fmt: skip
    async with new_client() as c:
        r = await c.post("/api/auth/signup", json={**body, "ref": "nosuch99"})
        assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_referral_code"
        code = (await ada.get("/api/billing")).json()["referral_code"]
        r = await c.post("/api/auth/signup", json={**body, "ref": f" {code.upper()} "})
        assert r.status_code == 202, r.text
        await c.post("/api/auth/verify", json={"token": sender.token_for("new@example.org")})
    assert (await ada.get("/api/billing")).json()["referrals_pending"] == 1
