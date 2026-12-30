"""Reading a job's form before anyone's turn, so that answers can be prepared and gaps asked about
while there is time, and the page is opened only once, to apply.

Where the hiring system publishes the form of a job, that is read: one small request and no page.
Everywhere else the page is opened and looked at, with nothing typed and nothing pressed except the
employer's own Apply button. Each job is looked at once and the result serves everyone.

Greenhouse documents its public job board API (`questions=true` returns every question). Recruitee's
public offers carry theirs (`open_questions`). A definition with anything we do not know in it is
not used: the page itself is read instead."""

import logging
import re
import uuid
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx
from sqlalchemy import ColumnElement, and_, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.autoapply import ats, clock, formbook
from app.autoapply.adapters import AdapterError, FormAdapter, FormField, FormSchema
from app.autoapply.browserform import controls_from
from app.autoapply.sources import JsonSource, text_of, when
from app.config import Settings
from app.models import (
    Application,
    Campaign,
    JobAlias,
    JobPosting,
    JobSource,
    PostingForm,
)

log = logging.getLogger("app.autoapply.readahead")

LOOKING = timedelta(minutes=20)  # a look nobody finished may be taken over after this
WAITING = ("queued", "eligible", "needs_answer", "needs_input")
MAX_TRIES = 6


class UnknownShapeError(Exception):
    """A published definition with something in it we do not know: read the page instead."""


# ----------------------------------------------------------------------- published definitions


@dataclass(frozen=True)
class Published:
    url: str
    kind: str  # greenhouse | recruitee
    job: str  # the job's id there


def published(url: str, source: str = "", board: str = "") -> Published | None:
    """Where the hiring system publishes this job's form, or None. `source` and `board` are where
    the listing was found, for a job shown on the company's own site."""
    parts = urlsplit(url or "")
    host, query = (parts.hostname or "").lower(), parse_qs(parts.query)
    if host.endswith("greenhouse.io"):
        at = ats.greenhouse_job(url)
        return _greenhouse(*at) if at else None
    if source == "greenhouse" and board and (job := query.get("gh_jid", [""])[0]):
        return _greenhouse(board, job)
    if host.endswith(".recruitee.com") and (m := re.match(r"^/o/([\w-]+)", parts.path)):
        return Published(f"https://{host}/api/offers/{m[1]}", "recruitee", m[1])
    return None


def _greenhouse(board: str, job: str) -> Published | None:
    if not ats.GREENHOUSE_BOARD.match(board) or not job.isdigit():
        return None
    return Published(
        f"https://boards-api.greenhouse.io/v1/boards/{board}/jobs/{job}?questions=true",
        "greenhouse",
        job,
    )


def _control(key: str, label: str, ctl: str, required: Any, **more: Any) -> dict[str, Any]:
    """A field as the page reader reports one, so both give it the same name and kind."""
    return {
        "key": key,
        "label": " ".join(text_of(label).split()),
        "ctl": ctl,
        "required": bool(required),
        "options": [],
        "selector": "",
        "multi": False,
        "one": "",
        "type": "",
        **more,
    }


COUNTS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5}
# a count of choices, not an amount in the question ("at least 10-12 hours a week")
AMOUNT = r"(?!\s*(?:[-–—]|to\b)\s*\d|\s*[+%]|\s*(?:hours?|hrs?|days?|weeks?|months?|years?|yrs?|minutes?|mins?|characters?|words?|percent)\b)"  # noqa: E501
_N = rf"(\d{{1,2}}|{'|'.join(COUNTS)})\b{AMOUNT}"
JUST = re.compile(rf"\b(?:choose|select|pick|tick)(?: exactly| your top)? {_N}(?! or more)", re.I)
MOST = re.compile(rf"\b(?:up to|at most|max(?:imum)?(?: of)?|no more than) {_N}", re.I)
LEAST = re.compile(rf"\b(?:at least|min(?:imum)?(?: of)?) {_N}", re.I)


def how_many(text: str) -> tuple[int | None, int | None]:
    """(least, most) of the choices to pick, when the employer says so ("Select your top 3")."""

    def number(found: re.Match[str] | None) -> int | None:
        return (COUNTS.get(found[1].lower()) or int(found[1])) if found else None

    least, most, just = (number(p.search(text)) for p in (LEAST, MOST, JUST))
    if least is None and most is None:
        return just, just
    return least, most


