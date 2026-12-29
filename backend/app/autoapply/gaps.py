"""The questions that stop a person's applications, asked once.

A job whose form asks something nothing on file answers is not skipped: it waits, quietly, as
"needs an answer". Every question the waiting jobs share is put to the person one time, the one that
frees the most jobs first, a handful at most. The answer is kept for every form, and the jobs it
frees go back in the queue at once. A waiting job is left alone until an answer it needs is there,
and it stops waiting when the job closes.

Which questions are the same is decided by `meaning.question_key`. When it is not sure, only the
same words count as the same question: an answer about somebody else, another country or the
opposite of the question must never be reused."""

import hashlib
import re
import uuid
from collections import Counter, defaultdict
from dataclasses import dataclass, field, replace
from datetime import datetime
from functools import lru_cache
from typing import TYPE_CHECKING, Any

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.autoapply import answers as answers_mod
from app.autoapply import matching
from app.autoapply.browserform import pick
from app.autoapply.meaning import Question, question_key, understand
from app.models import Application, CandidateAnswer, JobPosting

if TYPE_CHECKING:
    from app.autoapply.pipeline import Context

WAITING = "needs_answer"
KINDS = ("answer", "declaration")  # what a person can answer; anything else is another matter
AT_ONCE = 5  # questions put to a person at one time
MOST_JOBS = 5000  # waiting jobs looked at, the best matches first
PREPARED_NOW = 50  # jobs prepared inside the request that answered; the rest follow in the queue
SURE = 0.8  # how sure the meaning must be before other words count as the same question
# Topics that mean the same however they are worded, when the question is about the person.
PLAIN = {"notice_period", "salary_expectation", "relocate", "linkedin", "github", "website"}
SOMEONE_ELSE = re.compile(
    r"referee|reference|manager|supervisor|emergency|contact person|next of kin|spouse|recruiter"
    r"|previous|former|last (job|role|position)|employment (start|end)",
    re.I,
)
YES_NO = {"yes", "no"}


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


@lru_cache(maxsize=20_000)
def same_question(label: str, kind: str, options: tuple[str, ...], region: str) -> tuple[str, str]:
    """(one value for the same question on any form, the place it is about when the job decides
    that). Exact words unless the meaning is certain."""
    q = Question(label, kind, options)
    m = understand(q)
    alone = not (m.negated or m.place or m.about) and m.subject == "applicant"
    if m.topic and (
        m.confidence >= SURE or (m.topic in PLAIN and alone and not SOMEONE_ELSE.search(label))
    ):
        key = question_key(q)
    else:
        key = "words|" + _norm(label)
    if kind == "declaration":
        key = "statement|" + key  # a box to tick is never answered by a yes to a question
    topic = m.topic or answers_mod.field_for_label(label)
    place = ""
    if topic in answers_mod.LEGAL_FIELDS and not m.place and not matching._named(label):
        # "Will you need a visa?" means the country of the job
        place = ", ".join(sorted(matching._named(region))) or _norm(region)
        key += "|" + place
    return key, place


def _saved_as(key: str, options: tuple[str, ...] = ()) -> str:
    shape = "|".join(sorted({_norm(o) for o in options}))
    return "qk_" + hashlib.sha256(f"{key}#{shape}".encode()).hexdigest()[:20]


def own_answer(
    label: str,
    kind: str,
    options: list[str],
    region: str | None,
    known: dict[str, dict[str, str]] | None,
) -> dict[str, str] | None:
    """The person's own answer to this question, given here before, when the form can take it. An
    answer given for exactly these choices comes first."""
    if not known:
        return None
    opts = tuple(str(o) for o in options)
    key, _ = same_question(label, kind, opts, region or "")
    for name in (_saved_as(key, opts), _saved_as(key)):
        have = known.get(name)
        if have is None:
            continue
        if not opts:
            return {"value": have["value"], "source": "your answer"}
        i = pick(list(opts), have["value"])
        if i is not None:
            return {"value": opts[i], "source": "your answer"}
    return None


def is_no(value: str) -> bool:
    return _norm(value) in ("no", "false", "0")


# ------------------------------------------------------- the one way in to what is on file


def on_file(
    asked: list[dict[str, Any]],
    *,
    facts: dict[str, Any],
    known: dict[str, dict[str, str]],
    region: str | None,
    given: dict[str, Any] | None = None,
) -> tuple[dict[str, dict[str, str]], list[dict[str, Any]]]:
    """(answers by field, what is still open) for questions a form asks, written {field, question,
    kind, options}. Everything that answers a live question goes through here, so there is one
    place to change when answers are chosen by meaning."""
    from app.autoapply.package import resolve_answers

    questions = [
        {
            "field": str(q.get("field") or ""),
            "label": str(q.get("question") or q.get("label") or q.get("field") or ""),
            "kind": "declaration"
            if q.get("kind") == "declaration"
            else ("choice" if q.get("options") else "text"),
            "options": [str(o) for o in q.get("options") or []],
            "required": True,
        }
        for q in asked
    ]
    return resolve_answers(questions, facts, given or {}, {}, known, region)


