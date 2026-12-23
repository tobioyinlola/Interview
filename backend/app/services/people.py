"""Noticing that two accounts belong to the same person: the same mailbox, phone number, CV or
LinkedIn page. Only keyed hashes are kept and compared."""

import re
import uuid

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings
from app.models import CandidateFacts, Note, PersonKey, User
from app.security import hash_token
from app.services.referrals import canonical_email


def _phone(raw: str | None) -> str:
    digits = re.sub(r"\D", "", raw or "")
    return digits[-10:] if len(digits) >= 10 else ""  # +234 801... and 0801... are one number


def _cv(text: str) -> str:
    """The CV without the parts that are easy to change between accounts: the email address, the
    phone number, spacing and punctuation."""
    text = re.sub(r"\S+@\S+", " ", text.lower())
    words = re.sub(r"[\W\d_]+", " ", text).split()
    return " ".join(words) if len(words) >= 40 else ""  # too short to say anything about


def _linkedin(raw: str) -> str:
    m = re.search(r"linkedin\.com/in/([\w%-]+)", raw.lower())
    return m.group(1) if m else ""


async def remember(db: AsyncSession, user_id: uuid.UUID, settings: Settings) -> list[str]:
    """Bring this account's keys up to date and return them. The caller commits."""
    user = await db.get(User, user_id)
    if user is None:
        return []
    cv = (await db.execute(select(Note.content).where(Note.user_id == user_id))).scalar() or ""
    facts = (
        await db.execute(select(CandidateFacts.data).where(CandidateFacts.user_id == user_id))
    ).scalar() or {}
    links = " ".join(str(x) for x in facts.get("links") or [])
    found = {
        "email": canonical_email(user.email),
        "phone": _phone((facts.get("contact") or {}).get("phone") or user.phone),
        "cv": _cv(cv),
        "linkedin": _linkedin(f"{user.linkedin_url or ''} {links}"),
    }
    secret = settings.cookie_secret.get_secret_value()
    await db.execute(delete(PersonKey).where(PersonKey.user_id == user_id))
    out = []
    for kind, value in found.items():
        if value:
            key = hash_token(f"{kind}:{value}", secret)
            db.add(PersonKey(user_id=user_id, kind=kind, key_hash=key))
            out.append(key)
    await db.flush()
    return out


async def same_person(db: AsyncSession, user_id: uuid.UUID, keys: list[str]) -> list[uuid.UUID]:
    """Other accounts that share any of these keys."""
    rows = await db.execute(
        select(PersonKey.user_id)
        .where(PersonKey.key_hash.in_(keys), PersonKey.user_id != user_id)
        .distinct()
    )
    return list(rows.scalars().all())
