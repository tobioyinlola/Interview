"""The questions that stop a person's applications, asked once.

A job whose form asks something nothing on file answers is not skipped: it waits, quietly, as
"needs an answer". Every question the waiting jobs share is put to the person one time, the one that
frees the most jobs first, a handful at most. The answer is kept for every form, and the jobs it
frees go back in the queue at once. A waiting job is left alone until an answer it needs is there,
and it stops waiting when the job closes.

Which questions are the same is decided by `planner.asked_key`: an answer about somebody else, for
another country or to the opposite of the question is never reused."""

import hashlib
import re
import uuid
from collections import Counter, defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.autoapply import answers as answers_mod
from app.autoapply import planner
from app.autoapply.browserform import pick
from app.autoapply.formbook import EXTRAS
from app.autoapply.meaning import Question, fact_key, understand
from app.models import Application, CandidateAnswer, JobPosting

if TYPE_CHECKING:
    from app.autoapply.pipeline import Context

WAITING = "needs_answer"
KINDS = ("answer", "declaration")  # what a person can answer; anything else is another matter
AT_ONCE = 5  # questions spoken of at one time
ALL = 40  # questions a person can go through in one sitting
ABOUT = 5000  # letters of the job advert shown beside a question
MOST_JOBS = 5000  # waiting jobs looked at, the best matches first
PREPARED_NOW = 50  # jobs prepared inside the request that answered; the rest follow in the queue
YES_NO = {"yes", "no"}


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def _same(q: Question, region: str) -> tuple[str, str]:
    m = understand(q)
    return planner.asked_key(q, m, region), planner.job_place(q, m, region)


def same_question(label: str, kind: str, options: tuple[str, ...], region: str) -> tuple[str, str]:
    """(one value for the same question on any form, the place it is about when only the job says
    that: "Will you need a visa?" means the country of the job)."""
    return _same(answers_mod.ask_of({"label": label, "kind": kind, "options": options}), region)


_saved_as = planner.kept_as


