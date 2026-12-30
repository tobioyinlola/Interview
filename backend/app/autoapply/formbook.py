"""Form memory: the structure of employers' forms, shared by everyone, with how often each worked.

Two things are kept:

* a **template**: the lasting part of a form (the contact boxes, the files, the voluntary questions)
  on one hiring system and site. A form that changes gets a new version beside the old one. Each
  version counts what became of the applications sent through it: enough confirmed ones make it
  "trusted", and refusal after refusal makes it "suspended", which stops sending to it until staff
  look. Staff can also switch one version off.
* the **form of one job**: its template, the questions only this job asks, and what stands in the
  way (a login, a human check, no form, a closed job).

Only structure and the wording of questions are stored. There is no place for an answer, a name or
a file: `field_of` copies a short list of properties and nothing else, and the database refuses any
other. What a page holds is data: it is stored as text and never followed as an instruction."""

import hashlib
import json
import re
import statistics
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any
from urllib.parse import urlsplit

from sqlalchemy import func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.autoapply import ats
from app.autoapply.adapters import FormField, FormSchema
from app.autoapply.meaning import Question, is_consent, question_key
from app.models import Application, FormTemplate, JobPosting, PostingForm
from app.services.events import record_from

TRUSTED_AFTER = 5  # confirmed applications, none refused since
SUSPENDED_AFTER = 5  # refusals in a row, by this server's own browser
KEPT_TIMES = 21  # how many durations the median is taken from
READER = 2  # raise it when more is read from a form: forms people wait for are read again
FRESH = timedelta(days=5)  # how long a stored form may be planned from
FRESH_TRUSTED = timedelta(days=14)
LOOK_AGAIN = {  # what stood in the way may be gone later
    "login": timedelta(days=14),
    "human_check": timedelta(days=7),
    "none": timedelta(days=3),
    "closed": timedelta(days=60),
}
MAX_FIELDS = 80
MAX_OPTIONS = 80
MAX_SHAPE_OPTIONS = 30  # a longer list (countries) is not part of a form's shape

# The boxes nearly every form has, by the names browserform gives them. They make up the template;
# every other question belongs to the one job.
STANDARD = {
    "name", "full_name", "first_name", "last_name", "email", "phone", "location", "country",
    "linkedin", "github", "website", "current_company", "resume", "cv", "cover_letter",
}  # fmt: skip
# what the employer says beside a question, needed to answer it
EXTRAS = ("help", "many", "pick_min", "pick_max", "date")
KINDS = ("text", "choice", "file", "declaration", "captcha")
# page plumbing that is never a question
PLUMBING = re.compile(r"csrf|authenticity|utm_|gclid|fbclid|honey_?pot|recaptcha|^_token$", re.I)


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def field_of(f: FormField, step: int = 1, *, conditional: bool = False) -> dict[str, Any]:
    """The stored form of a field: these properties, and nothing else the reader may have seen."""
    label = " ".join(str(f.label or f.name).split())[:1000]
    options = [" ".join(str(o).split())[:160] for o in f.options[:MAX_OPTIONS]]
    kind = f.kind if f.kind in KINDS else "text"
    out: dict[str, Any] = {
        "key": question_key(
            Question(
                label,
                kind,
                tuple(options),
                bool(f.required),
                f.name,
                section=str(getattr(f, "section", "") or ""),
            )
        )[:200],
        "name": str(f.name)[:200],
        "label": label,
        "kind": kind,
        "required": bool(f.required) and not conditional,
        "step": int(getattr(f, "step", 0) or step),
    }
    if options:
        out["options"] = options
    if section := str(getattr(f, "section", "") or "")[:80]:
        out["section"] = section
    if isinstance(most := getattr(f, "maxlength", None), int) and most > 0:
        out["limits"] = {"max": most}
    if note := " ".join(str(getattr(f, "help", "") or "").split())[:400]:
        out["help"] = note  # the employer's own words beside the question
    if getattr(f, "many", False):
        out["many"] = True
        for side in ("pick_min", "pick_max"):
            if isinstance(n := getattr(f, side, None), int) and n > 0:
                out[side] = n
    if (day := str(getattr(f, "date", "") or "")) in ("day", "month"):
        out["date"] = day
    if conditional:
        out["conditional"] = True  # only asked after certain answers
    return out


