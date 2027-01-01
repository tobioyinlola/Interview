"""Sending applications, safely.

The rules that make this safe:
  * one claim at a time per candidate (the campaign row is locked), so two workers never both
    take the same application or both use the last of the daily quota;
  * every attempt has a unique key, so the same intent is never dispatched twice;
  * everything is checked again immediately before dispatch, so a pause, a disconnect, a changed
    search or the end of the campaign stops work that has not started;
  * the attempt is written as 'dispatched' BEFORE the outside call, so a crash leaves an attempt
    whose outcome is unknown rather than one that looks unsent;
  * an unknown outcome is settled by looking for evidence (a receipt, the sent message), never by
    sending again, and a form is never retried by email."""

import contextlib
import hashlib
import logging
import re
import time
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta
from functools import partial
from typing import Any
from urllib.parse import urlsplit

from sqlalchemy import Select, func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app import metrics
from app.autoapply import answers as answers_mod
from app.autoapply import (
    ats,
    campaign,
    clock,
    codes,
    cvfile,
    formbook,
    gaps,
    judge,
    lessons,
    live,
    mailbox,
    pipeline,
    readahead,
    repair,
    runlog,
    switches,
)
from app.autoapply.adapters import (
    AdapterError,
    FormAdapter,
    MailAttachment,
    MailboxAdapter,
)
from app.autoapply.browserform import pick
from app.autoapply.postings import apply_to
from app.config import Settings
from app.models import (
    Application,
    AttemptPage,
    Campaign,
    Executor,
    JobPosting,
    SearchProfile,
    SubmissionAttempt,
)
from app.services import plans
from app.services.events import record_from

log = logging.getLogger("app.autoapply.outbox")
UNRESOLVED = ("claimed", "dispatched", "ambiguous")
MAX_TRANSIENT_RETRIES = 5
RECONCILE_DELAY = timedelta(seconds=60)  # sent mail takes a moment to show up when searched for
DISPATCH_GRACE = timedelta(minutes=2)  # a 'dispatched' attempt with no result after this is unknown
REPAIR_DELAY = timedelta(minutes=10)  # a failed one is tried again, once, after its fix


@dataclass
class Adapters:
    form: FormAdapter
    mailbox: MailboxAdapter
    settings: Settings
    llm: Any = None  # writes answers to questions only the live form asks (optional)


def dispatch_allowed(settings: Settings, channel: str, real: bool, recipient: str | None) -> bool:
    """Real submissions are off unless the matching switch is on. Outside production a real
    mailbox may only write to allowlisted recipients, so staging can never reach an employer."""
    if not real:
        return True  # fixtures have no outside effect
    switch = {
        "form": settings.autoapply_form_dispatch,
        "email": settings.autoapply_email_dispatch,
        "outreach": settings.autoapply_outreach_dispatch,
        "hunt": settings.startup_outreach_dispatch,
    }[channel]
    if not switch:
        return False
    if settings.environment == "production":
        return True
    if channel == "hunt" and settings.startup_outreach_any_recipient:
        return True  # the operator said this server may write to real startups
    allowed = {a.strip().lower() for a in settings.autoapply_allowed_recipients.split(",") if a}
    # an application may go to several addresses at once ("a@x.io, b@y.io"): each must be listed
    to = [r.strip().lower() for r in (recipient or "").split(",") if r.strip()]
    return bool(to) and all(r in allowed for r in to)


async def used_today(
    db: AsyncSession, user_id: uuid.UUID, channels: tuple[str, ...], day: Any
) -> int:
    """Attempts that count against today's limit: what is in progress now, and what was confirmed
    or may have gone (unclear) today. Definite failures and cancelled claims are released, and an
    unclear one from an earlier day no longer holds today's limit (it is still never sent again)."""
    rows = (
        await db.execute(
            select(SubmissionAttempt.state, SubmissionAttempt.local_day).where(
                SubmissionAttempt.user_id == user_id, SubmissionAttempt.channel.in_(channels)
            )
        )
    ).all()
    return sum(
        1
        for st, d in rows
        if st in ("claimed", "dispatched") or (st in ("confirmed", "ambiguous") and d == day)
    )


async def day_with_room(
    db: AsyncSession, user_id: uuid.UUID, chosen: int, today: date, s: Settings, *, here: bool
) -> date | None:
    """The day one more application counts against, or None when it has to wait. Someone at their
    screen to finish one need not wait for tomorrow: when today is full, it is one of tomorrow's."""
    for day in (today, today + timedelta(days=1)) if here else (today,):
        most = await plans.daily_limit(db, user_id, chosen, day, s)
        if await used_today(db, user_id, ("form", "email"), day) < most:
            return day
    return None


def listed_subject(posting: JobPosting) -> str:
    """The listing's own subject-line instruction, or "" when it has none."""
    m = re.search(
        r"subject(?: line)?\s*[:\-]\s*[\"“]?([^\n\"”]{3,150})", posting.apply_instructions, re.I
    )
    return m.group(1).strip().replace("{title}", posting.title) if m else ""


def email_subject(posting: JobPosting, pkg: dict[str, Any] | None = None) -> str:
    """The listing's own subject-line instruction when it has one (employers filter on it), else the
    subject of the candidate's own email template, else a plain default."""
    if listed := listed_subject(posting):
        return listed
    if own := str(((pkg or {}).get("email") or {}).get("subject") or "").strip():
        return own
    ref = f" ({posting.requisition_id})" if posting.requisition_id else ""
    return f"Application: {posting.title}{ref}"


def message_id(attempt_key: str) -> str:
    """The Message-ID of a send, derived from the attempt so the message can always be found."""
    return f"{re.sub(r'[^A-Za-z0-9.-]', '', attempt_key)}@interviewmeet.app"


async def outreach_settled(db: AsyncSession, attempt: SubmissionAttempt, outcome: str) -> None:
    """Tell the outreach record what became of its attempt (kept here to avoid a cycle)."""
    from app.autoapply import outreach

    await outreach.settled(db, attempt, outcome)


@dataclass
class Claim:
    attempt_id: uuid.UUID
    application_id: uuid.UUID
    channel: str


BOARD_PAGE = "This is a job board's page: apply on the employer's own site."


async def _precheck(
    db: AsyncSession,
    settings: Settings,
    app: Application,
    posting: JobPosting,
    camp: Campaign | None,
    prof: SearchProfile | None,
    adapters: Adapters,
    now: datetime,
    off: set[str] | None = None,
) -> tuple[str, str] | None:
    """Why this must not go out now, as (action, reason): 'wait' keeps it queued, 'recheck'
    judges it again, 'skip' gives it up. None means all clear. Used at claim time and again just
    before dispatch."""
    channel = app.channel or ""
    names = (adapters.form.name,) if channel == "form" else (adapters.mailbox.name,)
    if (why := switches.blocked(off or set(), channel, *names)) is not None:
        return "wait", why
    if not campaign.outbound_open(camp, prof, now):
        reason = "paused" if prof is not None and prof.paused else "the 30-day search is over"
        return ("wait" if prof is not None and prof.paused else "skip", reason)
    assert camp is not None and prof is not None
    if not clock.within_active_hours(now, camp.timezone, prof.active_hours):
        return "wait", "outside your active hours"
    if not (prof.channels or {}).get(channel):
        return "recheck", f"the {channel} channel was switched off"
    if app.profile_version != prof.version:
        return "recheck", "your search changed after this was prepared"
    if posting.expires_at is not None and posting.expires_at <= now:
        return "skip", "the listing expired"
    pkg = app.package or {}
    dest = pkg.get("destination", {})
    if channel == "form":
        if ats.is_board(posting.application_url or ""):
            return "manual", BOARD_PAGE
        if await formbook.held(db, posting.id):
            return "wait", formbook.HELD
        if dest.get("url") != posting.application_url:
            return "recheck", "the application address changed"
        if not dispatch_allowed(settings, "form", adapters.form.real, None):
            return "wait", "form submission is switched off"
    elif channel == "email":
        if dest.get("to") != apply_to(posting):
            return "recheck", "the application address changed"
        conn = await mailbox.get(db, app.user_id)
        if conn is None or conn.status != "connected" or not conn.token_encrypted:
            return "wait", "your mailbox is not connected"
        if not dispatch_allowed(settings, "email", adapters.mailbox.real, dest.get("to")):
            return "wait", "email sending is switched off"
    return None


def cv_version(pkg: dict[str, Any]) -> str:
    """Which CV this is: the facts it was made from and a checksum of its exact words."""
    cv = pkg.get("cv") or {}
    digest = hashlib.sha256(str(cv.get("submitted_text") or "").encode()).hexdigest()[:8]
    return f"v{cv.get('facts_version', 0)}-{digest}"


