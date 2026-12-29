"""Turning what a job source reported into one clean posting, and recognising a listing that was
already seen on another board."""

import hashlib
import re
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.autoapply import ats
from app.autoapply.adapters import RawPosting
from app.models import JobAlias, JobPosting

ARRANGEMENT_WORDS = {
    "remote": "remote",
    "work from home": "remote",
    "fully remote": "remote",
    "hybrid": "hybrid",
    "on-site": "onsite",
    "onsite": "onsite",
    "on site": "onsite",
    "in office": "onsite",
}
CONTRACT_WORDS = {
    "full time": "full_time",
    "full-time": "full_time",
    "permanent": "full_time",
    "part time": "part_time",
    "part-time": "part_time",
    "contract": "contract",
    "contractor": "contract",
    "freelance": "contract",
    "intern": "internship",
    "internship": "internship",
}
SENIORITY_WORDS = (  # first match wins, most senior words first
    ("executive", ("chief", "vp ", "vice president", "head of", "director")),
    ("lead", ("lead", "principal", "staff ", "group ")),
    ("senior", ("senior", "sr.", "sr ")),
    ("junior", ("junior", "jr.", "jr ", "associate", "entry level", "graduate")),
    ("intern", ("intern",)),
)
TRACKING = {
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "gh_src",
    "ref",
    "source",
    "src",
    "lever-source",
}
GLOBAL_REGION = ("worldwide", "anywhere", "global", "any location", "all countries")


def slug(text: str | None) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")


def clean_url(url: str | None) -> str | None:
    """A canonical form of an address: lower-case host, no fragment, no tracking tags, no trailing
    slash, so the same page reached two ways compares equal."""
    if not url:
        return None
    try:
        parts = urlsplit(url.strip())
    except ValueError:
        return None
    if parts.scheme not in ("http", "https") or not parts.netloc:
        return None
    query = urlencode(
        sorted((k, v) for k, v in parse_qsl(parts.query) if k.lower() not in TRACKING)
    )
    path = parts.path.rstrip("/") or "/"
    return urlunsplit((parts.scheme, parts.netloc.lower(), path, query, ""))


def _word_map(text: str | None, table: dict[str, str]) -> str | None:
    low = (text or "").lower()
    for word, value in table.items():
        if word in low:
            return value
    return None


PERIOD_WORDS = {  # what feeds call a pay period -> the periods a salary floor is given in
    "hour": "hour", "hourly": "hour", "hr": "hour",
    "day": "day", "daily": "day",
    "week": "week", "weekly": "week",
    "month": "month", "monthly": "month",
    "year": "year", "yearly": "year", "annual": "year", "annually": "year", "yr": "year",
}  # fmt: skip
SENIORITY_LEVELS = {"executive", "lead", "senior", "mid", "junior", "intern"}
KEY_MAX = 400  # the canonical_key column


def _text(value: str | None) -> str:
    """Feed text as Postgres will store it: NUL characters are refused by the database."""
    return (value or "").replace("\x00", "")


def _aware(value: datetime | None) -> datetime | None:
    """A feed date without a timezone is taken as UTC; the columns hold aware timestamps."""
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value


