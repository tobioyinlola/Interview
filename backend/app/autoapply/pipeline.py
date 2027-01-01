"""From a discovered posting to an application that is skipped, waiting for the candidate, or
frozen and queued. The same path serves the daily run, a pasted URL and a re-check after the
candidate changes their search or answers a question."""

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import and_, case, func, not_, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app import metrics
from app.adapters.interfaces import LlmProvider
from app.autoapply import answers as answers_mod
from app.autoapply import ats, clock, gaps, matching, package, postings, routing
from app.autoapply.adapters import FormAdapter
from app.autoapply.postings import is_expired, on_employer_site
from app.models import (
    Application,
    ApplicationEvent,
    Campaign,
    CandidateAnswer,
    CandidateFacts,
    HuntSettings,
    JobPosting,
    Note,
    SearchProfile,
    SubmissionAttempt,
)
from app.services import plans

USER_SKIPPED = "You skipped this role."
PICKED = "approve:pick"  # in Application.answers: the candidate swiped right on this job
OPEN_STATES = ("discovered", "eligible", "needs_input", "needs_answer", "queued")


@dataclass
class Context:
    """What is needed to judge and prepare applications for one candidate."""

    user_id: uuid.UUID
    campaign: Campaign
    profile: SearchProfile
    facts: CandidateFacts | None
    cv_text: str
    saved: dict[str, CandidateAnswer]
    llm: LlmProvider
    form: FormAdapter
    now: datetime
    # how many more applications may be prepared (CV tailored, note written) now; None: no limit.
    # Preparing costs model calls, so only about two days' worth waits ready to send; the rest of
    # the matches wait as 'eligible' and the best of them are prepared as room frees up.
    prepare_room: int | None = None
    # counts a request to the model for form answers; None: not counted
    allow: answers_mod.Allow | None = None
    daily: int = 0  # how many may go out in a day
    # the jobs whose title or pay they said yes to, read once when first needed
    agreed: list[tuple[set[str], JobPosting]] | None = None


async def load_context(
    db: AsyncSession,
    user_id: uuid.UUID,
    campaign: Campaign,
    profile: SearchProfile,
    *,
    llm: LlmProvider,
    form: FormAdapter,
    now: datetime,
) -> Context:
    facts = (
        await db.execute(select(CandidateFacts).where(CandidateFacts.user_id == user_id))
    ).scalar_one_or_none()
    cv = (
        await db.execute(select(Note.content).where(Note.user_id == user_id))
    ).scalar_one_or_none()
    answers = (
        (await db.execute(select(CandidateAnswer).where(CandidateAnswer.user_id == user_id)))
        .scalars()
        .all()
    )
    ahead = fit_settings().autoapply_prepare_ahead
    room, limit = None, 0
    if ahead > 0:
        ready = (
            await db.execute(
                select(func.count())
                .select_from(Application)
                .where(
                    Application.user_id == user_id,
                    Application.status == "queued",
                    # one waiting for the person's own computer is not ready to send from here:
                    # it must not keep the others from being prepared
                    func.coalesce(Application.match["needs_desktop"].as_string(), "false")
                    != "true",
                )
            )
        ).scalar_one()
        today = clock.local_day(now, campaign.timezone)
        limit = await plans.daily_limit(
            db, user_id, campaign.daily_application_cap, today, fit_settings()
        )
        room = max(0, limit * ahead - int(ready))
    allow = answers_mod.allowance(
        async_sessionmaker(db.bind, expire_on_commit=False), user_id, now, fit_settings()
    )
    return Context(
        user_id, campaign, profile, facts, cv or "", {a.field: a for a in answers}, llm, form, now,
        room, allow, limit,
    )  # fmt: skip


async def log(db: AsyncSession, app: Application, kind: str, **detail: Any) -> None:
    db.add(ApplicationEvent(application_id=app.id, kind=kind, detail=detail))


def routes_for(posting: JobPosting, form: FormAdapter) -> set[str]:
    """How this listing can be applied to. Email counts only when the listing itself gave the
    address as an application route, and we kept the evidence of where it said so."""
    routes: set[str] = set()
    if posting.application_url and form.supports(posting.application_url):
        routes.add("form")
    if posting.evidence.get("apply_email") and postings.apply_addresses(posting):
        routes.add("email")
    return routes