def _greenhouse_fields(q: dict[str, Any]) -> list[dict[str, Any]]:
    """The boxes of one question. A question with a file and a text box ("Resume") is one file."""
    label, required = str(q.get("label") or ""), q.get("required")
    note = text_of(q.get("description"))[:400]
    fields = [f for f in q.get("fields") or [] if f.get("type") != "input_hidden"]
    files = [f for f in fields if f.get("type") == "input_file"]
    out = []
    for f in files or fields:
        name = str(f.get("name") or "").removesuffix("[]")
        kind = f.get("type")
        options = [str(v.get("label") or "") for v in f.get("values") or []]
        if kind == "input_file":
            # the published name says which file it is, whatever the employer calls it
            said = f"{label} ({name.replace('_', ' ')})" if name in FILES else label
            out.append(_control(name, said, "file", required))
        elif kind in ("input_text", "textarea"):
            out.append(_control(name, label, "text", required, help=note))
        elif kind == "multi_value_single_select":
            out.append(_control(name, label, "select", required, options=options, help=note))
        elif kind == "multi_value_multi_select":
            least, most = how_many(f"{label} {note}")
            out.append(
                _control(
                    name, label, "group", required, options=options, multi=True, help=note,
                    pickMin=least, pickMax=most,
                )
            )  # fmt: skip
        else:
            raise UnknownShapeError(f"greenhouse field type {kind!r}")
    return out


FILES = ("resume", "cover_letter")
# the consents an employer may ask for, by the names Greenhouse gives them
GDPR = (
    (
        ("requires_processing_consent", "requires_consent"),
        "gdpr_processing_consent_given",
        "I consent to the processing of my personal data for this application",
    ),
    (
        ("requires_retention_consent",),
        "gdpr_retention_consent_given",
        "I consent to my personal data being kept for future openings",
    ),
    (
        ("demographic_data_consent_applies",),
        "gdpr_demographic_data_consent_given",
        "I consent to the processing of my demographic data",
    ),
)


def greenhouse_form(job: dict[str, Any]) -> FormSchema:
    """Every question of a Greenhouse job (`?questions=true`): its own, the place, the voluntary
    ones and the data consents."""
    controls: list[dict[str, Any]] = []
    sections: list[str] = []

    def add(found: list[dict[str, Any]], section: str) -> None:
        controls.extend(found)
        sections.extend([section] * len(found))

    for q in job.get("questions") or []:
        add(_greenhouse_fields(q), "")
    for q in job.get("location_questions") or []:
        add(_greenhouse_fields(q), "location")
    for block in job.get("compliance") or []:
        for q in block.get("questions") or []:
            add(_greenhouse_fields(q), "voluntary")
    for q in (job.get("demographic_questions") or {}).get("questions") or []:
        options = [str(o.get("label") or "") for o in q.get("answer_options") or []]
        many = q.get("type") == "multi_value_multi_select"
        add(
            [
                _control(
                    f"demographic_{q.get('id')}", str(q.get("label") or ""),
                    "group" if many else "select", q.get("required"), options=options, multi=many,
                )
            ],
            "voluntary",
        )  # fmt: skip
    for rule in job.get("data_compliance") or []:
        for flags, name, label in GDPR:
            if any(rule.get(flag) for flag in flags):
                needed = name != "gdpr_demographic_data_consent_given"
                add([_control(name, "", "single", needed, one=label)], "consent")
    if not controls:
        raise UnknownShapeError("no questions")
    return _schema(controls, sections)


RECRUITEE_KINDS = {
    "string": "text", "text": "text", "number": "text", "date": "text", "salary": "text",
    "url": "text", "single_choice": "select", "dropdown": "select", "multi_choice": "group",
    "boolean": "select", "legal": "single", "file": "file", "video": "file",
}  # fmt: skip