def for_model(asked: list[dict[str, Any]], known: dict[str, Any]) -> list[dict[str, Any]]:
    """The questions a model may be asked. What only the person can say (the right to work, a visa,
    a criminal record) is left out unless they said it: then the model only puts it into the form's
    own words."""

    def may(q: dict[str, Any]) -> bool:
        name = str(q.get("field") or "")
        if not answers_mod.is_legal(name, str(q.get("question") or "")):
            return True
        return name in known or answers_mod.canonical(name) in known

    return [q for q in asked if may(q)]


# --------------------------------------------------------------------------------- one job


def answerable(missing: list[dict[str, Any]]) -> bool:
    """Is an answer from the person all that is missing?"""
    return bool(missing) and all(m.get("kind") in KINDS for m in missing)


def declined(missing: list[dict[str, Any]]) -> str:
    """The statement this form needs and the person said no to, or ""."""
    return next((str(m.get("question")) for m in missing if m.get("kind") == "declined"), "")


def wait(app: Application, missing: list[dict[str, Any]], *, live: bool = False) -> None:
    """Leave this job waiting for the answers. `live`: the page itself asked, while filling in."""
    app.status, app.skip_reason, app.not_before = WAITING, None, None
    app.needs_input = [{**m, "live": True} if live else m for m in missing]


def still_open(
    app: Application,
    region: str | None,
    facts: dict[str, Any],
    known: dict[str, dict[str, str]],
) -> list[dict[str, Any]]:
    """The questions this job waits for that nothing on file answers yet."""
    asked = [n for n in app.needs_input or [] if isinstance(n, dict) and n.get("kind") in KINDS]
    got, missing = on_file(asked, facts=facts, known=known, region=region, given=app.answers or {})
    names = {(m["field"], m["kind"]) for m in missing}
    # an answer the form was given and did not take is not an answer to it any more
    names |= {
        (n["field"], n["kind"])
        for n in asked
        if n.get("tried") and str(got.get(n["field"], {}).get("value")) == n["tried"]
    }
    fields = {f for f, _ in names}
    no = {f for f, k in names if k == "declined"}
    return [
        {**n, "kind": "declined"} if n.get("field") in no else n
        for n in asked
        if n.get("field") in fields
    ]


# -------------------------------------------------------------------------------- the gaps


@dataclass
class Gap:
    key: str
    kind: str
    place: str = ""
    labels: Counter[str] = field(default_factory=Counter)
    options: Counter[tuple[str, ...]] = field(default_factory=Counter)
    jobs: set[uuid.UUID] = field(default_factory=set)
    companies: list[str] = field(default_factory=list)
    names: set[str] = field(default_factory=set)  # other names the answer is needed under
    unlocks: int = 0

    @property
    def label(self) -> str:
        return self.labels.most_common(1)[0][0]

    @property
    def choices(self) -> list[str]:
        return list(self.options.most_common(1)[0][0])


NUMBER = re.compile(r"\bhow many\b|\byears of\b|\bnumber of\b", re.I)
COUNTRY = re.compile(r"^(which |what |your )?country\b|country (of|where you)", re.I)
STARTS_YES_NO = re.compile(
    r"^(are|do|does|did|have|has|will|would|can|could|is|were|was|may)\b", re.I
)


def control(gap: Gap) -> str:
    """Which control asks it: yesno, choice, number, country, long or text."""
    if gap.kind == "declaration":
        return "yesno"
    if gap.choices:
        return "yesno" if {_norm(o) for o in gap.choices} == YES_NO else "choice"
    if NUMBER.search(gap.label):
        return "number"
    if COUNTRY.search(gap.label):
        return "country"
    if STARTS_YES_NO.search(gap.label):
        return "yesno"
    return "long" if len(gap.label) > 120 or "why" in _norm(gap.label).split() else "text"


def help_for(gap: Gap) -> str:
    topic = understand(Question(gap.label, gap.kind)).topic
    if gap.place:
        return f"For jobs in {gap.place.title()}."
    if gap.kind == "declaration":
        return "Some forms need this ticked. Say no and we skip those jobs."
    return {
        "salary_expectation": "A number or a range is fine.",
        "notice_period": "For example: two weeks, or right away.",
        "years_experience": "A whole number is best.",
        "linkedin": "Paste the link to your page.",
        "github": "Paste the link to your page.",
        "website": "Paste the link.",
    }.get(topic, "")


async def _known(
    db: AsyncSession, user_id: uuid.UUID, now: datetime
) -> tuple[dict[str, dict[str, str]], dict[str, Any]]:
    return await answers_mod.on_file(db, user_id, now)