async def get_or_create(
    db: AsyncSession, user_id: uuid.UUID, posting: JobPosting, campaign_id: uuid.UUID, now: datetime
) -> tuple[Application, bool]:
    res = await db.execute(
        pg_insert(Application)
        .values(
            id=uuid.uuid4(),
            user_id=user_id,
            posting_id=posting.id,
            campaign_id=campaign_id,
            status="discovered",
            match={},
            score=0.0,
            needs_input=[],
            answers={},
            profile_version=0,
            created_at=now,
            updated_at=now,
        )
        .on_conflict_do_nothing(index_elements=["user_id", "posting_id"])
        .returning(Application.id)
    )
    created = res.scalar_one_or_none() is not None
    if not created:
        metrics.autoapply_duplicates.inc()  # the same job seen again did not become a second one
    app = (
        await db.execute(
            select(Application).where(
                Application.user_id == user_id, Application.posting_id == posting.id
            )
        )
    ).scalar_one()
    return app, created


def fit_settings() -> Any:
    """The fit-score switches (read from the environment; tests swap this out)."""
    from app.config import get_settings

    return get_settings()


def unpicked(app: Application, profile: SearchProfile) -> bool:
    """A match that waits for the candidate to say yes or no."""
    return bool(profile.pick_first) and PICKED not in (app.answers or {})


def awaiting_choice(user_id: uuid.UUID) -> Any:
    """The same, as a condition for a query. Only for someone who chooses first."""
    return and_(
        Application.user_id == user_id,
        Application.status == "eligible",
        not_(Application.answers.has_key(PICKED)),
    )


def _open(now: datetime) -> Any:
    return or_(JobPosting.expires_at.is_(None), JobPosting.expires_at > now)


def available(user_id: uuid.UUID, now: datetime) -> Any:
    """Matches they have not said yes or no to, still open. Join JobPosting."""
    return and_(awaiting_choice(user_id), _open(now))


def in_queue(user_id: uuid.UUID, picks: bool, now: datetime) -> Any:
    """Everything Auto-Apply will send by itself: chosen (or, for someone who does not choose,
    every match), being prepared, prepared, or going out. Join JobPosting."""
    chosen = [Application.answers.has_key(PICKED)] if picks else []
    desktop = func.coalesce(Application.match["needs_desktop"].as_string(), "false") == "true"
    return and_(
        Application.user_id == user_id,
        or_(
            Application.status == "sending",
            and_(Application.status == "queued", not_(desktop), _open(now)),
            and_(Application.status == "eligible", *chosen, _open(now)),
        ),
    )


CLOSING = timedelta(days=7)  # a job that closes within this goes before better matches
LAST_CALL = timedelta(days=2)  # and one that closes within this is prepared even with no room


def send_order(now: datetime) -> tuple[Any, ...]:
    """The order jobs are prepared and sent in: the ones about to close, soonest first, then the
    best matches."""
    soon = case((JobPosting.expires_at <= now + CLOSING, JobPosting.expires_at), else_=None)
    return soon.asc().nulls_last(), Application.score.desc(), Application.created_at


# what has happened to an application, kept when it is judged again
KEPT = {
    "needs_desktop", "needs_desktop_at", "repair_tried", "repair_reason", "lesson", "chances",
    "code_now", "code_told",
}  # fmt: skip


def overrides(app: Application) -> set[str]:
    return {k[len("approve:") :] for k in (app.answers or {}) if k.startswith("approve:")}


async def _agreed(db: AsyncSession, ctx: Context, posting: JobPosting) -> set[str]:
    """The doubts about this job they already settled on another: the same title, or pay in the same
    currency and period that is no lower than what they said yes to. A question is asked once."""
    if ctx.agreed is None:
        yes = Application.answers
        rows = await db.execute(
            select(Application, JobPosting)
            .join(JobPosting, JobPosting.id == Application.posting_id)
            .where(
                Application.user_id == ctx.user_id,
                or_(yes.has_key("approve:role"), yes.has_key("approve:salary")),
            )
            .order_by(Application.updated_at.desc())
            .limit(500)
        )
        ctx.agreed = [(overrides(a), p) for a, p in rows.all()]
    pay = matching.top_pay(posting)
    found = set()
    for said, p in ctx.agreed:
        if "role" in said and matching.same_title(p.title, posting.title):
            found.add("role")
        theirs = matching.top_pay(p)
        if (
            "salary" in said
            and pay is not None
            and theirs is not None
            and pay >= theirs
            and (p.salary_currency, p.salary_period)
            == (posting.salary_currency, posting.salary_period)
        ):
            found.add("salary")
    return found


