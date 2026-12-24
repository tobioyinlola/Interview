"""Free and Pro: how many applications go out, how days are taken from the wallet, how money gets
in, and that one person cannot hold several allowances."""

import asyncio
import hashlib
import hmac
import json
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select, update

from app.autoapply import pipeline
from app.config import Settings
from app.models import Note, Payment, User, Wallet, WalletEntry
from app.routers.billing import get_gateway
from app.services import payments, plans
from app.services.notify import Notifier
from app.workers.context import WorkerContext
from app.workers.handlers import billing as handler

from .conftest import CV, job, start

S = Settings(environment="local")  # type: ignore[call-arg]
KEY = "sk_test_x"


class FakeGateway:
    """The payment company: what it says about each payment is set by the test."""

    def __init__(self) -> None:
        self.started: list[dict] = []
        self.answers: dict[str, dict] = {}
        self.down = False

    async def start(self, **kw) -> str:
        if self.down:
            raise payments.PaymentError("down")
        self.started.append(kw)
        return "https://checkout.example.com/x"

    async def check(self, reference: str) -> dict:
        if self.down:
            raise payments.PaymentError("down")
        return self.answers.get(reference, {"status": "abandoned"})

    def pay(self, reference: str, paid: int, **over) -> None:
        self.answers[reference] = {
            "status": "success", "amount": paid, "currency": "NGN", **over,
        }  # fmt: skip


@pytest.fixture(autouse=True)
def plans_on(settings, monkeypatch):
    settings.plans_enabled = True
    settings.paystack_secret_key = type(settings.paystack_secret_key)(KEY)
    monkeypatch.setattr(pipeline, "fit_settings", lambda: settings)


@pytest.fixture(autouse=True)
def gateway(app) -> FakeGateway:
    g = FakeGateway()
    app.dependency_overrides[get_gateway] = lambda: g
    return g


async def me(maker, email="ada@example.com") -> uuid.UUID:
    async with maker() as db:
        return (await db.execute(select(User.id).where(User.email == email))).scalar_one()


async def topup(c, gateway, days=7, currency="NGN") -> dict:
    r = await c.post("/api/billing/topup", json={"days": days, "currency": currency})
    assert r.status_code == 201, r.text
    ref = r.json()["reference"]
    gateway.pay(ref, gateway.started[-1]["amount"], currency=currency)
    return (await c.post(f"/api/billing/topup/{ref}/check")).json()


async def entries(maker) -> list[tuple[str, int, int]]:
    async with maker() as db:
        rows = await db.execute(select(WalletEntry).order_by(WalletEntry.created_at))
        return [(e.kind, e.amount, e.days) for e in rows.scalars()]


# ------------------------------------------------------------------ price


def test_the_price_for_each_length() -> None:
    assert [plans.price_for(S, d, "NGN") for d in (7, 14, 30)] == [500_000, 1_000_000, 2_143_000]
    assert [plans.price_for(S, d, "USD") for d in (7, 14, 30)] == [500, 1000, 2150]


# ------------------------------------------------------------------ the limit


async def test_free_is_three_a_day_and_pro_twenty(ada, maker, gateway, clock, settings) -> None:
    await start(ada, daily_application_cap=10)
    uid, today = await me(maker), clock.now.date()
    async with maker() as db:
        assert await plans.daily_limit(db, uid, 10, today, settings) == 3
        assert await plans.daily_limit(db, uid, 2, today, settings) == 2  # their own choice holds
    assert (await ada.get("/api/autoapply/dashboard")).json()["usage"]["applications_cap"] == 3
    out = await topup(ada, gateway)
    assert out["status"] == "paid" and out["billing"]["plan"] == "pro"
    # they paid for twenty, so their own limit goes up with it
    assert (await ada.get("/api/autoapply/dashboard")).json()["usage"]["applications_cap"] == 20


