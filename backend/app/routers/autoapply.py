"""Auto-Apply: the candidate's search, authorisation and 30-day campaign. Everything here belongs to
the signed-in person; the flag `AUTOAPPLY_ENABLED` turns the whole feature off (404)."""

import re
import textwrap
import uuid
from collections.abc import Callable
from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import false, func, literal, or_, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.adapters.interfaces import LlmProvider
from app.autoapply import answers as answers_mod
from app.autoapply import campaign as camp
from app.autoapply import (
    clock,
    codes,
    crypto,
    cvfile,
    dashboard,
    delivery,
    discovery,
    facts,
    gaps,
    interviews,
    live,
    mailboxes,
    outbox,
    outreach,
    pipeline,
    recruiting,
    rules,
    runlog,
)
from app.autoapply import mailbox as mbx
from app.autoapply import smtpmail as smtp
from app.autoapply import waiting as waits
from app.autoapply.adapters import AdapterError, DiscoveryAdapter, FormAdapter, MailboxAdapter
from app.autoapply.discovery import source_labels
from app.autoapply.gmail import APP_STATE, STATE_COOKIE, GmailOAuth
from app.autoapply.schemas import (
    AnswerApplicationIn,
    AnswerIn,
    AnswerOut,
    ApplicationDetail,
    ApplicationEventOut,
    ApplicationOut,
    ApplicationPage,
    ApproveIn,
    AttemptOut,
    CampaignOut,
    CandidateApp,
    ChooseIn,
    CodeIn,
    CodeStep,
    ConfirmTimeIn,
    ConnectIn,
    ConnectOut,
    ConnectSmtpIn,
    DashboardOut,
    DaySentOut,
    DeckOut,
    Disclosure,
    EnableIn,
    FactsIn,
    FactsOut,
    FinishConnectIn,
    GapAnswersIn,
    GapAnswersOut,
    GapJobOut,
    GapsOut,
    InterviewOut,
    JobUrlIn,
    LinkEventIn,
    MailboxCheckOut,
    MailboxOut,
    OutreachIn,
    OutreachOut,
    PostingOut,
    PrepareOut,
    PrimaryAction,
    ProfileOut,
    QuickChecksOut,
    RecheckIn,
    RecheckOut,
    RecruitingOut,
    ResolveIn,
    RetryFailedIn,
    RetryFailedOut,
    RunOut,
    SaveIn,
    SearchProfileIn,
    SmtpProviderOut,
    StartupSentOut,
    StatusOut,
    TapIn,
    UsageOut,
)
from app.config import Settings, get_settings
from app.db import get_db
from app.deps import current_user, get_notifier, get_runner, maybe_user, require_interviews
from app.errors import ApiError
from app.hunt import engine as hunt_engine
from app.hunt import template as email_template
from app.models import (
    Application,
    ApplicationEvent,
    AttemptPage,
    CandidateAnswer,
    CandidateFacts,
    DiscoveryRun,
    HuntSettings,
    InterviewLink,
    JobPosting,
    Note,
    Outreach,
    RecruitingEvent,
    SearchProfile,
    SubmissionAttempt,
    User,
)
from app.repositories import CompaniesRepo, UsageRepo
from app.schemas.api import StatusOut as Ok
from app.services import invites, people, plans
from app.services.app_handoff import app_handoff, challenge_of
from app.services.events import record_from
from app.services.notify import Notifier
from app.services.providers import build_answer_llm
from app.workers.research_worker import ResearchRunner
from app.workers.schedule import send_now


def get_now() -> datetime:
    """The current time. Tests replace this to move through a whole campaign."""
    return clock.utcnow()


def get_llm(settings: Settings = Depends(get_settings)) -> LlmProvider:  # noqa: B008
    return build_answer_llm(settings)