PUZZLED = timedelta(hours=1)
REST = timedelta(minutes=10)


async def _site_resting(db: AsyncSession, host: str, now: datetime) -> bool:
    """A site that shows a person's check after the button was pressed is getting too much from us:
    our servers leave it alone for ten minutes, longer for each more it showed in the last hour."""
    n, last = (
        await db.execute(
            select(func.count(), func.max(SubmissionAttempt.finished_at)).where(
                SubmissionAttempt.host == host,
                SubmissionAttempt.claimed_at >= now - PUZZLED,
                SubmissionAttempt.executor == "cloud",
                SubmissionAttempt.dispatched_at.is_not(None),
                SubmissionAttempt.failure_message.ilike("%human check%"),
            )
        )
    ).one()
    return bool(n) and last is not None and now - last < min(REST * n, PUZZLED)


async def _site_busy(db: AsyncSession, host: str, now: datetime, per_minute: int) -> bool:
    """Has this employer site taken its share of applications from the whole platform in the last
    minute? Keeps any one site from being flooded, however many people apply there."""
    if per_minute <= 0:
        return False
    n = (
        await db.execute(
            select(func.count())
            .select_from(SubmissionAttempt)
            .where(
                SubmissionAttempt.host == host,
                SubmissionAttempt.claimed_at >= now - timedelta(seconds=60),
                SubmissionAttempt.state != "cancelled",
            )
        )
    ).scalar_one()
    return int(n) >= per_minute


NEEDS_DESKTOP = Application.match["needs_desktop"].as_string()
LOOK_AT = 200  # how far down the queue one claim looks for something that may go now


SHUT_AFTER = 8  # checks in a row, from everyone, with nothing taken in between
SHUT_LOOK = timedelta(days=3)
SHUT_PROBE = timedelta(hours=6)  # then one more is tried, to see whether it has changed
SHUT_A_DAY = 5
SHUT = "The employer's site asks for a human check every time."


async def shut_hosts(db: AsyncSession, now: datetime) -> frozenset[str]:
    """Sites that have shown our servers nothing but human checks lately: sending more there only
    keeps people waiting, so theirs goes to them at once and other jobs go first. Every few hours
    one is tried again, and the first that is taken opens the site."""
    mine = (
        SubmissionAttempt.executor == "cloud",
        SubmissionAttempt.claimed_at >= now - SHUT_LOOK,
        SubmissionAttempt.dispatched_at.is_not(None),
        SubmissionAttempt.host.is_not(None),
    )
    taken = (
        select(SubmissionAttempt.host, func.max(SubmissionAttempt.claimed_at).label("at"))
        .where(*mine, SubmissionAttempt.state == "confirmed")
        .group_by(SubmissionAttempt.host)
        .subquery()
    )
    rows = await db.execute(
        select(SubmissionAttempt.host)
        .outerjoin(taken, taken.c.host == SubmissionAttempt.host)
        .where(
            *mine,
            or_(
                SubmissionAttempt.failure_message.ilike("%human check%"),
                SubmissionAttempt.failure_message == FLAGGED,
            ),
            or_(taken.c.at.is_(None), SubmissionAttempt.claimed_at > taken.c.at),
        )
        .group_by(SubmissionAttempt.host)
        .having(
            func.count() >= SHUT_AFTER,
            func.max(SubmissionAttempt.claimed_at) > now - SHUT_PROBE,
        )
    )
    return frozenset(h for h in rows.scalars() if h)


async def _shut_today(db: AsyncSession, user_id: uuid.UUID, now: datetime) -> int:
    """How many went to this person in the last day because the site is shut to us."""
    since = (now - timedelta(days=1)).isoformat()
    return int(
        await db.scalar(
            select(func.count()).where(
                Application.user_id == user_id, Application.match["shut_at"].as_string() > since
            )
        )
        or 0
    )


async def _in_order(db: AsyncSession, may_go: list[Any], now: datetime) -> AsyncIterator[Any]:
    """(application, posting), about to close first, then best first, a few at a time: ones that
    cannot go now (a busy site, a computer that is not open) never stand in the way of the ones
    behind them."""
    seen: list[uuid.UUID] = []
    while len(seen) < LOOK_AT:
        rows = (
            await db.execute(
                select(Application, JobPosting)
                .join(JobPosting, JobPosting.id == Application.posting_id)
                .where(*may_go, Application.id.not_in(seen))
                .order_by(*pipeline.send_order(now))
                .with_for_update(of=Application, skip_locked=True)
                .limit(20)
            )
        ).all()
        if not rows:
            return
        seen += [app.id for app, _ in rows]
        for row in rows:
            yield row


async def _tired_of_waiting(db: AsyncSession, user_id: uuid.UUID, now: datetime) -> bool:
    """Applications whose person did not open their computer in time are theirs to send."""
    rows = (
        await db.execute(
            select(Application)
            .where(
                Application.user_id == user_id,
                Application.status == "queued",
                NEEDS_DESKTOP == "true",
            )
            .with_for_update(skip_locked=True)
        )
    ).scalars()
    waits = await _has_computer(db, user_id, now)
    old = [a for a in rows if not waits or now - _desktop_wait_since(a) > DESKTOP_WAIT]
    for app in old:
        await _give_up_waiting(db, app, now)
    return bool(old)


def _started_by_hand(user_id: uuid.UUID) -> Select[Application]:
    """The ones their person pressed Start on, and that have not begun."""
    return select(Application).where(
        Application.user_id == user_id,
        Application.status == "queued",
        Application.match["code_now"].as_string().is_not(None),
    )