async def test_only_three_are_really_sent_on_free_and_the_rest_after_paying(
    ada, discovery_source, form, tick, gateway
) -> None:
    discovery_source.postings = [job(i) for i in range(1, 7)]
    await start(ada, daily_application_cap=10)
    await tick()
    await tick()
    assert form.calls == 3
    await topup(ada, gateway)
    await tick()
    assert form.calls == 6


# ------------------------------------------------------------------ days


async def test_a_day_is_taken_once_per_local_day_and_only_while_it_is_on(
    ada, maker, gateway, clock
) -> None:
    await start(ada)
    await topup(ada, gateway)
    uid, now = await me(maker), clock.now

    async def take(at):  # type: ignore[no-untyped-def]
        async with maker() as db:
            return await plans.take_day(db, uid, at)

    assert await take(now) == 7  # the day they paid is not charged
    assert await take(now + timedelta(hours=2)) is None
    # two workers at the same moment take one day, not two
    both = await asyncio.gather(take(now + timedelta(days=1)), take(now + timedelta(days=1)))
    assert sorted(both, key=str) == [6, None]
    await ada.post("/api/autoapply/campaign/pause")
    assert await take(now + timedelta(days=2)) is None  # paused: nothing taken
    await ada.post("/api/autoapply/campaign/resume")
    for n in range(3, 9):
        assert await take(now + timedelta(days=n)) == 8 - n
    assert await take(now + timedelta(days=9)) is None  # empty
    kinds = [k for k, _, _ in await entries(maker)]
    assert sorted(kinds) == sorted(["topup", "start"] + ["day"] * 7)
    async with maker() as db:
        w = await db.get(Wallet, uid)
        assert w is not None and w.days == 0
        assert not plans.is_pro(w, (now + timedelta(days=9)).date())


async def test_paying_in_dollars_buys_the_same_days(ada, gateway) -> None:
    b = (await ada.get("/api/billing")).json()
    assert [p["currency"] for p in b["prices"]] == ["NGN", "USD"] and b["currency"] is None
    out = await topup(ada, gateway, 14, "USD")
    assert (gateway.started[0]["amount"], gateway.started[0]["currency"]) == (1000, "USD")
    assert out["status"] == "paid" and out["billing"]["days_left"] == 14
    assert out["billing"]["currency"] == "USD"  # offered first next time
    await topup(ada, gateway, 7)  # both kinds of money add up, because the wallet holds days
    assert (await ada.get("/api/billing")).json()["days_left"] == 21
    lines = (await ada.get("/api/billing/history")).json()
    assert [(x["amount"], x["currency"], x["days"]) for x in lines] == [
        (500_000, "NGN", 7), (1000, "USD", 14),
    ]  # fmt: skip


async def test_the_dollar_price_cannot_be_paid_in_naira(ada, gateway) -> None:
    body = {"days": 7, "currency": "USD"}
    ref = (await ada.post("/api/billing/topup", json=body)).json()["reference"]
    gateway.pay(ref, 500, currency="NGN")  # 5 naira
    out = (await ada.post(f"/api/billing/topup/{ref}/check")).json()
    assert out["status"] == "failed" and out["billing"]["days_left"] == 0


async def test_a_currency_that_is_switched_off_is_not_offered(ada, settings, monkeypatch) -> None:
    monkeypatch.setattr(settings, "pay_currencies", "NGN")
    assert len((await ada.get("/api/billing")).json()["prices"]) == 1
    r = await ada.post("/api/billing/topup", json={"days": 7, "currency": "USD"})
    assert r.status_code == 422


async def test_reminders_go_out_once_at_three_one_and_zero_days(
    ada, maker, gateway, clock, settings, sender, monkeypatch
) -> None:
    await start(ada)
    await topup(ada, gateway)
    ctx = WorkerContext(maker, settings, extra={"gateway": gateway})
    ctx.extra["notifier"] = Notifier(maker, settings, sender)
    subjects = []
    for n in range(10):
        monkeypatch.setattr(handler, "utcnow", lambda n=n: clock.now + timedelta(days=n))
        await handler.take_days(ctx, None)  # type: ignore[arg-type]
        await handler.take_days(ctx, None)  # type: ignore[arg-type] - five minutes later
        got = [m.subject for m in sender.messages if m.kind == "wallet_low"]
        subjects.append(got[-1] if len(got) > len([x for x in subjects if x]) else None)
    assert [s for s in subjects if s] == [
        "3 days of Pro left",
        "1 day of Pro left",
        "Today is your last day of Pro",
    ]