async def _judge(
    db: AsyncSession, ctx: Context, app: Application, posting: JobPosting
) -> matching.Match:
    """The rules, with what they already said about this job, or about one just like it."""
    routes = routes_for(posting, ctx.form)
    channels = ctx.profile.channels or {}
    # an application link on a site we cannot fill in is not a dead end: the job is kept and
    # prepared, and the candidate submits it on the employer's own site
    manual = not any(channels.get(r) for r in routes) and bool(posting.application_url)

    def go(before: set[str]) -> matching.Match:
        return matching.evaluate(
            ctx.profile.criteria or {},
            posting,
            now=ctx.now,
            routes=routes,
            channels=channels,
            overrides=overrides(app),
            before=before,
            manual=manual,
        )

    result = go(set())
    if result.decision == "review" and (before := await _agreed(db, ctx, posting)):
        result = go(before)
    return result


async def settle_rules(db: AsyncSession, ctx: Context) -> int:
    """Go on with the jobs that wait for a yes nobody needs to give any more: they said it on
    another job like it, or the rules now see that it fits. Returns how many went on."""
    rows = await db.execute(
        select(Application, JobPosting)
        .join(JobPosting, JobPosting.id == Application.posting_id)
        .where(
            Application.user_id == ctx.user_id,
            Application.status == "needs_input",
            Application.needs_input[0]["kind"].as_string() == "rule",
        )
        .order_by(Application.score.desc())
        .limit(50)
    )
    done = 0
    for app, posting in rows.all():
        if (await _judge(db, ctx, app, posting)).decision != "review":
            await process(db, ctx, posting)
            done += 1
    return done


async def retry_failed(
    db: AsyncSession, ctx: Context, app: Application, posting: JobPosting
) -> bool:
    """Give a failed application another go: it is judged and prepared again and goes back in the
    queue. Only one that certainly never reached the employer: an attempt that went out, or might
    have, is never repeated. Returns whether it was retried."""
    if app.status != "failed":
        return False
    went = (
        await db.execute(
            select(SubmissionAttempt.id).where(
                SubmissionAttempt.application_id == app.id,
                SubmissionAttempt.state.in_(("confirmed", "dispatched", "ambiguous", "claimed")),
            )
        )
    ).first()
    if went is not None:
        return False
    app.match = {k: v for k, v in (app.match or {}).items() if not k.startswith("repair_")}
    app.status, app.skip_reason, app.needs_input, app.not_before = "discovered", None, [], None
    await log(db, app, "retry", reason="you asked to try again")
    await process(db, ctx, posting)
    return True


ANSWERABLE = ("answer", "declaration", "unsupported", "first_email")
WAITING_PER_PASS = 25


async def reevaluate_waiting(
    db: AsyncSession,
    ctx: Context,
    limit: int = WAITING_PER_PASS,
    fields: set[str] | None = None,
) -> int:
    """Applications waiting for an answer are prepared again, so an answer saved since (or one
    that can now be written from the CV) lets them go on without anyone pressing anything."""
    rows = (
        await db.execute(
            select(Application, JobPosting)
            .join(JobPosting, JobPosting.id == Application.posting_id)
            .where(Application.user_id == ctx.user_id, Application.status == "needs_input")
            .order_by(Application.updated_at)
        )
    ).all()
    done = 0
    known, facts = await answers_mod.on_file(db, ctx.user_id, ctx.now) if rows else ({}, {})
    on_file = (facts, known)
    for app, posting in rows:
        if done >= limit:
            break
        kinds = {str(n.get("kind")) for n in app.needs_input or [] if isinstance(n, dict)}
        if not kinds or not kinds <= set(ANSWERABLE):
            continue  # a fit or duplicate question is the candidate's decision
        if any(n.get("live") for n in app.needs_input) and gaps.still_open(
            app, posting.region, *on_file
        ):
            continue  # the page itself asked, and only an answer can change what it said
        asked = {str(n.get("field")) for n in app.needs_input or [] if isinstance(n, dict)}
        if fields is not None and not asked & fields:
            continue  # only the ones waiting on the answer just saved
        await process(db, ctx, posting)
        done += 1
    await db.commit()
    return done


