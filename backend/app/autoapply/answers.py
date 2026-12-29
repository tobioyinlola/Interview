"""Answers to the questions application forms ask, so that an application goes through on its own.

Layers, in order (the first with a real answer wins):

1. what the candidate answered for this application;
2. the candidate's saved answers (Auto-Apply setup, "your quick answers"), under every name forms
   use for the same question (a saved "sponsorship" answers "requires_sponsorship" too);
3. what the candidate's search preferences already say (visa sponsorship needed or not, salary
   floor) and what the verified CV facts hold (contact details, years of experience);
4. consent boxes ("I agree to the privacy policy", "the information is accurate"): ticked, since
   the candidate authorised Auto-Apply to apply for them;
5. anything else the form requires is written by a model from the CV facts and the job, and checked:
   a choice must be one of the form's own options, free text may not bring in a number the CV does
   not have.

Legal statements (right to work, sponsorship, citizenship, clearance, criminal record) are only ever
the candidate's own saved answers: they are never written by a model. Without one, the application
asks the candidate once, and the answer is saved for every later form."""

import json
import re
import uuid
from collections.abc import Awaitable, Callable
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app import metrics
from app.adapters.interfaces import LlmProvider, ProviderError
from app.autoapply.tailor import fact_text, invented_numbers
from app.config import Settings
from app.models import Campaign, CandidateAnswer
from app.repositories import UsageRepo
from app.services import plans
from app.services.untrusted import UNTRUSTED_NOTE, safe_to_send

# names a saved answer is kept under -> the name forms use for it
ALIASES = {
    "sponsorship": "requires_sponsorship",
    "visa_sponsorship": "requires_sponsorship",
    "needs_sponsorship": "requires_sponsorship",
    "relocation": "relocate",
    "willing_to_relocate": "relocate",
    "salary": "salary_expectation",
    "expected_salary": "salary_expectation",
    "years_of_experience": "years_experience",
    "experience_years": "years_experience",
    "start_date": "notice_period",
    "availability": "notice_period",
    "work_authorisation": "work_authorization",
    "right_to_work": "work_authorization",
    "citizen": "citizenship",
    "nationality": "citizenship",
    "clearance": "security_clearance",
    "criminal": "criminal_record",
    "convictions": "criminal_record",
}

LEGAL = re.compile(
    r"sponsor|visa|legally|authori[sz]|eligib|right to work|citizen|permanent resident|green card"
    r"|clearance|criminal|convict|felony|background check|non-?compete|work permit",
    re.I,
)
LEGAL_FIELDS = {"requires_sponsorship", "work_authorization"}
CONSENT = re.compile(
    r"\b(i )?(agree|consent|acknowledge|accept|certify|confirm|attest|understand|have read)\b"
    r"|privacy|terms|data (processing|protection)|accurate|true and (complete|correct)",
    re.I,
)
YEAR = re.compile(r"(19|20)\d{2}")
# The countries the candidate may work in with no visa, as they said it. Never typed into a form: it
# decides the answer to "may you work in X?" and "do you need sponsorship for X?".
WORK_COUNTRIES = "work_countries"
LINKS = ("linkedin", "github", "website")


# The wording forms use for the same few questions, mapped to the name the profile keeps the answer
# under. This is the shared "question -> field" knowledge: it is the same for everyone, holds no
# answers, and saves a model call for the questions employers ask most.
WORDING: list[tuple[re.Pattern[str], str]] = [
    (re.compile(p, re.I), f)
    for p, f in (
        (
            r"notice period|how soon (can|could) you start|when can you start|available to start|"
            r"start date|earliest start",
            "notice_period",
        ),
        (
            r"salary|compensation|pay expectation|expected (pay|ctc)|desired (pay|rate)",
            "salary_expectation",
        ),
        (r"relocat", "relocate"),
        (
            r"years of (relevant |professional |total |work )?experience|how many years",
            "years_experience",
        ),
        (r"sponsor", "requires_sponsorship"),
        (r"linkedin", "linkedin"),
        (r"github", "github"),
        (r"portfolio|personal (web)?site|website", "website"),
    )
]
# voluntary diversity questions: the standing answer is to decline, never to guess
EEO = re.compile(
    r"gender|sex\b|pronoun|race|ethnic|hispanic|latino|veteran|disabilit|sexual orientation|"
    r"transgender|date of birth|age range|religio",
    re.I,
)
DECLINE = re.compile(
    r"prefer not|decline|do not wish|don't wish|choose not|not to (say|answer|disclose)|rather not",
    re.I,
)