async def claim_next(
    maker: async_sessionmaker[AsyncSession],
    user_id: uuid.UUID,
    adapters: Adapters,
    now: datetime,
    *,
    executor: str = "cloud",
    executor_id: str | None = None,
) -> Claim | None:
    """Take the next application that may go out for this candidate, or None. Everything here
    happens under a lock on the candidate's campaign, so claims are one at a time.

    `executor` says who will carry it out: this server's worker or the candidate's desktop. An
    application is only ever handed to the executor the candidate's settings name for its channel,
    and the claim is the single point where it changes hands (the row is locked, the attempt has a
    unique key and a lease), so the desktop and the server can never both send it."""
    async with maker() as db:
        camp = (
            await db.execute(
                select(Campaign)
                .where(Campaign.user_id == user_id, Campaign.status == "active")
                .with_for_update()
            )
        ).scalar_one_or_none()
        prof = await campaign.get_profile(db, user_id)
        off = await switches.active(db)
        if (
            "global" in off
            or camp is None
            or prof is None
            or not campaign.outbound_open(camp, prof, now)
        ):
            await db.rollback()
            return None
        # the person said "I am here, send it now": first of all, and with no pause before it
        here = [
            a.id
            for a in (await db.execute(_started_by_hand(user_id))).scalars()
            if codes.person_is_here(a, now)
        ]
        day = await day_with_room(
            db,
            user_id,
            prof.daily_application_cap,
            clock.local_day(now, camp.timezone),
            adapters.settings,
            here=bool(here),
        )
        if day is None:
            await db.rollback()
            return None
        state = await runlog.state_for(db, user_id, lock=True)
        if state.stopped:  # the candidate pressed stop: nothing starts until they start again
            await db.rollback()
            return None
        desk_open = await runlog.desktop_ready(db, user_id, now)
        runner = runlog.who_runs_forms(state, desk_open)
        # spacing between browser applications: the speed they chose, never faster than that
        last_form = (
            await db.execute(
                select(func.max(SubmissionAttempt.claimed_at)).where(
                    SubmissionAttempt.user_id == user_id,
                    SubmissionAttempt.channel == "form",
                    SubmissionAttempt.state != "cancelled",  # nothing was sent: no gap needed
                )
            )
        ).scalar_one()
        too_soon = (
            not here
            and (executor == "desktop" or adapters.form.real)
            and last_form is not None
            and now - last_form < timedelta(seconds=runlog.gap_seconds(state))
        )
        # a person's email applications are spaced too (a real mailbox only)
        last_email = (
            await db.execute(
                select(func.max(SubmissionAttempt.claimed_at)).where(
                    SubmissionAttempt.user_id == user_id,
                    SubmissionAttempt.channel == "email",
                    SubmissionAttempt.state != "cancelled",
                )
            )
        ).scalar_one()
        email_too_soon = (
            adapters.mailbox.real
            and last_email is not None
            and now - last_email < timedelta(seconds=adapters.settings.autoapply_email_gap_seconds)
        )
        moved = await _tired_of_waiting(db, user_id, now)
        may_go = [
            Application.user_id == user_id,
            Application.status == "queued",
            (Application.not_before.is_(None)) | (Application.not_before <= now),
            # a form that is stopped for everyone waits, without holding up the others
            or_(
                Application.channel != "form",
                Application.posting_id.not_in(formbook.held_clause()),
            ),
        ]
        if here:
            may_go.append(Application.id.in_(here))
        if executor == "desktop" or email_too_soon:
            may_go.append(func.coalesce(Application.channel, "form") == "form")
        if too_soon:
            may_go.append(func.coalesce(Application.channel, "form") != "form")
        if executor != "desktop" and state.execution_mode != "cloud":
            # those waiting for the person's computer do not stand in front of the others
            may_go.append(func.coalesce(NEEDS_DESKTOP, "false") != "true")
        resting: dict[str, bool] = {}
        shut = await shut_hosts(db, now) if executor != "desktop" else frozenset()
        given_back = await _shut_today(db, user_id, now) if shut else 0
        async for app, posting in _in_order(db, may_go, now):
            is_form = (app.channel or "form") == "form"
            if executor == "desktop" and not is_form:
                continue  # only browser forms are carried out on a computer
            wants = runner
            if here:
                wants = "cloud"  # they wait for it on this screen
            if is_form and not here and state.execution_mode != "cloud":
                # a human check was met (or this system nearly always has one): only a person at
                # their own computer can pass it, so it waits for the desktop, which carries it out
                if waiting_for_desktop(app) or (
                    desk_open and ats.detect(posting.application_url or "").captcha_likely
                ):
                    wants = "desktop"
            if is_form and (wants != executor or too_soon):
                continue  # another executor's, or not yet (speed)
            if not is_form and email_too_soon:
                continue  # the next email waits a moment
            host = (urlsplit(posting.application_url or "").hostname or "") if is_form else ""
            real = executor == "desktop" or adapters.form.real
            if (
                host
                and real
                and await _site_busy(db, host, now, adapters.settings.autoapply_host_per_minute)
            ):
                continue  # this employer site has had its share this minute, from everyone
            if host and real and executor != "desktop" and app.id not in here:
                if host in shut:
                    if given_back >= max(prof.daily_application_cap, SHUT_A_DAY):
                        continue  # a day's worth for them to do by hand is enough
                    given_back += 1
                    _your_turn(app, now, check=True)
                    app.match = {
                        **(app.match or {}), "needs_desktop": False, "shut_at": now.isoformat()
                    }  # fmt: skip
                    app.status, app.channel, app.needs_input = "apply_yourself", "manual", []
                    await pipeline.log(db, app, "handed_over", reason=SHUT)
                    moved = True
                    continue
                if host not in resting:
                    resting[host] = await _site_resting(db, host, now)
                if resting[host]:
                    continue
            blocked = await _precheck(
                db, adapters.settings, app, posting, camp, prof, adapters, now, off
            )
            if blocked == ("skip", "the listing expired"):
                # its end date passed while it waited: it is no longer "ready to send"
                app.status, app.skip_reason = "expired", "The listing expired."
                await pipeline.log(db, app, "expired", reason="the listing expired")
                moved = True
                continue
            if blocked is not None and blocked[0] == "manual":
                app.status, app.channel, app.needs_input = "apply_yourself", "manual", []
                await pipeline.log(db, app, "handed_over", reason=blocked[1])
                moved = True
                continue
            if blocked is not None:
                continue  # this one cannot go now; another might
            n = (
                await db.execute(
                    select(SubmissionAttempt.id).where(SubmissionAttempt.application_id == app.id)
                )
            ).all()
            attempt = SubmissionAttempt(
                user_id=user_id,
                application_id=app.id,
                channel=app.channel or "form",
                idempotency_key=f"{app.id}:{app.channel}:{len(n) + 1}",
                state="claimed",
                local_day=day,
                claimed_at=now,
                executor=executor,
                executor_id=executor_id,
                host=host or None,
                lease_until=now
                + timedelta(minutes=adapters.settings.autoapply_claim_timeout_minutes),
            )
            attempt.id = uuid.uuid4()  # its credit is booked under this
            if not await plans.cover(db, attempt, now, adapters.settings):
                await db.rollback()  # the last credit went a moment ago
                return None
            db.add(attempt)
            app.status = "sending"
            await pipeline.log(db, app, "sending", channel=app.channel)
            await db.flush()
            await runlog.add(
                db,
                user_id,
                "application_started",
                application_id=app.id,
                attempt_id=attempt.id,
                executor=executor,
                now=now,
                company=posting.company,
                title=posting.title,
                score=_fit_fraction(app),
                ats=ats.detect(posting.application_url or "").key if is_form else "email",
                cv_version=cv_version(app.package or {}),
            )
            await db.commit()
            return Claim(attempt.id, app.id, app.channel or "form")
        if moved:
            await db.commit()
        else:
            await db.rollback()
        return None


async def _release(
    db: AsyncSession,
    attempt: SubmissionAttempt,
    app: Application,
    *,
    action: str,
    reason: str,
    now: datetime,
    not_before: datetime | None = None,
    transient: bool = False,
) -> None:
    """Give a claimed attempt back. It never reached the outside world, so it costs no quota
    and no credit."""
    attempt.state, attempt.finished_at = "cancelled", now
    await plans.give_back(db, attempt, now)
    attempt.failure_class = "transient" if transient else action
    attempt.failure_message = reason[:300]
    if action == "skip":
        app.status = "expired" if reason == "the listing expired" else "skipped"
        app.skip_reason = reason[:1].upper() + reason[1:] + "."
    else:
        app.status = "queued"
        app.not_before = not_before
    await pipeline.log(db, app, "held_back", reason=reason, action=action)
    await _event(
        db,
        attempt,
        app,
        {"skip": "application_skipped", "wait": "application_paused"}.get(
            action, "application_cancelled"
        ),
        now,
        reason=reason,
    )


async def hold_for_tomorrow(
    db: AsyncSession, attempt: SubmissionAttempt, app: Application, now: datetime
) -> str:
    """The form asks something new and today's written answers are used up: nothing is sent, the
    application keeps its place and tries again when the count starts over."""
    await _release(
        db,
        attempt,
        app,
        action="wait",
        reason="today's written answers are used up",
        now=now,
        not_before=clock.next_utc_day(now),
    )
    await db.commit()
    return "cancelled"


def _planned(
    schema: Any,
    pkg: dict[str, Any],
    posting: JobPosting,
    known: dict[str, dict[str, str]],
    facts: dict[str, Any],
    now: datetime,
) -> tuple[dict[str, Any], dict[str, Any], list[dict[str, Any]] | None]:
    """(the package's answers that may go on this form, what is on file for its questions, what is
    still missing). Each is worked out for the words, the country and the options of its question.
    No model."""
    safe, extra = answers_mod.for_form(schema.fields, pkg, known, facts, posting, now)
    return safe["answers"], extra, form_problem(schema, safe, extra)


async def _held(
    db: AsyncSession, claim: Claim
) -> tuple[SubmissionAttempt, Application, JobPosting] | None:
    """The claimed attempt and its application, locked, or None when it is no longer ours: the lease
    ran out while a page was loading and the work was given back."""
    attempt = await db.get(
        SubmissionAttempt, claim.attempt_id, with_for_update=True, populate_existing=True
    )
    app = await db.get(
        Application, claim.application_id, with_for_update=True, populate_existing=True
    )
    if attempt is None or app is None or attempt.state != "claimed":
        return None
    posting = await db.get(JobPosting, app.posting_id)
    assert posting is not None
    return attempt, app, posting


async def _clear_to_send(
    db: AsyncSession,
    adapters: Adapters,
    attempt: SubmissionAttempt,
    app: Application,
    posting: JobPosting,
    now: datetime,
) -> bool:
    """Every check again. When something stands in the way the attempt is given back (commits)."""
    camp = (
        await db.execute(
            select(Campaign).where(Campaign.user_id == app.user_id, Campaign.status == "active")
        )
    ).scalar_one_or_none()
    prof = await campaign.get_profile(db, app.user_id)
    off = await switches.active(db)  # read again: an operator may have flipped one since the claim
    blocked = await _precheck(db, adapters.settings, app, posting, camp, prof, adapters, now, off)
    if blocked is None:
        return True
    action, reason = blocked
    await _release(db, attempt, app, action=action, reason=reason, now=now)
    await db.commit()
    return False


