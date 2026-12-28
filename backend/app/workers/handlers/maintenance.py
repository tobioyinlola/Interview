"""Clean-up the worker does on a schedule."""

from app.autoapply import scheduler as aa
from app.autoapply.clock import utcnow
from app.models import BgTask
from app.workers import queue
from app.workers.context import WorkerContext
from app.workers.queue import LOW
from app.workers.registry import task


@task("maintenance.housekeeping", priority=LOW, timeout_seconds=600, max_attempts=2)
async def housekeeping(ctx: WorkerContext, t: BgTask) -> None:
    """Expired sign-ins, the old event log, finished queue rows, and an idle browser's memory."""
    await aa.housekeeping(ctx.maker, ctx.settings)
    async with ctx.maker() as db:
        await queue.purge_finished(db, utcnow())
        await db.commit()
    browser = ctx.extra.get("browser")
    if browser is not None:
        await browser.close_if_idle()


@task("marketing.tags", priority=LOW, timeout_seconds=300, max_attempts=2)
async def refresh_tags(ctx: WorkerContext, t: BgTask) -> None:
    """Bring the automatic tags on people up to date."""
    from app.services import tags

    async with ctx.maker() as db:
        await tags.refresh_auto(db, utcnow())


@task("marketing.emails", priority=LOW, timeout_seconds=300, max_attempts=2)
async def send_marketing(ctx: WorkerContext, t: BgTask) -> None:
    """Send the marketing emails that are due, a few at a time."""
    from app.deps import build_email_sender
    from app.services import marketing_mail

    sender = ctx.extra.get("email") or build_email_sender(ctx.settings)
    await marketing_mail.run(ctx.maker, ctx.settings, sender, utcnow())