def field_for_label(label: str) -> str:
    """The profile name a question's wording stands for, or ''."""
    for pattern, field in WORDING:
        if pattern.search(label or ""):
            return field
    return ""


def is_eeo(label: str) -> bool:
    return bool(EEO.search(label or ""))


def decline_option(options: list[str]) -> str:
    """The form's own 'prefer not to say' choice, or ''."""
    for o in options:
        if DECLINE.search(str(o)):
            return str(o)
    return ""


def bank_key(label: str) -> str:
    """The name under which an answer to this exact question is remembered for the person."""
    import hashlib

    return "qa_" + hashlib.sha1(_norm(label).encode()).hexdigest()[:16]  # noqa: S324 - a name


def bankable(label: str, value: str, options: list[str]) -> bool:
    """Only an answer that stays true from job to job is remembered: a choice or a short fact, never
    a legal statement and never free text written for one employer."""
    if not label or not value or is_legal(bank_key(label), label) or is_eeo(label):
        return False
    return bool(options) or len(value) <= 60


async def remember(
    db: Any,
    user_id: Any,
    saved: dict[str, CandidateAnswer],
    items: list[tuple[str, str, list[str]]],
) -> int:
    """Keep model-written answers so the same question on the next form needs no model call.
    Returns how many were new. The person sees and can change them under their quick answers."""
    n = 0
    for label, value, options in items:
        key = bank_key(label)
        if key in saved or not bankable(label, value, options):
            continue
        row = CandidateAnswer(
            user_id=user_id,
            field=key,
            question=label[:300],
            value=value,
            normalized=_norm(value)[:200],
            provenance="model",
            reusable=True,
        )
        db.add(row)
        saved[key] = row
        n += 1
    return n


def canonical(field: str) -> str:
    return ALIASES.get(field, field)


def is_legal(field: str, question: str) -> bool:
    return field in LEGAL_FIELDS or bool(LEGAL.search(question or ""))


def years_of_experience(facts: dict[str, Any], now: datetime) -> str:
    """Whole years since the earliest start date in the verified work history, or ""."""
    years = []
    for job in facts.get("history") or []:
        if isinstance(job, dict):
            m = YEAR.search(str(job.get("start") or ""))
            if m:
                years.append(int(m.group(0)))
    if not years:
        return ""
    n = now.year - min(years)
    return str(n) if 0 < n < 60 else ""


def work_right(label: str, region: str | None, countries: str) -> str | None:
    """ "Yes" or "No" to a question about the right to work or sponsorship, from the countries the
    candidate said they can work in and the country the question (or else the job) names. None when
    the question is not one of the two, or no country is named: then nothing is assumed."""
    from app.autoapply import matching
    from app.autoapply.browserform import semantic

    kind = semantic(label)
    if kind not in LEGAL_FIELDS or not countries.strip():
        return None

    def named(text: str) -> set[str]:
        text = re.sub(r"\bU\.?\s?S\.?(A\.?)?(?=\W|$)", "US ", text)
        text = re.sub(r"\bU\.K\.?", "UK", text)
        return matching._named(re.sub(r"\b(EU|European Union)\b", "Europe", text))

    mine = named(countries)
    asked = named(label) or named(region or "")
    if not mine or not asked or asked == {"africa"} or asked == {"asia"}:
        return None
    ok = any(
        matching._covers(mine, t) and not (t == "united kingdom" and t not in mine) for t in asked
    )
    return "Yes" if ok == (kind == "work_authorization") else "No"