async def find(
    db: AsyncSession, user_id: uuid.UUID, now: datetime
) -> tuple[list[Gap], dict[uuid.UUID, set[str]]]:
    """(every open question with the jobs it stops, the open questions of each waiting job)."""
    rows = (
        await db.execute(
            select(
                Application.id,
                Application.needs_input,
                Application.answers,
                JobPosting.region,
                JobPosting.company,
            )
            .join(JobPosting, JobPosting.id == Application.posting_id)
            .where(
                Application.user_id == user_id,
                Application.status.in_((WAITING, "needs_input")),
                or_(JobPosting.expires_at.is_(None), JobPosting.expires_at > now),
            )
            .order_by(Application.score.desc(), Application.created_at)
            .limit(MOST_JOBS)
        )
    ).all()
    known, facts = await _known(db, user_id, now)
    gaps: dict[str, Gap] = {}
    waits: dict[uuid.UUID, set[str]] = defaultdict(set)
    settled: dict[tuple[Any, ...], bool] = {}
    for app_id, needs, given, region, company in rows:
        asked = [n for n in needs or [] if isinstance(n, dict)]
        if not answerable(asked):
            continue  # it waits for something else too
        for n in asked:
            label = str(n.get("question") or n.get("field"))
            options = tuple(str(o) for o in n.get("options") or [])
            kind = "declaration" if n["kind"] == "declaration" else "answer"
            mine = str(n.get("field")) in (given or {})
            mark = (n.get("field"), label, options, kind, region)
            if mark not in settled:
                _, missing = on_file([n], facts=facts, known=known, region=region)
                settled[mark] = not any(m["kind"] != "declined" for m in missing)
            if mine or settled[mark]:
                continue
            key, place = same_question(label, kind, options, region or "")
            gap = gaps.setdefault(key, Gap(key, kind, place))
            gap.labels[label] += 1
            gap.options[options] += 1
            gap.jobs.add(app_id)
            if n.get("save_as"):
                gap.names.add(str(n["save_as"]))
            if company not in gap.companies and len(gap.companies) < 3:
                gap.companies.append(company)
            waits[app_id].add(key)
    return list(gaps.values()), dict(waits)


def handful(gaps: list[Gap], waits: dict[uuid.UUID, set[str]], most: int = AT_ONCE) -> list[Gap]:
    """The few questions to ask now, the one that frees the most jobs first. What each one frees is
    counted with those before it answered, so the numbers add up to a promise we can keep."""
    left = {g.key: g for g in gaps}
    chosen: list[Gap] = []
    done: set[str] = set()
    while left and len(chosen) < most:
        freed: Counter[str] = Counter()
        for open_ in waits.values():
            rest = open_ - done
            if len(rest) == 1:
                freed[next(iter(rest))] += 1
        best = max(left.values(), key=lambda g: (freed[g.key], len(g.jobs), g.key))
        best.unlocks = freed[best.key]
        chosen.append(best)
        done.add(best.key)
        del left[best.key]
    return chosen


def ident(gap: Gap) -> str:
    """The name a question goes by in the API."""
    return hashlib.sha256(gap.key.encode()).hexdigest()[:20]


async def listing(db: AsyncSession, user_id: uuid.UUID, now: datetime) -> dict[str, Any]:
    gaps, waits = await find(db, user_id, now)
    chosen = handful(gaps, waits)
    return {
        "questions": [
            {
                "key": ident(g),
                "question": g.label[:300],
                "help": help_for(g),
                "control": control(g),
                "options": g.choices,
                "jobs": len(g.jobs),
                "unlocks": g.unlocks,
                "companies": g.companies,
            }
            for g in chosen
        ],
        "unlocks": sum(g.unlocks for g in chosen),
        "waiting": len(waits),
        "more": len(gaps) - len(chosen),
    }


class BadAnswerError(ValueError):
    """An answer the forms could not take."""


def checked(gap: Gap, value: str) -> str:
    """The answer the way it is kept, or BadAnswerError."""
    text = " ".join(value.split()) if control(gap) != "long" else value.strip()
    if not text:
        raise BadAnswerError("Write an answer first.")
    how = control(gap)
    if gap.choices:
        i = next((i for i, o in enumerate(gap.choices) if _norm(o) == _norm(text)), None)
        if i is None:
            raise BadAnswerError("Choose one of the answers.")
        return gap.choices[i]
    if how == "yesno":
        if _norm(text) not in YES_NO:
            raise BadAnswerError("Choose yes or no.")
        return text.capitalize()
    if how == "number" and not re.fullmatch(r"\d{1,9}([.,]\d{1,2})?\+?", text):
        raise BadAnswerError("Write a number.")
    return text[:1500]