def is_standard(f: dict[str, Any]) -> bool:
    name = str(f["name"])
    return (
        name in STANDARD
        or name.startswith("eeo_")
        or (f["kind"] == "declaration" and is_consent(str(f["label"])))
    )


def signature(fields: list[dict[str, Any]]) -> str:
    """One value for forms of the same shape. The page's own ids, the order of fields and choices,
    capital letters and a job's own questions do not change it; a box that appears, goes away,
    becomes required or changes its kind does."""
    shape = []
    for f in fields:
        if not is_standard(f):
            continue
        consent = f["kind"] == "declaration"
        options = sorted({_norm(o) for o in f.get("options") or []})
        shape.append(
            [
                int(f["step"]),
                "consent" if consent else str(f["name"]),
                f["kind"],
                bool(f["required"]),
                options if len(options) <= MAX_SHAPE_OPTIONS else ["*"],
            ]
        )
    unique = sorted({json.dumps(s) for s in shape})
    return hashlib.sha256("\n".join(unique).encode()).hexdigest()


def fields_from(schemas: Sequence[tuple[int, FormSchema]]) -> list[dict[str, Any]]:
    """The fields of a form's screens, in order, without page plumbing and human checks."""
    out: list[dict[str, Any]] = []
    met: set[tuple[str, str]] = set()
    for step, schema in schemas:
        for f in schema.fields:
            if f.kind == "captcha" or PLUMBING.search(f.name):
                continue
            stored = field_of(f, step)
            mark = (stored["name"], stored["label"])
            if mark not in met:
                met.add(mark)
                out.append(stored)
    return out[:MAX_FIELDS]


def host_of(url: str | None) -> str:
    return (urlsplit(url or "").hostname or "").lower()[:253]


