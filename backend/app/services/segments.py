"""Segments: groups of people described by plain rules ("signed up in the last 7 days AND has not
practised"), always worked out fresh from what people do, never a stored list.

One small rule engine serves three things: saved segments, who an announcement is for, and the
automatic tags (see tags.py). A rule set is {"match": "all" | "any", "conditions": [...]}, and a
condition is {"field", "op", "value"}. Everything here is counts and yes/no facts; never CV text,
transcripts or answers."""

import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import (
    and_,
    exists,
    func,
    literal,
    not_,
    or_,
    select,
)
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Application,
    Campaign,
    ClientEvent,
    Event,
    Note,
    PracticeSession,
    Referral,
    SessionCredit,
    SupportTicket,
    User,
    UserTag,
)
from app.services.analytics import PLATFORMS

MAX_CONDITIONS = 8
PLATFORM_WINDOW_DAYS = 30

NUMBER_OPS = {">=": "at least", "<=": "at most", "=": "exactly"}
CHOICE_OPS = {"is": "is", "is_not": "is not"}
BOOL_OPS = {"is": "is"}
TEXT_OPS = {"contains": "contains", "is": "is exactly"}
TAG_OPS = {"has": "has the tag", "not_has": "does not have the tag"}


@dataclass(frozen=True)
class Field:
    key: str
    label: str
    group: str  # Journey | Activity | Platform
    kind: str  # number | bool | choice | text | tag
    hint: str = ""
    unit: str = ""
    options: list[tuple[str, str]] = field(default_factory=list)  # (value, label)


PLATFORM_LABELS = {
    "web": "Website",
    "windows": "Windows app",
    "macos": "Mac app",
    "linux": "Linux app",
    "android": "Android app",
    "ios": "iPhone / iPad app",
}

FIELDS: dict[str, Field] = {
    f.key: f
    for f in (
        Field(
            "signed_up_days",
            "Joined",
            "Journey",
            "number",
            "How long ago they signed up",
            "days ago",
        ),
        Field(
            "days_inactive",
            "Last seen",
            "Journey",
            "number",
            "Days since they last did anything",
            "days ago",
        ),
        Field("onboarded", "Finished the welcome questions", "Journey", "bool"),
        Field("has_cv", "Has uploaded a CV", "Journey", "bool"),
        Field(
            "signup_method",
            "Signed up with",
            "Journey",
            "choice",
            "",
            "",
            [
                ("password", "Email and password"),
                ("email_link", "Email link"),
                ("google", "Google"),
            ],
        ),  # fmt: skip
        Field("referred", "Came from a friend's invite", "Journey", "bool"),
        Field(
            "utm_source",
            "Campaign source",
            "Journey",
            "text",
            "The utm_source on the link they arrived with",
        ),
        Field(
            "utm_campaign",
            "Campaign name",
            "Journey",
            "text",
            "The utm_campaign on the link they arrived with",
        ),
        Field(
            "practice_sessions",
            "Practice interviews",
            "Activity",
            "number",
            "How many they have run",
            "sessions",
        ),
        Field("credits_available", "Interview credits left", "Activity", "number", "", "credits"),
        Field("autoapply_on", "Auto-Apply is running", "Activity", "bool"),
        Field(
            "applications",
            "Applications prepared",
            "Activity",
            "number",
            "By Auto-Apply",
            "applications",
        ),
        Field(
            "outreach_access",
            "Startup outreach",
            "Activity",
            "choice",
            "",
            "",
            [
                ("none", "Never asked"),
                ("requested", "Asked, waiting"),
                ("active", "Switched on"),
            ],
        ),  # fmt: skip
        Field(
            "invited_friends",
            "Friends who joined from their invite",
            "Activity",
            "number",
            "",
            "friends",
        ),
        Field("support_tickets", "Asked support for help", "Activity", "number", "", "times"),
        Field("tag", "Tag", "Activity", "tag", "Any tag, automatic or yours"),
        Field(
            "platform",
            "Uses",
            "Platform",
            "choice",
            f"Seen on it in the last {PLATFORM_WINDOW_DAYS} days",
            "",
            [(k, PLATFORM_LABELS[k]) for k in PLATFORMS],
        ),  # fmt: skip
        Field("country", "Country", "Platform", "text", "The country they signed up from"),
        Field("location", "Place", "Platform", "text", "The place on their profile"),
    )
}