async def save(
    db: AsyncSession, user_id: uuid.UUID, answers: list[tuple[str, str]], now: datetime
) -> int:
    """Keep the person's answers for every form. Returns how many were kept: a question that is no
    longer open is passed over. Raises BadAnswerError before anything is kept. Caller commits."""
    gaps, _ = await find(db, user_id, now)
    by = {ident(g): g for g in gaps}
    ready = [(by[k], checked(by[k], v)) for k, v in answers if k in by]
    saved = {
        a.field: a
        for a in (
            await db.execute(select(CandidateAnswer).where(CandidateAnswer.user_id == user_id))
        ).scalars()
    }
    for gap, value in ready:
        names = set(gap.names)
        general = _saved_as(gap.key)
        if gap.choices:
            names.add(_saved_as(gap.key, tuple(gap.choices)))
            earlier = saved.get(general)
            if earlier is None or pick(gap.choices, earlier.value) is not None:
                names.add(general)  # a first answer, or a change of mind in the same words
        else:
            names.add(general)
        topic = understand(Question(gap.label, gap.kind)).topic
        if gap.kind == "answer" and topic in PLAIN and gap.key == question_key(Question(gap.label)):
            names.add(topic)  # also among their quick answers, where they can change it
        for name in names:
            row = saved.get(name)
            if row is None:
                row = saved[name] = CandidateAnswer(user_id=user_id, field=name[:60], version=1)
                db.add(row)
            elif row.value != value:
                row.version = (row.version or 1) + 1
            row.value, row.normalized = value, value.lower()[:200]
            row.question = gap.label[:300]
            row.provenance, row.confirmed_at, row.reusable = "candidate", now, True
    await db.flush()
    return len(ready)


# --------------------------------------------------------------------------- letting them go

SAID_NO = "You said no to something this form needs: "


async def release(db: AsyncSession, ctx: "Context") -> dict[str, int]:
    """Go over the jobs that wait for an answer. The ones whose questions are all answered now go
    back in the queue; the ones that closed stop waiting; the rest are left exactly as they are, at
    no cost. Commits."""
    from app.autoapply import pipeline

    stats = {"queued": 0, "closed": 0, "waiting": 0}
    rows = (
        await db.execute(
            select(Application, JobPosting)
            .join(JobPosting, JobPosting.id == Application.posting_id)
            .where(Application.user_id == ctx.user_id, Application.status == WAITING)
            .order_by(Application.score.desc(), Application.created_at)
            .limit(MOST_JOBS)
        )
    ).all()
    if not rows:
        return stats
    known, facts = await _known(db, ctx.user_id, ctx.now)
    direct = replace(ctx, prepare_room=None)  # what they just answered for is not made to wait
    prepared = 0
    for app, posting in rows:
        if posting.expires_at is not None and posting.expires_at <= ctx.now:
            app.status, app.skip_reason, app.needs_input = "expired", "The job closed.", []
            await pipeline.log(db, app, "expired", reason="the job is closed")
            stats["closed"] += 1
            continue
        read_since = bool(posting.questions) and any(n.get("unread") for n in app.needs_input)
        rest = still_open(app, posting.region, facts, known)
        if no := declined(rest):
            app.status, app.needs_input = "skipped", []
            app.skip_reason = (SAID_NO + no)[:300]
            await pipeline.log(db, app, "skipped", reason=app.skip_reason)
            continue
        if rest and not read_since:
            stats["waiting"] += 1
            continue
        if prepared >= PREPARED_NOW:
            app.status, app.needs_input = "eligible", []  # prepared as room frees up
            stats["queued"] += 1
            continue
        prepared += 1
        app.status, app.needs_input = "discovered", []
        await pipeline.process(db, direct, posting)
        if app.status == "eligible" and app.not_before is not None:
            stats["waiting"] += 1  # today's written answers are used up: it goes on tomorrow
        else:
            stats["queued" if app.status in ("queued", "eligible") else "waiting"] += 1
    await db.commit()
    return stats


async def after_reading(db: AsyncSession, ctx: "Context", limit: int = 50) -> int:
    """Jobs that were ready before their form was read: prepared again with what it asks, so a gap
    shows now and not at the last second. Commits."""
    from app.autoapply import pipeline
    from app.models import PostingForm

    rows = (
        (
            await db.execute(
                select(JobPosting)
                .join(Application, Application.posting_id == JobPosting.id)
                .join(PostingForm, PostingForm.posting_id == JobPosting.id)
                .where(
                    Application.user_id == ctx.user_id,
                    Application.status == "queued",
                    Application.channel == "form",
                    PostingForm.read_at > Application.package_frozen_at,
                )
                .order_by(Application.score.desc())
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )
    for posting in rows:
        await pipeline.process(db, ctx, posting)
    await db.commit()
    return len(rows)