def as_questions(fields: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The same fields the way a posting carries its questions (see package.resolve_answers): the
    files and the cover letter come from the package, so they are not asked."""
    return [
        {
            "field": f["name"],
            "label": f["label"],
            "kind": f["kind"],
            "required": bool(f["required"]),
            **({"options": f["options"]} if f.get("options") else {}),
            **({"section": f["section"]} if f.get("section") else {}),
            **({"maxlength": f["limits"]["max"]} if f.get("limits") else {}),
            **{k: f[k] for k in EXTRAS if f.get(k)},
        }
        for f in fields
        if f["kind"] in ("text", "choice", "declaration")
        and f["name"] not in ("cover_letter", "resume", "cv")
        and not f.get("conditional")
    ]


# ------------------------------------------------------------------------------------ store


async def _template(
    db: AsyncSession, system: str, host: str, fields: list[dict[str, Any]], source: str
) -> FormTemplate:
    """The template these fields belong to, made (as the next version) when the shape is new."""
    shape = signature(fields)
    find = select(FormTemplate).where(
        FormTemplate.system == system, FormTemplate.host == host, FormTemplate.signature == shape
    )
    row = (await db.execute(find)).scalar_one_or_none()
    if row is not None:
        return row
    last = (
        await db.execute(
            select(func.max(FormTemplate.version)).where(
                FormTemplate.system == system, FormTemplate.host == host
            )
        )
    ).scalar()
    await db.execute(
        pg_insert(FormTemplate)
        .values(
            id=uuid.uuid4(),
            system=system,
            host=host,
            signature=shape,
            version=(last or 0) + 1,
            fields=[f for f in fields if is_standard(f)],
            source=source,
        )
        .on_conflict_do_nothing(constraint="uq_aa_form_templates_shape")
    )
    return (await db.execute(find)).scalar_one()


async def remember(
    db: AsyncSession,
    posting: JobPosting,
    fields: list[dict[str, Any]],
    *,
    source: str,
    now: datetime,
    human_check: bool = False,
    host: str = "",
) -> PostingForm:
    """Store the form of one job, for everyone. The caller commits."""
    url = posting.application_url or ""
    system, site = ats.detect(url).key[:20], host_of(url)
    row = await db.get(PostingForm, posting.id, with_for_update=True)
    template = await _template(db, system, site, fields, source)
    if row is None:
        await db.execute(
            pg_insert(PostingForm)
            .values(posting_id=posting.id, next_read_at=now)
            .on_conflict_do_nothing()
        )
        row = await db.get(PostingForm, posting.id, with_for_update=True)
        assert row is not None
    if row.template_id != template.id:
        template.seen += 1
    row.template_id, row.source = template.id, source
    row.questions = [f for f in fields if not is_standard(f)]
    row.blocked = "human_check" if human_check else None
    row.host, row.tries, row.read_at, row.reader = host or site, 0, now, READER
    row.next_read_at = now + (FRESH_TRUSTED if template.status == "trusted" else FRESH)
    posting.questions = as_questions(fields)
    await db.flush()
    return row


async def cannot(
    db: AsyncSession, posting: JobPosting, why: str, now: datetime, host: str = ""
) -> None:
    """What stands in the way of this job's form. A closed job is closed for everyone: whoever is
    still waiting to apply to it stops waiting. The caller commits."""
    values: dict[str, Any] = {
        "blocked": why,
        "host": host or host_of(posting.application_url),
        "tries": 0,
        "read_at": now,
        "next_read_at": now + LOOK_AGAIN[why],
    }
    await db.execute(
        pg_insert(PostingForm)
        .values(posting_id=posting.id, **values)
        .on_conflict_do_update(index_elements=["posting_id"], set_=values)
    )
    if why == "closed":
        await close(db, posting, now)


CLOSED = "The job closed before this went out."


async def close(db: AsyncSession, posting: JobPosting, now: datetime) -> int:
    from app.autoapply import pipeline

    if posting.expires_at is None or posting.expires_at > now:
        posting.expires_at = now
    rows = (
        (
            await db.execute(
                select(Application)
                .where(
                    Application.posting_id == posting.id,
                    Application.status.in_(pipeline.OPEN_STATES),
                )
                .with_for_update(skip_locked=True)
            )
        )
        .scalars()
        .all()
    )
    for app in rows:
        app.status, app.skip_reason, app.needs_input = "expired", CLOSED, []
        await pipeline.log(db, app, "expired", reason="the job is closed")
    return len(rows)


def obstacle(message: str) -> str | None:
    """What a reader's refusal means for the job's form."""
    low = message.lower()
    if "no longer open" in low:
        return "closed"
    if "human check" in low:
        return "human_check"
    if "sign in" in low:
        return "login"
    if "no application form" in low:
        return "none"
    return None


# ---------------------------------------------------------------------------------- plan from


@dataclass
class Stored:
    schema: FormSchema  # what the form asks, as an adapter would report it
    blocked: str | None
    template_id: uuid.UUID | None


async def fresh(db: AsyncSession, posting_id: uuid.UUID, now: datetime) -> Stored | None:
    """The stored form of this job, when it was read recently enough to plan from. What the plan
    says is still checked against the real page before anything is sent."""
    row = await db.get(PostingForm, posting_id)
    if row is None or row.read_at is None:
        return None
    if row.blocked is not None and (row.blocked != "human_check" or row.template_id is None):
        if row.next_read_at <= now:
            return None
        return Stored(FormSchema([], "stored"), row.blocked, row.template_id)
    template = await db.get(FormTemplate, row.template_id) if row.template_id else None
    if template is None:
        return None
    if now - row.read_at > (FRESH_TRUSTED if template.status == "trusted" else FRESH):
        return None
    fields = [
        FormField(
            f["name"],
            f["label"],
            bool(f["required"]),
            f["kind"],
            list(f.get("options") or []),
            section=f.get("section") or "",
            maxlength=(f.get("limits") or {}).get("max"),
            **{k: f[k] for k in EXTRAS if f.get(k)},
        )
        for f in [*template.fields, *row.questions]
        if not f.get("conditional")
    ]
    if row.blocked:
        fields.append(FormField("captcha", "Prove you are human", True, "captcha"))
    return Stored(FormSchema(fields, template.signature[:16]), row.blocked, template.id)


HELD = "this employer's form is not working for us right now"


def held_clause() -> Any:
    """The postings whose form version is switched off or suspended, for a query that must pass over
    them (so that they never keep others waiting)."""
    return (
        select(PostingForm.posting_id)
        .join(FormTemplate, FormTemplate.id == PostingForm.template_id)
        .where(or_(FormTemplate.off.is_(True), FormTemplate.status == "suspended"))
    )


async def held(db: AsyncSession, posting_id: uuid.UUID) -> bool:
    found = await db.execute(held_clause().where(PostingForm.posting_id == posting_id))
    return found.first() is not None


# -------------------------------------------------------------------------------------- learn


def drifted(stored: list[dict[str, Any]], live: list[dict[str, Any]]) -> bool:
    """Does the page ask for something the stored form did not know it needs?"""
    known = {f["name"] for f in stored} | {_norm(f["label"]) for f in stored}
    return any(
        f["required"] and f["name"] not in known and _norm(f["label"]) not in known for f in live
    )


async def saw(
    db: AsyncSession,
    posting: JobPosting,
    screens: Sequence[tuple[int, FormSchema]],
    now: datetime,
) -> None:
    """What the page really asked while an application was filled in. A form that changed becomes a
    new version; choices a script only draws when opened are kept from the earlier reading."""
    live = fields_from(screens)
    if not live:
        return
    row = await db.get(PostingForm, posting.id)
    if row is not None and row.source == "public" and row.template_id is not None:
        return  # the employer's own list of questions is the truth: a page scan never replaces it
    template = await db.get(FormTemplate, row.template_id) if row and row.template_id else None
    stored = [*(template.fields if template else []), *(row.questions if row else [])]
    if template is not None and not drifted(stored, live):
        return
    reached = max(step for step, _ in screens)
    names = {f["name"] for f in live}
    live += [f for f in stored if f["step"] > reached and f["name"] not in names]  # not seen yet
    options = {f["name"]: f["options"] for f in stored if f.get("options")}
    for f in live:
        if f["kind"] == "choice" and not f.get("options") and f["name"] in options:
            f["options"] = options[f["name"]]
    await remember(db, posting, live, source="sent", now=now)


async def asked_later(
    db: AsyncSession, posting: JobPosting, need: list[dict[str, Any]], now: datetime
) -> None:
    """Questions that only came up while filling in ("If yes, which visa?"): kept with the job's
    form as conditional, so nobody is asked them unless the page does."""
    row = await db.get(PostingForm, posting.id, with_for_update=True)
    if row is None:
        return
    names = {f["name"] for f in row.questions}
    extra = [
        field_of(
            FormField(
                str(n.get("field") or ""),
                str(n.get("question") or ""),
                True,
                "declaration"
                if n.get("kind") == "declaration"
                else "choice"
                if n.get("options")
                else "text",
                [str(o) for o in n.get("options") or []],
                section=str(n.get("section") or ""),
                maxlength=n.get("maxlength"),
                **{k: n[k] for k in EXTRAS if n.get(k)},
            ),
            conditional=True,
        )
        for n in need
        if n.get("field") and n.get("field") not in names
    ]
    if extra:
        row.questions = [*row.questions, *extra][:MAX_FIELDS]


COUNTERS = {
    "confirmed": "confirmed",
    "refused": "refused",
    "unknown": "unknown",
    "handed_over": "handed_over",
    "human_check": "human_check",
}


async def learn(
    db: AsyncSession,
    posting_id: uuid.UUID,
    outcome: str,
    *,
    now: datetime,
    ours: bool = True,
    seconds: float | None = None,
    was_unknown: bool = False,
) -> None:
    """What became of one application, counted on its form's version. The caller commits.

    `ours`: this server's own browser saw it. What a person's computer reports is counted, but only
    our own refusals can suspend a form for everyone, and only our own successes make it trusted."""
    row = (
        await db.execute(
            select(FormTemplate)
            .join(PostingForm, PostingForm.template_id == FormTemplate.id)
            .where(PostingForm.posting_id == posting_id)
            .with_for_update(of=FormTemplate)
        )
    ).scalar_one_or_none()
    if row is None:
        return
    column = COUNTERS[outcome]
    setattr(row, column, getattr(row, column) + 1)
    if was_unknown:
        row.unknown = max(0, row.unknown - 1)
    if seconds and seconds > 0 and outcome == "confirmed":
        row.seconds = [*(row.seconds or []), round(seconds)][-KEPT_TIMES:]
    if not ours:
        return
    if outcome == "confirmed":
        row.refused_in_a_row = 0
        if row.status == "trial" and row.confirmed >= TRUSTED_AFTER:
            row.status = "trusted"
    elif outcome == "refused":
        row.refused_in_a_row += 1
        if row.status == "trusted" and row.refused_in_a_row >= 2:
            row.status = "trial"
        if row.status != "suspended" and row.refused_in_a_row >= SUSPENDED_AFTER:
            row.status, row.held_at = "suspended", now
            row.reason = f"{row.refused_in_a_row} refusals in a row"


def outcome_of(code: str, message: str, transient: bool) -> str | None:
    """How a failure counts for the form, or None when it says nothing about it (the person stopped
    it, the site was down, a question for the person)."""
    if code == "ambiguous":
        return "unknown"
    if code != "rejected" or transient:
        return None
    why = obstacle(message)
    if why == "human_check" or "captcha" in message.lower():
        return "human_check"
    if why == "closed":
        return None
    return "handed_over" if why else "refused"


# -------------------------------------------------------------------------------------- staff


def median_seconds(row: FormTemplate) -> int | None:
    return round(statistics.median(row.seconds)) if row.seconds else None


async def switch(
    db: AsyncSession, row: FormTemplate, *, off: bool, reason: str, by: uuid.UUID, now: datetime
) -> None:
    """Staff stop sending to one version of a form, or let it go again (which also ends a
    suspension: it starts over as a trial). Commits."""
    row.off, row.reason = off, reason.strip()[:300]
    if off:
        row.held_at = row.held_at or now
    else:
        row.held_at, row.refused_in_a_row = None, 0
        if row.status == "suspended":
            row.status = "trial"
    await db.commit()
    await record_from(
        db,
        "admin.form_switch",
        user_id=None,
        actor_id=by,
        host=row.host,
        version=row.version,
        off=off,
        reason=row.reason,
    )


HELD_FOR = timedelta(days=2)
GAVE_UP = "This employer's form is not working for us. Everything is ready: send it on their site."


async def hand_over_held(db: AsyncSession, now: datetime, limit: int = 500) -> int:
    """A form that has been stopped for two days is not waited for any longer: the prepared
    applications go to their people, with one step left. Commits."""
    from app.autoapply import pipeline

    old = held_clause().where(FormTemplate.held_at < now - HELD_FOR)
    rows = (
        (
            await db.execute(
                select(Application)
                .where(
                    Application.status == "queued",
                    Application.channel == "form",
                    Application.posting_id.in_(old),
                )
                .with_for_update(skip_locked=True)
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )
    for app in rows:
        app.status, app.channel, app.needs_input = "apply_yourself", "manual", []
        await pipeline.log(db, app, "handed_over", reason=GAVE_UP)
    await db.commit()
    return len(rows)
