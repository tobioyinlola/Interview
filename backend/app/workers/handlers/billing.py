"""The wallet's upkeep: tell people when their credits run low or their free
days end, and finish top-ups whose page was
closed."""

from app.autoapply.clock import utcnow
from app.deps import build_email_sender
from app.models import BgTask, User
from app.services import payments, plans
from app.services.notify import Notifier
from app.workers.context import WorkerContext
from app.workers.registry import task

BATCH = 500


@task("billing.wallets", priority=10, timeout_seconds=900, max_attempts=2)
async def look_after_wallets(ctx: WorkerContext, t: BgTask) -> None:
    s = ctx.settings
    notifier: Notifier = ctx.extra.get("notifier") or Notifier(ctx.maker, s, build_email_sender(s))
    async with ctx.maker() as db:
        people = await plans.running_low(db, BATCH)  # the rest, if any, in five minutes
    for uid in people:
        async with ctx.maker() as db:
            w = await plans.get_wallet(db, uid)
            if w is None:
                continue
            mark = plans.reminder_mark(w.credits)
            if mark < w.reminded and await notifier.wallet_low(uid, w.credits):
                w.reminded = mark
                await db.commit()
    async with ctx.maker() as db:
        done = await plans.free_days_over(db, utcnow(), s, BATCH)
    for uid in done:
        async with ctx.maker() as db:
            u = await db.get(User, uid)
            if u and await notifier.free_days_over(uid, await plans.balance(db, uid)):
                u.free_end_told = True
                await db.commit()
    if s.paystack_secret_key.get_secret_value():
        gateway = ctx.extra.get("gateway") or payments.Paystack(s)
        await payments.recheck_open(ctx.maker, gateway, utcnow(), s)