_EMAIL = re.compile(r"[a-z0-9._%+\-]{1,64}@[a-z0-9\-]+(?:\.[a-z0-9\-]+)*\.[a-z]{2,}", re.IGNORECASE)
# the sentence asks for applications to be sent there: "send your CV to", "apply at", "how to apply"
_PAPERS = (
    r"(?:cvs?|c\.v\.?|resum[eé]s?|résumés?|applications?|cover(?:ing)? letters?|portfolios?|"
    r"credentials)"
)
_ASKS = re.compile(
    rf"\b(?:send|sent|sending|submit|submitted|forward|forwarded|e-?mail|mail|share|drop)\b.{{0,120}}\b{_PAPERS}\b"
    rf"|\b{_PAPERS}\b.{{0,120}}\b(?:to|at|via|by e-?mail|through)\b.{{0,60}}@"
    r"|\bapply(?:ing)?\b.{0,30}(?:\b(?:by|via|at|to|through|with)\b|:).{0,60}@"
    r"|@\S+.{0,30}\bto apply\b|\bhow to apply\b"
    rf"|\b{_PAPERS}\b.{{0,4}}:.{{0,20}}@|\bapplications?: e-?mail\b",
    re.IGNORECASE | re.S,
)
# ...and is not about help, accommodation, fraud or questions, whatever else it mentions
_NOT_FOR_APPLYING = re.compile(
    r"accommodat|adjustments|disabilit|special needs?\b|assistance|"
    r"\bneed (?:any )?(?:help|support)|"
    r"having (?:trouble|difficult)|technical (?:issue|problem|difficult)|\bscams?\b|fraudulent|"
    r"phishing|suspicious|impersonat|claiming to be|unsolicited|recruit\w* agenc|staffing agenc|"
    r"\b(?:do|does|please) not (?:send|submit|accept|apply|e-?mail)|\bdon.t (?:send|submit|accept)|"
    r"\bany questions?|have (?:a )?questions?|enquir|inquir|learn more|more information|"
    r"alternative process|privacy|personal data|your rights|only (?:originate|come)|"
    r"please report|don.t think this role|connect with a recruiter|will be reaching out|"
    r"\band,? also send\b",
    re.IGNORECASE,
)
# addresses that are never an application address, and sites that are not the employer's
_NOT_APPLY_LOCAL = re.compile(
    r"^(?:.*accommodations?.*|.*(?:hotline|fraud|scam).*|no-?reply|do-?not-?reply|donotreply|support|help|privacy|legal|abuse|security|press|media|"
    r"billing|accounts?|sales|marketing|webmaster|postmaster|unsubscribe|bounce|mailer-daemon)$",
    re.IGNORECASE,
)
_NOT_APPLY_DOMAIN = re.compile(
    r"(?:^|\.)(?:example\.(?:com|org|net)|sentry\.io|wixpress\.com|googlegroups\.com)$",
    re.IGNORECASE,
)


MAX_APPLY_EMAILS = 3


def extract_apply_emails(description: str) -> list[tuple[str, str]]:
    """Every (address, the sentence that says so) the listing's own text gives for applying by
    email. Only an address in a sentence that asks for applications counts: one for help with the
    form, an accommodation, a question or a scam report never does, however much it speaks of
    applying. The sentence is kept as the evidence. When the listing names
    several application addresses they are all returned (up to three): the application goes to
    each."""
    found: dict[str, str] = {}
    for sentence in re.split(r"(?<=[.!?])\s+|\n+", description or ""):
        if "@" not in sentence or not _ASKS.search(sentence) or _NOT_FOR_APPLYING.search(sentence):
            continue
        for m in _EMAIL.finditer(sentence):
            addr = m.group(0).lower().rstrip(".")
            local, _, domain = addr.partition("@")
            if _NOT_APPLY_LOCAL.match(local) or _NOT_APPLY_DOMAIN.search(domain):
                continue
            found.setdefault(addr, " ".join(sentence.split())[:240])
    return list(found.items())[:MAX_APPLY_EMAILS]


def extract_apply_email(description: str) -> tuple[str, str] | None:
    """The first of them, or None."""
    found = extract_apply_emails(description)
    return found[0] if found else None


def apply_addresses(posting: JobPosting) -> list[str]:
    """Where an application by email goes: the address the listing gave, and any others it gave.
    What was stored is read again here, just before it is used: an address that the listing only
    mentions for something else is no place to apply."""
    if not posting.apply_email:
        return []
    more = [
        a.strip().lower()
        for a in str((posting.evidence or {}).get("apply_email_also", "")).split(",")
        if a.strip()
    ]
    text = posting.description or ""
    asked = [a for a, _ in extract_apply_emails(text)]
    kept = [a for a in (posting.apply_email, *more) if a in asked or a not in text.lower()]
    return list(dict.fromkeys(kept or asked))[:MAX_APPLY_EMAILS]


def apply_to(posting: JobPosting) -> str | None:
    """The same as one 'To' value: 'a@x.io, b@y.io'."""
    return ", ".join(apply_addresses(posting)) or None


def infer_seniority(title: str) -> str | None:
    low = f"{title.lower()} "
    for level, words in SENIORITY_WORDS:
        if any(w in low for w in words):
            return level
    return None


def canonical_key(raw: RawPosting) -> tuple[str, bool]:
    key, confident = _canonical_key(raw)
    if len(key) > KEY_MAX:  # keep it unique: a cut-off key could merge two different jobs
        key = f"{key[: KEY_MAX - 17]}#{hashlib.sha256(key.encode()).hexdigest()[:16]}"
    return key, confident