async def _obstructed(
    maker: async_sessionmaker[AsyncSession], claim: Claim, exc: AdapterError, now: datetime
) -> str:
    """The form could not be read, or what is stored about it says it cannot be filled in here."""
    async with maker() as db:
        held = await _held(db, claim)
        if held is None:
            return "cancelled"
        attempt, app, posting = held
        why = None if exc.transient else formbook.obstacle(exc.message)
        if why is not None:
            stored = await formbook.fresh(db, posting.id, now)
            # everyone after this one is spared the look
            if stored is None or stored.blocked != why:
                await formbook.cannot(db, posting, why, now)
        if why == "closed":
            attempt.state, attempt.finished_at = "cancelled", now
            await plans.give_back(db, attempt, now)
            attempt.failure_class, attempt.failure_message = "closed", exc.message
            app.status, app.skip_reason, app.needs_input = "expired", formbook.CLOSED, []
            await pipeline.log(db, app, "expired", reason="the job is closed")
            await _event(db, attempt, app, "application_skipped", now, reason="the job is closed")
            await db.commit()
            return "cancelled"
        if exc.code == "rejected" and not exc.transient:
            if why == "human_check":
                await formbook.learn(db, posting.id, "human_check", now=now)
                mode = (await runlog.state_for(db, app.user_id)).execution_mode
                return await _to_desktop(db, attempt, app, mode, now)
            # no form, a sign-in wall: not a failure, and nothing was sent. The application is
            # already prepared, so it goes to the person.
            await formbook.learn(db, posting.id, "handed_over", now=now)
            return await _hand_over(db, attempt, app, exc.message, now)
        return await _transient(db, attempt, app, exc, now)


# what the stored form says stands in the way, in the words a reader of the page would use
OBSTACLES = {
    "login": "The employer asks you to sign in to apply.",
    "human_check": "The employer's site asked for a human check we cannot do.",
    "none": "No application form was found on that page.",
    "closed": "This job is no longer open.",
}


async def execute(
    maker: async_sessionmaker[AsyncSession], claim: Claim, adapters: Adapters, now: datetime
) -> str:
    """Carry out a claimed attempt: check again, plan every answer, mark it dispatched, send, record
    what happened. Returns the attempt's resulting state.

    The plan is made from the stored form when there is a fresh one, so the page is opened once, to
    apply; there it is checked against the plan before anything is typed on each screen. No
    database transaction is open while a page loads or a model writes."""
    settings = adapters.settings
    is_form = claim.channel == "form"
    async with maker() as db:
        held = await _held(db, claim)
        if held is None:
            return "cancelled"
        attempt, app, posting = held
        if not await _clear_to_send(db, adapters, attempt, app, posting, now):
            return "cancelled"
        pkg, user_id = app.package or {}, app.user_id
        here = is_form and codes.person_is_here(app, now)  # looking on, and can pass a check
        stored = await formbook.fresh(db, posting.id, now) if is_form else None
        known, facts = await answers_mod.on_file(db, user_id, now) if is_form else ({}, {})
        await db.commit()
    extra: dict[str, Any] = {}
    prepared: dict[str, Any] = pkg.get("answers") or {}
    if is_form:
        if stored is not None and stored.blocked == "human_check" and here:
            stored = None  # read again: they pass it themselves
        if stored is not None and stored.blocked in OBSTACLES:
            why = AdapterError("rejected", OBSTACLES[stored.blocked])
            return await _obstructed(maker, claim, why, now)
        if stored is not None:
            schema = stored.schema
        else:
            try:
                schema = await adapters.form.read_form(posting.application_url or "")
            except AdapterError as exc:
                return await _obstructed(maker, claim, exc, now)
            async with maker() as db:  # read once, kept for everyone
                mine = await db.get(JobPosting, posting.id)
                assert mine is not None
                await readahead.keep(db, mine, schema, now)
                await db.commit()
        if here:
            schema = replace(schema, fields=[f for f in schema.fields if f.kind != "captcha"])
        if any(f.kind == "captcha" for f in schema.fields):
            why = AdapterError("rejected", OBSTACLES["human_check"])
            return await _obstructed(maker, claim, why, now)
        # everything on file now, and answers written from the CV for the rest (never a legal
        # statement), so a question the live form adds does not stop the application
        prepared, extra, problem = _planned(schema, pkg, posting, known, facts, now)
        pkg = {**pkg, "answers": prepared}
        # every field that can honestly be filled is, the optional ones too (nothing is
        # invented: what the CV and answers cannot support is left empty)
        optional = optional_open(schema, pkg, extra)
        # the model is only worth asking for something the form requires; the optional ones
        # are answered along with it
        needed = [p for p in (problem or []) if p["kind"] != "unsupported"]
        asking = gaps.for_model(needed + optional, known)
        if (needed or (optional and settings.autoapply_ai_optional)) and asking and adapters.llm:
            try:
                drafted = await answers_mod.draft(
                    adapters.llm,
                    asking,
                    facts=facts,
                    cv_text=str((pkg.get("cv") or {}).get("submitted_text") or ""),
                    saved=known,
                    autonomous=bool(settings.autoapply_autonomous),
                    job=answers_mod.job_facts(posting),
                    now=now,
                    allow=answers_mod.allowance(maker, user_id, now, settings),
                )
            except answers_mod.AnswersPausedError:
                async with maker() as db:
                    held = await _held(db, claim)
                    if held is None:
                        return "cancelled"
                    return await hold_for_tomorrow(db, held[0], held[1], now)
            for field, value in drafted.items():
                extra[field] = {"value": value, "source": answers_mod.WRITTEN}
                metrics.autoapply_answers.labels("model").inc()
            problem = form_problem(schema, pkg, extra)
        if problem is not None:
            return await _stopped_by_question(maker, claim, problem, settings, now)
    # --- the final check, then the point of no return
    async with maker() as db:
        held = await _held(db, claim)
        if held is None:
            return "cancelled"
        attempt, app, posting = held
        if not await _clear_to_send(db, adapters, attempt, app, posting, now):
            return "cancelled"
        pkg = {**(app.package or {}), "answers": prepared}
        sender_conn = await mailbox.get(db, user_id) if claim.channel == "email" else None
        token = mailbox.token(settings, sender_conn) if sender_conn else ""
        sender_addr = sender_conn.address if sender_conn else ""
        attempt.state, attempt.dispatched_at = "dispatched", now
        attempt.lease_until = now + DISPATCH_GRACE  # progress reports renew it while it is alive
        key = attempt.idempotency_key
        cv_text = pkg["cv"]["submitted_text"]
        # the CV the candidate uploaded, exactly as it is, under its own name
        cv_data, cv_name, cv_mime = await cvfile.sent_cv(db, user_id, cv_text)
        await db.commit()
    # --- the outside call (no database transaction is open)
    result: Any = None
    error: AdapterError | None = None
    screens: list[tuple[int, Any]] = []  # what the page itself asked, screen by screen
    began = time.monotonic()
    try:
        if is_form:
            values = {k: v["value"] for k, v in pkg.get("answers", {}).items()}
            for k, v in extra.items():
                values[k] = v["value"]  # on file now, or put into the form's own words
            values.setdefault("cover_letter", pkg.get("cover_text", ""))
            progress = runlog.progress_for(
                maker, user_id, claim.application_id, claim.attempt_id, "cloud"
            )

            async def saw(step: int, schema: Any) -> None:
                screens.append((step, schema))

            progress.saw = saw  # type: ignore[attr-defined]
            url = posting.application_url or ""
            async with maker() as db:
                ways = await lessons.ways_for(db, url)
            progress.ways = ways  # type: ignore[attr-defined]
            progress.code = codes.Desk(  # type: ignore[attr-defined]
                maker, settings, adapters.mailbox, app, posting, partial(progress, "waiting")
            )
            for name, a in (pkg.get("answers") or {}).items():
                await progress("answer_resolved", field=name, label=name, source=a.get("source"))
            plan: dict[str, str] = {}
            every = {**(pkg.get("answers") or {}), **extra}
            for f in schema.fields:
                said = str(every.get(f.name, {}).get("value", ""))
                # two boxes with the same words and different answers: the words decide nothing
                plan[f.label] = said if plan.get(f.label, said) == said else ""
            watcher = live.DbWatcher(maker, user_id, app.id, partial(progress, "waiting"))
            if here:
                progress.hands = watcher  # type: ignore[attr-defined]
            try:
                result = await adapters.form.submit(
                    posting.application_url or "",
                    idempotency_key=key,
                    values=values,
                    cv_text=cv_text,
                    cv_filename=cv_name,
                    cv_file=cv_data,
                    progress=progress,
                    ask=_asker(maker, settings, adapters.llm, user_id, posting, cv_text, now, plan),
                    watcher=watcher,
                )
            finally:
                with contextlib.suppress(Exception):  # the picture must never decide the outcome
                    await watcher.end()
                await lessons.keep_ways(maker, url, ways, now)
        else:
            result = await adapters.mailbox.send(
                token,
                sender=sender_addr,
                to=pkg["destination"]["to"],
                subject=email_subject(posting, pkg),
                body=pkg.get("cover_text", ""),
                attachments=[MailAttachment(cv_name, cv_data, cv_mime)],
                message_id=message_id(key),
            )
    except AdapterError as exc:
        error = exc
    except Exception as exc:  # noqa: BLE001 - an unexpected failure after dispatch is "unknown"
        log.warning("dispatch crashed", extra={"fields": {"error": type(exc).__name__}})
        error = AdapterError("ambiguous", "The send did not finish cleanly.")
    if screens:
        await _learned(maker, posting.id, screens, now)
    return await _record(maker, claim, result, error, now, time.monotonic() - began)