def recruitee_form(offer: dict[str, Any]) -> FormSchema:
    """The questions of a Recruitee offer, when its public payload carries them."""
    if not isinstance(offer.get("open_questions"), list):
        raise UnknownShapeError("the offer does not say what it asks")
    controls = [
        _control("candidate[name]", "Full name", "text", True),
        _control("candidate[email]", "Email", "text", True),
    ]
    for name, label, ctl in (
        ("phone", "Phone number", "text"),
        ("cv", "CV", "file"),
        ("cover_letter", "Cover letter", "file"),
        ("photo", "Photo", "file"),
    ):
        want = str(offer.get(f"options_{name}") or "off")
        if want in ("required", "optional"):
            controls.append(_control(f"candidate[{name}]", label, ctl, want == "required"))
    for q in offer["open_questions"]:
        kind = str(q.get("kind") or "")
        if kind == "infobox":
            continue  # words to read, nothing to answer
        if kind not in RECRUITEE_KINDS:
            raise UnknownShapeError(f"recruitee question kind {kind!r}")
        ctl = RECRUITEE_KINDS[kind]
        label = str(q.get("body") or "")
        options = [str(o.get("body") or "") for o in q.get("open_question_options") or []]
        if kind == "boolean":
            options = options or ["Yes", "No"]
        controls.append(
            _control(
                f"open_question_{q.get('id')}", label, ctl, q.get("required"), options=options,
                multi=ctl == "group",
                one=" ".join(text_of(label).split()) if ctl == "single" else "",
            )
        )  # fmt: skip
    return _schema(controls, [""] * len(controls))


def _schema(controls: list[dict[str, Any]], sections: list[str]) -> FormSchema:
    read = [{**c, "section": s} for c, s in zip(controls, sections, strict=True)]
    fields = [
        FormField(
            c.name,
            c.label,
            c.required,
            c.kind,
            c.options,
            key=c.key,
            section=c.section,
            help=c.help,
            many=c.multi and c.kind == "choice",
            pick_min=c.pick_min,
            pick_max=c.pick_max,
        )  # fmt: skip
        for c in controls_from({"controls": read})
    ]
    return FormSchema(fields, "public")


class Definitions(JsonSource):
    """Published definitions, one small polite request each."""

    name = "the job board"

    async def read(self, at: Published) -> tuple[FormSchema, dict[str, Any]] | None:
        """(the form, the job as published). None when the job is not there any more."""
        data = await self._get(at.url)
        if data is None and at.kind != "greenhouse":
            raise UnknownShapeError("no definition there")  # it may still be open: look at the page
        if data is None:
            return None
        if not isinstance(data, dict):
            raise UnknownShapeError("not an object")
        if at.kind == "recruitee":
            inner = data.get("offer")
            offer: dict[str, Any] = inner if isinstance(inner, dict) else data
            return recruitee_form(offer), offer
        return greenhouse_form(data), data


# --------------------------------------------------------------------------- whose turn is next


def _outdated() -> ColumnElement[bool]:
    """Read by an older reader, which kept less of it."""
    return and_(
        PostingForm.reader < formbook.READER,
        PostingForm.read_at.is_not(None),
        PostingForm.blocked.is_(None),
    )


async def _wanted(db: AsyncSession, now: datetime, limit: int) -> list[tuple[JobPosting, str, str]]:
    """Jobs somebody will apply to whose form is not known (or is due another look): those ready to
    go first, then those most people wait for. With where each listing was found."""
    ready = func.bool_or(Application.status != "eligible")
    waiting = (
        select(Application.posting_id, ready.label("ready"), func.count().label("people"))
        .join(Campaign, Campaign.id == Application.campaign_id)
        .where(Application.status.in_(WAITING), Campaign.status == "active")
        .group_by(Application.posting_id)
        .subquery()
    )
    board = (
        select(JobSource.board)
        .join(JobAlias, JobAlias.job_source_id == JobSource.id)
        .where(JobAlias.posting_id == JobPosting.id)
        .limit(1)
        .scalar_subquery()
    )
    rows = await db.execute(
        select(JobPosting, board, PostingForm.source)
        .join(waiting, waiting.c.posting_id == JobPosting.id)
        .outerjoin(PostingForm, PostingForm.posting_id == JobPosting.id)
        .where(
            JobPosting.application_url.is_not(None),
            # a job board's advert is no form, unless it names the employer's own
            or_(
                JobPosting.source.not_in(ats.BOARD_SOURCES),
                JobPosting.evidence.has_key("apply_link"),
            ),
            or_(JobPosting.expires_at.is_(None), JobPosting.expires_at > now),
            or_(
                PostingForm.posting_id.is_(None),
                PostingForm.next_read_at <= now,
                and_(waiting.c.ready, _outdated()),
            ),
        )
        .order_by(waiting.c.ready.desc(), waiting.c.people.desc(), JobPosting.created_at.desc())
        .limit(limit)
    )
    return [(p, str(b or ""), str(s or "")) for p, b, s in rows.all()]