def apply_work_right(
    asked: list[tuple[str, str]], region: str | None, known: dict[str, dict[str, str]]
) -> dict[str, dict[str, str]]:
    """The same for a form's questions [(name, label)]: {name: answer} for those it settles."""
    countries = (known.get(WORK_COUNTRIES) or {}).get("value", "")
    out = {}
    for name, label in asked:
        if said := work_right(label, region, countries):
            out[name] = {"value": said, "source": "the countries you can work in"}
    return out


# What nearly every form asks and only the candidate can say: asked once, before Auto-Apply starts.
BASICS = (
    ("phone", "your phone number"),
    ("location", "the city and country you live in"),
    ("linkedin", "your LinkedIn link"),
    (WORK_COUNTRIES, "the countries you can work in"),
    ("notice_period", "how soon you can start"),
    ("salary_expectation", "the salary you want"),
)


async def missing_basics(db: Any, user_id: Any, now: datetime) -> list[str]:
    """The names of the basics not answered yet. "None" is an answer (no LinkedIn page)."""
    from app.autoapply.package import contact_values

    known_now, facts = await on_file(db, user_id, now)
    typed = {
        f
        for (f,) in (
            await db.execute(
                select(CandidateAnswer.field).where(
                    CandidateAnswer.user_id == user_id, CandidateAnswer.value != ""
                )
            )
        ).all()
    }
    have = set(known_now) | {canonical(f) for f in typed} | set(contact_values(facts))
    return [f for f, _ in BASICS if f not in have]


def basics_problem(missing: list[str]) -> str:
    said = [label for f, label in BASICS if f in missing]
    listed = f"{', '.join(said[:-1])} and {said[-1]}" if len(said) > 1 else "".join(said)
    return f"Tell us {listed}: most forms ask."


def known(
    saved: dict[str, CandidateAnswer],
    criteria: dict[str, Any] | None,
    facts: dict[str, Any],
    now: datetime,
) -> dict[str, dict[str, str]]:
    """Everything already known about the candidate, under the names forms use: {field: {value,
    source}}. Saved answers come first, then search preferences, then the CV facts."""
    out: dict[str, dict[str, str]] = {}
    for a in saved.values():
        value = (a.value or "").strip()
        if not value or not a.reusable:
            continue
        if a.field in LINKS and "." not in value:
            continue  # "none": they have no such page, and a form is never given the word
        for name in {a.field, canonical(a.field)}:
            out.setdefault(name, {"value": value, "source": "saved answer"})
    c = criteria or {}
    spon = c.get("sponsorship") if isinstance(c.get("sponsorship"), dict) else None
    if spon and spon.get("need") in ("needed", "not_needed"):
        out.setdefault(
            "requires_sponsorship",
            {
                "value": "Yes" if spon["need"] == "needed" else "No",
                "source": "your search preferences",
            },
        )
    sal = c.get("salary") if isinstance(c.get("salary"), dict) else None
    if sal and sal.get("floor"):
        try:
            floor = f"{int(float(sal['floor'])):,}"
        except (TypeError, ValueError):
            floor = ""
        if floor:
            cur = str(sal.get("currency") or "").upper()
            per = {"year": "a year", "month": "a month", "hour": "an hour"}.get(
                str(sal.get("period") or ""), ""
            )
            text = " ".join(x for x in (floor, cur, per) if x)
            out.setdefault(
                "salary_expectation", {"value": text, "source": "your search preferences"}
            )
    yrs = years_of_experience(facts, now)
    if yrs:
        out.setdefault("years_experience", {"value": yrs, "source": "your verified CV"})
    return out


def consent(question: str) -> bool:
    """An agreement box the candidate already gave by turning Auto-Apply on."""
    return bool(CONSENT.search(question or "")) and not LEGAL.search(question or "")


DRAFT_SCHEMA: dict[str, object] = {
    "type": "object",
    "additionalProperties": False,
    "required": ["answers"],
    "properties": {
        "answers": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["field", "value", "confident"],
                "properties": {
                    "field": {"type": "string"},
                    "value": {"type": "string"},
                    "confident": {"type": "boolean"},
                },
            },
        }
    },
}