async def _learned(
    maker: async_sessionmaker[AsyncSession],
    posting_id: uuid.UUID,
    screens: list[tuple[int, Any]],
    now: datetime,
) -> None:
    """Keep what the page asked. Learning never decides how an application ended."""
    try:
        async with maker() as db:
            posting = await db.get(JobPosting, posting_id)
            if posting is not None:
                await formbook.saw(db, posting, screens, now)
                await db.commit()
    except Exception:  # noqa: BLE001
        log.exception("form not remembered")


async def _stopped_by_question(
    maker: async_sessionmaker[AsyncSession],
    claim: Claim,
    problem: list[dict[str, Any]],
    settings: Settings,
    now: datetime,
) -> str:
    """The form needs something nothing answers. Nothing was sent, so it costs nothing."""
    async with maker() as db:
        held = await _held(db, claim)
        if held is None:
            return "cancelled"
        attempt, app, posting = held
        if all(p["kind"] == "unsupported" for p in problem):
            # nothing the person can answer here: a step only they can do
            await formbook.learn(db, posting.id, "handed_over", now=now)
            return await _hand_over(db, attempt, app, problem[0]["reason"], now)
        metrics.autoapply_form_changed.inc()
        await _release(db, attempt, app, action="recheck", reason="the form changed", now=now)
        asked = [p for p in problem if p["kind"] != "unsupported"]
        if settings.autoapply_autonomous:
            # no per-job approval: it waits quietly, and the question is asked once for every job
            # that needs it (gaps.py)
            gaps.wait(app, asked, live=True)
            await pipeline.log(db, app, gaps.WAITING, questions=len(asked))
        else:
            app.status = "needs_input"
            app.needs_input = [{**p, "live": True} for p in problem]
            await pipeline.log(db, app, "needs_input", reason="the form changed")
        await db.commit()
        return "cancelled"


def _asker(
    maker: async_sessionmaker[AsyncSession],
    settings: Settings,
    llm: Any,
    user_id: Any,
    posting: JobPosting,
    cv_text: str,
    now: datetime,
    plan: dict[str, str] | None = None,
) -> Any:
    """Answers questions that only come up while the form is being filled in (a later step, "if yes,
    ...", an answer the form refused), by the same rules as the ones known beforehand: from what is
    on file, else written from the CV, never an invented or a legal statement. `plan` is what was
    already decided, by the question's words: a page that names its boxes another way than the
    stored form did costs nothing."""
    decided = {" ".join(k.lower().split()): v for k, v in (plan or {}).items() if v}

    async def ask(questions: list[dict[str, Any]]) -> dict[str, str]:
        async with maker() as db:
            known, facts = await answers_mod.on_file(db, user_id, now)
        new = []
        out: dict[str, str] = {}
        for q in questions:
            have = decided.get(" ".join(str(q["question"]).lower().split()), "")
            options = [str(o) for o in q.get("options") or []]
            refused = "refused" in str(q.get("reason") or "")
            several = have.split(";") if q.get("many") else [have]
            if (
                have
                and not refused
                and (not options or all(pick(options, v) is not None for v in several if v.strip()))
            ):
                out[str(q["field"])] = have
            else:
                new.append(q)
        if not new:
            return out
        try:
            return out | await answers_mod.draft(
                llm,
                new,
                facts=facts,
                cv_text=cv_text,
                saved=known,
                autonomous=bool(settings.autoapply_autonomous),
                job=answers_mod.job_facts(posting),
                now=now,
                allow=answers_mod.allowance(maker, user_id, now, settings),
            )
        except answers_mod.AnswersPausedError as exc:
            return out | exc.done

    return ask


def takes(f: Any, value: str) -> bool:
    """Are these the form's own choices? One where one is asked, each of them where several are
    ("Culture;Benefits;PTO")."""
    if not f.options:
        return True
    options = list(f.options)
    if pick(options, value) is not None:
        return True
    several = [v.strip() for v in value.split(";") if v.strip()] if f.many else []
    return bool(several) and all(pick(options, v) is not None for v in several)


def form_problem(
    schema: Any, pkg: dict[str, Any], extra: dict[str, Any] | None = None
) -> list[dict[str, Any]] | None:
    """Questions the live form asks that the package (and what else is on file) cannot answer, or
    None if all is well."""
    answers = {**pkg.get("answers", {}), **(extra or {})}  # extra: on file now, or rewritten
    missing: list[dict[str, Any]] = []
    for f in schema.fields:
        if f.kind == "captcha" or (
            f.kind == "file" and f.required and f.name not in ("resume", "cv", "cover_letter")
        ):
            missing.append(
                {
                    "kind": "unsupported",
                    "field": f.name,
                    "question": f.label,
                    "reason": f"This form has a {f.kind} step that cannot be done automatically.",
                }
            )
        elif (
            f.kind != "file"
            and f.required
            and f.name != "cover_letter"
            and (f.name not in answers or not takes(f, str(answers[f.name]["value"])))
        ):
            need: dict[str, Any] = {
                "kind": "declaration" if f.kind == "declaration" else "answer",
                "field": f.name,
                "question": f.label,
                "reason": "The form now asks this and you have not answered it.",
                **answers_mod.about_field(f),
            }
            if f.options:
                need["options"] = list(f.options)
            missing.append(need)
    return missing or None


def optional_open(
    schema: Any, pkg: dict[str, Any], extra: dict[str, Any] | None = None
) -> list[dict[str, Any]]:
    """Optional text and choice questions the live form asks that nothing on file answers yet. They
    are put to the model with the required ones so every field that can honestly be filled is (a
    legal question only from the person's own saved answer; a box to tick is never ticked; the
    cover letter comes from the package)."""
    answers = {**pkg.get("answers", {}), **(extra or {})}
    out: list[dict[str, Any]] = []
    for f in schema.fields:
        if f.required or f.kind not in ("text", "choice") or f.name == "cover_letter":
            continue
        have = answers.get(f.name)
        if have and takes(f, str(have["value"])):
            continue
        item: dict[str, Any] = {"kind": "answer", "field": f.name, "question": f.label}
        item |= answers_mod.about_field(f)
        if f.options:
            item["options"] = list(f.options)
        out.append(item)
    return out


def _fit_fraction(app: Application) -> float | None:
    """How good a fit, 0 to 1, for the run panel: only the fit score (0 to 100) says that. The
    ranking number the queue sorts by is not a percentage and is never shown as one."""
    fit = ((app.match or {}).get("fit") or {}).get("score")
    return (
        round(max(0.0, min(float(fit), 100.0)) / 100, 2) if isinstance(fit, int | float) else None
    )


REFUSING_FOR = timedelta(days=14)  # then it is tried again
FLAGGED = "The employer's site took this for an automated application."
DESKTOP_WAIT = timedelta(hours=24)  # how long a job waits for the candidate's computer to be open


COMPUTER_USED = timedelta(days=7)  # the desktop app was opened this lately: worth waiting for


async def _has_computer(db: AsyncSession, user_id: uuid.UUID, now: datetime) -> bool:
    """Do they use the desktop app? Without it there is no computer to wait for."""
    if (await runlog.state_for(db, user_id)).execution_mode == "desktop":
        return True  # they chose it
    seen = select(func.max(Executor.last_seen)).where(Executor.user_id == user_id)
    last = (await db.execute(seen)).scalar_one()
    return last is not None and last >= now - COMPUTER_USED


def waiting_for_desktop(app: Application) -> bool:
    return bool((app.match or {}).get("needs_desktop"))


def can_finish_there(app: Application) -> bool:
    """A person's check is all that stopped it, so their own computer can still send it."""
    return app.status == "apply_yourself" and bool((app.match or {}).get("check"))


def quick(app: Application) -> bool:
    """One thing is left that takes the person a moment on a screen: a check, or an emailed code."""
    if app.status == "needs_input":
        return codes.waits(app)
    return can_finish_there(app) or (app.status == "queued" and waiting_for_desktop(app))