async def _take(db: AsyncSession, posting_id: uuid.UUID, host: str, now: datetime) -> bool:
    """Claim one look, so that two workers never open the same form."""
    look = {"host": host, "next_read_at": now + LOOKING, "reader": formbook.READER}
    got = await db.execute(
        pg_insert(PostingForm)
        .values(posting_id=posting_id, **look)
        .on_conflict_do_update(
            index_elements=["posting_id"],
            set_=look,
            where=or_(PostingForm.next_read_at <= now, _outdated()),
        )
        .returning(PostingForm.posting_id)
    )
    return got.first() is not None


async def _asked_lately(db: AsyncSession, now: datetime) -> Counter[str]:
    """How many forms were read from each site in the last minute."""
    rows = await db.execute(
        select(PostingForm.host, func.count())
        .where(PostingForm.read_at > now - timedelta(minutes=1))
        .group_by(PostingForm.host)
    )
    return Counter({h: int(n) for h, n in rows.all()})


async def _choose(
    maker: async_sessionmaker[AsyncSession],
    now: datetime,
    most: int,
    per_host: int,
    where: Callable[[JobPosting, str, str], tuple[str, Published | None] | None],
) -> list[tuple[JobPosting, str, Published | None]]:
    chosen: list[tuple[JobPosting, str, Published | None]] = []
    async with maker() as db:
        used = await _asked_lately(db, now)
        for posting, board, source in await _wanted(db, now, most * 20):
            if len(chosen) >= most:
                break
            place = where(posting, board, source)
            if place is None:
                continue
            host, at = place
            if used[host] >= per_host or not await _take(db, posting.id, host, now):
                continue
            used[host] += 1
            chosen.append((posting, host, at))
        await db.commit()
    return chosen


# ------------------------------------------------------------------------------------ looking


async def read_published(
    maker: async_sessionmaker[AsyncSession],
    settings: Settings,
    form: FormAdapter,
    now: datetime,
    *,
    transport: httpx.AsyncBaseTransport | None = None,
) -> dict[str, int]:
    """One round over the jobs whose form is published. No page is opened."""

    def where(p: JobPosting, board: str, source: str) -> tuple[str, Published | None] | None:
        if source == "read" or not form.supports(p.application_url or ""):
            return None  # its definition was no use before, or we could not send it anyway
        at = published(p.application_url or "", p.source, board)
        return (formbook.host_of(at.url), at) if at else None

    reader = Definitions(transport)
    stats = {"read": 0, "closed": 0, "later": 0, "open_page": 0}
    for posting, host, at in await _choose(
        maker,
        now,
        settings.autoapply_readahead_public_per_run,
        settings.autoapply_readahead_host_per_minute,
        where,
    ):
        assert at is not None
        try:
            found = await reader.read(at)
        except AdapterError as exc:
            if exc.transient:
                await _later(maker, posting.id, now)
                stats["later"] += 1
            else:
                await _open_page_instead(maker, posting.id, now)
                stats["open_page"] += 1
            continue
        except (UnknownShapeError, AttributeError, TypeError, ValueError) as exc:
            log.info("definition not used", extra={"fields": {"why": str(exc)[:120]}})
            await _open_page_instead(maker, posting.id, now)
            stats["open_page"] += 1
            continue
        async with maker() as db:
            mine = await db.get(JobPosting, posting.id)
            assert mine is not None
            if found is None:
                await formbook.cannot(db, mine, "closed", now, host)
                stats["closed"] += 1
            else:
                schema, job = found
                ends = when(job.get("application_deadline"))
                if mine.expires_at is None and ends is not None and ends.tzinfo is not None:
                    mine.expires_at = ends  # the employer's own closing date
                await formbook.remember(
                    db, mine, formbook.fields_from([(1, schema)]), source="public", now=now,
                    host=host,
                )  # fmt: skip
                stats["read"] += 1
            await db.commit()
    return stats