def own_answer(
    label: str,
    kind: str,
    options: list[str],
    region: str | None,
    known: dict[str, dict[str, str]] | None,
) -> dict[str, str] | None:
    """The person's own answer to this question, when the form can take it. An answer given for
    exactly these choices comes first."""
    asked = [{"field": "q", "question": label, "kind": kind, "options": options}]
    return on_file(asked, facts={}, known=known or {}, region=region)[0].get("q")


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
    job: dict[str, str] | None = None,
) -> tuple[dict[str, dict[str, str]], list[dict[str, Any]]]:
    """(answers by field, what is still open) for questions a form asks, written {field, question,
    kind, options} with what else the page says of them. `planner.answer` decides, as everywhere."""
    from app.autoapply.package import resolve_answers

    questions = [
        {
            **{
                k: v
                for k, v in q.items()
                if k in ("section", "help", "key", "itype", "maxlength", "autocomplete", "date")
            },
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
    return resolve_answers(questions, facts, given or {}, {}, known, region, job=job)


def for_model(asked: list[dict[str, Any]], known: dict[str, Any]) -> list[dict[str, Any]]:
    """The questions a model may be asked: about their work and in their own words. What only the
    person can say (`meaning.SENSITIVE`) never goes to one, whatever is on file."""
    del known
    return [q for q in asked if planner.may_write(ask := answers_mod.ask_of(q), understand(ask))]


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
    # the question as one form asks it, by the choices offered, and the job it was asked for
    asked: dict[tuple[str, ...], tuple[dict[str, Any], uuid.UUID]] = field(default_factory=dict)
    companies: list[str] = field(default_factory=list)
    fact: str = ""  # the fact it asks for, when the answer is one ("notice_period")
    names: set[str] = field(default_factory=set)  # other names the answer is needed under
    unlocks: int = 0

    @property
    def label(self) -> str:
        return self.labels.most_common(1)[0][0]

    @property
    def choices(self) -> list[str]:
        return list(self.options.most_common(1)[0][0])

    @property
    def page(self) -> dict[str, Any]:
        """What the form says of it: its note, how many may be picked, its limit."""
        return self.asked[tuple(self.choices)][0] if self.asked else {}


NUMBER = re.compile(r"\bhow many\b|\byears of\b|\bnumber of\b", re.I)
COUNTRY = re.compile(r"^(which |what |your )?country\b|country (of|where you)", re.I)
STARTS_YES_NO = re.compile(
    r"^(are|do|does|did|have|has|will|would|can|could|is|were|was|may)\b", re.I
)


# "This role is in person. Are you able to...?", "If you live in Paris, are you willing to...?"
LATER_YES_NO = re.compile(
    r"[.?!,:)]\s+(are|do|did|have|will|would|can|could) you\b"
    r"(?!.*\b(what|which|why|how|when|where)\b)",
    re.I | re.S,
)
# asks for more than yes or no
MORE = re.compile(
    r"\b(elaborate|explain|describe|details?|specify|example|provide|list|share|tell us)\b"
    r"|\bif (yes|so|you are|you have|you do)\b|\b(what|which|how|when|where)\b[^?]*\?\s*$",
    re.I,
)
ONLY_IF = re.compile(r"^\W*if\b|\b(previous|preceding|above) (question|answer)s?\b", re.I)
SEVERAL_BEFORE = re.compile(r"\b(previous|preceding|above) (questions|answers)\b", re.I)


def _control(label: str, kind: str, options: Sequence[str]) -> str:
    """Which control asks it: yesno, choice, number, country, long or text."""
    if kind == "declaration":
        return "yesno"
    if options:
        return "yesno" if {_norm(o) for o in options} == YES_NO else "choice"
    if STARTS_YES_NO.search(label) or LATER_YES_NO.search(label):
        return "yesno"
    if NUMBER.search(label):
        return "number"
    if COUNTRY.search(label):
        return "country"
    words = {"why", "describe", "list", "explain", "tell"} & set(_norm(label).split())
    return "long" if len(label) > 120 or words else "text"


def control(gap: Gap) -> str:
    return _control(gap.label, gap.kind, gap.choices)


def _details(label: str, kind: str, options: Sequence[str]) -> bool:
    """A box to write in that starts with yes or no, and wants to know more: "Do you write SQL
    yourself? Please elaborate"."""
    if options or kind == "declaration" or _control(label, kind, options) != "yesno":
        return False
    return bool(MORE.search(label)) or not understand(Question(label)).topic


ASKS_DATE = re.compile(
    r"\b(start|end|from|completion|graduation|expiry|joining|available|availability|birth"
    r"|earliest|issue|notice)\b[^?.]{0,25}\bdates?\b|\b(what|which|on what|the) date\b"
    r"|\bdate (of|from|available|you)\b|^date\b"
    r"|\bwhen (can|could|would|will|are|do) you (\w+ )?(start|join|begin|graduate|available)\b"
    r"|\bhow soon can you (start|join|begin)\b",
    re.I,
)
ASKS_MONTH = re.compile(r"\bmonth (and|&|/) year\b|\bmm ?/ ?yy(yy)?\b|graduat", re.I)


def _date(n: Mapping[str, Any], label: str, options: Sequence[str]) -> str | None:
    """ "day" or "month" when the answer is a date: the form's box takes nothing else, or the
    question asks for one."""
    if options or n.get("kind") == "declaration":
        return None
    if (forced := str(n.get("date") or "")) in ("day", "month"):
        return forced
    if str(n.get("itype") or "") in ("date", "datetext", "month", "dateparts"):
        return "month" if n.get("itype") == "month" else "day"
    if len(label) > 160 or _control(label, "answer", options) in ("yesno", "country", "number"):
        return None
    if not ASKS_DATE.search(label):
        return None
    return "month" if ASKS_MONTH.search(label) else "day"


def view(n: Mapping[str, Any], label: str = "") -> dict[str, Any]:
    """How to put a question to the person: the control, all its choices, how many may be picked,
    and what the employer says beside it."""
    label = label or _plain(n)
    options = [str(o) for o in n.get("options") or []]
    kind = str(n.get("kind") or "answer")
    # yes and no drawn as tick boxes are still one answer
    several = bool(n.get("many")) and len(options) > 1 and {_norm(o) for o in options} != YES_NO
    most = n.get("pick_max") if several else None
    least = n.get("pick_min") if several else None
    limit = n.get("maxlength")
    date = _date(n, label, options)
    return {
        "control": "choice" if several else _control(label, kind, options),
        "options": options,
        "note": str(n.get("help") or "")[:400],
        "multi": several,
        "pick_min": min(least, len(options)) if isinstance(least, int) else None,
        "pick_max": min(most, len(options)) if isinstance(most, int) else None,
        "details": _details(label, kind, options),
        "typed": bool(n.get("typed")) and not options,
        "may_not_apply": not options and kind != "declaration" and bool(ONLY_IF.search(label)),
        "date": date,
        # when they can start is also "in two weeks", which stays true
        "soon": date == "day" and understand(Question(label)).topic == "notice_period",
        "limit": limit if isinstance(limit, int) and limit > 0 and not options else None,
    }


def _plain(n: Mapping[str, Any]) -> str:
    """The question in the employer's words, without what we added after it."""
    label = str(n.get("question") or n.get("label") or n.get("field") or "")
    return label.removesuffix(f" ({n.get('reason')})")


def as_on_form(n: dict[str, Any], questions: Sequence[Any] | None) -> dict[str, Any]:
    """A question a job waits for, with what its form says of it now: a job may have started to
    wait before the form's notes were kept."""
    f = next(
        (
            q
            for q in questions or []
            if isinstance(q, dict) and q.get("field") == n.get("field") and q.get("field")
        ),
        None,
    )
    if f is None:
        return n
    more = {k: f[k] for k in (*EXTRAS, "options", "maxlength") if f.get(k) and not n.get(k)}
    if f.get("kind") == "choice" and not (n.get("options") or more.get("options")):
        more["typed"] = True
    return {**n, **more}


def shown(needs: Sequence[Any] | None, questions: Sequence[Any] | None) -> list[dict[str, Any]]:
    """What one application waits for, ready to be put to the person."""
    out = []
    for n in needs or []:
        if isinstance(n, dict) and n.get("kind") in KINDS:
            n = as_on_form(n, questions)
            n = {**n, "question": _plain(n), **view(n)}
        out.append(n)
    return out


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
                JobPosting.questions,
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
    for app_id, needs, given, region, company, form in rows:
        asked = [as_on_form(n, form) for n in needs or [] if isinstance(n, dict)]
        if not answerable(asked):
            continue  # it waits for something else too
        for n in asked:
            label = _plain(n)
            options = tuple(str(o) for o in n.get("options") or [])
            kind = "declaration" if n["kind"] == "declaration" else "answer"
            mine = str(n.get("field")) in (given or {})
            mark = (n.get("field"), label, options, kind, region, n.get("section"), n.get("help"))
            if mark not in settled:
                _, missing = on_file([n], facts=facts, known=known, region=region)
                settled[mark] = not any(m["kind"] != "declined" for m in missing)
            if mine or settled[mark]:
                continue
            q = answers_mod.ask_of({**n, "label": label})
            key, place = _same(q, region or "")
            gap = gaps.setdefault(key, Gap(key, kind, place))
            if key == fact_key(understand(q)):
                gap.fact = key
            gap.labels[label] += 1
            gap.options[options] += 1
            gap.asked.setdefault(options, (n, app_id))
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
        if freed:
            best = max(left.values(), key=lambda g: (freed[g.key], len(g.jobs), g.key))
        else:  # nothing frees a job by itself: finish the one that needs the fewest answers
            near = min(
                (rest for open_ in waits.values() if (rest := open_ - done)),
                key=lambda rest: (len(rest), sorted(rest)),
                default=set(left),
            )
            best = max((left[k] for k in near), key=lambda g: (len(g.jobs), g.key))
        best.unlocks = freed[best.key]
        chosen.append(best)
        done.add(best.key)
        del left[best.key]
    return chosen


def ident(gap: Gap) -> str:
    """The name a question goes by in the API."""
    return hashlib.sha256(gap.key.encode()).hexdigest()[:20]


async def _before(
    db: AsyncSession, user_id: uuid.UUID, now: datetime, gap: Gap, posting: JobPosting
) -> list[dict[str, str]]:
    """The questions a question leans on ("If yes to the previous question..."), with what the
    person answers to them."""
    if not ONLY_IF.search(gap.label):
        return []
    form = [q for q in posting.questions or [] if isinstance(q, dict)]
    at = next((i for i, q in enumerate(form) if q.get("field") == gap.page.get("field")), 0)
    earlier = [q for q in form[:at] if q.get("options")]
    if re.search(r"\byes\b", gap.label, re.I):  # that is an answer to a yes-or-no question
        earlier = [q for q in earlier if "yes" in {_norm(str(o)) for o in q["options"]}]
    if not SEVERAL_BEFORE.search(gap.label) and not (at and form[at - 1].get("options")):
        return []  # it stands alone: "If you are serving your notice, when is your last day?"
    earlier = earlier[-2:] if SEVERAL_BEFORE.search(gap.label) else earlier[-1:]
    known, facts = await _known(db, user_id, now)
    got, _ = on_file(earlier, facts=facts, known=known, region=posting.region)
    return [
        {
            "question": str(q.get("label") or "")[:400],
            "answer": str(got.get(str(q.get("field")), {}).get("value") or ""),
        }
        for q in earlier
    ]


async def listing(
    db: AsyncSession, user_id: uuid.UUID, now: datetime, most: int = ALL
) -> dict[str, Any]:
    """Every open question, in the order that frees jobs soonest, with all it takes to answer it:
    the choices, the employer's note, and the job it is asked for."""
    gaps, waits = await find(db, user_id, now)
    chosen = handful(gaps, waits, most)
    ids = {i for g in chosen for i in sorted(g.jobs, key=str)[:3]} | {
        i for g in chosen for _, i in g.asked.values()
    }
    rows = await db.execute(
        select(Application.id, JobPosting)
        .join(JobPosting, JobPosting.id == Application.posting_id)
        .where(Application.user_id == user_id, Application.id.in_(ids))
    )
    jobs = {i: p for i, p in rows.all()}
    questions = []
    for g in chosen:
        first = g.asked[tuple(g.choices)][1]
        others = [i for i in sorted(g.jobs, key=str) if i != first and i in jobs]
        posting = jobs[first]
        questions.append(
            {
                "key": ident(g),
                "question": g.label[:1000],
                "help": help_for(g),
                "jobs": len(g.jobs),
                "unlocks": g.unlocks,
                "companies": g.companies,
                **view({**g.page, "kind": g.kind}, g.label),
                "after": await _before(db, user_id, now, g, posting),
                "asked_by": [(i, jobs[i]) for i in (first, *others[:2])],
                "about": (posting.description or "")[:ABOUT],
            }
        )
    return {
        "questions": questions,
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
    how, asked = control(gap), view({**gap.page, "kind": gap.kind}, gap.label)
    if gap.choices:
        return _picked(gap.choices, text, asked)
    if asked["may_not_apply"] and _norm(text) in ("n a", "na"):
        return "N/A"
    if how == "yesno":
        plain = re.match(r"(yes|no)\b[.,:]?\s*", text, re.I)
        if plain is None or (plain.end() < len(text) and not asked["details"]):
            raise BadAnswerError("Choose yes or no.")
        said, more = plain[1].capitalize(), text[plain.end() :].strip()
        return f"{said}. {more}"[:1500] if more else said
    if how == "number" and not re.fullmatch(r"\d{1,9}([.,]\d{1,2})?\+?", text):
        raise BadAnswerError("Write a number.")
    return text[:1500]


def _picked(choices: list[str], text: str, asked: Mapping[str, Any]) -> str:
    """The choice, or the choices with ";" between them, in the form's own words."""
    by = {_norm(o): o for o in choices}
    if _norm(text) in by:
        said = [by[_norm(text)]]
    elif asked["multi"]:
        said = [by[_norm(t)] for t in text.split(";") if _norm(t) in by]
        if len(said) != len([t for t in text.split(";") if t.strip()]):
            said = []
    else:
        said = []
    if not said:
        raise BadAnswerError("Choose one of the answers.")
    said = list(dict.fromkeys(said))
    least, most = asked["pick_min"] or 1, asked["pick_max"] or len(choices)
    if asked["multi"] and not least <= len(said) <= most:
        n = str(least) if least == most else f"at least {least}" if len(said) < least else ""
        raise BadAnswerError(f"Choose {n or f'up to {most}'}.")
    return ";".join(said)


def _says(gap: Gap, value: str) -> bool:
    """Does this answer, kept as a fact, answer the question by itself?"""
    q = Question(gap.label)
    me = planner.Person(known={gap.fact: {"value": value, "source": "your answer"}})
    return planner.answer(q, understand(q), me, {}).ok


async def save(
    db: AsyncSession, user_id: uuid.UUID, answers: list[tuple[str, str]], now: datetime
) -> int:
    """Keep the person's answers for every form. Returns how many were kept: a question that is no
    longer open is passed over, and one whose answer does not fit is asked again, without losing the
    others. Raises BadAnswerError when none of them fits. Caller commits."""
    gaps, _ = await find(db, user_id, now)
    by = {ident(g): g for g in gaps}
    ready, bad = [], None
    for k, v in answers:
        if k not in by:
            continue
        try:
            ready.append((by[k], checked(by[k], v)))
        except BadAnswerError as exc:
            bad = exc
    if bad is not None and not ready:
        raise bad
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
        if gap.fact and not gap.choices and gap.kind == "answer" and _says(gap, value):
            # a plain fact is kept once, as such: among their quick answers, where they can change
            # it, and good for every question that comes down to it
            names = {*gap.names, gap.fact}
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