def _your_turn(app: Application, now: datetime, *, check: bool = False) -> None:
    """Only something on the employer's page stopped it, and only the person can do it: say so now
    (waiting.py), not when they next look through the list."""
    app.match = {**(app.match or {}), "your_turn": now.isoformat(), "check": check}


def _refused(app: Application, now: datetime) -> None:
    """The site turned our server away and did not take it: only their own browser will do."""
    _your_turn(app, now)
    app.match = {**(app.match or {}), "refused": True}


async def refusing_hosts(db: AsyncSession, now: datetime) -> frozenset[str]:
    """Sites that lately turned our server away more than once, a person's check passed or not.
    Nobody is sent through a check there for nothing."""
    rows = await db.execute(
        select(SubmissionAttempt.host)
        .where(
            SubmissionAttempt.claimed_at > now - REFUSING_FOR,
            SubmissionAttempt.failure_message == FLAGGED,
            SubmissionAttempt.host.is_not(None),
        )
        .group_by(SubmissionAttempt.host)
        .having(func.count() >= 2)
    )
    return frozenset(h for h in rows.scalars() if h)


def by_hand(app: Application, url: str | None, refusing: frozenset[str]) -> bool:
    """Prepared, and only the person's own browser can send it."""
    if app.status == "apply_yourself" and (app.match or {}).get("refused"):
        return True
    return quick(app) and not codes.waits(app) and (urlsplit(url or "").hostname or "") in refusing


async def checks_waiting(db: AsyncSession, user_id: uuid.UUID) -> list[uuid.UUID]:
    """The applications that wait for the person to pass a human check at their own computer, the
    longest wait first. Everything else in them is done."""
    rows = await db.execute(
        select(Application.id)
        .where(
            Application.user_id == user_id,
            Application.status == "queued",
            NEEDS_DESKTOP == "true",
        )
        .order_by(Application.match["needs_desktop_at"].as_string())
    )
    return list(rows.scalars())


def _desktop_wait_since(app: Application) -> datetime:
    raw = (app.match or {}).get("needs_desktop_at")
    try:
        return datetime.fromisoformat(str(raw))
    except ValueError:
        return datetime.now().astimezone()


async def _to_desktop(
    db: AsyncSession,
    attempt: SubmissionAttempt,
    app: Application,
    mode: str,
    now: datetime,
    *,
    not_before: datetime | None = None,
) -> str:
    """The form asks for a human check. The server never passes one, but the candidate can at their
    own computer: the application goes back in the queue marked for the desktop, which fills the
    form in and waits for them to tick the box. Nothing was sent, so this costs no quota. Someone
    who chose "our servers only", or does not use the desktop app, has no desktop to send it to: it
    goes to them straight away."""
    if (
        mode == "cloud"
        or codes.person_is_here(app, now)  # they were here for it already
        or not await _has_computer(db, app.user_id, now)
    ):
        _your_turn(app, now, check=True)
        return await _hand_over(db, attempt, app, "The form asks for a human check.", now)
    attempt.state, attempt.finished_at = "cancelled", now
    await plans.give_back(db, attempt, now)
    attempt.failure_class, attempt.failure_message = "needs_desktop", "human check"
    app.status = "queued"
    app.not_before = not_before
    since = str((app.match or {}).get("needs_desktop_at") or "") if waiting_for_desktop(app) else ""
    app.match = {
        **(app.match or {}),
        "needs_desktop": True,
        "needs_desktop_at": since or now.isoformat(),  # the wait is counted from the first time
    }
    await pipeline.log(
        db, app, "waiting_for_desktop", reason="The form asks for a human check: waiting for you."
    )
    await _event(
        db, attempt, app, "review_required", now, reason="a quick human check, at your computer"
    )
    await db.commit()
    return "cancelled"


async def _give_up_waiting(db: AsyncSession, app: Application, now: datetime) -> None:
    _your_turn(app, now, check=True)
    app.match = {**(app.match or {}), "needs_desktop": False}
    app.status, app.channel, app.needs_input = "apply_yourself", "manual", []
    await pipeline.log(
        db, app, "handed_over", reason="Your computer was not open to pass the check."
    )


async def _hand_over(
    db: AsyncSession, attempt: SubmissionAttempt, app: Application, why: str, now: datetime
) -> str:
    """The site's form cannot be completed by the app. Nothing was sent, so the attempt costs no
    quota; the prepared CV and note wait for the person to submit on the employer's own site."""
    app.match = {k: v for k, v in (app.match or {}).items() if k != "code_now"}
    attempt.state, attempt.finished_at = "cancelled", now
    await plans.give_back(db, attempt, now)
    attempt.failure_class, attempt.failure_message = "handed_over", why[:300]
    app.status, app.channel, app.needs_input = "apply_yourself", "manual", []
    await pipeline.log(db, app, "handed_over", reason=why)
    await _event(db, attempt, app, "review_required", now, reason=why, handed_over=True)
    await db.commit()
    return "cancelled"


async def _transient(
    db: AsyncSession, attempt: SubmissionAttempt, app: Application, exc: AdapterError, now: datetime
) -> str:
    """A failure before anything was sent. Try again later, with growing waits, a few times."""
    prior = (
        await db.execute(
            select(SubmissionAttempt.id).where(
                SubmissionAttempt.application_id == app.id,
                SubmissionAttempt.failure_class == "transient",
            )
        )
    ).all()
    if len(prior) + 1 >= MAX_TRANSIENT_RETRIES or not exc.transient:
        attempt.state, attempt.finished_at = "failed", now
        await plans.give_back(db, attempt, now)
        attempt.failure_class, attempt.failure_message = exc.code, exc.message
        # the reason is read and, when something can be done about it, it is tried once more
        fix = repair.plan(exc.message)
        if fix and not (app.match or {}).get("repair_tried"):
            app.match = {**(app.match or {}), "repair_tried": fix, "repair_reason": exc.message}
            app.status, app.not_before = "queued", now + REPAIR_DELAY
            await pipeline.log(db, app, "repair", reason=exc.message, fix=fix)
            await _event(
                db,
                attempt,
                app,
                "application_retrying",
                now,
                reason=f"Trying again: {fix}",
                failed_because=exc.message[:200],
            )
            await db.commit()
            return "failed"
        metrics.autoapply_dispatch.labels(attempt.channel, "failed").inc()
        app.status = "failed"
        if attempt.channel == "form":  # why, so that the next ones do better (lessons.py)
            posting = await db.get(JobPosting, app.posting_id)
            await lessons.failed(
                db, app, posting.application_url if posting else "", exc.message, now
            )
        await pipeline.log(db, app, "failed", reason=exc.message)
        await _event(db, attempt, app, "application_failed", now, reason=exc.message, code=exc.code)
        await db.commit()
        await record_from(db, "autoapply.application_failed", user_id=app.user_id, reason=exc.code)
        return "failed"
    wait = timedelta(minutes=min(2 ** len(prior), 60))
    await _release(
        db,
        attempt,
        app,
        action="wait",
        reason=exc.message,
        now=now,
        not_before=now + wait,
        transient=True,
    )
    await db.commit()
    return "cancelled"


async def _record(
    maker: async_sessionmaker[AsyncSession],
    claim: Claim,
    result: Any,
    error: AdapterError | None,
    now: datetime,
    seconds: float | None = None,
) -> str:
    async with maker() as db:
        attempt = await db.get(SubmissionAttempt, claim.attempt_id, with_for_update=True)
        app = await db.get(Application, claim.application_id, with_for_update=True)
        assert attempt is not None and app is not None
        return await settle(db, attempt, app, claim.channel, result, error, now, seconds)


async def _event(
    db: AsyncSession,
    attempt: SubmissionAttempt,
    app: Application,
    kind: str,
    now: datetime,
    **kw: Any,
) -> None:
    await runlog.add(
        db,
        app.user_id,
        kind,
        application_id=app.id,
        attempt_id=attempt.id,
        executor=attempt.executor,
        now=now,
        **kw,
    )