_NAIRA = re.compile(
    r"(?:₦|\bNGN\b|\bN(?=\s?\d{2,3},\d{3}))\s*(\d[\d,]*(?:\.\d+)?)\s*(k|m|million)?\b"
    r"(?:\s*(?:-|–|—|to|and)\s*(?:₦|NGN|N)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|m|million)?\b)?",
    re.IGNORECASE,
)
_NAIRA_PAY = re.compile(r"salary|pay|remuneration|compensation|package|net|gross|wage", re.I)
_NAIRA_YEAR = re.compile(r"per annum|annual|yearly|per year|/\s*year|\bp\.?a\b", re.I)
_NAIRA_MONTH = re.compile(r"month", re.I)


def naira_pay(text: str) -> tuple[float, float, str | None] | None:
    """(low, high, period) when a listing states its pay in naira, as Nigerian adverts do ("Salary:
    N250,000 - N300,000 monthly"). Only a figure said to be pay; the period only when it says."""

    def amount(digits: str, unit: str) -> float:
        times = {"k": 1e3, "m": 1e6, "million": 1e6}.get(unit.lower(), 1)
        return float(digits.replace(",", "")) * times

    for m in _NAIRA.finditer(text):
        around = text[max(0, m.start() - 60) : m.end() + 40]
        if not _NAIRA_PAY.search(around):
            continue
        unit = m.group(2) or ""
        high = amount(m.group(3), m.group(4) or "") if m.group(3) else 0.0
        low = amount(m.group(1), unit or (m.group(4) or "" if m.group(3) else ""))
        high = high or low
        if not 20_000 <= low <= high <= 500_000_000:
            continue  # not a wage: a price, a fee, or a typing slip
        after = text[m.start() : m.end() + 40]
        said = _NAIRA_YEAR.search(after), _NAIRA_MONTH.search(after)
        if not any(said):
            said = _NAIRA_YEAR.search(around), _NAIRA_MONTH.search(around)
        return low, high, "month" if said[1] else "year" if said[0] else None
    return None


def _canonical_key(raw: RawPosting) -> tuple[str, bool]:
    """(key, confident). A requisition id is the best identity, then the employer's own
    application address; without either, a company-and-title guess that is flagged uncertain."""
    company = slug(raw.company)
    if raw.requisition_id and raw.requisition_id.strip():
        return f"req:{company}:{slug(raw.requisition_id)}", True
    url = clean_url(raw.application_url)
    if url:
        return f"url:{url}", True
    return f"title:{company}:{slug(raw.title)}:{slug(raw.region)}", False


def _clean(raw: RawPosting) -> RawPosting:
    """The same posting with every text field safe to store."""
    from dataclasses import fields, replace

    changes: dict[str, Any] = {
        f.name: _text(getattr(raw, f.name))
        for f in fields(raw)
        if isinstance(getattr(raw, f.name), str) and "\x00" in getattr(raw, f.name)
    }
    return replace(raw, **changes) if changes else raw


def normalise(raw: RawPosting) -> dict[str, Any]:
    """The fields of a posting, cleaned and typed. What a source did not say stays None: a missing
    fact is 'unknown', never a guess."""
    raw = _clean(raw)
    text = f"{raw.title} {raw.description[:2000]}"
    arrangement = _word_map(raw.arrangement, ARRANGEMENT_WORDS) or _word_map(
        text, ARRANGEMENT_WORDS
    )
    contract = _word_map(raw.contract, CONTRACT_WORDS) or _word_map(text, CONTRACT_WORDS)
    sponsor = (raw.sponsorship or "").lower().replace(" ", "_") or None
    if sponsor not in (None, "offered", "not_offered"):
        sponsor = None
    apply_email = (raw.apply_email or "").strip().lower()[:320] or None
    evidence = dict(list(raw.evidence.items())[:30])
    if apply_email is None:
        said = extract_apply_emails(raw.description)
        if said:
            apply_email, evidence["apply_email"] = said[0][0][:320], said[0][1]
            if len(said) > 1:  # the others it gave: each gets the application too
                evidence["apply_email_also"] = ", ".join(a for a, _ in said[1:])
    low = raw.description.lower()
    if sponsor is None:
        if "visa sponsorship" in low or "will sponsor" in low or "we sponsor" in low:
            sponsor = "offered"
        if "no sponsorship" in low or "unable to sponsor" in low or "not sponsor" in low:
            sponsor = "not_offered"
    currency = (raw.salary_currency or "").upper() or None
    low_pay, high_pay, period = raw.salary_min, raw.salary_max, raw.salary_period
    if low_pay is None and high_pay is None:
        naira = naira_pay(raw.description)
        if naira:
            (low_pay, high_pay, period), currency = naira, "NGN"
            evidence["salary"] = "said in the listing"
    return {
        "company": raw.company.strip()[:160],
        "title": raw.title.strip()[:240],
        "requisition_id": (raw.requisition_id or "").strip()[:120] or None,
        "description": raw.description.strip()[:30_000],
        "region": (raw.region or "").strip()[:200] or None,
        "arrangement": arrangement,
        "contract": contract,
        "seniority": (
            raw.seniority if raw.seniority in SENIORITY_LEVELS else infer_seniority(raw.title)
        ),
        "industry": (raw.industry or "").strip()[:80] or None,
        "salary_min": low_pay,
        "salary_max": high_pay if high_pay is not None else low_pay,
        "salary_currency": currency if currency and len(currency) == 3 else None,
        "salary_period": PERIOD_WORDS.get((period or "").lower().strip()),
        "sponsorship": sponsor,
        "posted_at": _aware(raw.posted_at),
        "expires_at": _aware(raw.expires_at),
        "application_url": clean_url(raw.application_url),
        "apply_email": apply_email,
        "apply_instructions": raw.apply_instructions.strip()[:2000],
        "hiring_contact": (raw.hiring_contact or "").strip().lower()[:320] or None,
        "questions": raw.questions[:40],
        "evidence": evidence,
    }


