"""Tags: short labels on people, across the whole of their time on the platform.

Automatic tags are worked out from what people do (same rules as segments) and refreshed by the
worker every few minutes, so they come and go as people change. Manual tags are put on by the team
(one person, or everyone in a segment) and stay until removed. Both can be used in segments and
shown on a person's page in the back office."""

import re
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import delete, func, literal, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User, UserTag
from app.services import segments

TAG_OK = re.compile(r"^[a-z0-9][a-z0-9-]{0,29}$")


def _c(field: str, op: str, value: Any) -> dict[str, Any]:
    return {"field": field, "op": op, "value": value}


def _r(*conds: dict[str, Any], match: str = "all") -> dict[str, Any]:
    return {"match": match, "conditions": list(conds)}


# (key, label, group, what it means, rules)
AUTO: list[tuple[str, str, str, str, dict[str, Any]]] = [
    ("new-this-week", "New this week", "Experience", "Signed up in the last 7 days.",
     _r(_c("signed_up_days", "<=", 7))),
    ("onboarding-unfinished", "Welcome questions not finished", "Experience",
     "Has not finished the welcome questions.", _r(_c("onboarded", "is", False))),
    ("no-cv", "No CV yet", "Experience", "Has not uploaded a CV.", _r(_c("has_cv", "is", False))),
    ("never-practised", "Never practised", "Experience",
     "Joined at least 3 days ago and has not run a practice interview.",
     _r(_c("signed_up_days", ">=", 3), _c("practice_sessions", "=", 0))),
    ("practised", "Has practised", "Experience", "Has run at least one practice interview.",
     _r(_c("practice_sessions", ">=", 1))),
    ("power-user", "Power user", "Experience", "Has run 5 or more practice interviews.",
     _r(_c("practice_sessions", ">=", 5))),
    ("out-of-credits", "Out of credits", "Experience",
     "Has practised and has no interview credits left.",
     _r(_c("practice_sessions", ">=", 1), _c("credits_available", "=", 0))),
    ("active-this-week", "Active this week", "Interaction", "Seen in the last 7 days.",
     _r(_c("days_inactive", "<=", 7))),
    ("at-risk", "At risk", "Interaction",
     "Practised before, but not seen for 14 days or more.",
     _r(_c("practice_sessions", ">=", 1), _c("days_inactive", ">=", 14))),
    ("dormant", "Dormant", "Interaction", "Not seen for 30 days or more.",
     _r(_c("days_inactive", ">=", 30))),
    ("autoapply-running", "Auto-Apply running", "Interaction", "Has Auto-Apply switched on.",
     _r(_c("autoapply_on", "is", True))),
    ("autoapply-ready", "Could use Auto-Apply", "Interaction",
     "Has a CV but has not switched Auto-Apply on.",
     _r(_c("has_cv", "is", True), _c("autoapply_on", "is", False))),
    ("startup-outreach", "Startup outreach on", "Interaction",
     "Startup outreach is switched on for them.", _r(_c("outreach_access", "is", "active"))),
    ("outreach-waiting", "Outreach: waiting", "Interaction",
     "Asked for startup outreach and is waiting.", _r(_c("outreach_access", "is", "requested"))),
    ("referrer", "Brings friends", "Interaction", "At least one friend joined from their invite.",
     _r(_c("invited_friends", ">=", 1))),
    ("asked-support", "Asked for help", "Interaction", "Has written to support.",
     _r(_c("support_tickets", ">=", 1))),
    ("on-web", "On the website", "Platform", "Seen on the website in the last 30 days.",
     _r(_c("platform", "is", "web"))),
    ("on-desktop", "On the desktop app", "Platform",
     "Seen on the Windows, Mac or Linux app in the last 30 days.",
     _r(_c("platform", "is", "windows"), _c("platform", "is", "macos"),
        _c("platform", "is", "linux"), match="any")),
    ("on-android", "On Android", "Platform", "Seen on the Android app in the last 30 days.",
     _r(_c("platform", "is", "android"))),
    ("on-ios", "On iPhone / iPad", "Platform", "Seen on the iPhone/iPad app in the last 30 days.",
     _r(_c("platform", "is", "ios"))),
    ("joined-with-google", "Joined with Google", "Platform", "Signed up with Google.",
     _r(_c("signup_method", "is", "google"))),
    ("joined-by-invite", "Joined by invite", "Platform", "Came from a friend's invite link.",
     _r(_c("referred", "is", True))),
]  # fmt: skip
AUTO_KEYS = {a[0] for a in AUTO}
LABELS = {a[0]: a[1] for a in AUTO}