def _still_asked(
    ctx: Context, app: Application, posting: JobPosting, built: dict[str, Any]
) -> list[dict[str, Any]]:
    """The questions the live form stopped at that still have no answer. The ones answered since
    are put into the package. An answer the form has already been given does not count."""
    shown = {str(q.get("field")) for q in posting.questions or []}
    live = [
        n
        for n in app.needs_input or []
        if isinstance(n, dict)
        and n.get("kind") in ("answer", "declaration")
        and str(n.get("field")) not in shown
    ]
    if app.status != "needs_input" or not live:
        return []
    facts = (ctx.facts.data if ctx.facts is not None else None) or {}
    known = answers_mod.known(ctx.saved, ctx.profile.criteria or {}, facts, ctx.now)
    have, _ = package.resolve_answers(
        [
            {
                "field": n.get("field"),
                "label": n.get("question"),
                "kind": "declaration" if n["kind"] == "declaration" else "text",
                "options": n.get("options") or [],
            }
            for n in live
        ],
        facts,
        app.answers or {},
        ctx.saved,
        known,
        posting.region,
    )
    left = []
    for n in live:
        got = have.get(str(n.get("field")))
        if got and got["value"].strip() and got["value"] != n.get("tried"):
            built["answers"][str(n["field"])] = got
        else:
            left.append(n)
    return left


