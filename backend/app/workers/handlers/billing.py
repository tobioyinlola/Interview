"""Pro, a day at a time: take each person's day, warn them before it runs out, and finish top-ups
whose page was closed."""

from app.autoapply.clock import utcnow
from app.deps import build_email_sender
from app.models import BgTask
from app.services import payments, plans
from app.services.notify import Notifier
from app.workers.context import WorkerContext
from app.workers.registry import task

BATCH = 500


@task("billing.days", priority=10, timeout_seconds=900, max_attempts=2)
async def take_days(ctx: WorkerContext, t: BgTask) -> None:
    s = ctx.settings
    notifier: Notifier = ctx.extra.get("notifier") or Notifier(ctx.maker, s, build_email_sender(s))
    while True:
        now = utcnow()
        async with ctx.maker() as db:
            people = await plans.due(db, now, s, BATCH)
        for uid in people:
            async with ctx.maker() as db:
                left = await plans.take_day(db, uid, now, s)
            if left is None:
                continue
            mark = plans.reminder_mark(left)
            async with ctx.maker() as db:
                w = await plans.get_wallet(db, uid)
                if w is None or mark >= w.reminded:
                    continue
                if await notifier.wallet_low(uid, left):
                    w.reminded = mark
                    await db.commit()
        if len(people) < BATCH:
            break
    if s.paystack_secret_key.get_secret_value():
        gateway = ctx.extra.get("gateway") or payments.Paystack(s)
        await payments.recheck_open(ctx.maker, gateway, utcnow(), s)
