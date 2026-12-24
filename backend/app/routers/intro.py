"""Reach a founder: the free weekly introduction (hunt/intro.py) and the public page's preview."""

import textwrap
import time
import uuid
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.adapters.interfaces import LlmProvider
from app.autoapply import facts as facts_mod
from app.autoapply import mailbox, outbox, switches
from app.autoapply.adapters import MailboxAdapter
from app.config import Settings, get_settings
from app.db import get_db, get_sessionmaker
from app.deps import current_user
from app.errors import ApiError
from app.hunt import engine, fit, intro, policy, template
from app.models import HuntTarget, Note, Startup, StartupContact, User
from app.repositories import NotesRepo
from app.routers.autoapply import get_mailbox_adapter, get_now
from app.routers.hunt import feature_on, reach_label
from app.services.providers import build_answer_llm

router = APIRouter(prefix="/api/intro", tags=["intro"], dependencies=[Depends(feature_on)])


def get_writer(settings: Settings = Depends(get_settings)) -> LlmProvider:  # noqa: B008
    """The better of the two models: this is a person's one shot at a founder, and one is written
    only a few times a week each."""
    return build_answer_llm(settings, json_model=settings.openai_answer_model)


async def allowed(
    user: User = Depends(current_user),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> User:
    if not settings.founder_intro_enabled and user.outreach_access != "active":
        raise ApiError(403, "intro_not_open", "Reach a founder is not open yet.")
    return user


# --------------------------------------------------------------------- the public page


class IntroPreviewStartup(BaseModel):
    name: str
    one_liner: str
    country: str | None
    opening: str | None  # an opening on their site that matches the role
    hiring: bool


class IntroPreviewOut(BaseModel):
    open: bool  # anyone who signs up can use it
    label: str  # "over 1,000": startups we can write to
    matches: list[IntroPreviewStartup]


CACHE_SECONDS = 600
MAX_ANSWERS = 500


class _Shelf:
    """The startups the public page searches, read from the database at most every ten minutes, and
    the answers already worked out from them: a popular page must not cost a table scan a visit."""

    def __init__(self, startups: list[Startup]) -> None:
        self.startups = startups
        self.until = time.monotonic() + CACHE_SECONDS
        self.answers: dict[tuple[str, str], list[IntroPreviewStartup]] = {}


async def _shelf(request: Request, db: AsyncSession) -> _Shelf:
    shelf: _Shelf | None = getattr(request.app.state, "intro_shelf", None)
    if shelf is None or shelf.until < time.monotonic():
        rows = await db.execute(
            select(Startup).where(
                Startup.status == "researched",
                Startup.region.in_(policy.REGIONS),
                select(StartupContact.id).where(StartupContact.startup_id == Startup.id).exists(),
            )
        )
        found = list(rows.scalars().all())
        for s in found:
            db.expunge(s)
        shelf = _Shelf(found)
        request.app.state.intro_shelf = shelf
    return shelf


@router.get("/preview")
async def preview(
    request: Request,
    role: str = Query("", max_length=80),
    region: str = Query("", max_length=10),
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> IntroPreviewOut:
    """A few startups that suit a role, for someone who has not signed up. What the startups say
    about themselves in public, and never an address or a person's name."""
    shelf = await _shelf(request, db)
    want = " ".join(role.lower().split())
    key = (want, region if region in policy.REGIONS else "")
    if len(want) >= 2 and key not in shelf.answers:
        scored = [
            (fit.score([want], None, s)[0], s)
            for s in shelf.startups
            if s.one_liner and key[1] in ("", s.region)
        ]
        scored.sort(key=lambda x: (-x[0], x[1].name))
        if len(shelf.answers) >= MAX_ANSWERS:
            shelf.answers.clear()
        shelf.answers[key] = [_preview(s, want) for points, s in scored[:3] if points > 0]
    return IntroPreviewOut(
        open=settings.founder_intro_enabled,
        label=reach_label(len(shelf.startups)),
        matches=shelf.answers.get(key, []),
    )


def _preview(s: Startup, role: str) -> IntroPreviewStartup:
    openings = fit.openings_for([role], s)
    return IntroPreviewStartup(
        name=template.clean_public(s.name, 80),
        one_liner=textwrap.shorten(template.clean_public(s.one_liner, 500), 140, placeholder="…"),
        country=s.country,
        opening=template.clean_public(openings[0]["title"]) if openings else None,
        hiring=bool((s.research or {}).get("hiring")),
    )


# --------------------------------------------------------------------- the person's own


class IntroDraft(BaseModel):
    id: uuid.UUID
    startup: str
    website: str
    one_liner: str
    country: str | None
    opening: str | None
    opening_url: str | None
    why: list[str]
    to: str  # "Grace Hopper, CTO" or "The Acme team"
    subject: str
    body: str
    status: str  # drafted | sending
    reason: str | None  # why the last try did not go


class IntroSent(BaseModel):
    id: uuid.UUID
    startup: str
    website: str
    to: str
    address: str
    subject: str
    body: str
    sent_at: datetime
    state: str  # sent | replied | declined | bounced
    replied_at: datetime | None


class IntroOut(BaseModel):
    has_cv: bool
    role: str
    mailbox: str | None  # the address it goes from, when connected and working
    draft: IntroDraft | None
    next_at: datetime | None  # when the next one is free; null: now
    drafts_left: int  # how many more times "someone else" can be asked for this week
    sent: list[IntroSent]


def _to(s: Startup, c: StartupContact) -> str:
    if c.kind == "person" and c.name:
        return template.clean_public(", ".join(x for x in (c.name, c.title) if x), 160)
    return f"The {template.clean_public(s.name, 80)} team"


async def _state(
    db: AsyncSession, user: User, settings: Settings, now: datetime, note: Note | None = None
) -> IntroOut:
    note = note or await NotesRepo(db, user.id).get()
    conn = await mailbox.get(db, user.id)
    works = conn is not None and conn.status == "connected" and bool(conn.token_encrypted)
    rows = (
        await db.execute(
            select(HuntTarget, Startup, StartupContact)
            .join(Startup, Startup.id == HuntTarget.startup_id)
            .join(StartupContact, StartupContact.id == HuntTarget.contact_id)
            .where(
                HuntTarget.user_id == user.id,
                HuntTarget.source == engine.INTRO,
                HuntTarget.sent_at.is_not(None) | HuntTarget.status.in_(("drafted", "sending")),
            )
            .order_by(HuntTarget.created_at.desc())
            .limit(50)
        )
    ).all()
    draft = None
    sent = []
    for t, s, c in rows:
        if t.sent_at is None:
            opening = (t.openings or [{}])[0]
            draft = draft or IntroDraft(
                id=t.id,
                startup=s.name,
                website=s.website,
                one_liner=template.clean_public(s.one_liner or "", 300),
                country=s.country,
                opening=opening.get("title") or None,
                opening_url=opening.get("url") or None,
                why=t.fit_reasons,
                to=_to(s, c),
                subject=t.subject,
                body=t.body,
                status=t.status,
                reason=t.reason,
            )
        else:
            sent.append(
                IntroSent(
                    id=t.id,
                    startup=s.name,
                    website=s.website,
                    to=_to(s, c),
                    address=c.email,
                    subject=t.subject,
                    body=t.body,
                    sent_at=t.sent_at,
                    state="bounced" if t.status == "failed" else t.status,
                    replied_at=t.replied_at if t.reply_kind != "bounce" else None,
                )
            )
    return IntroOut(
        has_cv=bool(note and note.content.strip()),
        role=note.role if note else "",
        mailbox=conn.address if conn is not None and works else None,
        draft=draft,
        next_at=await intro.next_at(db, user.id, settings, now),
        drafts_left=await intro.drafts_left(db, user.id, settings, now),
        sent=sent,
    )


@router.get("")
async def read(
    user: User = Depends(allowed),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> IntroOut:
    return await _state(db, user, settings, now)


class DraftIn(BaseModel):
    role: str = Field(min_length=2, max_length=80)
    regions: list[str] = Field(default_factory=list, max_length=4)  # empty: anywhere we write to
    another: bool = False  # give up the current one and find someone else


@router.post("/draft")
async def draft(
    body: DraftIn,
    user: User = Depends(allowed),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    llm: LlmProvider = Depends(get_writer),  # noqa: B008
) -> IntroOut:
    """Find a startup and write to it. The match is saved first with a plain message, so the
    founder is held for this person while the better one is being written, and a slow model loses
    nothing."""
    role = " ".join(body.role.split())
    if len(role) < 2 or template.has_placeholder(role):
        raise ApiError(422, "invalid_role", "Say which role you want.")
    if any(r not in policy.REGIONS for r in body.regions):
        raise ApiError(422, "invalid_region", "Regions can be us, eu, uk or africa.")
    await intro.lock(db, f"intro:{user.id}")
    note = await NotesRepo(db, user.id).get()
    if note is None or not note.content.strip():
        raise ApiError(409, "no_cv", "Add your CV first.")
    old = await intro.current(db, user.id)
    if old is not None and (old.status == "sending" or not body.another):
        return await _state(db, user, settings, now, note)
    if await intro.next_at(db, user.id, settings, now) is not None:
        raise ApiError(409, "week_used", "You have sent this week's introduction.")
    if await intro.drafts_left(db, user.id, settings, now) <= 0:
        raise ApiError(409, "no_drafts_left", "That is all the matches for this week.")
    if await intro.written_today(db, now) >= settings.founder_intro_daily_drafts:
        raise ApiError(503, "busy_today", "We are at our limit for today. Try again tomorrow.")
    row = await facts_mod.get(db, user.id)
    cv = note.content
    facts: dict[str, Any] = (row.data if row else None) or facts_mod.guess(
        cv, user.email, user.full_name
    )
    found = await intro.pick(
        db,
        user.id,
        role=role,
        regions=body.regions or list(policy.REGIONS),
        facts=facts,
        settings=settings,
        now=now,
    )
    if found is None:
        raise ApiError(404, "no_match", "No startup to suggest right now. Try another role.")
    if old is not None:
        old.status, old.reason = "skipped", intro.CHANGED
    note.role = role
    name = (user.full_name or (facts.get("contact") or {}).get("name") or "").strip()
    s, c = found.startup, found.contact
    subject, middle = intro.plain(s, role=role, facts=facts)
    first = intro.wrap(middle, s, c, name)
    t = HuntTarget(
        id=uuid.uuid4(),
        user_id=user.id,
        startup_id=s.id,
        contact_id=c.id,
        step=1,
        fit=found.fit,
        fit_reasons=found.why,
        openings=fit.openings_for([role], s),
        subject=subject[:300],
        body=first,
        source=engine.INTRO,
        status="drafted",
        created_at=now,
    )
    db.add(t)
    await db.commit()  # lets go of the lock and the connection while the model writes
    better = await intro.write(llm, s, role=role, cv=cv, facts=facts)
    if better is not None:
        fresh = await db.get(HuntTarget, t.id, with_for_update=True, populate_existing=True)
        if fresh is not None and fresh.status == "drafted" and fresh.body == first:
            fresh.subject, fresh.body = better[0], intro.wrap(better[1], s, c, name)
        await db.commit()
    return await _state(db, user, settings, now)


class IntroEdit(BaseModel):
    subject: str = Field(min_length=1, max_length=300)
    body: str = Field(min_length=1, max_length=4000)


async def _mine(db: AsyncSession, user: User, tid: uuid.UUID, edit: IntroEdit) -> HuntTarget:
    """The person's own draft, with their latest wording in it."""
    t = await db.get(HuntTarget, tid, with_for_update=True, populate_existing=True)
    if t is None or t.user_id != user.id or t.source != engine.INTRO:
        raise ApiError(404, "not_found", "Not found.")
    if t.status != "drafted":
        raise ApiError(409, "locked", "That message has already gone.")
    subject, body = " ".join(edit.subject.split()), edit.body.strip()
    if not subject or not body:
        raise ApiError(422, "empty", "Write a subject and a message.")
    t.subject, t.body = subject, body
    return t


@router.put("/{tid}")
async def save(
    tid: uuid.UUID,
    body: IntroEdit,
    user: User = Depends(allowed),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> IntroOut:
    await _mine(db, user, tid, body)
    await db.commit()
    return await _state(db, user, settings, now)


@router.post("/{tid}/send")
async def send(
    tid: uuid.UUID,
    body: IntroEdit,
    user: User = Depends(allowed),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    maker: async_sessionmaker[AsyncSession] = Depends(get_sessionmaker),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
    adapter: MailboxAdapter = Depends(get_mailbox_adapter),  # noqa: B008
) -> IntroOut:
    """Send it now, exactly as the person left it, from their own mailbox with their CV."""
    await intro.lock(db, f"intro:{user.id}")
    t = await _mine(db, user, tid, body)
    if template.has_placeholder(t.subject) or template.has_placeholder(t.body):
        raise ApiError(409, "unfilled", "Fill in the {{blanks}} first.")
    if await intro.next_at(db, user.id, settings, now) is not None:
        raise ApiError(409, "week_used", "You have sent this week's introduction.")
    conn = await mailbox.get(db, user.id)
    if conn is None or conn.status != "connected" or not conn.token_encrypted:
        await db.commit()  # keeps their wording while they go and connect it
        raise ApiError(409, "mailbox_not_connected", "Connect your email first.")
    if await engine.paused(db, user.id):
        raise ApiError(409, "paused", "You paused outreach. Resume it to send this.")
    contact = await db.get(StartupContact, t.contact_id)
    startup = await db.get(Startup, t.startup_id)
    if contact is None or startup is None:
        raise ApiError(404, "not_found", "That startup is no longer listed.")
    if switches.blocked(
        await switches.active(db), "hunt", adapter.name
    ) or not outbox.dispatch_allowed(settings, "hunt", adapter.real, contact.email):
        await db.commit()
        raise ApiError(
            503, "sending_off", "Sending is switched off right now. Your message is saved."
        )
    await intro.lock(db, f"intro-to:{contact.email.lower()}")
    if (
        policy.may_write_to(
            startup.region, contact.email, startup.domain, any_address=settings.outreach_any_address
        )
        or await engine.suppressed(db, user.id, contact.email)
        or await intro.resting(db, user.id, startup, contact, settings, now)
    ):
        t.status, t.reason = "skipped", intro.RESTING
        await db.commit()
        raise ApiError(
            409, "resting", f"{startup.name} isn't taking messages right now. Pick another."
        )
    parcel = await engine.claim(db, t, conn, contact.email, settings, user.full_name or "", now)
    outcome = await engine.deliver(maker, parcel, adapter, now)
    if outcome == "failed":
        failed = await db.get(HuntTarget, tid, with_for_update=True, populate_existing=True)
        assert failed is not None
        why = failed.reason or "Your mailbox refused it."
        failed.status = "drafted"
        await db.commit()
        raise ApiError(409, "not_sent", f"It did not go. {why}")
    db.expire_all()
    await db.refresh(user)
    return await _state(db, user, settings, now)