def clean_tag(raw: str) -> str:
    """A tag as typed ("Beta Tester") made into its stored form ("beta-tester"), or ValueError."""
    tag = re.sub(r"[\s_]+", "-", (raw or "").strip().lower())
    tag = re.sub(r"[^a-z0-9-]", "", tag).strip("-")
    if not TAG_OK.match(tag):
        raise ValueError("A tag is letters, numbers and dashes, up to 30 characters.")
    if tag in AUTO_KEYS:
        raise ValueError("That is an automatic tag; it is set from what people do.")
    return tag


async def refresh_auto(db: AsyncSession, now: datetime) -> int:
    """Bring every automatic tag up to date. Returns how many tag rows now exist."""
    for key, _label, _group, _why, rules in AUTO:
        cond = segments.where(rules, now)
        await db.execute(
            delete(UserTag).where(
                UserTag.tag == key,
                UserTag.source == "auto",
                UserTag.user_id.not_in(select(User.id).where(cond)),
            )
        )
        await db.execute(
            pg_insert(UserTag)
            .from_select(
                ["user_id", "tag", "source", "created_at"],
                select(User.id, literal(key), literal("auto"), literal(now)).where(cond),
            )
            .on_conflict_do_nothing()
        )
    await db.commit()
    return int((await db.execute(select(func.count()).select_from(UserTag))).scalar() or 0)


async def add_manual(db: AsyncSession, tag: str, user_ids: list[uuid.UUID], now: datetime) -> int:
    """Put a tag on these people (those who already have it are left alone). Returns how many
    people were newly tagged."""
    if not user_ids:
        return 0
    res = await db.execute(
        pg_insert(UserTag)
        .values(
            [{"user_id": u, "tag": tag, "source": "manual", "created_at": now} for u in user_ids]
        )
        .on_conflict_do_nothing()
    )
    return int(res.rowcount or 0)  # type: ignore[attr-defined]


async def tag_segment(db: AsyncSession, tag: str, rules: dict[str, Any], now: datetime) -> int:
    res = await db.execute(
        pg_insert(UserTag)
        .from_select(
            ["user_id", "tag", "source", "created_at"],
            select(User.id, literal(tag), literal("manual"), literal(now)).where(
                segments.where(rules, now)
            ),
        )
        .on_conflict_do_nothing()
    )
    return int(res.rowcount or 0)  # type: ignore[attr-defined]


async def remove_manual(db: AsyncSession, tag: str, user_id: uuid.UUID | None = None) -> int:
    q = delete(UserTag).where(UserTag.tag == tag, UserTag.source == "manual")
    if user_id is not None:
        q = q.where(UserTag.user_id == user_id)
    return int((await db.execute(q)).rowcount or 0)  # type: ignore[attr-defined]


async def for_user(db: AsyncSession, user_id: uuid.UUID) -> list[dict[str, str]]:
    rows = (
        await db.execute(select(UserTag).where(UserTag.user_id == user_id).order_by(UserTag.tag))
    ).scalars()
    return [{"tag": t.tag, "label": LABELS.get(t.tag, t.tag), "source": t.source} for t in rows]


async def for_users(
    db: AsyncSession, user_ids: list[uuid.UUID]
) -> dict[uuid.UUID, list[dict[str, str]]]:
    out: dict[uuid.UUID, list[dict[str, str]]] = {u: [] for u in user_ids}
    if not user_ids:
        return out
    rows = (
        await db.execute(select(UserTag).where(UserTag.user_id.in_(user_ids)).order_by(UserTag.tag))
    ).scalars()
    for t in rows:
        out[t.user_id].append({"tag": t.tag, "label": LABELS.get(t.tag, t.tag), "source": t.source})
    return out


async def catalog(db: AsyncSession) -> list[dict[str, Any]]:
    """Every tag in use or defined, with how many people have it."""
    counts = {
        (tag, source): n
        for tag, source, n in (
            await db.execute(
                select(UserTag.tag, UserTag.source, func.count()).group_by(
                    UserTag.tag, UserTag.source
                )
            )
        ).all()
    }
    out = [
        {
            "tag": key,
            "label": label,
            "group": group,
            "description": why,
            "source": "auto",
            "people": int(counts.get((key, "auto"), 0)),
        }
        for key, label, group, why, _rules in AUTO
    ]
    manual = sorted({t for (t, s) in counts if s == "manual"})
    out += [
        {
            "tag": t,
            "label": t,
            "group": "Yours",
            "description": "Added by the team.",
            "source": "manual",
            "people": int(counts[(t, "manual")]),
        }
        for t in manual
    ]
    return out