async def process(
    db: AsyncSession,
    ctx: Context,
    posting: JobPosting,
    *,
    possible_duplicate: uuid.UUID | None = None,
) -> tuple[Application, str]:
    """Judge one posting for one candidate and move its application as far as it can go on its
    own. Returns the application and a short outcome: new, eligible, needs_input, skipped, kept."""
    app, created = await get_or_create(db, ctx.user_id, posting, ctx.campaign.id, ctx.now)
    if created:
        await log(db, app, "discovered", source=posting.source)
    if (
        app.status in package.FROZEN
        or app.status in ("failed", "apply_yourself", "applied_by_you")
        or app.skip_reason == USER_SKIPPED
    ):
        return app, "kept"  # out the door, handed to the candidate, or the candidate decided
    if not postings.apply_addresses(posting) and ats.is_board(posting.application_url or ""):
        # a job board's advert: when the same job is on the employer's own site, apply there
        twin = await on_employer_site(db, posting, ctx.now)
        if twin is not None:
            mine, _ = await get_or_create(db, ctx.user_id, twin, ctx.campaign.id, ctx.now)
            if PICKED in (app.answers or {}) and PICKED not in (mine.answers or {}):
                mine.answers = {**(mine.answers or {}), PICKED: "yes"}
            app.status, app.needs_input = "skipped", []
            app.skip_reason = "The same job is on the employer's own site: applying there."
            await log(db, app, "skipped", reason=app.skip_reason)
            return await process(db, ctx, twin)
    approved = overrides(app)
    routes = routes_for(posting, ctx.form)
    result = await _judge(db, ctx, app, posting)
    kept = {k: v for k, v in (app.match or {}).items() if k in KEPT}
    app.match = {**result.as_dict(), **kept}  # a job waiting for the desktop keeps waiting
    app.score = result.score
    app.profile_version = ctx.profile.version
    app.campaign_id = ctx.campaign.id
    if possible_duplicate is not None and "duplicate" not in approved and result.decision != "skip":
        app.status = "needs_input"
        app.needs_input = [
            {
                "kind": "duplicate",
                "field": "duplicate",
                "question": "Is this the same job as one you already have?",
                "reason": "Another listing has the same company, title and place.",
            }
        ]
        await log(db, app, "needs_input", reason="possible duplicate")
        return app, "needs_input"
    if result.decision == "skip":
        # a listing whose own end date has passed is "expired", apart from the ones that were
        # skipped because they do not fit
        gone = is_expired(posting, ctx.now)
        app.status, app.skip_reason, app.needs_input = (
            "expired" if gone else "skipped",
            result.reason[:300],
            [],
        )
        await log(db, app, "expired" if gone else "skipped", reason=result.reason)
        return app, "skipped"  # (the daily run counts both as skipped)
    if result.decision == "review":
        app.status = "needs_input"
        app.needs_input = [
            {
                "kind": "rule",
                "field": r.key,
                "question": r.label,
                "reason": r.evidence[0].upper() + r.evidence[1:] + ".",
            }
            for r in result.rules
            if r.required and r.status == matching.UNKNOWN
        ]
        await log(db, app, "needs_input", rules=[n["field"] for n in app.needs_input])
        return app, "needs_input"
    s = fit_settings()
    if s.autoapply_fit_scoring and ctx.facts is not None and ctx.facts.verified_at is not None:
        from app.autoapply import fit

        result_fit = fit.score(
            ctx.profile.criteria or {}, ctx.facts.data or {}, posting, result, ctx.now,
            s.autoapply_fit_weights,
        )  # fmt: skip
        app.match = {**app.match, "fit": result_fit.as_dict()}
        pct = round(result_fit.score)
        if result_fit.score < s.autoapply_fit_review and "fit" not in approved:
            app.status, app.needs_input = "skipped", []
            app.skip_reason = f"A {pct}% fit, below the {s.autoapply_fit_review:.0f}% bar."
            await log(db, app, "skipped", reason=app.skip_reason)
            return app, "skipped"
        if result_fit.score < s.autoapply_fit_auto and "fit" not in approved:
            app.status = "needs_input"
            weak = [f.why for f in result_fit.factors if f.known and f.value < 0.6][:2]
            app.needs_input = [
                {
                    "kind": "fit",
                    "field": "fit",
                    "question": f"This job is a {pct}% fit. Apply anyway?",
                    "reason": ("Weaker on: " + "; ".join(weak) + ".") if weak else "",
                }
            ]
            await log(db, app, "needs_input", fit=pct)
            return app, "needs_input"
    if app.status == gaps.WAITING and not any(n.get("unread") for n in app.needs_input):
        # it waits for an answer: until that is there, preparing it again could only ask again
        known = answers_mod.known(
            ctx.saved, ctx.profile.criteria, ctx.facts.data if ctx.facts else {}, ctx.now
        )
        if gaps.still_open(app, posting.region, ctx.facts.data if ctx.facts else {}, known):
            return app, gaps.WAITING
    if unpicked(app, ctx.profile):
        # nothing is written or sent until they say yes
        if app.status != "eligible":
            app.status, app.needs_input, app.skip_reason = "eligible", [], None
            await log(db, app, "matched")
        return app, "eligible"
    if ctx.prepare_room is not None and ctx.prepare_room <= 0 and app.status != "queued":
        # a match, but enough are already prepared: keep it, prepare it when there is room
        if app.status != "eligible":
            app.status, app.needs_input, app.skip_reason = "eligible", [], None
            await log(db, app, "matched")
        return app, "eligible"
    autonomous = bool(fit_settings().autoapply_autonomous)
    route = routing.choose(routes, ctx.profile.channels or {}, posting.application_url or "")
    channel = route.channel if route.channel in ("form", "email") else "manual"
    hunt = (
        await db.execute(select(HuntSettings).where(HuntSettings.user_id == app.user_id))
    ).scalar_one_or_none()
    try:
        built, missing = await package.build(
            app=app,
            posting=posting,
            facts_row=ctx.facts,
            cv_text=ctx.cv_text,
            saved=ctx.saved,
            llm=ctx.llm,
            channel=channel,
            match=app.match,
            profile_version=ctx.profile.version,
            now=ctx.now,
            criteria=ctx.profile.criteria,
            ai_cover=bool(fit_settings().autoapply_ai_cover_note),
            autonomous=autonomous,
            email_template=(
                {
                    "template": hunt.template,
                    "variables": hunt.variables,
                    "sender_name": hunt.sender_name,
                }
                if hunt is not None
                else None
            ),
            allow=ctx.allow,
        )
    except answers_mod.AnswersPausedError:
        # its form asks something new and today's answers are used up: it waits, others go first
        if app.status != "eligible":
            app.status, app.needs_input, app.skip_reason = "eligible", [], None
            await log(db, app, "matched")
        app.not_before = clock.next_utc_day(ctx.now)
        return app, "eligible"
    app.channel = channel
    if built is None and (no := gaps.declined(missing)):
        app.status, app.needs_input = "skipped", []
        app.skip_reason = (gaps.SAID_NO + no)[:300]
        await log(db, app, "skipped", reason=app.skip_reason)
        return app, "skipped"
    if built is None and autonomous and gaps.answerable(missing):
        # no per-job approval: it waits quietly, and the question is asked once for every job that
        # needs it (gaps.py)
        gaps.wait(app, missing)
        await log(db, app, gaps.WAITING, questions=len(missing))
        return app, gaps.WAITING
    if built is None and autonomous and all(m.get("kind") in ANSWERABLE for m in missing):
        # no per-job approval: what could not be answered with confidence is skipped, and the daily
        # digest says which question it was (the person is never asked about one job)
        asked = "; ".join(str(m.get("question") or m.get("field")) for m in missing)[:300]
        app.status, app.needs_input = "skipped", []
        app.skip_reason = f"The form asks something your profile cannot answer: {asked}"[:300]
        app.channel = channel
        await log(db, app, "skipped", reason=app.skip_reason)
        return app, "skipped"
    if built is None:
        app.status, app.needs_input = "needs_input", missing
        await log(db, app, "needs_input", missing=[m["field"] or m["kind"] for m in missing])
        return app, "needs_input"
    still_asked = _still_asked(ctx, app, posting, built)
    if still_asked:
        # a question the employer's page asked, which the listing does not show: until it has an
        # answer, sending it again would only end in the same place
        app.status, app.needs_input = "needs_input", still_asked
        return app, "needs_input"
    labels = {str(q.get("field")): q for q in posting.questions or []}
    await answers_mod.remember(
        db,
        app.user_id,
        ctx.saved,
        [
            (
                str(labels[f].get("label") or f),
                str(a["value"]),
                [str(o) for o in labels[f].get("options") or []],
            )
            for f, a in (built.get("answers") or {}).items()
            if a.get("source") == "written from your CV" and f in labels
        ],
    )
    package.freeze(app, built, ctx.now)
    if ctx.prepare_room is not None:
        ctx.prepare_room -= 1
    app.needs_input, app.skip_reason = [], None
    if app.status == "eligible":  # it was waiting for an answer; a retry keeps its own wait
        app.not_before = None
    if channel == "manual":
        # nothing here sends it: it waits, ready, for the candidate to submit on the employer's site
        app.status = "apply_yourself"
        await log(db, app, "ready_for_you", url=posting.application_url)
    else:
        app.status = "queued"
        await log(db, app, "queued", channel=channel)
    return app, "eligible"