# ------------------------------------------------------------------ money


async def test_seven_days_is_the_least(ada) -> None:
    assert (await ada.post("/api/billing/topup", json={"days": 6})).status_code == 422


async def test_a_payment_is_added_once_however_often_it_is_reported(
    ada, maker, gateway, new_client
) -> None:
    ref = (await ada.post("/api/billing/topup", json={"days": 14})).json()["reference"]
    assert gateway.started[0]["amount"] == 1_000_000
    r = await ada.post(f"/api/billing/topup/{ref}/check")
    assert r.json()["status"] == "pending" and r.json()["billing"]["days_left"] == 0
    gateway.pay(ref, 1_000_000)
    raw = json.dumps({"event": "charge.success", "data": {"reference": ref}}).encode()
    sig = hmac.new(KEY.encode(), raw, hashlib.sha512).hexdigest()
    async with new_client() as paystack:
        paystack.headers.pop("x-requested-with", None)

        def hook(s):  # type: ignore[no-untyped-def]
            return paystack.post(
                "/api/billing/paystack/webhook", content=raw, headers={"x-paystack-signature": s}
            )

        assert (await hook("0" * 128)).status_code == 401
        rs = await asyncio.gather(hook(sig), hook(sig), ada.post(f"/api/billing/topup/{ref}/check"))
    assert [r.status_code for r in rs] == [200, 200, 200]
    assert (await ada.get("/api/billing")).json()["days_left"] == 14
    assert await entries(maker) == [("topup", 1_000_000, 14)]


@pytest.mark.parametrize("lie", [{"amount": 100}, {"currency": "GHS"}, {"status": "failed"}])
async def test_a_payment_that_does_not_match_adds_nothing(ada, gateway, lie) -> None:
    ref = (await ada.post("/api/billing/topup", json={"days": 7})).json()["reference"]
    gateway.pay(ref, 500_000, **lie)
    out = (await ada.post(f"/api/billing/topup/{ref}/check")).json()
    assert out["status"] == "failed" and out["billing"]["days_left"] == 0


async def test_someone_elses_payment_cannot_be_looked_up(ada, gateway, new_client, sign_in) -> None:
    ref = (await ada.post("/api/billing/topup", json={"days": 7})).json()["reference"]
    async with new_client() as other:
        await sign_in(other, "other@example.com")
        assert (await other.post(f"/api/billing/topup/{ref}/check")).status_code == 404


async def test_a_payment_whose_page_was_closed_is_found_by_the_worker(
    ada, maker, gateway, settings
) -> None:
    ref = (await ada.post("/api/billing/topup", json={"days": 7})).json()["reference"]
    gateway.pay(ref, 500_000)
    async with maker() as db:
        await db.execute(
            update(Payment).values(created_at=datetime.now(UTC) - timedelta(minutes=10))
        )
        await db.commit()
    await payments.recheck_open(maker, gateway, datetime.now(UTC), settings)
    assert (await ada.get("/api/billing")).json()["days_left"] == 7


async def test_without_a_key_nobody_can_pay_and_the_app_says_so(ada, settings) -> None:
    settings.paystack_secret_key = type(settings.paystack_secret_key)("")
    assert (await ada.get("/api/billing")).json()["payments_enabled"] is False
    assert (await ada.post("/api/billing/topup", json={"days": 7})).status_code == 503


async def test_the_payment_company_being_down_is_said_plainly(ada, gateway) -> None:
    gateway.down = True
    r = await ada.post("/api/billing/topup", json={"days": 7})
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