async def read_pages(
    maker: async_sessionmaker[AsyncSession],
    settings: Settings,
    form: FormAdapter,
    now: datetime,
) -> dict[str, int]:
    """One round over the jobs whose form can only be seen on the page. Read only: nothing is
    typed. No database transaction is open while a page loads."""
    stats = {"read": 0, "stopped": 0, "later": 0}
    async with maker() as db:
        today = int(
            (
                await db.execute(
                    select(func.count())
                    .select_from(PostingForm)
                    .where(
                        PostingForm.source.in_(("", "read")),
                        PostingForm.read_at > now - timedelta(days=1),
                    )
                )
            ).scalar_one()
        )
    most = min(
        settings.autoapply_readahead_browser_per_run,
        settings.autoapply_readahead_browser_daily - today,
    )
    if most <= 0:
        return stats

    def where(p: JobPosting, board: str, source: str) -> tuple[str, Published | None] | None:
        url = p.application_url or ""
        if not form.supports(url) or ats.detect(url).needs_account:
            return None
        if source != "read" and published(url, p.source, board) is not None:
            return None  # its definition is read instead
        return formbook.host_of(url), None

    for posting, _, _ in await _choose(
        maker, now, most, settings.autoapply_readahead_host_per_minute, where
    ):
        try:
            schema = await form.read_form(posting.application_url or "")
        except AdapterError as exc:
            why = None if exc.transient else formbook.obstacle(exc.message)
            if why is None:
                await _later(maker, posting.id, now)
                stats["later"] += 1
                continue
            async with maker() as db:
                mine = await db.get(JobPosting, posting.id)
                assert mine is not None
                await formbook.cannot(db, mine, why, now)
                await db.commit()
            stats["stopped"] += 1
            continue
        async with maker() as db:
            mine = await db.get(JobPosting, posting.id)
            assert mine is not None
            await keep(db, mine, schema, now)
            await db.commit()
        stats["read"] += 1
    return stats


async def keep(db: AsyncSession, posting: JobPosting, schema: FormSchema, now: datetime) -> None:
    """Store what a look at the page showed. A page with only a human check has no form to store.
    The caller commits."""
    check = any(f.kind == "captcha" for f in schema.fields)
    fields = formbook.fields_from([(1, schema)])
    if fields:
        await formbook.remember(db, posting, fields, source="read", now=now, human_check=check)
    elif check:
        await formbook.cannot(db, posting, "human_check", now)


async def _open_page_instead(
    maker: async_sessionmaker[AsyncSession], posting_id: uuid.UUID, now: datetime
) -> None:
    async with maker() as db:
        await db.execute(
            update(PostingForm)
            .where(PostingForm.posting_id == posting_id)
            .values(source="read", next_read_at=now)
        )
        await db.commit()


async def _later(
    maker: async_sessionmaker[AsyncSession], posting_id: uuid.UUID, now: datetime
) -> None:
    """The site was slow or down: look again after a growing wait, then rarely."""
    async with maker() as db:
        row = await db.get(PostingForm, posting_id, with_for_update=True)
        if row is not None:
            row.tries += 1
            wait = timedelta(minutes=15 * 2 ** min(row.tries, MAX_TRIES))
            row.next_read_at = now + wait
        await db.commit()


async def run(
    maker: async_sessionmaker[AsyncSession], settings: Settings, form: FormAdapter
) -> dict[str, int]:
    """Both rounds, for a server without a worker."""
    if not settings.autoapply_readahead or not form.real:
        return {}
    now = clock.utcnow()
    a = await read_published(maker, settings, form, now)
    b = await read_pages(maker, settings, form, now)
    return {**a, **{f"page_{k}": v for k, v in b.items()}}