async def upsert(
    db: AsyncSession, raw: RawPosting, now: datetime
) -> tuple[JobPosting, bool, uuid.UUID | None]:
    """Store a sighting. Returns (posting, created, possible_duplicate_of).

    One posting per canonical key, however many boards list it or however many runs see it. A
    listing with no requisition id and no employer address is matched on company and title only,
    which is a guess, so a second one like it is kept separate and flagged for review instead."""
    key, confident = canonical_key(raw)
    fields = normalise(raw)
    alias = (
        await db.execute(select(JobAlias).where(JobAlias.source_url == raw.source_url))
    ).scalar_one_or_none()
    posting: JobPosting | None = None
    if alias is not None:
        posting = await db.get(JobPosting, alias.posting_id)
        if posting is not None and confident and posting.source == raw.source == "myjobmag":
            # stored under the feed's link before its page's own address was read as its identity
            taken = select(JobPosting.id).where(JobPosting.canonical_key == key)
            if posting.canonical_key != key and (await db.execute(taken)).first() is None:
                posting.canonical_key = key
    created = False
    if posting is None:
        res = await db.execute(
            pg_insert(JobPosting)
            .values(
                id=uuid.uuid4(),
                canonical_key=key,
                source=raw.source,
                last_seen_at=now,
                created_at=now,
                **fields,
            )
            .on_conflict_do_nothing(index_elements=["canonical_key"])
            .returning(JobPosting.id)
        )
        created = res.scalar_one_or_none() is not None
        posting = (
            await db.execute(select(JobPosting).where(JobPosting.canonical_key == key))
        ).scalar_one()
    if not created:
        posting.last_seen_at = now
        # a later sighting can fill in what an earlier one lacked, never overwrite what it had
        for name, value in fields.items():
            if name == "evidence":
                kept = dict(posting.evidence or {})
                new = {k: v for k, v in value.items() if k not in kept}
                # the sentence that justifies an address is only kept with that same address
                if "apply_email" in new and posting.apply_email != fields["apply_email"]:
                    new.pop("apply_email")
                    new.pop("apply_email_also", None)
                if new:
                    posting.evidence = {**kept, **new}
                continue
            if name == "application_url" and value and _better_address(posting, value):
                posting.application_url = value  # the form itself, instead of a page about it
                continue
            if value not in (None, "", [], {}) and getattr(posting, name) in (None, "", [], {}):
                setattr(posting, name, value)
    seen = (
        await db.execute(select(JobAlias).where(JobAlias.source_url == raw.source_url))
    ).scalar_one_or_none()
    if seen is None:
        db.add(
            JobAlias(
                posting_id=posting.id, source=raw.source, source_url=raw.source_url, seen_at=now
            )
        )
    else:
        seen.seen_at = now
    dup: uuid.UUID | None = None
    if created:
        # Two openings with different requisition ids are different jobs, however alike they look.
        # It is only a possible duplicate when one side has no firm identity to tell them apart.
        others = (
            await db.execute(
                select(JobPosting.id, JobPosting.canonical_key).where(
                    func.lower(JobPosting.company) == fields["company"].lower(),
                    func.lower(JobPosting.title) == fields["title"].lower(),
                    func.lower(func.coalesce(JobPosting.region, ""))
                    == (fields["region"] or "").lower(),
                    JobPosting.id != posting.id,
                )
            )
        ).all()
        for other_id, other_key in others:
            if not confident or other_key.startswith("title:"):
                dup = other_id
                break
    await db.flush()
    return posting, created, dup


