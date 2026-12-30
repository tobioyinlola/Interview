"""Auto-Apply in the worker. Each handler is a thin call into the existing Auto-Apply code: the
worker decides when and how many at once; the business rules stay where they were."""

from app.autoapply import campaign, formbook, lessons, mailsync, outbox, readahead, waiting
from app.autoapply import scheduler as aa
from app.autoapply.clock import utcnow
from app.deps import build_email_sender
from app.models import BgTask
from app.services.notify import Notifier
from app.workers.context import WorkerContext
from app.workers.queue import CRITICAL, HIGH, LOW, NORMAL
from app.workers.registry import Permanent, task


def adapters(ctx: WorkerContext) -> outbox.Adapters:
    made = ctx.extra.get("adapters")
    if made is None:
        made = outbox.Adapters(
            form=ctx.form,  # type: ignore[arg-type]
            mailbox=ctx.mailbox,  # type: ignore[arg-type]
            settings=ctx.settings,
            llm=ctx.llm,
        )
        ctx.extra["adapters"] = made
    return made


def _user(t: BgTask):  # type: ignore[no-untyped-def]
    if t.user_id is None:
        raise Permanent("This task needs a person.")
    return t.user_id


@task("autoapply.campaigns", priority=CRITICAL, timeout_seconds=120)
async def close_campaigns(ctx: WorkerContext, t: BgTask) -> None:
    """End campaigns whose 30 days are up, and withdraw what they had not sent yet."""
    now = utcnow()
    async with ctx.maker() as db:
        closed = await campaign.close_expired(db, now)
    if closed:
        await outbox.expire_unsent(ctx.maker, now)


@task("autoapply.reconcile", resource="email", priority=CRITICAL, timeout_seconds=600)
async def reconcile(ctx: WorkerContext, t: BgTask) -> None:
    """Settle sends whose outcome is not known yet, before anything new is sent."""
    await outbox.reconcile(ctx.maker, adapters(ctx), utcnow())


@task("autoapply.prepare", resource="http", priority=NORMAL, timeout_seconds=900)
async def prepare(ctx: WorkerContext, t: BgTask) -> None:
    """Find jobs for one person, match them against their search, plan follow-up notes."""
    await aa.prepare_user(
        ctx.maker,
        _user(t),
        utcnow(),
        sources=ctx.sources,
        adapters=adapters(ctx),
        llm=ctx.llm,  # type: ignore[arg-type]
    )


def _notifier(ctx: WorkerContext) -> Notifier:
    s = ctx.settings
    return ctx.extra.get("notifier") or Notifier(ctx.maker, s, build_email_sender(s))


@task("autoapply.send", resource="email", priority=HIGH, timeout_seconds=900)
async def send(ctx: WorkerContext, t: BgTask) -> None:
    """Send one person's approved applications and notes. Queued as a browser task when the form
    filler drives a real browser, so only as many run at once as there are browser slots."""
    await aa.send_user(ctx.maker, _user(t), utcnow(), adapters=adapters(ctx))
    await waiting.tell_of_codes(ctx.maker, _notifier(ctx), utcnow(), _user(t))


@task("autoapply.improve", resource="light", priority=LOW, timeout_seconds=300, max_attempts=1)
async def improve(ctx: WorkerContext, t: BgTask) -> dict[str, int]:
    """Try again what failed, where something has been learned since (autoapply/lessons.py)."""
    return await lessons.improve(ctx.maker, utcnow())


@task("autoapply.forms", resource="http", priority=LOW, timeout_seconds=600, max_attempts=1)
async def read_forms(ctx: WorkerContext, t: BgTask) -> dict[str, int]:
    """Read published forms of the jobs people will apply to, before their turn. A form that has
    been stopped for days stops being waited for."""
    now = utcnow()
    async with ctx.maker() as db:
        given = await formbook.hand_over_held(db, now)
    assert ctx.form is not None
    return {**await readahead.read_published(ctx.maker, ctx.settings, ctx.form, now), "held": given}


@task("autoapply.pages", resource="browser", priority=LOW, timeout_seconds=600, max_attempts=1)
async def read_form_pages(ctx: WorkerContext, t: BgTask) -> dict[str, int]:
    """Look at the forms that are only on their page. Read only, a few at a time, after anything
    that is ready to be sent."""
    assert ctx.form is not None
    return await readahead.read_pages(ctx.maker, ctx.settings, ctx.form, utcnow())


@task("mailbox.sync", resource="email", priority=HIGH, timeout_seconds=300)
async def read_mailbox(ctx: WorkerContext, t: BgTask) -> None:
    """Read one mailbox for replies from employers: acknowledgements, invitations, rejections."""
    await mailsync.sync_user(ctx.maker, ctx.mailbox, ctx.settings, _user(t), utcnow())  # type: ignore[arg-type]


@task("autoapply.observe", priority=LOW, timeout_seconds=60, max_attempts=1)
async def observe(ctx: WorkerContext, t: BgTask) -> None:
    await aa.observe(ctx.maker, utcnow())


@task("autoapply.remind", resource="email", priority=LOW, timeout_seconds=600, max_attempts=2)
async def remind(ctx: WorkerContext, t: BgTask) -> None:
    """The one email a day about applications that wait for their person."""
    await waiting.remind(ctx.maker, _notifier(ctx), utcnow())