def _scalar_count(model: Any, col: Any, *where: Any) -> Any:
    return (
        select(func.count()).select_from(model).where(col == User.id, *where).correlate(User)
    ).scalar_subquery()


def _last_seen() -> Any:
    last = select(func.max(Event.created_at)).where(Event.user_id == User.id).correlate(User)
    return func.coalesce(last.scalar_subquery(), User.created_at)


def _days_since(col: Any, now: datetime) -> Any:
    return func.floor(func.extract("epoch", literal(now) - col) / 86400)


def _number_expr(key: str, now: datetime) -> Any:
    if key == "signed_up_days":
        return _days_since(User.created_at, now)
    if key == "days_inactive":
        return _days_since(_last_seen(), now)
    if key == "practice_sessions":
        return _scalar_count(PracticeSession, PracticeSession.user_id)
    if key == "credits_available":
        return _scalar_count(SessionCredit, SessionCredit.user_id, SessionCredit.used_at.is_(None))
    if key == "applications":
        return _scalar_count(Application, Application.user_id)
    if key == "invited_friends":
        return _scalar_count(Referral, Referral.referrer_id, Referral.status == "counted")
    if key == "support_tickets":
        return _scalar_count(SupportTicket, SupportTicket.user_id)
    raise ValueError(key)


def _bool_expr(key: str) -> Any:
    if key == "onboarded":
        return User.onboarded_at.is_not(None)
    if key == "has_cv":
        return exists().where(Note.user_id == User.id, Note.content != "")
    if key == "autoapply_on":
        return exists().where(Campaign.user_id == User.id, Campaign.status == "active")
    if key == "referred":
        return User.attribution["referred"].astext == "true"
    raise ValueError(key)


def _text_expr(key: str) -> Any:
    if key == "country":
        return User.country
    if key == "location":
        return User.location
    if key == "utm_source":
        return User.attribution["utm_source"].astext
    if key == "utm_campaign":
        return User.attribution["utm_campaign"].astext
    raise ValueError(key)


def _like(text: str) -> str:
    return "%" + text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


def clause(c: dict[str, Any], now: datetime) -> Any:
    """The SQL test for one (already cleaned) condition, about the row of `users` in scope."""
    f, op, value = FIELDS[c["field"]], c["op"], c["value"]
    if f.kind == "number":
        expr = _number_expr(f.key, now)
        return {">=": expr >= value, "<=": expr <= value, "=": expr == value}[op]
    if f.kind == "bool":
        e = _bool_expr(f.key)
        return e if value else not_(e)
    if f.kind == "text":
        col = _text_expr(f.key)
        if op == "is":
            return func.lower(col) == str(value).lower()
        return col.ilike(_like(str(value)), escape="\\")
    if f.kind == "tag":
        e = exists().where(UserTag.user_id == User.id, UserTag.tag == value)
        return e if op == "has" else not_(e)
    # choice
    if f.key == "platform":
        seen = exists().where(
            ClientEvent.user_id == User.id,
            ClientEvent.platform == value,
            ClientEvent.ts >= now - timedelta(days=PLATFORM_WINDOW_DAYS),
        )
        return seen if op == "is" else not_(seen)
    if f.key == "outreach_access":
        col = User.outreach_access
    else:  # signup_method
        col = func.coalesce(User.attribution["method"].astext, "password")
    return col == value if op == "is" else col != value


def where(rules: dict[str, Any], now: datetime) -> Any:
    """Everyone, when there are no conditions; otherwise all/any of them."""
    conds = [clause(c, now) for c in rules.get("conditions", [])]
    if not conds:
        return literal(True)
    return and_(*conds) if rules.get("match", "all") == "all" else or_(*conds)