DRAFT_PROMPT = (
    "You fill in the questions of a job application form on behalf of the candidate, who asked "
    "for it to be done for them. Use only the candidate's verified CV facts and saved answers. "
    "Rules: for a question with options, the value must be exactly one of the options, copied "
    "letter for letter (for several choices, separate them with ';'). For a yes/no question about "
    "skills or experience, answer from the CV: Yes only if the CV shows it, otherwise No. For a "
    "free-text question (why this company, about yourself, a project), write 2 to 4 plain "
    "first-person sentences grounded in the CV and the job, no greetings, no invented numbers, "
    "names or employers. For a short-answer field (a city, a URL, a number of years) give just "
    "that. A question that comes with 'your_saved_answer' (right to work, sponsorship, "
    "citizenship, clearance, criminal record) is answered only by choosing the option that says "
    "the same as that saved answer; if none clearly does, return an empty value. "
    "If the CV and saved answers do not let you answer honestly, return an empty value. "
    "Set confident to true only when the CV facts, the saved answers or the job itself clearly "
    "support the value; when you are guessing, set it false. " + UNTRUSTED_NOTE
)

# Autonomous mode (the candidate switched Auto-Apply on, with no per-job approval): a legal or
# eligibility question nothing on file answers is still put to the model, but only with these
# extra rules, and only a confident answer is used (anything else skips the role).
AUTONOMOUS_LEGAL_RULE = (
    " A question marked 'legal' has no saved answer. Answer it only when the verified facts "
    "clearly decide it (for example the candidate lives and works in the same country as the "
    "job, so they have the right to work there; or their search preferences say whether they "
    "need sponsorship). "
    "Never assert citizenship, clearance, convictions or a disability. If the facts do not decide "
    "it, return an empty value and set confident to false."
)


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def _option(options: list[str], value: str) -> str:
    want = _norm(value)
    for o in options:
        if _norm(o) == want:
            return o
    for o in options:
        n = _norm(o)
        if n and want and (n in want or want in n) and min(len(n), len(want)) >= 2:
            return o
    return ""


class AnswersPausedError(Exception):
    """Today's limit on asking the model is reached: the application waits, it is not given up."""


Allow = Callable[[], Awaitable[bool]]


def allowance(
    maker: async_sessionmaker[AsyncSession], user_id: uuid.UUID, now: datetime, s: Settings
) -> Allow:
    """Counts one request to the model for this person, in a transaction of its own (a model call is
    slow, and the count must not hold anything up). False when today's limit is reached."""

    async def allow() -> bool:
        async with maker() as db:
            cap = 0
            if s.autoapply_ai_answers_per_application > 0:
                chosen = (
                    await db.execute(
                        select(Campaign.daily_application_cap).where(
                            Campaign.user_id == user_id, Campaign.status == "active"
                        )
                    )
                ).scalar()
                today = await plans.today_for(db, user_id, now)
                most = chosen or s.free_daily_applications
                sends = await plans.daily_limit(db, user_id, most, today, s)
                cap = max(1, sends) * s.autoapply_ai_answers_per_application
            ok = await UsageRepo(db, user_id).consume_answer_call(
                cap, s.autoapply_ai_answers_daily_total
            )
            await db.commit()
        return ok

    return allow


HASHED = ("qa_", "qk_")  # answers kept under a question's hash: the name says nothing to a model


def _on_file_for_prompt(saved: dict[str, dict[str, str]]) -> dict[str, str]:
    """The saved answers a model is shown: their own profile first, then what earlier forms asked,
    cut to a size that stays cheap however many forms someone has been through."""
    names = sorted(saved, key=lambda k: k.startswith(HASHED))  # keeps their order otherwise
    return {k: saved[k]["value"][:300] for k in names if not k.startswith(HASHED)}