async def settle(
    db: AsyncSession,
    attempt: SubmissionAttempt,
    app: Application,
    channel: str,
    result: Any,
    error: AdapterError | None,
    now: datetime,
    seconds: float | None = None,
) -> str:
    """Record how a carried-out attempt ended, whoever carried it out (this server or the desktop).
    Commits."""
    attempt.duration_ms = max(0, int((now - attempt.claimed_at).total_seconds() * 1000))
    seen = getattr(result, "page", None) or getattr(error, "page", None)
    if seen is not None:  # what the employer's page showed, whichever way it went
        await db.execute(
            pg_insert(AttemptPage)
            .values(
                attempt_id=attempt.id,
                url=seen.url[:500],
                text=seen.text[:1500].replace("\x00", ""),
                image=seen.image or None,
                taken_at=now,
            )
            .on_conflict_do_nothing()
        )
    if channel == "form":
        ours = attempt.executor == "cloud"
        ended = (
            "confirmed"
            if error is None
            else formbook.outcome_of(error.code, error.message, error.transient)
        )
        if ended:  # what it says about this version of the form, for everyone
            took = seconds if ours else attempt.duration_ms / 1000
            await formbook.learn(db, app.posting_id, ended, now=now, ours=ours, seconds=took)
        metrics.autoapply_browser_seconds.labels(attempt.executor).inc(attempt.duration_ms / 1000)
    if error is None:
        attempt.state, attempt.finished_at = "confirmed", now
        if channel == "form":
            attempt.provider_ref = result.reference
            attempt.receipt = {
                "reference": result.reference,
                "evidence": result.evidence[:300],
                "provider": result.provider,
                "steps": result.steps,
                "documents": result.documents,
                "sent": result.sent,  # what the page held just before the press
                "cv_version": cv_version(app.package or {}),
                "executor": attempt.executor,
                "verified_at": now.isoformat(),
            }
            app.status = "submitted"
            await lessons.worked(db, app, now)
        else:
            attempt.provider_ref, attempt.thread_ref = result.message_id, result.thread_id
            app.status = "sent_email"
        await pipeline.log(db, app, app.status, channel=channel, reference=attempt.provider_ref)
        await _event(
            db,
            attempt,
            app,
            "submission_verified",
            now,
            reference=attempt.provider_ref,
            provider=getattr(result, "provider", "") or channel,
        )
        await db.commit()
        await record_from(db, "autoapply.application_sent", user_id=app.user_id, channel=channel)
        return "confirmed"
    if error.code == "interrupted":
        # skip or stop, pressed by the candidate before the button was reached: nothing was sent
        attempt.state, attempt.finished_at = "cancelled", now
        await plans.give_back(db, attempt, now)
        attempt.failure_class, attempt.failure_message = "interrupted", error.message
        if error.message == "skip":
            app.status, app.skip_reason = "skipped", pipeline.USER_SKIPPED
            await pipeline.log(db, app, "skipped", reason="by you, while it was running")
            await _event(db, attempt, app, "application_skipped", now, reason="you skipped it")
        else:
            app.status = "queued"  # stopped: it waits for the candidate to start again
            await pipeline.log(db, app, "held_back", reason="you stopped the run")
            await _event(db, attempt, app, "application_cancelled", now, reason="you stopped it")
        await db.commit()
        return "cancelled"
    if error.code == "code_needed":  # the page still waits for it: nothing was accepted
        await _ask_for_code(db, attempt, app, now)
        await db.commit()
        return "cancelled"
    if error.code == "needs_input":
        # the form asked something only the candidate can answer: nothing was sent
        attempt.state, attempt.finished_at = "cancelled", now
        await plans.give_back(db, attempt, now)
        attempt.failure_class, attempt.failure_message = "needs_input", error.message
        if attempt.executor == "cloud":  # what we saw ourselves is kept with the job's form
            posting = await db.get(JobPosting, app.posting_id)
            assert posting is not None
            await formbook.asked_later(db, posting, error.need, now)
        # what the form was given and did not take is not an answer to it any more
        given = (app.package or {}).get("answers") or {}
        asked = [
            {**n, "tried": str(given[n["field"]].get("value"))} if n.get("field") in given else n
            for n in error.need
        ]
        if pipeline.fit_settings().autoapply_autonomous and gaps.answerable(asked):
            gaps.wait(app, asked, live=True)
            await pipeline.log(db, app, gaps.WAITING, questions=len(asked))
        else:
            app.status = "needs_input"
            app.needs_input = [{**n, "live": True} for n in asked]
            await pipeline.log(db, app, "needs_input", reason="the form asked something new")
        await _event(
            db,
            attempt,
            app,
            "review_required",
            now,
            reason="the form asks something only you can answer",
            questions=[str(n.get("question", ""))[:120] for n in error.need][:5],
        )
        await db.commit()
        return "cancelled"
    if channel == "form" and (
        error.code == "human_check"
        or (error.code == "rejected" and "human check" in error.message.lower())
    ):
        # a check met on a later step, or on the press: nothing was sent, and the person passes it
        mode = (await runlog.state_for(db, app.user_id)).execution_mode
        return await _to_desktop(db, attempt, app, mode, now)
    if error.code == "flagged":  # the site does not want this filled in by an app: theirs to send
        _refused(app, now)
        return await _hand_over(db, attempt, app, error.message, now)
    if error.code == "ambiguous":
        attempt.state = "ambiguous"
        attempt.failure_class, attempt.failure_message = "ambiguous", error.message
        app.status = "confirmation_pending"
        await pipeline.log(db, app, "confirmation_pending", reason=error.message)
        await _event(db, attempt, app, "application_paused", now, reason=runlog.CONFIRMING)
        await db.commit()
        metrics.autoapply_dispatch.labels(channel, "ambiguous").inc()
        return "ambiguous"
    if error.code == "reauth":
        conn = await mailbox.get(db, app.user_id)
        if conn is not None:
            await mailbox.mark_reauth(db, conn)
        attempt.state, attempt.finished_at, attempt.failure_class = "cancelled", now, "reauth"
        await plans.give_back(db, attempt, now)
        app.status = "queued"
        await pipeline.log(db, app, "held_back", reason="your mailbox needs to be reconnected")
        await _event(db, attempt, app, "application_paused", now, reason="reconnect your mailbox")
        await db.commit()
        return "cancelled"
    return await _transient(db, attempt, app, error, now)


async def _ask_for_code(
    db: AsyncSession, attempt: SubmissionAttempt, app: Application, now: datetime
) -> None:
    attempt.state, attempt.finished_at = "cancelled", now
    await plans.give_back(db, attempt, now)
    attempt.failure_class, attempt.failure_message = "code_needed", codes.ON_PAGE
    app.status, app.needs_input = "needs_input", [codes.ask()]
    app.match = {k: v for k, v in (app.match or {}).items() if k not in ("code_now", "code_told")}
    await pipeline.log(db, app, "needs_input", reason="the employer emailed you a code")
    await _event(db, attempt, app, "review_required", now, reason="the employer emailed you a code")


async def _declined(
    db: AsyncSession, attempt: SubmissionAttempt, app: Application, why: str, now: datetime
) -> None:
    attempt.state, attempt.finished_at = "failed", now
    await plans.give_back(db, attempt, now)
    attempt.failure_class, attempt.failure_message = "rejected", why[:300]
    app.status, app.needs_input = "failed", []
    await pipeline.log(db, app, "failed", reason=why)
    await _event(db, attempt, app, "application_failed", now, reason=why)
    await db.commit()


async def _turned_away(db: AsyncSession, now: datetime) -> int:
    """Kept as unclear, though the page we kept says it was not taken: theirs to send themselves."""
    rows = await db.execute(
        select(SubmissionAttempt, Application, AttemptPage.text)
        .join(Application, Application.id == SubmissionAttempt.application_id)
        .join(AttemptPage, AttemptPage.attempt_id == SubmissionAttempt.id)
        .where(
            SubmissionAttempt.state == "ambiguous",
            Application.status == "confirmation_pending",
            or_(
                SubmissionAttempt.failure_message == FLAGGED,
                AttemptPage.text.op("~*")(r"(could ?n.t|could not|cannot|not) submit"),
            ),
        )
        .limit(50)
        .with_for_update(of=(SubmissionAttempt, Application), skip_locked=True)
    )
    n = 0
    for attempt, app, text in rows.all():
        why = judge.declined(text or "")
        if why or (attempt.failure_message == FLAGGED and judge.turned_away(text or "")):
            await db.refresh(attempt, with_for_update=True)  # each one is committed by itself
            await db.refresh(app, with_for_update=True)
            if attempt.state != "ambiguous" or app.status != "confirmation_pending":
                continue
            if why:  # it said no, and why: nothing is waited for any more
                await _declined(db, attempt, app, judge.DECLINED + why, now)
            else:
                _refused(app, now)
                await _hand_over(db, attempt, app, FLAGGED, now)
            n += 1
    return n