def _ops(kind: str) -> dict[str, str]:
    return {
        "number": NUMBER_OPS,
        "bool": BOOL_OPS,
        "choice": CHOICE_OPS,
        "text": TEXT_OPS,
        "tag": TAG_OPS,
    }[kind]


def clean(raw: Any) -> dict[str, Any]:
    """Rules from the outside, made safe and exact; ValueError (with a plain message) if not."""
    if not isinstance(raw, dict):
        raise ValueError("The rules are missing.")
    match = raw.get("match", "all")
    if match not in ("all", "any"):
        raise ValueError("Choose whether people must match all of the conditions or any of them.")
    items = raw.get("conditions") or []
    if not isinstance(items, list) or len(items) > MAX_CONDITIONS:
        raise ValueError(f"Use at most {MAX_CONDITIONS} conditions.")
    out: list[dict[str, Any]] = []
    for item in items:
        if not isinstance(item, dict) or item.get("field") not in FIELDS:
            raise ValueError("One of the conditions asks about something we do not know.")
        f = FIELDS[item["field"]]
        op, value = item.get("op"), item.get("value")
        if op not in _ops(f.kind):
            raise ValueError(f"“{f.label}” cannot be compared that way.")
        if f.kind == "number":
            if (
                isinstance(value, bool)
                or not isinstance(value, int | float)
                or not (0 <= value <= 100000)
            ):
                raise ValueError(f"“{f.label}” needs a number from 0 to 100000.")
            value = int(value)
        elif f.kind == "bool":
            if not isinstance(value, bool):
                raise ValueError(f"“{f.label}” needs yes or no.")
        elif f.kind == "choice":
            if value not in {v for v, _ in f.options}:
                raise ValueError(f"Choose one of the options for “{f.label}”.")
        else:  # text, tag
            value = (
                str(value or "").strip().lower() if f.kind == "tag" else str(value or "").strip()
            )
            if not value or len(value) > 60:
                raise ValueError(f"“{f.label}” needs a value (up to 60 characters).")
        out.append({"field": f.key, "op": op, "value": value})
    return {"match": match, "conditions": out}


def describe(rules: dict[str, Any]) -> str:
    """The rules in a sentence, for lists and previews."""
    conds = rules.get("conditions", [])
    if not conds:
        return "Everyone"
    parts = []
    for c in conds:
        f = FIELDS[c["field"]]
        v = c["value"]
        if f.kind == "bool":
            parts.append(f"{f.label}" if v else f"{f.label}: no")
        elif f.kind == "choice":
            label = dict(f.options).get(v, v)
            parts.append(f"{f.label} {_ops(f.kind)[c['op']]} {label}")
        else:
            unit = f" {f.unit}" if f.unit else ""
            parts.append(f"{f.label} {_ops(f.kind)[c['op']]} {v}{unit}")
    return (" and " if rules.get("match", "all") == "all" else " or ").join(parts)


def catalog() -> list[dict[str, Any]]:
    """What the rule builder offers: every field with the ways it can be compared."""
    return [
        {
            "key": f.key,
            "label": f.label,
            "group": f.group,
            "kind": f.kind,
            "hint": f.hint,
            "unit": f.unit,
            "options": [{"value": v, "label": lab} for v, lab in f.options],
            "ops": [{"value": k, "label": lab} for k, lab in _ops(f.kind).items()],
        }
        for f in FIELDS.values()
    ]


async def count(db: AsyncSession, rules: dict[str, Any], now: datetime) -> int:
    return int(
        (await db.execute(select(func.count()).select_from(User).where(where(rules, now)))).scalar()
        or 0
    )


async def sample(
    db: AsyncSession, rules: dict[str, Any], now: datetime, limit: int = 5
) -> list[User]:
    q = select(User).where(where(rules, now)).order_by(User.created_at.desc()).limit(limit)
    return list((await db.execute(q)).scalars())


async def is_member(
    db: AsyncSession, user_id: uuid.UUID, rules: dict[str, Any], now: datetime
) -> bool:
    q = select(User.id).where(User.id == user_id, where(rules, now))
    return (await db.execute(q)).first() is not None