def _better_address(posting: JobPosting, url: str) -> bool:
    """Is this the form of a job we only had a page about: Greenhouse's own address instead of the
    employer's page, or the employer's instead of a job board's advert?"""
    old = posting.application_url or ""
    if not old:
        return False  # filled in like anything else that was missing
    if posting.source == "greenhouse":
        return ats.greenhouse_job(old) is None and ats.greenhouse_job(url) is not None
    return ats.is_board(old) and not ats.is_board(url)


async def on_employer_site(
    db: AsyncSession, posting: JobPosting, now: datetime
) -> JobPosting | None:
    """The same job, seen on the employer's own application system: same company and title. When it
    is open in several places there, the one in the listing's own region, else none (the wrong
    office is never chosen by guessing)."""
    first = (re.findall(r"[a-z0-9]+", posting.company.lower()) or [""])[0]
    if len(first) < 2:
        return None
    rows = (
        (
            await db.execute(
                select(JobPosting).where(
                    func.lower(JobPosting.title) == posting.title.lower().strip(),
                    func.lower(JobPosting.company).like(f"{first}%"),
                    JobPosting.source.not_in(ats.BOARD_SOURCES),
                    JobPosting.id != posting.id,
                    JobPosting.last_seen_at >= now - timedelta(days=10),
                    (JobPosting.expires_at.is_(None)) | (JobPosting.expires_at > now),
                )
            )
        )
        .scalars()
        .all()
    )
    same = [
        p
        for p in rows
        if _company(p.company) == _company(posting.company)
        and p.application_url
        and not ats.is_board(p.application_url)
    ]
    if len(same) > 1:
        same = [p for p in same if slug(p.region) == slug(posting.region)]
    return same[0] if len(same) == 1 else None


def _company(name: str) -> str:
    """A company's name without its legal form, for telling whether two are the same."""
    plain = re.sub(r"\b(inc|ltd|llc|gmbh|limited|corp|ag|se|bv|co|plc)\b\.?", "", name.lower())
    return re.sub(r"[^a-z0-9]", "", plain)


def is_expired(posting: JobPosting, now: datetime) -> bool:
    return posting.expires_at is not None and posting.expires_at <= now.astimezone(UTC)


async def drop_wrong_emails(db: AsyncSession, batch: int = 100) -> int:
    """Stored addresses that the listing gives for something else than applying are taken off, so
    that the job goes by its form. Read and saved a few at a time: whole listings are long, and a
    query is cut after a few seconds (db_statement_timeout_ms). Returns how many."""
    ids = (
        (await db.execute(select(JobPosting.id).where(JobPosting.apply_email.is_not(None))))
        .scalars()
        .all()
    )
    dropped = 0
    for start in range(0, len(ids), batch):
        some = select(JobPosting).where(JobPosting.id.in_(ids[start : start + batch]))
        for posting in (await db.execute(some)).scalars().all():
            if posting.apply_email in (right := apply_addresses(posting)):
                continue
            said = dict(extract_apply_emails(posting.description))
            rest = {
                k: v for k, v in (posting.evidence or {}).items() if not k.startswith("apply_email")
            }
            posting.apply_email = right[0] if right else None
            if right:
                rest["apply_email"] = said.get(right[0], "")
                if right[1:]:
                    rest["apply_email_also"] = ", ".join(right[1:])
            posting.evidence = rest
            dropped += 1
        await db.commit()
    return dropped


async def backfill_apply_emails(db: AsyncSession, limit: int = 500) -> int:
    """Postings stored before the listing's own "apply by email" sentences were read: look again, a
    batch at a time (called by the worker's housekeeping). Returns how many gained an address."""
    rows = (
        (
            await db.execute(
                select(JobPosting)
                .where(
                    JobPosting.apply_email.is_(None),
                    JobPosting.description.contains("@"),
                    JobPosting.expires_at.is_(None),
                )
                .order_by(JobPosting.last_seen_at.desc())
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )
    gained = 0
    for posting in rows:
        said = extract_apply_emails(posting.description)
        if not said or "apply_email" in (posting.evidence or {}):
            continue
        posting.apply_email = said[0][0][:320]
        extra = {"apply_email": said[0][1]}
        if len(said) > 1:
            extra["apply_email_also"] = ", ".join(a for a, _ in said[1:])
        posting.evidence = {**(posting.evidence or {}), **extra}
        gained += 1
    if gained:
        await db.commit()
    return gained