async def prepare_waiting(db: AsyncSession, ctx: Context) -> int:
    """Prepare the matches that were kept waiting, as far as there is room. With none left, the
    ones about to close still are, up to a day's worth: they would be gone before their turn."""
    if ctx.prepare_room is None:
        return 0
    last_call = []
    if ctx.prepare_room <= 0:
        closing = JobPosting.expires_at <= ctx.now + LAST_CALL
        held = await db.scalar(
            select(func.count())
            .select_from(Application)
            .join(JobPosting, JobPosting.id == Application.posting_id)
            .where(
                Application.user_id == ctx.user_id,
                Application.status == "queued",
                closing,
                _open(ctx.now),
            )
        )
        ctx.prepare_room = max(0, ctx.daily - int(held or 0))
        last_call = [closing]
        if ctx.prepare_room <= 0:
            return 0
    chosen = [Application.answers.has_key(PICKED)] if ctx.profile.pick_first else []
    from app.autoapply.outbox import shut_hosts

    shut = await shut_hosts(db, ctx.now)
    rows = (
        await db.execute(
            select(Application, JobPosting)
            .join(JobPosting, JobPosting.id == Application.posting_id)
            .where(
                Application.user_id == ctx.user_id,
                Application.status == "eligible",
                (Application.not_before.is_(None)) | (Application.not_before <= ctx.now),
                *chosen,
                *last_call,
            )
            # the ones we can send first; a board's advert only ever ends as "apply yourself"
            .order_by(
                case(
                    (
                        and_(
                            JobPosting.source.in_(ats.BOARD_SOURCES),
                            JobPosting.apply_email.is_(None),
                        ),
                        2,
                    ),
                    *(  # a site that only shows our servers human checks: theirs to finish
                        (JobPosting.application_url.ilike(f"https://{h}/%"), 1)
                        for h in sorted(shut)
                    ),
                    else_=0,
                ),
                *send_order(ctx.now),
            )
            .limit(ctx.prepare_room)
        )
    ).all()
    done = 0
    for app, posting in rows:
        _, outcome = await process(db, ctx, posting)
        done += outcome == "eligible" and app.status == "queued"
    await db.commit()
    return done


async def reevaluate_open(db: AsyncSession, ctx: Context) -> int:
    """Run every open application again, after the candidate changed their search or answered
    something. Applications already sent, failed, or skipped by the candidate are left alone."""
    rows = (
        (
            await db.execute(
                select(JobPosting)
                .join(Application, JobPosting.id == Application.posting_id)
                .where(Application.user_id == ctx.user_id, Application.status.in_(OPEN_STATES))
            )
        )
        .scalars()
        .all()
    )
    for posting in rows:
        await process(db, ctx, posting)
    await db.commit()
    return len(rows)