async def reconcile(
    maker: async_sessionmaker[AsyncSession], adapters: Adapters, now: datetime
) -> dict[str, int]:
    """Settle attempts whose outcome is unknown, and recover work a dead worker left behind."""
    settings = adapters.settings
    stats = {"confirmed": 0, "still_unknown": 0, "released": 0, "asked": 0}
    async with maker() as db:
        # a claim never dispatched: the worker died before sending, so it is safe to give back
        stale = (
            (
                await db.execute(
                    select(SubmissionAttempt).where(
                        SubmissionAttempt.state == "claimed",
                        SubmissionAttempt.claimed_at
                        < now - timedelta(minutes=settings.autoapply_claim_timeout_minutes),
                        # an executor still reporting progress owns it
                        or_(
                            SubmissionAttempt.lease_until.is_(None),
                            SubmissionAttempt.lease_until < now,
                        ),
                    )
                )
            )
            .scalars()
            .all()
        )
        for a in stale:
            app = await db.get(Application, a.application_id)
            assert app is not None
            await _release(
                db, a, app, action="wait", reason="the worker stopped", now=now, transient=True
            )
            stats["released"] += 1
        stats["released"] += await _turned_away(db, now)
        # dispatched, no result: the call may or may not have happened
        crashed = (
            (
                await db.execute(
                    select(SubmissionAttempt).where(
                        SubmissionAttempt.state == "dispatched",
                        SubmissionAttempt.dispatched_at < now - DISPATCH_GRACE,
                        or_(
                            SubmissionAttempt.lease_until.is_(None),
                            SubmissionAttempt.lease_until < now,
                        ),
                    )
                )
            )
            .scalars()
            .all()
        )
        for a in crashed:
            a.state = "ambiguous"
            app = await db.get(Application, a.application_id)
            assert app is not None
            if a.channel != "outreach":
                app.status = "confirmation_pending"
        await db.commit()
    async with maker() as db:
        pending = (
            (
                await db.execute(
                    select(SubmissionAttempt).where(SubmissionAttempt.state == "ambiguous")
                )
            )
            .scalars()
            .all()
        )
        for a in pending:
            app = await db.get(Application, a.application_id)
            assert app is not None
            posting = await db.get(JobPosting, app.posting_id)
            assert posting is not None
            if a.channel == "form" and a.failure_message == codes.ON_PAGE:
                await _ask_for_code(db, a, app, now)  # not unclear: the page waited for the code
                stats["asked"] += 1
                continue
            if now - (a.dispatched_at or a.claimed_at) < RECONCILE_DELAY:
                stats["still_unknown"] += 1
                continue
            found = await _look_for_evidence(db, adapters, a, posting)
            if found:
                a.state, a.finished_at = "confirmed", now
                if a.channel == "outreach":
                    a.provider_ref, a.thread_ref = found["ref"], found.get("thread")
                    await outreach_settled(db, a, "sent")
                elif a.channel == "form":
                    await formbook.learn(db, posting.id, "confirmed", now=now, was_unknown=True)
                    a.provider_ref, a.receipt = (
                        found["ref"],
                        {"reference": found["ref"], "found_later": True},
                    )
                    app.status = "submitted"
                    await lessons.worked(db, app, now)
                else:
                    a.provider_ref, a.thread_ref = found["ref"], found.get("thread")
                    app.status = "sent_email"
                await pipeline.log(db, app, "confirmed_later", channel=a.channel)
                stats["confirmed"] += 1
            elif now - (a.dispatched_at or a.claimed_at) > timedelta(
                hours=settings.autoapply_reconcile_hours
            ):
                if not any(n.get("kind") == "confirm" for n in app.needs_input or []):
                    app.needs_input = [
                        {
                            "kind": "confirm",
                            "field": "confirm",
                            "question": "Did this application go through?",
                            "reason": "We could not confirm it. Check your email or the employer's "
                            "site, then tell us.",
                        }
                    ]
                    await pipeline.log(db, app, "needs_input", reason="could not confirm")
                    stats["asked"] += 1
                stats["still_unknown"] += 1
            else:
                stats["still_unknown"] += 1
        await db.commit()
    return stats


async def _look_for_evidence(
    db: AsyncSession, adapters: Adapters, a: SubmissionAttempt, posting: JobPosting
) -> dict[str, str] | None:
    try:
        if a.channel == "form":
            r = await adapters.form.find_receipt(
                posting.application_url or "", idempotency_key=a.idempotency_key
            )
            return {"ref": r.reference} if r else None
        conn = await mailbox.get(db, a.user_id)
        if conn is None or conn.status != "connected":
            return None
        sent = await adapters.mailbox.find_sent(
            mailbox.token(adapters.settings, conn), message_id(a.idempotency_key)
        )
        return {"ref": sent.message_id, "thread": sent.thread_id or ""} if sent else None
    except AdapterError:
        return None  # cannot look right now; try again on the next pass


async def confirmed_by_employer(
    db: AsyncSession, app: Application, *, subject: str, now: datetime
) -> bool:
    """The employer wrote back about an application we could not confirm: that is the proof it
    arrived. The caller commits. Returns whether there was one to settle."""
    if app.status != "confirmation_pending":
        return False
    attempt = (
        (
            await db.execute(
                select(SubmissionAttempt)
                .where(
                    SubmissionAttempt.application_id == app.id,
                    SubmissionAttempt.state == "ambiguous",
                    SubmissionAttempt.channel.in_(("form", "email")),
                )
                .order_by(SubmissionAttempt.claimed_at.desc())
            )
        )
        .scalars()
        .first()
    )
    if attempt is None:
        return False
    attempt.state, attempt.finished_at = "confirmed", now
    attempt.receipt = {
        **(attempt.receipt or {}),
        "evidence": f"The employer's email: {subject}"[:300],
        "found_later": True,
        "verified_at": now.isoformat(),
    }
    if attempt.channel == "form":
        await formbook.learn(db, app.posting_id, "confirmed", now=now, was_unknown=True)
        await lessons.worked(db, app, now)
    app.status = "sent_email" if attempt.channel == "email" else "submitted"
    app.needs_input = []
    await pipeline.log(db, app, "confirmed_later", channel=attempt.channel, by="employer's email")
    return True


async def resolve_by_candidate(
    db: AsyncSession, app: Application, *, sent: bool, now: datetime
) -> None:
    """The candidate says what really happened to an application we could not confirm."""
    attempt = (
        (
            await db.execute(
                select(SubmissionAttempt)
                .where(
                    SubmissionAttempt.application_id == app.id,
                    SubmissionAttempt.state == "ambiguous",
                )
                .order_by(SubmissionAttempt.claimed_at.desc())
            )
        )
        .scalars()
        .first()
    )
    if attempt is None:
        return
    attempt.finished_at = now
    app.needs_input = []
    if sent:
        attempt.state = "confirmed"
        app.status = "sent_email" if attempt.channel == "email" else "submitted"
        await pipeline.log(db, app, "confirmed_by_you", channel=attempt.channel)
    else:
        attempt.state, attempt.failure_class = "failed", "reported_not_sent"
        await plans.give_back(db, attempt, now)
        app.status = "queued"  # only now may it be sent again, as a new attempt
        await pipeline.log(db, app, "retry_allowed", reason="you said it did not go through")
    await db.commit()


async def expire_unsent(maker: async_sessionmaker[AsyncSession], now: datetime) -> int:
    """When a campaign ends, applications still waiting to go out are given up, not left queued."""
    async with maker() as db:
        rows = (
            (
                await db.execute(
                    select(Application)
                    .join(Campaign, Campaign.id == Application.campaign_id)
                    .where(
                        Campaign.status == "ended",
                        Application.status.in_(pipeline.OPEN_STATES),
                    )
                )
            )
            .scalars()
            .all()
        )
        for app in rows:
            app.status = "skipped"
            app.skip_reason = "The 30-day search ended before this went out."
            app.needs_input = []
            await pipeline.log(db, app, "skipped", reason="campaign ended")
        await db.commit()
        return len(rows)


async def dispatch_user(
    maker: async_sessionmaker[AsyncSession], user_id: uuid.UUID, adapters: Adapters, now: datetime
) -> int:
    """Send everything that may go out now for one candidate, within their limits."""
    sent = 0
    tried: set[str] = set()
    began = time.monotonic()
    while True:
        claim = await claim_next(maker, user_id, adapters, now)
        if claim is None:
            return sent
        state = await execute(maker, claim, adapters, now)
        sent += state in ("confirmed", "ambiguous")
        if state != "cancelled":
            continue
        # something held it back: the next pass tries again, unless its person pressed Start on
        # another one meanwhile and is looking at the screen
        at = now + timedelta(seconds=time.monotonic() - began)
        press = await _pressed(maker, user_id, at)
        if press is None or press in tried:
            return sent
        tried.add(press)
        now, began = at, time.monotonic()


async def _pressed(
    maker: async_sessionmaker[AsyncSession], user_id: uuid.UUID, now: datetime
) -> str | None:
    """The latest press of Start that waits for its form to be opened, or None."""
    async with maker() as db:
        rows = await db.execute(_started_by_hand(user_id))
        return max(
            (str(a.match["code_now"]) for a in rows.scalars() if codes.person_is_here(a, now)),
            default=None,
        )