async def draft(
    llm: LlmProvider,
    questions: list[dict[str, Any]],
    *,
    facts: dict[str, Any],
    cv_text: str,
    saved: dict[str, dict[str, str]],
    job: dict[str, str],
    autonomous: bool = False,
    allow: Allow | None = None,
) -> dict[str, str]:
    """Answers for required questions nothing else could answer: {field: value}. Legal statements
    are never drafted; a choice is always one of the form's options; anything that fails the
    checks is left out (the question is then asked of the candidate)."""

    def own(q: dict[str, Any]) -> str:
        # the candidate's own saved answer for a legal question, under any of its names
        f = str(q.get("field") or "")
        hit = saved.get(f) or saved.get(canonical(f)) or {}
        return str(hit.get("value") or "")

    # a legal question goes on only to put the candidate's own saved answer into the form's words
    wanted = [
        q
        for q in questions
        if q.get("field")
        and (
            not is_legal(str(q["field"]), str(q.get("question") or ""))
            or (own(q) and q.get("options"))
            or (autonomous and not own(q))
        )
    ][:20]
    out: dict[str, str] = {}
    rest = []
    for q in wanted:
        if consent(str(q.get("question") or "")) and not own(q):
            opts = [str(o) for o in q.get("options") or []]
            out[str(q["field"])] = (
                (_option(opts, "Yes") or _option(opts, "I agree")) if opts else "Yes"
            )
            if not out[str(q["field"])]:
                del out[str(q["field"])]
                rest.append(q)
        else:
            rest.append(q)
    if not rest:
        return out
    if allow is not None and not await allow():
        raise AnswersPausedError
    metrics.autoapply_model_calls.labels("answers").inc()
    try:
        reply = await llm.generate_json(
            system=DRAFT_PROMPT + (AUTONOMOUS_LEGAL_RULE if autonomous else ""),
            user=json.dumps(
                {
                    "facts": facts,
                    "saved_answers": _on_file_for_prompt(saved),
                    "job": {k: str(v)[:1800] for k, v in job.items()},
                    "questions": [
                        {
                            "field": str(q["field"]),
                            "question": str(q.get("question") or "")[:300],
                            "options": [str(o)[:120] for o in (q.get("options") or [])][:60],
                            **(
                                ({"your_saved_answer": own(q)[:300]} if own(q) else {"legal": True})
                                if is_legal(str(q["field"]), str(q.get("question") or ""))
                                else {}
                            ),
                        }
                        for q in rest
                    ],
                }
            ),
            schema=DRAFT_SCHEMA,
        )
        items = json.loads(reply).get("answers", [])
    except (ProviderError, ValueError, TypeError, AttributeError):
        return out
    by = {str(q["field"]): q for q in rest}
    grounding = fact_text(facts, cv_text)
    for item in items if isinstance(items, list) else []:
        if not isinstance(item, dict):
            continue
        field, value = str(item.get("field") or ""), str(item.get("value") or "").strip()
        asked = by.get(field)
        if asked is None or not value:
            continue
        if autonomous and item.get("confident") is not True:
            continue
        options = [str(o) for o in asked.get("options") or []]
        if options:
            parts = (
                [_option(options, v) for v in value.split(";")]
                if ";" in value
                else [_option(options, value)]
            )
            if not all(parts):
                continue
            out[field] = ";".join(parts)
        else:
            text = value[:1500]
            if invented_numbers(text, facts, cv_text) or not safe_to_send(text, grounding):
                continue
            out[field] = text
    return out


async def on_file(
    db: Any, user_id: Any, now: datetime
) -> tuple[dict[str, dict[str, str]], dict[str, Any]]:
    """(everything known for this person, their verified CV facts), read fresh at the time a form
    is filled, so answers saved after an application was prepared are used too."""
    from app.models import CandidateFacts, SearchProfile

    saved = {
        a.field: a
        for a in (
            await db.execute(select(CandidateAnswer).where(CandidateAnswer.user_id == user_id))
        ).scalars()
    }
    prof = (
        await db.execute(select(SearchProfile).where(SearchProfile.user_id == user_id))
    ).scalar_one_or_none()
    facts_row = (
        await db.execute(select(CandidateFacts).where(CandidateFacts.user_id == user_id))
    ).scalar_one_or_none()
    facts = dict(facts_row.data or {}) if facts_row is not None else {}
    return known(saved, prof.criteria if prof else None, facts, now), facts