def get_sources(
    request: Request,
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> list[DiscoveryAdapter]:
    """The discovery sources, built once per process."""
    sources = getattr(request.app.state, "autoapply_sources", None)
    if sources is None:
        sources = discovery.build_sources(settings)
        request.app.state.autoapply_sources = sources
    return sources


def get_form(
    request: Request,
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> FormAdapter:
    """The employer-form adapter named in the settings (the fixture unless set to the browser)."""
    form = getattr(request.app.state, "autoapply_form", None)
    if form is None:
        from app.autoapply import forms

        form = forms.build(settings)
        request.app.state.autoapply_form = form
    return form


def get_mailbox_adapter(
    request: Request,
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> MailboxAdapter:
    """Gmail when it is configured and chosen, else the fixture (which touches nobody); app-password
    mailboxes are added beside either when they are switched on."""
    adapter = getattr(request.app.state, "autoapply_mailbox_adapter", None)
    if adapter is None:
        adapter = mailboxes.build(settings)
        request.app.state.autoapply_mailbox_adapter = adapter
    return adapter


async def _outreach_active(db: AsyncSession, user_id: Any) -> bool:
    """Startup outreach is by invitation: only people it was switched on for see any of it."""
    row = await db.execute(select(User.outreach_access).where(User.id == user_id))
    return row.scalar_one_or_none() == "active"


async def _startup_counts(
    db: AsyncSession, settings: Settings, user_id: Any
) -> dict[str, int] | None:
    if not settings.startup_outreach_enabled or not await _outreach_active(db, user_id):
        return None
    from app.hunt import engine as hunt_engine  # local: optional feature

    return await hunt_engine.counts(db, user_id)


async def _startup_recent(
    db: AsyncSession, settings: Settings, user_id: Any
) -> list[StartupSentOut]:
    """The latest startup pitches, so they sit in the same activity list as job applications."""
    if not settings.startup_outreach_enabled or not await _outreach_active(db, user_id):
        return []
    from app.hunt import engine as hunt_engine  # local: optional feature

    return [
        StartupSentOut(
            id=str(t.id),
            company=s.name,
            to_name=(c.name or "").strip(),
            status=t.status,
            subject=t.subject,
            sent_at=t.sent_at,
        )
        for t, s, c in await hunt_engine.recent_sent(db, user_id)
    ]


def feature_on(settings: Settings = Depends(get_settings)) -> None:  # noqa: B008
    if not settings.autoapply_enabled:
        raise ApiError(404, "not_found", "Not found.")


router = APIRouter(prefix="/api/autoapply", tags=["autoapply"], dependencies=[Depends(feature_on)])

FIELD = re.compile(r"[^a-z0-9_]+")
Now = Callable[[], datetime]


def _problem(exc: Exception) -> ApiError:
    if isinstance(exc, camp.CampaignError):
        return ApiError(exc.status, exc.code, exc.message)
    return ApiError(422, "invalid_profile", str(exc))


async def _recheck(
    db: AsyncSession, user_id: Any, llm: LlmProvider, form: FormAdapter, now: datetime
) -> None:
    """Judge open applications again against the current rules, facts and answers."""
    c = await camp.current(db, user_id)
    prof = await camp.get_profile(db, user_id)
    if c is None or prof is None or c.status != "active" or c.ends_at <= now:
        return
    ctx = await pipeline.load_context(db, user_id, c, prof, llm=llm, form=form, now=now)
    await pipeline.reevaluate_open(db, ctx)


def _profile_out(p: SearchProfile) -> ProfileOut:
    return ProfileOut(
        criteria=p.criteria,
        timezone=p.timezone,
        active_hours=p.active_hours,
        channels=rules.clean_channels(p.channels),
        daily_application_cap=p.daily_application_cap,
        daily_outreach_cap=p.daily_outreach_cap,
        paused=p.paused,
        version=p.version,
        pick_first=bool(p.pick_first),
    )


async def mailbox_address(db: AsyncSession, user_id: Any) -> str | None:
    """The connected mailbox, if any. Replaced by the real lookup once mailboxes exist."""
    from app.autoapply import mailbox  # local: mailbox support is added in a later step

    return await mailbox.connected_address(db, user_id)


@router.get("/status")
async def status(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> StatusOut:
    prof = await camp.get_profile(db, user.id)
    c = await camp.current(db, user.id)
    return StatusOut(
        enabled=True,
        demo=settings.autoapply_sample_jobs,
        campaign=CampaignOut(**camp.progress(c, prof, now)),
    )


@router.get("/profile")
async def read_profile(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ProfileOut:
    prof = await camp.get_profile(db, user.id)
    if prof is None:
        return ProfileOut(
            criteria={},
            timezone="UTC",
            active_hours={},
            channels=rules.clean_channels({}),
            daily_application_cap=10,
            daily_outreach_cap=3,
            paused=False,
            version=0,
        )
    return _profile_out(prof)


@router.put("/profile")
async def write_profile(
    body: SearchProfileIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    llm: LlmProvider = Depends(get_llm),  # noqa: B008
    form: FormAdapter = Depends(get_form),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> ProfileOut:
    before = await camp.get_profile(db, user.id)
    old_version = before.version if before else 0
    try:
        prof = await camp.save_profile(db, user.id, **body.model_dump())
    except (rules.ProfileProblem, camp.CampaignError) as exc:
        raise _problem(exc) from None
    if prof.version != old_version:
        await _recheck(db, user.id, llm, form, now)  # new rules apply to work not yet sent
    return _profile_out(prof)


# ----------------------------------------------------------------------------- CV facts


async def _cv(db: AsyncSession, user_id: Any) -> str:
    return (
        await db.execute(select(Note.content).where(Note.user_id == user_id))
    ).scalar_one_or_none() or ""


@router.get("/facts")
async def read_facts(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> FactsOut | None:
    row = await facts.get(db, user.id)
    if row is None:
        return None
    changed = row.cv_hash is not None and row.cv_hash != facts.cv_hash(await _cv(db, user.id))
    return FactsOut(
        data=row.data, version=row.version, verified_at=row.verified_at, cv_changed=changed
    )


@router.post("/facts/extract")
async def extract_facts(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    llm: LlmProvider = Depends(get_llm),  # noqa: B008
) -> FactsOut:
    """Read the CV into a draft for the person to check. Nothing is confirmed by this call."""
    cv = await _cv(db, user.id)
    if not cv.strip():
        raise ApiError(422, "no_cv", "Upload your CV first.")
    draft, from_model = await facts.extract(llm, cv, email=user.email, name=user.full_name)
    contact = draft["contact"]
    # what the person already told us in Settings fills any gap the CV left
    for key, known in (
        ("name", user.full_name),
        ("phone", user.phone),
        ("location", user.location),
    ):
        if not contact.get(key) and known:
            contact[key] = known
    if user.linkedin_url and user.linkedin_url not in draft["links"]:
        draft["links"] = [*draft["links"], user.linkedin_url][:10]
    return FactsOut(data=draft, version=0, verified_at=None, from_model=from_model)


@router.put("/facts")
async def write_facts(
    body: FactsIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    llm: LlmProvider = Depends(get_llm),  # noqa: B008
    form: FormAdapter = Depends(get_form),  # noqa: B008
) -> FactsOut:
    cv = await _cv(db, user.id)
    if not cv.strip():
        raise ApiError(422, "no_cv", "Upload your CV first.")
    row = await facts.save(db, user.id, body.data, cv=cv, now=now, verified=body.verified)
    await _recheck(db, user.id, llm, form, now)
    return FactsOut(data=row.data, version=row.version, verified_at=row.verified_at)


# ----------------------------------------------------------------------- reusable answers


def _answer_out(a: CandidateAnswer) -> AnswerOut:
    return AnswerOut(
        field=a.field,
        question=a.question,
        value=a.value,
        provenance=a.provenance,
        reusable=a.reusable,
        confirmed_at=a.confirmed_at,
        version=a.version,
    )


@router.get("/answers")
async def list_answers(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> list[AnswerOut]:
    rows = (
        (
            await db.execute(
                select(CandidateAnswer)
                .where(
                    CandidateAnswer.user_id == user.id,
                    ~CandidateAnswer.field.like("qa\\_%", escape="\\"),
                )
                .order_by(CandidateAnswer.field)
            )
        )
        .scalars()
        .all()
    )
    return [_answer_out(a) for a in rows]


@router.put("/answers/{field}")
async def save_answer(
    field: str,
    body: AnswerIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    llm: LlmProvider = Depends(get_llm),  # noqa: B008
    form: FormAdapter = Depends(get_form),  # noqa: B008
) -> AnswerOut:
    key = FIELD.sub("_", field.lower()).strip("_")[:60]
    if not key:
        raise ApiError(422, "invalid_field", "That answer needs a name.")
    row = (
        await db.execute(
            select(CandidateAnswer).where(
                CandidateAnswer.user_id == user.id, CandidateAnswer.field == key
            )
        )
    ).scalar_one_or_none()
    value = body.value.strip()
    if row is None:
        row = CandidateAnswer(user_id=user.id, field=key, version=1)
        db.add(row)
    elif row.value != value:
        row.version += 1
    row.value = value
    row.normalized = value.lower()[:200]
    row.question = body.question.strip() or row.question or ""
    row.provenance = "candidate"
    row.confirmed_at = now
    row.reusable = body.reusable  # only ever true because the person said so
    await db.commit()
    out = _answer_out(row)
    if row.reusable and value:
        # applications waiting on this question go on now
        c = await camp.current(db, user.id)
        prof = await camp.get_profile(db, user.id)
        if c is not None and prof is not None and c.status == "active" and c.ends_at > now:
            ctx = await pipeline.load_context(db, user.id, c, prof, llm=llm, form=form, now=now)
            await pipeline.reevaluate_waiting(db, ctx, fields={key, answers_mod.canonical(key)})
    return out


@router.delete("/answers/{field}")
async def delete_answer(
    field: str,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> Ok:
    row = (
        await db.execute(
            select(CandidateAnswer).where(
                CandidateAnswer.user_id == user.id, CandidateAnswer.field == field
            )
        )
    ).scalar_one_or_none()
    if row is not None:
        await db.delete(row)
        await db.commit()
    return Ok(status="ok")


def _posting_out(p: JobPosting) -> PostingOut:
    return PostingOut(
        id=str(p.id),
        company=p.company,
        title=p.title,
        region=p.region,
        arrangement=p.arrangement,
        application_url=p.application_url,
        source=p.source,
        summary=textwrap.shorten(p.description or "", 200, placeholder="…"),
        contract=p.contract,
        seniority=p.seniority,
        salary_min=p.salary_min,
        salary_max=p.salary_max,
        salary_currency=p.salary_currency,
        salary_period=p.salary_period,
    )


# what counts as a reason to apply: "still open" and "has a form" are not
GOOD_SIGNS = {
    "role", "location", "arrangement", "seniority", "contract", "industry", "salary", "sponsorship",
}  # fmt: skip


@dataclass(frozen=True)
class Sight:
    """What decides how one person's applications are shown to them now."""

    locked: str | None  # why nothing more goes out today (plans.used_up)
    picks: bool  # they choose the jobs themselves
    refusing: frozenset[str] = frozenset()  # sites that turn our server away, where it matters


async def sight(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> Sight:
    prof = await camp.get_profile(db, user.id)
    return Sight(await plans.used_up(db, user.id, now, settings), bool(prof and prof.pick_first))


# already with the employer: there is nothing left to keep back
GONE = ("submitted", "sent_email", "confirmation_pending", "applied_by_you")
_WAY = re.compile(
    r"(?:https?://|www\.)[^\s<>\"')\]]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+"
    r"|\b(?:[a-z0-9-]+\.)+(?:com|org|ng|africa|jobs|careers)"
    r"(?:/[^\s<>\"')\]]*)?(?![\w.])",
    re.I,
)


def _keep_back(v: Any) -> Any:
    """The same words without any web or email address in them: the way round Auto-Apply."""
    if isinstance(v, str):
        return _WAY.sub("[locked]", v)
    if isinstance(v, dict):
        return {k: _keep_back(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_keep_back(x) for x in v]
    return v


# ------------------------------------------------------ the questions that stop applications


def _gaps_out(found: dict[str, Any], see: Sight) -> GapsOut:
    """The questions, with the way to the employer kept back while it is locked."""
    for q in found["questions"]:
        jobs = [(i, _posting_out(p)) for i, p in q["asked_by"]]
        if see.locked:
            for _, p in jobs:
                p.application_url, p.summary = None, _keep_back(p.summary)
            q["about"], q["note"] = _keep_back(q["about"]), _keep_back(q["note"])
        q["asked_by"] = [GapJobOut(application_id=str(i), posting=p) for i, p in jobs]
    return GapsOut(**found)


@router.get("/gaps")
async def read_gaps(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    see: Sight = Depends(sight),  # noqa: B008
) -> GapsOut:
    """The few answers that free the most waiting jobs, best first. Empty when nothing waits."""
    c = await camp.current(db, user.id)
    if c is None or c.status != "active" or c.ends_at <= now:
        return GapsOut()
    return _gaps_out(await gaps.listing(db, user.id, now), see)


@router.post("/gaps")
async def answer_gaps(
    body: GapAnswersIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    llm: LlmProvider = Depends(get_llm),  # noqa: B008
    form: FormAdapter = Depends(get_form),  # noqa: B008
    see: Sight = Depends(sight),  # noqa: B008
) -> GapAnswersOut:
    """Answer some of them. Each answer is kept for every form, and the jobs that needed nothing
    else go back in the queue now."""
    c = await camp.current(db, user.id)
    prof = await camp.get_profile(db, user.id)
    if c is None or prof is None or c.status != "active" or c.ends_at <= now:
        raise ApiError(409, "not_active", "Auto-Apply is not running.")
    try:
        saved = await gaps.save(db, user.id, [(a.key, a.value) for a in body.answers], now)
    except gaps.BadAnswerError as exc:
        raise ApiError(422, "invalid_answer", str(exc)) from None
    await db.commit()
    ctx = await pipeline.load_context(db, user.id, c, prof, llm=llm, form=form, now=now)
    done = await gaps.release(db, ctx)
    # the same answers may settle what a job asked about on its own
    await pipeline.reevaluate_waiting(db, ctx)
    left = _gaps_out(await gaps.listing(db, user.id, now), see)
    return GapAnswersOut(saved=saved, queued=done["queued"], gaps=left)


# --------------------------------------------------------- authorisation and the campaign


@router.get("/digest")
async def daily_digest(
    hours: int = 24,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> dict[str, Any]:
    """What Auto-Apply sent, skipped and why, over the last day (up to a week)."""
    from app.autoapply import digest

    return await digest.build(db, user.id, get_now(), max(1, min(hours, 168)))


@router.get("/authorization")
async def disclosure(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> Disclosure:
    """What the person is agreeing to, and what is still missing, shown before they switch on."""
    prof = await camp.get_profile(db, user.id)
    mailbox = await mailbox_address(db, user.id)
    channels = rules.clean_channels(prof.channels if prof else {})
    problems = rules.readiness_problems(
        prof.criteria if prof else {}, channels, bool((await _cv(db, user.id)).strip())
    )
    if (channels["email"] or channels["outreach"]) and not mailbox:
        problems.append("Connect your email to apply or reach out by email.")
    if settings.autoapply_require_basics and channels["form"]:
        if missing := await answers_mod.missing_basics(db, user.id, get_now()):
            problems.append(answers_mod.basics_problem(missing))
    summary = camp.authorization_summary(prof, mailbox) if prof else {"shared": []}
    chosen = prof.daily_application_cap if prof else 10
    today = clock.local_day(get_now(), prof.timezone if prof else "UTC")
    limit = await plans.daily_limit(db, user.id, chosen, today, settings)
    return Disclosure(
        policy_version=settings.autoapply_policy_version,
        shared=summary["shared"],
        channels=channels,
        daily_application_cap=limit,
        daily_outreach_cap=prof.daily_outreach_cap if prof else 3,
        mailbox=mailbox,
        problems=problems,
    )


@router.post("/campaign/enable", status_code=201)
async def enable(
    body: EnableIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    notifier: Notifier = Depends(get_notifier),  # noqa: B008
) -> CampaignOut:
    if not body.accept:
        raise ApiError(422, "not_accepted", "Confirm that you agree before switching it on.")
    if settings.plans_enabled:
        keys = await people.remember(db, user.id, settings)
        await db.commit()
        if await invites.running_elsewhere(db, user.id, keys, now):
            raise ApiError(
                409,
                "another_account",
                "Auto-Apply is already in use on another account with the same CV, phone number, "
                "email or LinkedIn. Use that account, or contact support if this is a mistake.",
            )
    try:
        c = await camp.enable(
            db,
            user.id,
            now=now,
            policy_version=body.policy_version,
            expected_policy=settings.autoapply_policy_version,
            mailbox=await mailbox_address(db, user.id),
            require_basics=settings.autoapply_require_basics,
        )
    except camp.CampaignError as exc:
        raise _problem(exc) from None
    if (done := await invites.qualify(db, user.id, settings)) is not None:
        inviter, status = done
        await record_from(db, f"referral.{status}", user_id=inviter, friend_id=user.id)
        if status == "counted":
            await notifier.friend_joined(inviter, user.id)
    prof = await camp.get_profile(db, user.id)
    return CampaignOut(**camp.progress(c, prof, now))


@router.post("/campaign/pause")
async def pause(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> CampaignOut:
    try:
        prof = await camp.pause(db, user.id, now)
    except camp.CampaignError as exc:
        raise _problem(exc) from None
    return CampaignOut(**camp.progress(await camp.current(db, user.id), prof, now))


@router.post("/campaign/resume")
async def resume(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> CampaignOut:
    try:
        prof = await camp.resume(db, user.id, now)
    except camp.CampaignError as exc:
        raise _problem(exc) from None
    return CampaignOut(**camp.progress(await camp.current(db, user.id), prof, now))


# ------------------------------------------------------------------ discovery and applications


def _app_out(a: Application, p: JobPosting, see: Sight) -> ApplicationOut:
    match = a.match or {}
    fit = match.get("fit")
    by_hand = outbox.by_hand(a, p.application_url, see.refusing)
    # what we cannot send for them is never kept from them
    locked = see.locked if a.status not in GONE and not by_hand else None
    posting = _posting_out(p)
    if locked:
        posting.application_url, posting.summary = None, _keep_back(posting.summary)
    checking = a.status == "queued" and outbox.waiting_for_desktop(a)
    asked = gaps.shown(a.needs_input, p.questions)
    return ApplicationOut(
        id=str(a.id),
        status=a.status,
        saved=a.saved,
        picked=pipeline.PICKED in (a.answers or {}),
        fit=round(fit["score"]) if fit else None,
        fits=[
            r["key"]
            for r in match.get("rules") or []
            if r.get("status") == "pass" and r.get("stated") and r.get("key") in GOOD_SIGNS
        ],
        channel=a.channel,
        posting=posting,
        score=a.score,
        needs_input=_keep_back(asked) if locked else asked,
        skip_reason=a.skip_reason,
        recruiting_stage=a.recruiting_stage,
        waits_for_check=checking,
        can_finish_there=outbox.can_finish_there(a),
        by_hand=by_hand,
        quick_check=outbox.quick(a) and bool(a.package) and not by_hand,
        in_queue=a.status == "sending"
        or (a.status == "queued" and not checking)
        or (a.status == "eligible" and (not see.picks or pipeline.PICKED in (a.answers or {}))),
        locked=locked,
        created_at=a.created_at,
        updated_at=a.updated_at,
    )


def _run_out(r: DiscoveryRun) -> RunOut:
    return RunOut(
        local_day=r.local_day.isoformat(),
        status=r.status,
        found=r.found,
        new=r.new,
        eligible=r.eligible,
        needs_input=r.needs_input,
        skipped=r.skipped,
        error=r.error,
        started_at=r.started_at,
        finished_at=r.finished_at,
    )


@router.post("/discovery/run")
async def run_discovery(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    sources: list[DiscoveryAdapter] = Depends(get_sources),  # noqa: B008
    llm: LlmProvider = Depends(get_llm),  # noqa: B008
    form: FormAdapter = Depends(get_form),  # noqa: B008
) -> RunOut | None:
    """Run today's search now. If it already ran today, nothing changes and that run is returned."""
    run = await discovery.run_if_due(db, user.id, now=now, sources=sources, llm=llm, form=form)
    if run is None:
        return await _last_run(db, user.id)
    return _run_out(run)


async def _last_run(db: AsyncSession, user_id: Any) -> RunOut | None:
    run = (
        await db.execute(
            select(DiscoveryRun)
            .where(DiscoveryRun.user_id == user_id)
            .order_by(DiscoveryRun.started_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    return _run_out(run) if run else None


@router.get("/discovery/last")
async def last_run(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> RunOut | None:
    return await _last_run(db, user.id)


@router.post("/jobs", status_code=201)
async def add_job(
    body: JobUrlIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    sources: list[DiscoveryAdapter] = Depends(get_sources),  # noqa: B008
    llm: LlmProvider = Depends(get_llm),  # noqa: B008
    form: FormAdapter = Depends(get_form),  # noqa: B008
    see: Sight = Depends(sight),  # noqa: B008
) -> ApplicationOut:
    """A job address pasted by the candidate goes through the same checks as a discovered one."""
    try:
        found = await discovery.intake_url(
            db, user.id, body.url.strip(), now=now, sources=sources, llm=llm, form=form
        )
    except camp.CampaignError as exc:
        raise _problem(exc) from None
    if found is None:
        raise ApiError(422, "unreadable_job", "That job page could not be read.")
    app, _outcome = found
    prof = await camp.get_profile(db, user.id)
    if app.status == "eligible" and prof is not None and pipeline.unpicked(app, prof):
        app.answers = {**(app.answers or {}), pipeline.PICKED: "yes"}  # adding it is the yes
        await db.commit()
    posting = await db.get(JobPosting, app.posting_id)
    assert posting is not None
    return _app_out(app, posting, see)


async def _owned(
    db: AsyncSession, user_id: Any, application_id: str
) -> tuple[Application, JobPosting]:
    try:
        key = uuid.UUID(application_id)
    except ValueError:
        raise ApiError(404, "not_found", "Application not found.") from None
    row = (
        await db.execute(
            select(Application, JobPosting)
            .join(JobPosting, JobPosting.id == Application.posting_id)
            .where(Application.id == key, Application.user_id == user_id)
        )
    ).first()
    if row is None:
        raise ApiError(404, "not_found", "Application not found.")  # never says it exists
    return row[0], row[1]


def _any(values: set[str]) -> str:
    """One or more of these, separated by commas."""
    one = "|".join(sorted(values))
    return f"^({one})(,({one}))*$"


def _narrow(
    q: Any, arrangement: str | None, contract: str | None, seniority: str | None, paid: bool
) -> Any:
    for column, chosen in (
        (JobPosting.arrangement, arrangement),
        (JobPosting.contract, contract),
        (JobPosting.seniority, seniority),
    ):
        if chosen:
            q = q.where(column.in_(chosen.split(",")))
    if paid:  # the listing says what it pays
        q = q.where(or_(JobPosting.salary_min.is_not(None), JobPosting.salary_max.is_not(None)))
    return q


DECK = 30


@router.get("/deck")
async def deck(
    arrangement: str | None = Query(None, pattern=_any(rules.ARRANGEMENTS)),
    contract: str | None = Query(None, pattern=_any(rules.CONTRACTS)),
    seniority: str | None = Query(None, pattern=_any(rules.SENIORITY)),
    paid: bool = False,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    see: Sight = Depends(sight),  # noqa: B008
) -> DeckOut:
    """The matches to swipe through. Empty for someone who lets us apply to every match."""
    prof = await camp.get_profile(db, user.id)
    if prof is None or not prof.pick_first:
        return DeckOut(items=[], total=0)
    q = (
        select(Application, JobPosting)
        .join(JobPosting, JobPosting.id == Application.posting_id)
        .where(
            pipeline.awaiting_choice(user.id),
            or_(JobPosting.expires_at.is_(None), JobPosting.expires_at > now),
        )
    )
    q = _narrow(q, arrangement, contract, seniority, paid)
    total = (await db.execute(select(func.count()).select_from(q.subquery()))).scalar_one()
    q = q.order_by(Application.score.desc(), Application.created_at.desc(), Application.id)
    rows = (await db.execute(q.limit(DECK))).all()
    return DeckOut(items=[_app_out(a, p, see) for a, p in rows], total=total)


@router.post("/applications/{application_id}/choose")
async def choose(
    application_id: str,
    body: ChooseIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    see: Sight = Depends(sight),  # noqa: B008
) -> ApplicationOut:
    """A swipe. Yes hands the job to Auto-Apply, which prepares and sends it in its next pass; no
    leaves it alone. The last one can be taken back until it starts going out."""
    a, p = await _owned(db, user.id, application_id)
    await db.refresh(a, with_for_update=True)  # the sender may be about to take it
    picked = pipeline.PICKED in (a.answers or {})
    late = ApiError(409, "too_late", "This one has already moved on.")
    if body.choice == "undo":
        passed = (
            a.status == "skipped"
            and a.skip_reason == pipeline.USER_SKIPPED
            and (a.match or {}).get("decision") == "eligible"
        )
        if not passed and not (picked and a.status in ("eligible", "queued")):
            raise late
        a.answers = {k: v for k, v in (a.answers or {}).items() if k != pipeline.PICKED}
        a.status, a.skip_reason = "eligible", None
        await pipeline.log(db, a, "choice_undone")
    elif body.choice == "apply" and picked and a.status in ("eligible", "queued"):
        pass  # the same swipe sent twice
    elif a.status != "eligible":
        raise late
    elif body.choice == "apply":
        c = await camp.current(db, user.id)
        if c is None or c.status != "active":
            raise ApiError(409, "not_active", "Auto-Apply is not running.")
        a.answers = {**(a.answers or {}), pipeline.PICKED: "yes"}
        await pipeline.log(db, a, "picked")
    else:
        a.status, a.skip_reason, a.needs_input = "skipped", pipeline.USER_SKIPPED, []
        await pipeline.log(db, a, "skipped", reason="by you")
    await db.commit()
    return _app_out(a, p, see)


# What the list can be ordered by. A leading "-" turns it round (Z to A, newest first).
SORTS = ("date", "company", "title")


@router.get("/applications")
async def list_applications(
    status: str | None = None,
    limit: int = 30,
    before: str | None = None,
    q: str | None = Query(None, max_length=100),
    arrangement: str | None = Query(None, pattern=_any(rules.ARRANGEMENTS)),
    contract: str | None = Query(None, pattern=_any(rules.CONTRACTS)),
    seniority: str | None = Query(None, pattern=_any(rules.SENIORITY)),
    paid: bool = False,
    saved: bool = False,
    sort: str = Query("-date", pattern=rf"^-?({'|'.join(SORTS)})$"),
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    see: Sight = Depends(sight),  # noqa: B008
) -> ApplicationPage:
    limit = max(1, min(limit, 100))
    down, by = sort.startswith("-"), sort.removeprefix("-")
    key = {
        "date": Application.created_at,
        "company": func.lower(JobPosting.company),
        "title": func.lower(JobPosting.title),
    }[by]
    found = (
        select(Application, JobPosting, key)
        .join(JobPosting, JobPosting.id == Application.posting_id)
        .where(Application.user_id == user.id)
        .order_by(*((key.desc(), Application.id.desc()) if down else (key, Application.id)))
        .limit(limit + 1)
    )
    if status == "replied":  # whatever state it is in, an employer answered
        found = found.where(Application.recruiting_stage.is_not(None))
    elif status == "queue":
        found = found.where(pipeline.in_queue(user.id, see.picks, now))
    elif status == "available":
        found = found.where(pipeline.available(user.id, now) if see.picks else false())
    elif status:
        found = found.where(Application.status.in_(status.split(",")))
    found = _narrow(found, arrangement, contract, seniority, paid)
    if saved:
        found = found.where(Application.saved.is_(True))
    for word in (q or "").split()[:8]:
        # every word, in any order: "remote figma" finds a remote job that mentions Figma
        found = found.where(
            or_(
                *(
                    column.icontains(word, autoescape=True)
                    for column in (
                        JobPosting.title,
                        JobPosting.company,
                        JobPosting.description,
                        JobPosting.region,
                        JobPosting.arrangement,
                    )
                )
            )
        )
    if before:
        try:
            last, ident = before.rsplit("|", 1)  # a company's name may have a "|" of its own
            here = tuple_(key, Application.id)
            mark = tuple_(
                literal(datetime.fromisoformat(last) if by == "date" else last), uuid.UUID(ident)
            )
            found = found.where(here < mark if down else here > mark)
        except ValueError:
            raise ApiError(422, "bad_cursor", "That page marker is not valid.") from None
    rows = (await db.execute(found)).all()
    more = len(rows) > limit
    rows = rows[:limit]
    cursor = None
    if more and rows:
        a, _, last = rows[-1]
        cursor = f"{last.isoformat() if by == 'date' else last}|{a.id}"
    return ApplicationPage(items=[_app_out(a, p, see) for a, p, _ in rows], next_cursor=cursor)


async def _latest_picture(db: AsyncSession, application_id: uuid.UUID) -> uuid.UUID | None:
    """The latest attempt at this application with a kept picture of the employer's page."""
    return (
        await db.execute(
            select(AttemptPage.attempt_id)
            .join(SubmissionAttempt, SubmissionAttempt.id == AttemptPage.attempt_id)
            .where(
                SubmissionAttempt.application_id == application_id, AttemptPage.image.is_not(None)
            )
            .order_by(AttemptPage.taken_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()


@router.get("/applications/{application_id}/page.jpg", response_class=Response)
async def application_page_picture(
    application_id: str,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> Response:
    """What the employer's page showed just after the application was sent. Only for its owner."""
    a, _ = await _owned(db, user.id, application_id)
    held = await _latest_picture(db, a.id)
    if held is None:
        raise ApiError(404, "not_found", "There is no picture for this one.")
    image = (
        await db.execute(select(AttemptPage.image).where(AttemptPage.attempt_id == held))
    ).scalar_one()
    return Response(
        image, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"}
    )


@router.get("/applications/{application_id}")
async def application_detail(
    application_id: str,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    see: Sight = Depends(sight),  # noqa: B008
) -> ApplicationDetail:
    a, p = await _owned(db, user.id, application_id)
    see = replace(see, refusing=await outbox.refusing_hosts(db, now))
    history = (
        (
            await db.execute(
                select(ApplicationEvent)
                .where(ApplicationEvent.application_id == a.id)
                .order_by(ApplicationEvent.created_at, ApplicationEvent.id)
            )
        )
        .scalars()
        .all()
    )
    attempts = (
        (
            await db.execute(
                select(SubmissionAttempt)
                .where(SubmissionAttempt.application_id == a.id)
                .order_by(SubmissionAttempt.claimed_at)
            )
        )
        .scalars()
        .all()
    )
    note = (
        await db.execute(
            select(Outreach).where(Outreach.user_id == user.id, Outreach.posting_id == p.id)
        )
    ).scalar_one_or_none()
    picture = await _latest_picture(db, a.id)
    out = _app_out(a, p, see)
    hide = _keep_back if out.locked else (lambda v: v)
    pack = a.package
    if pack and out.locked:
        # their own CV, note and answers stay as they are
        own = ("cv", "cover_text", "answers")
        pack = {k: v if k in own else _keep_back(v) for k, v in pack.items()}
    return ApplicationDetail(
        **out.model_dump(),
        code=await _code_step(db, a, now, settings),
        check_until=await live.open_check(db, user.id, a.id) if a.status == "sending" else None,
        description=hide(p.description or ""),
        attempts=[
            AttemptOut(
                channel=t.channel,
                state=t.state,
                provider_ref=t.provider_ref,
                failure_message=t.failure_message,
                claimed_at=t.claimed_at,
                finished_at=t.finished_at,
            )
            for t in attempts
        ],
        outreach=_outreach_out(note, p) if note else None,
        proof=delivery.proof(a, list(attempts)),
        page_picture=picture is not None,
        match=hide(a.match),
        package=pack,
        package_frozen_at=a.package_frozen_at,
        history=[
            ApplicationEventOut(kind=h.kind, detail=hide(h.detail), created_at=h.created_at)
            for h in history
        ],
    )


async def _rerun(
    db: AsyncSession,
    user_id: Any,
    a: Application,
    p: JobPosting,
    llm: LlmProvider,
    form: FormAdapter,
    now: datetime,
    see: Sight,
    *,
    alike: bool = False,
) -> ApplicationOut:
    c = await camp.current(db, user_id)
    prof = await camp.get_profile(db, user_id)
    if c is None or prof is None or c.status != "active" or c.ends_at <= now:
        raise ApiError(409, "not_active", "Auto-Apply is not running.")
    ctx = await pipeline.load_context(db, user_id, c, prof, llm=llm, form=form, now=now)
    app, _ = await pipeline.process(db, ctx, p)
    await db.commit()
    out = _app_out(app, p, see)
    if alike:
        ctx.prepare_room = 0  # the others are only let go on here; the worker prepares them
        await pipeline.settle_rules(db, ctx)
        await db.commit()
    return out


@router.post("/applications/{application_id}/answer")
async def answer_question(
    application_id: str,
    body: AnswerApplicationIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    llm: LlmProvider = Depends(get_llm),  # noqa: B008
    form: FormAdapter = Depends(get_form),  # noqa: B008
    see: Sight = Depends(sight),  # noqa: B008
) -> ApplicationOut:
    """Answer the question the application is waiting on, then prepare it again."""
    a, p = await _owned(db, user.id, application_id)
    if a.status not in ("needs_input", gaps.WAITING):
        raise ApiError(409, "not_waiting", "This application is not waiting for an answer.")
    value = body.value.strip()
    a.answers = {**(a.answers or {}), body.field: value}
    a.needs_input = [  # their word is taken, even when the form was given the same before
        {k: v for k, v in n.items() if k != "tried"} if n.get("field") == body.field else n
        for n in a.needs_input or []
    ]
    await pipeline.log(db, a, "answered", field=body.field)  # never the answer itself
    if body.save_for_reuse:
        # under the question's own name, not the page's, so the next form's wording finds it
        asked = next((n for n in a.needs_input or [] if n.get("field") == body.field), None)
        kept = answers_mod.reuse_name(asked, body.field, p.region)
        row = (
            await db.execute(
                select(CandidateAnswer).where(
                    CandidateAnswer.user_id == user.id, CandidateAnswer.field == kept
                )
            )
        ).scalar_one_or_none()
        if row is None:
            row = CandidateAnswer(user_id=user.id, field=kept, version=1)
            db.add(row)
        elif row.value != value:
            row.version += 1
        row.value, row.normalized = value, value.lower()[:200]
        row.provenance, row.confirmed_at, row.reusable = "candidate", now, True
    await db.commit()
    return await _rerun(db, user.id, a, p, llm, form, now, see)


@router.post("/applications/{application_id}/approve")
async def approve_rule(
    application_id: str,
    body: ApproveIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    llm: LlmProvider = Depends(get_llm),  # noqa: B008
    form: FormAdapter = Depends(get_form),  # noqa: B008
    see: Sight = Depends(sight),  # noqa: B008
) -> ApplicationOut:
    """The candidate has looked at a criterion the listing did not settle and says to go ahead."""
    a, p = await _owned(db, user.id, application_id)
    open_rules = {n.get("field") for n in a.needs_input or []}
    if a.status != "needs_input" or body.rule not in open_rules:
        raise ApiError(409, "not_waiting", "That is not something this application is waiting on.")
    # saying "go ahead" to a doubt is also a yes to the job
    a.answers = {**(a.answers or {}), f"approve:{body.rule}": "yes", pipeline.PICKED: "yes"}
    await pipeline.log(db, a, "approved", rule=body.rule)
    await db.commit()
    return await _rerun(db, user.id, a, p, llm, form, now, see, alike=True)


@router.post("/applications/{application_id}/save")
async def save_application(
    application_id: str,
    body: SaveIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    see: Sight = Depends(sight),  # noqa: B008
) -> ApplicationOut:
    """Bookmark a job to come back to. It changes nothing about whether we apply."""
    a, p = await _owned(db, user.id, application_id)
    a.saved = body.saved
    await db.commit()
    return _app_out(a, p, see)


@router.post("/applications/{application_id}/skip")
async def skip_application(
    application_id: str,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    see: Sight = Depends(sight),  # noqa: B008
) -> ApplicationOut:
    a, p = await _owned(db, user.id, application_id)
    if a.status in ("sending", "submitted", "sent_email", "confirmation_pending"):
        raise ApiError(409, "already_sent", "This application has already gone out.")
    a.status, a.skip_reason, a.needs_input = "skipped", pipeline.USER_SKIPPED, []
    await pipeline.log(db, a, "skipped", reason="by you")
    await db.commit()
    return _app_out(a, p, see)


@router.get("/applications/{application_id}/cv.pdf")
async def tailored_cv_pdf(
    application_id: str,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> Response:
    """The CV that goes with this application: the file the candidate uploaded, exactly as it is."""
    a, _ = await _owned(db, user.id, application_id)
    cv = (a.package or {}).get("cv") or {}
    text = cv.get("submitted_text") or ""
    data, name, mime = await cvfile.sent_cv(db, user.id, text)
    if not text.strip() and name == "CV.pdf":
        raise ApiError(404, "no_cv", "No CV has been prepared for this role yet.")
    safe = "".join(ch for ch in name if 32 <= ord(ch) < 127 and ch not in '"\\') or "CV.pdf"
    return Response(
        data,
        media_type=mime,
        headers={"content-disposition": f'attachment; filename="{safe}"'},
    )


@router.post("/applications/recheck")
async def recheck_skipped(
    body: RecheckIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    llm: LlmProvider = Depends(get_llm),  # noqa: B008
    form: FormAdapter = Depends(get_form),  # noqa: B008
) -> RecheckOut:
    """Judge several skipped roles again against the search as it is now. Only skipped ones are
    touched; anything already sent, or not yours, is left alone."""
    c = await camp.current(db, user.id)
    prof = await camp.get_profile(db, user.id)
    if c is None or prof is None or c.status != "active" or c.ends_at <= now:
        raise ApiError(409, "not_active", "Auto-Apply is not running.")
    keys: list[uuid.UUID] = []
    for raw in dict.fromkeys(body.ids):
        try:
            keys.append(uuid.UUID(raw))
        except ValueError:
            continue
    rows = (
        await db.execute(
            select(Application, JobPosting)
            .join(JobPosting, JobPosting.id == Application.posting_id)
            .where(
                Application.user_id == user.id,
                Application.id.in_(keys),
                Application.status == "skipped",
            )
        )
    ).all()
    ctx = await pipeline.load_context(db, user.id, c, prof, llm=llm, form=form, now=now)
    ready = still = 0
    for a, p in rows:
        if a.skip_reason == pipeline.USER_SKIPPED:
            a.skip_reason = None  # asking again is the person changing their mind
        app, _ = await pipeline.process(db, ctx, p)
        if app.status == "skipped":
            still += 1
        else:
            ready += 1
    await db.commit()
    return RecheckOut(
        checked=len(rows),
        now_ready=ready,
        still_skipped=still,
        left_alone=len(body.ids) - len(rows),
    )


@router.post("/applications/retry-failed")
async def retry_failed(
    body: RetryFailedIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    llm: LlmProvider = Depends(get_llm),  # noqa: B008
    form: FormAdapter = Depends(get_form),  # noqa: B008
) -> RetryFailedOut:
    """Try failed applications again (the ones named, or all of them). One that may have reached
    the employer is never repeated."""
    c = await camp.current(db, user.id)
    prof = await camp.get_profile(db, user.id)
    if c is None or prof is None or c.status != "active" or c.ends_at <= now:
        raise ApiError(409, "not_active", "Auto-Apply is not running.")
    q = (
        select(Application, JobPosting)
        .join(JobPosting, JobPosting.id == Application.posting_id)
        .where(Application.user_id == user.id, Application.status == "failed")
    )
    if body.ids:
        keys = []
        for raw in dict.fromkeys(body.ids):
            try:
                keys.append(uuid.UUID(raw))
            except ValueError:
                continue
        q = q.where(Application.id.in_(keys))
    rows = (await db.execute(q.limit(200))).all()
    ctx = await pipeline.load_context(db, user.id, c, prof, llm=llm, form=form, now=now)
    retried = queued = need = left = 0
    for a, p in rows:
        if not await pipeline.retry_failed(db, ctx, a, p):
            left += 1
            continue
        retried += 1
        queued += a.status in ("queued", "eligible")
        need += a.status in ("needs_input", "apply_yourself")
    await db.commit()
    return RetryFailedOut(retried=retried, queued=queued, need_you=need, left_alone=left)


@router.post("/applications/{application_id}/applied")
async def applied_by_you(
    application_id: str,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    see: Sight = Depends(sight),  # noqa: B008
) -> ApplicationOut:
    """The candidate submitted a prepared application themselves, on the employer's own site. It is
    kept apart from what Auto-Apply sent: the numbers say which was which."""
    a, p = await _owned(db, user.id, application_id)
    await db.refresh(a, with_for_update=True)  # their computer may be picking it up right now
    checking = a.status == "queued" and outbox.waiting_for_desktop(a)
    if a.status != "apply_yourself" and not checking:
        raise ApiError(409, "not_waiting", "That is not waiting for you to apply.")
    a.status = "applied_by_you"
    await pipeline.log(db, a, "applied_by_you", url=p.application_url)
    await db.commit()
    return _app_out(a, p, see)


@router.post("/applications/{application_id}/computer")
async def finish_on_computer(
    application_id: str,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    see: Sight = Depends(sight),  # noqa: B008
) -> ApplicationOut:
    """Our server met a check only a person can pass. Their own computer fills the form in again
    and waits for them there."""
    a, p = await _owned(db, user.id, application_id)
    await db.refresh(a, with_for_update=True)
    if not outbox.can_finish_there(a) or not a.package or not p.application_url:
        raise ApiError(409, "not_waiting", "That is not waiting for you to apply.")
    state = await runlog.state_for(db, user.id, lock=True)
    if state.execution_mode == "cloud":  # they ask for their computer now
        state.execution_mode = "auto"
        await runlog.add(db, user.id, "run_settings", now=now, mode="auto")
    a.status, a.channel, a.not_before = "queued", "form", None
    a.match = {**(a.match or {}), "needs_desktop": True, "needs_desktop_at": now.isoformat()}
    await pipeline.log(db, a, "waiting_for_desktop", reason="You chose to finish it there.")
    await db.commit()
    return _app_out(a, p, see)


@router.post("/applications/{application_id}/retry")
async def retry_application(
    application_id: str,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    llm: LlmProvider = Depends(get_llm),  # noqa: B008
    form: FormAdapter = Depends(get_form),  # noqa: B008
    see: Sight = Depends(sight),  # noqa: B008
) -> ApplicationOut:
    """Check an application again, including one the candidate skipped earlier."""
    a, p = await _owned(db, user.id, application_id)
    if a.status in ("sending", "submitted", "sent_email", "confirmation_pending"):
        raise ApiError(409, "already_sent", "This application has already gone out.")
    if a.status == "skipped" and a.skip_reason == pipeline.USER_SKIPPED:
        a.skip_reason = None
    if a.status == "failed":
        c = await camp.current(db, user.id)
        prof = await camp.get_profile(db, user.id)
        if c is None or prof is None or c.status != "active" or c.ends_at <= now:
            raise ApiError(409, "not_active", "Auto-Apply is not running.")
        ctx = await pipeline.load_context(db, user.id, c, prof, llm=llm, form=form, now=now)
        if not await pipeline.retry_failed(db, ctx, a, p):
            raise ApiError(
                409,
                "may_have_gone",
                "This one may have reached the employer, so it is not repeated.",
            )
        await db.commit()
        return _app_out(a, p, see)
    return await _rerun(db, user.id, a, p, llm, form, now, see)


# ----------------------------------------------------------------------------------- mailbox


# Which of our own pages to return to after Google: a name from this list, never an address.
BACK_COOKIE = "aa_mailbox_back"
BACK_TO = ("auto-apply", "founder")


@router.get("/mailbox")
async def read_mailbox(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> MailboxOut:
    conn = await mbx.get(db, user.id)
    can = settings.autoapply_mailbox_provider != "gmail" or GmailOAuth(settings).enabled
    options = _smtp_options(settings)
    if conn is None or conn.status == "disconnected":
        return MailboxOut(
            connected=False,
            status="disconnected" if conn else None,
            can_connect=can,
            smtp_providers=options,
        )
    return MailboxOut(
        connected=conn.status == "connected",
        provider=conn.provider,
        address=conn.address,
        status=conn.status,
        last_synced_at=conn.last_synced_at,
        can_connect=can,
        smtp_providers=options,
    )


def _smtp_options(settings: Settings) -> list[SmtpProviderOut]:
    if not settings.smtp_mailbox_enabled:
        return []
    return [SmtpProviderOut(id=k, label=p.label, help=p.help) for k, p in smtp.PROVIDERS.items()]


@router.post("/mailbox/connect-smtp")
async def connect_smtp_mailbox(
    body: ConnectSmtpIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> MailboxOut:
    """Connect Gmail, Outlook or Yahoo with an app password. We log in once to check it (nothing is
    sent), then keep it encrypted. It is never logged and never returned."""
    if not settings.smtp_mailbox_enabled:
        raise ApiError(503, "mailbox_unavailable", "Connecting with an app password is not on.")
    address = body.address.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", address):
        raise ApiError(422, "bad_address", "Enter the email address the app password belongs to.")
    if body.provider not in smtp.PROVIDERS:
        raise ApiError(422, "bad_provider", "Choose Gmail, Outlook or Yahoo.")
    password = re.sub(r"\s+", "", body.password)  # providers show app passwords in groups
    try:
        await smtp.SmtpAdapter().verify(body.provider, address, password)
    except AdapterError as exc:
        status = 503 if exc.transient else 422
        raise ApiError(status, "mailbox_rejected", str(exc)) from None
    await mbx.connect(
        db,
        settings,
        user.id,
        provider="smtp",
        address=address,
        credential=smtp.make_token(body.provider, address, password),
        now=now,
    )
    return MailboxOut(
        connected=True,
        provider="smtp",
        address=address,
        status="connected",
        smtp_providers=_smtp_options(settings),
    )


@router.post("/mailbox/check")
async def check_mailbox(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> MailboxCheckOut:
    """Log in to the connected mailbox again to confirm it still works (nothing is sent). A password
    the provider no longer accepts moves the connection to 'reconnect needed'."""
    conn = await mbx.get(db, user.id)
    if conn is None or conn.status == "disconnected":
        raise ApiError(409, "no_mailbox", "Connect an email address first.")
    options = _smtp_options(settings)
    if conn.provider == "smtp":
        try:
            provider, address, password = smtp.parse_token(mbx.token(settings, conn))
            key = next(k for k, v in smtp.PROVIDERS.items() if v is provider)
            await smtp.SmtpAdapter().verify(key, address, password)
        except AdapterError as exc:
            if exc.transient:
                raise ApiError(503, "mailbox_unreachable", str(exc)) from None
            await mbx.mark_reauth(db, conn)
            raise ApiError(422, "mailbox_rejected", str(exc)) from None
    return MailboxCheckOut(
        connected=conn.status == "connected",
        provider=conn.provider,
        address=conn.address,
        status=conn.status,
        last_synced_at=conn.last_synced_at,
        smtp_providers=options,
        checked_at=now,
    )


@router.post("/mailbox/connect")
async def connect_mailbox(
    response: Response,
    body: ConnectIn | None = None,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> ConnectOut:
    """Gmail: returns the Google address to approve access at. Fixture mode connects at once."""
    if settings.autoapply_mailbox_provider == "gmail":
        oauth = GmailOAuth(settings)
        if not oauth.enabled:
            raise ApiError(503, "mailbox_unavailable", "Email connection is not set up yet.")
        if body and body.app_challenge:
            url = oauth.begin_app(str(user.id), body.app_challenge, login_hint=user.email)
            return ConnectOut(connected=False, url=url)
        url, cookie = oauth.begin(str(user.id), login_hint=user.email)
        response.set_cookie(
            BACK_COOKIE,
            (body.back if body else None) or "auto-apply",
            max_age=600,
            httponly=True,
            samesite="lax",
            secure=settings.environment != "local",
            path="/api/autoapply/mailbox",
        )
        response.set_cookie(
            STATE_COOKIE,
            cookie,
            max_age=600,
            httponly=True,
            samesite="lax",
            secure=settings.environment != "local",
            path="/api/autoapply/mailbox",
        )
        return ConnectOut(connected=False, url=url)
    if settings.environment == "production":
        raise ApiError(503, "mailbox_unavailable", "Email connection is not set up yet.")
    await mbx.connect(
        db, settings, user.id, provider="fixture", address=user.email, credential="fixture", now=now
    )
    return ConnectOut(connected=True)


@router.get("/mailbox/callback")
async def mailbox_callback(
    request: Request,
    code: str = "",
    state: str = "",
    error: str = "",
    user: User | None = Depends(maybe_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> Response:
    """Google sends the browser back here. The state must match the cookie set when this person
    started, and that cookie must name this very account."""
    oauth = GmailOAuth(settings)
    if state.startswith(APP_STATE):  # an installed app is waiting: only it can finish
        ticket = oauth.ticket(state, code) if code and not error else None
        return app_handoff(
            {"mailbox": ticket} if ticket else {"mailbox": "", "error": "mailbox"},
            done="Almost done",
        )
    if user is None:
        raise ApiError(401, "not_authenticated", "Please sign in.")
    page = request.cookies.get(BACK_COOKIE)
    back = f"{settings.web_origin}/{page if page in BACK_TO else 'auto-apply'}"
    resp = RedirectResponse(f"{back}?mailbox=failed", status_code=303)
    if not oauth.check_state(request.cookies.get(STATE_COOKIE), state, str(user.id)):
        return resp  # not from the flow this browser started: leave that flow alone
    resp.delete_cookie(STATE_COOKIE, path="/api/autoapply/mailbox")  # a state works only once
    if error or not code:
        return resp
    try:
        address, credential = await oauth.exchange(code)
    except AdapterError:
        return resp
    await mbx.connect(
        db, settings, user.id, provider="gmail", address=address, credential=credential, now=now
    )
    resp.headers["location"] = f"{back}?mailbox=connected"
    return resp


@router.post("/mailbox/finish")
async def finish_mailbox(
    body: FinishConnectIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> MailboxOut:
    """The last step in an installed app: the browser's ticket and the secret the app kept."""
    oauth = GmailOAuth(settings)
    code = oauth.redeem(body.ticket, str(user.id), challenge_of(body.verifier))
    if code is None:
        raise ApiError(400, "invalid_ticket", "That took too long. Connect Gmail again.")
    try:
        address, credential = await oauth.exchange(code)
    except AdapterError as exc:
        raise ApiError(503 if exc.transient else 422, "mailbox_rejected", str(exc)) from None
    await mbx.connect(
        db, settings, user.id, provider="gmail", address=address, credential=credential, now=now
    )
    return await read_mailbox(user, db, settings)


@router.post("/mailbox/disconnect")
async def disconnect_mailbox(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    adapter: MailboxAdapter = Depends(get_mailbox_adapter),  # noqa: B008
    llm: LlmProvider = Depends(get_llm),  # noqa: B008
    form: FormAdapter = Depends(get_form),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> MailboxOut:
    """Stop sends and reads, revoke access, delete the credential. Other channels stay on."""
    await mbx.disconnect(db, settings, adapter, user.id)
    prof = await camp.get_profile(db, user.id)
    if prof is not None and any((prof.channels or {}).get(c) for c in ("email", "outreach")):
        channels = {**rules.clean_channels(prof.channels), "email": False, "outreach": False}
        await camp.save_profile(db, user.id, channels=channels)
        await _recheck(db, user.id, llm, form, now)  # email-only work is given up or re-judged
    return MailboxOut(connected=False, status="disconnected", can_connect=True)


# ---------------------------------------------------------------- outreach and unknown outcomes


def _outreach_out(o: Outreach, p: JobPosting) -> OutreachOut:
    return OutreachOut(
        id=str(o.id),
        application_id=str(o.application_id) if o.application_id else None,
        company=p.company,
        title=p.title,
        recipient=o.recipient,
        recipient_source=o.recipient_source,
        subject=o.subject,
        body=o.body,
        status=o.status,
        reason=o.reason,
        sent_at=o.sent_at,
    )


@router.get("/outreach")
async def list_outreach(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> list[OutreachOut]:
    rows = (
        await db.execute(
            select(Outreach, JobPosting)
            .join(JobPosting, JobPosting.id == Outreach.posting_id)
            .where(Outreach.user_id == user.id)
            .order_by(Outreach.created_at.desc())
            .limit(100)
        )
    ).all()
    return [_outreach_out(o, p) for o, p in rows]


@router.post("/applications/{application_id}/outreach", status_code=201)
async def request_outreach(
    application_id: str,
    body: OutreachIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> OutreachOut:
    """Name a hiring contact for this role. One note per role, under its own daily limit."""
    a, p = await _owned(db, user.id, application_id)
    try:
        row = await outreach.request(db, user.id, a, p, body.recipient, now)
    except outreach.OutreachError as exc:
        raise ApiError(exc.status, exc.code, exc.message) from None
    return _outreach_out(row, p)


async def _code_step(
    db: AsyncSession, a: Application, now: datetime, settings: Settings
) -> CodeStep | None:
    row = await codes.open_for(db, a, now)
    if row is None:
        going = a.status in ("queued", "sending") and codes.person_is_here(a, now)
        return CodeStep(state="opening") if going else None
    state = {"given": "sending", "found": "found"}.get(row.state, "waiting")
    shown = crypto.decrypt(settings, row.code) if row.state == "found" and row.code else None
    return CodeStep.model_validate(
        {"state": state, "code": shown, "length": row.length, "until": row.until}
    )


async def _day_for_check(
    db: AsyncSession, user_id: uuid.UUID, now: datetime, settings: Settings
) -> tuple[date, date]:
    """Today, and the day an application finished now counts against (tomorrow when today is full).
    Raises why none can be finished now."""
    c = await camp.current(db, user_id)
    prof = await camp.get_profile(db, user_id)
    if c is None or prof is None or not camp.outbound_open(c, prof, now):
        raise ApiError(409, "not_active", "Auto-Apply is not running.")
    if (await runlog.state_for(db, user_id)).stopped:
        raise ApiError(409, "not_active", "Auto-Apply is stopped. Start it again first.")
    today = clock.local_day(now, c.timezone)
    day = await outbox.day_with_room(
        db, user_id, prof.daily_application_cap, today, settings, here=True
    )
    if day is None:
        raise ApiError(409, "limit", "Today's and tomorrow's applications are used.")
    return today, day


@router.get("/quick-checks")
async def quick_checks(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    see: Sight = Depends(sight),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> QuickChecksOut:
    """What only waits for a check or an emailed code, the best match first."""
    see = replace(see, refusing=await outbox.refusing_hosts(db, now))
    found = await waits.quick(db, user.id, now)
    rows = [(a, p) for a, p in found if not outbox.by_hand(a, p.application_url, see.refusing)]
    rows = [(a, p) for a, p in rows if outbox.quick(a)]
    theirs = [(a, p) for a, p in found if outbox.by_hand(a, p.application_url, see.refusing)]
    blocked, ahead = None, False
    if rows:
        try:
            today, day = await _day_for_check(db, user.id, now, settings)
            ahead = day > today
        except ApiError as why:
            blocked = why.message
    return QuickChecksOut(
        items=[_app_out(a, p, see) for a, p in rows],
        by_hand=[_app_out(a, p, see) for a, p in theirs],
        blocked=blocked,
        uses_tomorrow=ahead,
    )


@router.post("/applications/{application_id}/send-with-code")
async def send_with_code(
    application_id: str,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    see: Sight = Depends(sight),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> ApplicationOut:
    """The person is at their screen now: the form is filled in again, ahead of the others, and
    the page waits for them, for the code the employer emails or the check it shows."""
    a, p = await _owned(db, user.id, application_id)
    await db.refresh(a, with_for_update=True)
    if not outbox.quick(a) or not a.package or not p.application_url:
        raise ApiError(409, "not_waiting", "This application is not waiting for you.")
    if outbox.by_hand(a, p.application_url, await outbox.refusing_hosts(db, now)):
        raise ApiError(409, "by_hand", "This site only takes it from your own browser.")
    await _day_for_check(db, user.id, now, settings)
    reason = "you asked for a new code" if codes.waits(a) else "you are here to pass the check"
    a.status, a.channel, a.not_before, a.needs_input = "queued", "form", None, []
    a.match = {**(a.match or {}), "code_now": now.isoformat(), "needs_desktop": False}
    await pipeline.log(db, a, "retry_allowed", reason=reason)
    await send_now(db, settings, user.id, now)  # they are waiting: not at the next round
    await db.commit()
    return _app_out(a, p, see)


@router.post("/applications/{application_id}/tap")
async def tap_check(
    application_id: str,
    body: TapIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> Ok:
    """Their own tap on the check the employer's page shows, passed on to that page."""
    a, _ = await _owned(db, user.id, application_id)
    if not await live.tap(db, user.id, a.id, live.Tap(body.x, body.y, body.at)):
        raise ApiError(409, "too_late", "That check is over.")
    return Ok(status="ok")


@router.post("/applications/{application_id}/code")
async def give_code(
    application_id: str,
    body: CodeIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> Ok:
    """The code the employer emailed, typed in or sent on by the person."""
    a, _ = await _owned(db, user.id, application_id)
    code = re.sub(r"[\s-]+", "", body.code)
    row = await codes.open_for(db, a, now, lock=True)
    if row is None:
        raise ApiError(409, "too_late", "That code has run out. Get a new one.")
    if not re.fullmatch(r"[A-Za-z0-9]{3,12}", code) or (row.length and len(code) != row.length):
        n = f" It has {row.length} letters or numbers." if row.length else ""
        raise ApiError(422, "bad_code", f"That is not the code.{n}")
    row.code, row.state = crypto.encrypt(settings, code), "given"
    await db.commit()
    return Ok(status="ok")


@router.post("/applications/{application_id}/resolve")
async def resolve_unknown(
    application_id: str,
    body: ResolveIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    see: Sight = Depends(sight),  # noqa: B008
) -> ApplicationOut:
    """The candidate says what really happened to an application we could not confirm."""
    a, p = await _owned(db, user.id, application_id)
    if a.status != "confirmation_pending":
        raise ApiError(409, "not_waiting", "This application is not waiting to be confirmed.")
    await outbox.resolve_by_candidate(db, a, sent=body.sent, now=now)
    return _app_out(a, p, see)


# ------------------------------------------------------------- employer replies and interviews


def _interview_out(link: InterviewLink, p: JobPosting, now: datetime) -> InterviewOut:
    return InterviewOut(
        id=str(link.id),
        application_id=str(link.application_id),
        company=p.company,
        title=p.title,
        round=link.round,
        status=link.status,
        scheduling_url=link.scheduling_url,
        meeting_url=link.meeting_url,
        scheduled_at=link.scheduled_at,
        time_zone_unclear=link.time_zone_unclear,
        company_id=str(link.company_id) if link.company_id else None,
        last_event_id=str(link.last_event_id) if link.last_event_id else None,
        action=dashboard.action_for(link, now),
        history=link.history or [],
    )


async def _interviews(db: AsyncSession, user_id: Any) -> list[tuple[InterviewLink, JobPosting]]:
    rows = (
        await db.execute(
            select(InterviewLink, JobPosting)
            .join(Application, Application.id == InterviewLink.application_id)
            .join(JobPosting, JobPosting.id == Application.posting_id)
            .where(InterviewLink.user_id == user_id)
            .order_by(InterviewLink.scheduled_at.asc().nulls_last(), InterviewLink.created_at)
        )
    ).all()
    return [(r[0], r[1]) for r in rows]


@router.get("/interviews")
async def list_interviews(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> list[InterviewOut]:
    return [_interview_out(link, p, now) for link, p in await _interviews(db, user.id)]


@router.post("/interviews/{interview_id}/prepare")
async def prepare_interview(
    interview_id: str,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    runner: ResearchRunner = Depends(get_runner),  # noqa: B008
) -> PrepareOut:
    """Open this interview in the preparation part of the app: its company is created (or found)
    and researched, and the session starts with the submitted CV and application."""
    require_interviews(user, settings)
    try:
        key = uuid.UUID(interview_id)
        company_id, _role, _snapshot = await interviews.session_context(db, user.id, key)
    except ValueError:
        raise ApiError(404, "interview_not_found", "Interview not found.") from None
    except interviews.HandoffError as exc:
        raise ApiError(exc.status, exc.code, exc.message) from None
    repo = CompaniesRepo(db, user.id)
    started = False
    if await repo.latest_job(company_id) is None:
        if await UsageRepo(db, user.id).consume_research_job(settings.cap_research_jobs_daily):
            job = repo.add_job(company_id, refresh=False)
            await db.flush()
            started = True
    await db.commit()
    if started:
        runner.start(job.id)
    return PrepareOut(
        interview_id=str(key),
        company_id=str(company_id),
        session_url=f"/session/new?interview={key}",
        research_started=started,
    )


async def _review_out(db: AsyncSession, user_id: Any, ev: RecruitingEvent) -> RecruitingOut:
    ids = [uuid.UUID(i) for i in (ev.evidence or {}).get("candidates", [])]
    cands: list[CandidateApp] = []
    if ids:
        rows = (
            await db.execute(
                select(Application.id, JobPosting.company, JobPosting.title)
                .join(JobPosting, JobPosting.id == Application.posting_id)
                .where(Application.user_id == user_id, Application.id.in_(ids))
            )
        ).all()
        cands = [CandidateApp(id=str(i), company=c, title=t) for i, c, t in rows]
    return RecruitingOut(
        id=str(ev.id),
        kind=ev.kind,
        status=ev.status,
        received_at=ev.received_at,
        sender=(ev.evidence or {}).get("from", ""),
        subject=(ev.evidence or {}).get("subject", ""),
        matched_by=(ev.evidence or {}).get("matched_by"),
        application_id=str(ev.application_id) if ev.application_id else None,
        candidates=cands,
        scheduled_at=ev.scheduled_at,
        time_zone_unclear=ev.time_zone_unclear,
        links=ev.links or {},
    )


async def _event(db: AsyncSession, user_id: Any, event_id: str) -> RecruitingEvent:
    try:
        key = uuid.UUID(event_id)
    except ValueError:
        raise ApiError(404, "not_found", "Not found.") from None
    ev = (
        await db.execute(
            select(RecruitingEvent).where(
                RecruitingEvent.id == key, RecruitingEvent.user_id == user_id
            )
        )
    ).scalar_one_or_none()
    if ev is None:
        raise ApiError(404, "not_found", "Not found.")
    return ev


@router.get("/recruiting")
async def list_recruiting(
    status: str | None = None,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> list[RecruitingOut]:
    q = (
        select(RecruitingEvent)
        .where(RecruitingEvent.user_id == user.id)
        .order_by(RecruitingEvent.received_at.desc())
        .limit(100)
    )
    if status:
        q = q.where(RecruitingEvent.status == status)
    return [await _review_out(db, user.id, e) for e in (await db.execute(q)).scalars().all()]


@router.post("/recruiting/{event_id}/link")
async def link_event(
    event_id: str,
    body: LinkEventIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> RecruitingOut:
    """Settle an ambiguous employer message by choosing the application it belongs to."""
    ev = await _event(db, user.id, event_id)
    if ev.status != "needs_review":
        raise ApiError(409, "not_waiting", "This message is already settled.")
    a, p = await _owned(db, user.id, body.application_id)
    ev.application_id, ev.status = a.id, "matched"
    from app.autoapply import mailsync

    await mailsync._apply(db, ev, a, p, now)
    await db.commit()
    return await _review_out(db, user.id, ev)


@router.post("/recruiting/{event_id}/dismiss")
async def dismiss_event(
    event_id: str,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> RecruitingOut:
    ev = await _event(db, user.id, event_id)
    if ev.status == "needs_review":
        ev.status = "dismissed"
        await db.commit()
    return await _review_out(db, user.id, ev)


@router.post("/recruiting/{event_id}/confirm-time")
async def confirm_time(
    event_id: str,
    body: ConfirmTimeIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> RecruitingOut:
    """The message named no clear time zone, so the candidate says which one it was written in."""
    ev = await _event(db, user.id, event_id)
    local = (ev.evidence or {}).get("local_time")
    try:
        zone_name = rules.clean_timezone(body.timezone)
    except rules.ProfileProblem as exc:
        raise ApiError(422, "invalid_timezone", str(exc)) from None
    if not ev.time_zone_unclear or not local:
        raise ApiError(409, "not_waiting", "This time does not need confirming.")
    ev.scheduled_at, ev.time_zone_unclear = recruiting.at_zone(local, zone_name), False
    for link in (
        await db.execute(select(InterviewLink).where(InterviewLink.last_event_id == ev.id))
    ).scalars():
        link.scheduled_at, link.time_zone_unclear = ev.scheduled_at, False
    await db.commit()
    return await _review_out(db, user.id, ev)


# ---------------------------------------------------------------------------- the dashboard


async def _sent_by_day(
    db: AsyncSession, user_id: uuid.UUID, today: date, tz: str, days: int = 14
) -> list[DaySentOut]:
    """Applications that arrived on each of the last days, the quiet days included. By when they
    went: one finished by hand may count against the next day (outbox.day_with_room)."""
    a = SubmissionAttempt
    first = today - timedelta(days=days - 1)
    went = func.date(func.timezone(tz, a.claimed_at))
    rows = await db.execute(
        select(went, func.count())
        .where(
            a.user_id == user_id,
            went >= first,
            a.channel.in_(("form", "email")),
            a.state == "confirmed",
        )
        .group_by(went)
    )
    n = {d: int(c) for d, c in rows.all()}
    week = [first + timedelta(days=i) for i in range(days)]
    return [DaySentOut(day=d.isoformat(), sent=n.get(d, 0)) for d in week]


@router.get("/dashboard")
async def read_dashboard(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    see: Sight = Depends(sight),  # noqa: B008
) -> DashboardOut:
    """Next interview, what needs the candidate, and recent applications, in that order."""
    prof = await camp.get_profile(db, user.id)
    c = await camp.current(db, user.id)
    progress = camp.progress(c, prof, now)
    box = await mbx.get(db, user.id)
    channels = rules.clean_channels(prof.channels if prof else {})
    mailbox_out = MailboxOut(
        connected=bool(box and box.status == "connected"),
        provider=box.provider if box else None,
        address=box.address if box else None,
        status=box.status if box else None,
        last_synced_at=box.last_synced_at if box else None,
    )
    all_interviews = await _interviews(db, user.id)
    upcoming = next(
        ((link, p) for link, p in all_interviews if dashboard.is_upcoming(link, now)), None
    )
    invites = [(link, p) for link, p in all_interviews if link.status == "invited"]
    waiting = (
        await db.execute(
            select(Application, JobPosting)
            .join(JobPosting, JobPosting.id == Application.posting_id)
            .where(Application.user_id == user.id, Application.status == "needs_input")
            .order_by(Application.updated_at.desc())
            .limit(5)
        )
    ).all()
    recent = (
        await db.execute(
            select(Application, JobPosting)
            .join(JobPosting, JobPosting.id == Application.posting_id)
            .where(
                Application.user_id == user.id,
                Application.status.in_(
                    (
                        "submitted",
                        "sent_email",
                        "confirmation_pending",
                        "failed",
                        "queued",
                        "sending",
                    )
                ),
            )
            .order_by(Application.updated_at.desc())
            .limit(10)
        )
    ).all()
    replies = (
        await db.execute(
            select(Application, JobPosting)
            .join(JobPosting, JobPosting.id == Application.posting_id)
            .where(Application.user_id == user.id, Application.recruiting_stage.is_not(None))
            .order_by(Application.updated_at.desc())
            .limit(5)
        )
    ).all()
    counts_rows = (
        await db.execute(
            select(Application.status, func.count())
            .where(Application.user_id == user.id)
            .group_by(Application.status)
        )
    ).all()
    to_choose = 0
    if prof is not None and prof.pick_first:
        to_choose = (
            await db.execute(
                select(func.count())
                .select_from(Application)
                .join(JobPosting, JobPosting.id == Application.posting_id)
                .where(pipeline.available(user.id, now))
            )
        ).scalar_one()
    queue = (
        await db.execute(
            select(func.count())
            .select_from(Application)
            .join(JobPosting, JobPosting.id == Application.posting_id)
            .where(pipeline.in_queue(user.id, see.picks, now))
        )
    ).scalar_one()
    run = await _last_run(db, user.id)
    run_count = (
        await db.execute(
            select(func.count()).select_from(DiscoveryRun).where(DiscoveryRun.user_id == user.id)
        )
    ).scalar_one()
    needs_reconnect = bool(
        box and box.status == "reauth_needed" and (channels["email"] or channels["outreach"])
    )
    state, kind, label = dashboard.decide(
        campaign=c,
        campaign_state=progress["state"],
        paused=bool(prof and prof.paused),
        has_profile=prof is not None,
        needs_reconnect=needs_reconnect,
        upcoming=upcoming[0] if upcoming else None,
        open_invite=next((link for link, _ in invites if link.scheduling_url), None),
        first_waiting=str(waiting[0][0].id) if waiting else None,
        last_run_status=run.status if run else None,
        last_run_eligible=run.eligible if run else 0,
        run_count=run_count,
    )
    href = {
        "setup": "/auto-apply/setup",
        "preferences": "/auto-apply/setup",
        "reconnect": "/auto-apply/setup#email",
        "results": "/auto-apply/applications",
        "last_run": "/auto-apply/applications",
    }.get(kind)
    primary = PrimaryAction(kind=kind, label=label, href=href)
    if kind in ("prepare", "book") and (upcoming or invites):
        link = upcoming or next(((link, p) for link, p in invites if link.scheduling_url), None)
        if link:
            primary.interview_id = str(link[0].id)
            primary.href = link[0].scheduling_url if kind == "book" else None
    if kind == "answer" and waiting:
        primary.application_id = str(waiting[0][0].id)
        primary.href = f"/auto-apply/applications/{waiting[0][0].id}"
    replied = (
        await db.execute(
            select(func.count())
            .select_from(Application)
            .where(Application.user_id == user.id, Application.recruiting_stage.is_not(None))
        )
    ).scalar_one()
    usage = None
    daily: list[DaySentOut] = []
    if c is not None and prof is not None:
        day = clock.local_day(now, c.timezone)
        daily = await _sent_by_day(db, user.id, day, c.timezone)
        usage = UsageOut(
            applications_used=await outbox.used_today(db, user.id, ("form", "email"), day),
            applications_cap=await plans.daily_limit(
                db, user.id, prof.daily_application_cap, day, settings
            ),
            outreach_used=await outbox.used_today(db, user.id, ("outreach",), day),
            outreach_cap=prof.daily_outreach_cap,
        )
    review = (
        await db.execute(
            select(func.count())
            .select_from(RecruitingEvent)
            .where(RecruitingEvent.user_id == user.id, RecruitingEvent.status == "needs_review")
        )
    ).scalar_one()
    return DashboardOut(
        demo=settings.autoapply_sample_jobs,
        sources=source_labels(settings),
        state=state,
        primary=primary,
        campaign=CampaignOut(**progress),
        paused=bool(prof and prof.paused),
        mailbox=mailbox_out,
        channels=channels,
        last_run=run,
        usage=usage,
        next_interview=_interview_out(*upcoming, now) if upcoming else None,
        open_invites=[_interview_out(link, p, now) for link, p in invites],
        needs_input=[_app_out(a, p, see) for a, p in waiting],
        checks=[_app_out(a, p, see) for a, p in await waits.checks(db, user.id, now)],
        recent=[_app_out(a, p, see) for a, p in recent],
        replied=replied,
        daily=daily,
        replies=[_app_out(a, p, see) for a, p in replies],
        counts={status: n for status, n in counts_rows},
        to_choose=to_choose,
        queue=queue,
        used_up=see.locked,
        missing_answers=(
            await answers_mod.missing_basics(db, user.id, now)
            if channels.get("form") and settings.autoapply_require_basics
            else []
        ),
        review_count=review,
        startups=(await _startup_counts(db, settings, user.id)),
        startup_recent=await _startup_recent(db, settings, user.id),
    )


# ------------------------------------------------------------------------------ your email
# The email Auto-Apply sends when a job is applied for by email: the person's own words, with the
# job filled in. It is the same first email used for startup outreach (one place to write it).


class ApplicationEmailIn(BaseModel):
    subject: str = Field("", max_length=300)
    body: str = Field("", max_length=email_template.MAX_TEXT)
    variables: dict[str, str] = Field(default_factory=dict, max_length=30)


class ApplicationEmailOut(ApplicationEmailIn):
    ready: bool  # a first email is written: email applications can go
    builtin: dict[str, str]
    job_builtin: dict[str, str]
    starter: dict[str, str]
    unknown: list[str]  # names the email uses that have no value yet


class ApplicationEmailPreviewOut(BaseModel):
    subject: str
    body: str
    missing: list[str]


def _email_out(st: HuntSettings | None) -> ApplicationEmailOut:
    t = (st.template if st else None) or {}
    variables = email_template.clean_variables((st.variables if st else None) or {})
    body = str(t.get("first_body") or "")
    names = email_template.used(str(t.get("first_subject") or "") + "\n" + body)
    return ApplicationEmailOut(
        subject=str(t.get("first_subject") or ""),
        body=body,
        variables=variables,
        ready=bool(body.strip()),
        builtin=email_template.BUILTIN,
        job_builtin=email_template.JOB_BUILTIN,
        starter={
            "subject": "Application: {{job_title}}",
            "body": (
                "Hello,\n\nI would like to apply for the {{job_title}} role at {{company}}. "
                "My CV is attached, and you can see my work here: {{portfolio_link}}.\n\n"
                "Thank you for your time.\n\nBest regards,\n{{sender_name}}"
            ),
        },
        unknown=[
            n
            for n in names
            if n not in email_template.BUILTIN
            and n not in email_template.JOB_BUILTIN
            and n not in variables
        ],
    )


@router.get("/email")
async def read_email(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ApplicationEmailOut:
    return _email_out(await hunt_engine.get_settings(db, user.id))


@router.put("/email")
async def save_email(
    body: ApplicationEmailIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    llm: LlmProvider = Depends(get_llm),  # noqa: B008
    form: FormAdapter = Depends(get_form),  # noqa: B008
) -> ApplicationEmailOut:
    """Save the first email. Applications that were waiting for it go on at once."""
    st = await hunt_engine.get_settings(db, user.id)
    if st is None:
        st = HuntSettings(user_id=user.id)
        db.add(st)
    t = dict(st.template or {})  # the follow-up and the rest of startup outreach are left alone
    t["first_subject"] = " ".join(body.subject.split())
    t["first_body"] = body.body.strip()
    st.template = t
    st.use_template = bool(t["first_body"])
    st.variables = {**(st.variables or {}), **email_template.clean_variables(body.variables)}
    st.updated_at = now
    await db.commit()
    out = _email_out(st)
    if out.ready:
        c = await camp.current(db, user.id)
        prof = await camp.get_profile(db, user.id)
        if c is not None and prof is not None and c.status == "active" and c.ends_at > now:
            ctx = await pipeline.load_context(db, user.id, c, prof, llm=llm, form=form, now=now)
            names = {
                "first_email",
                *email_template.used(t["first_subject"] + "\n" + t["first_body"]),
            }
            await pipeline.reevaluate_waiting(db, ctx, fields=names)
    return out


@router.post("/email/preview")
async def preview_email(
    body: ApplicationEmailIn,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> ApplicationEmailPreviewOut:
    """The email for a made-up job, with the person's own details. Nothing is sent."""
    st = await hunt_engine.get_settings(db, user.id)
    facts = (
        await db.execute(select(CandidateFacts).where(CandidateFacts.user_id == user.id))
    ).scalar_one_or_none()
    contact = str(((facts.data if facts else {}) or {}).get("contact", {}).get("name") or "")
    variables = {**((st.variables if st else None) or {}), **body.variables}
    vals = email_template.job_values(
        variables,
        sender_name=(st.sender_name if st else "") or contact,
        company="Acme",
        role="Senior Product Manager",
        link="https://acme.example/jobs/1",
        ref="PM-7",
    )
    subject, text, missing = email_template.compose_job(
        {"first_subject": body.subject, "first_body": body.body}, vals
    )
    return ApplicationEmailPreviewOut(subject=subject, body=text, missing=missing)
