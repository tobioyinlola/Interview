"""Marketing emails: who gets one, when, and what came of it.

A campaign is sent once (to a segment, at a time) or is switched on for a stage, so that each person
gets it once, when they reach the stage. Whichever it is:
  * nobody who unsubscribed is written to, and every email carries a one-click way to stop;
  * the row for a person is written before the email goes, so a crash can lose one, never repeat it;
  * a day's total is capped, so marketing never uses up what sign-up and password emails need;
  * the stage emails leave a person at least two days of quiet between them."""

import asyncio
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any
from urllib.parse import urlencode

from sqlalchemy import and_, exists, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.adapters.email import EmailMessage, EmailSender
from app.config import Settings
from app.models import EmailCampaign, EmailCampaignSend, Segment, User
from app.services import email_templates, segments

BATCH = 40  # emails in one go; the next go is a minute later
PACE = 0.6  # seconds between two: Resend takes two a second
QUIET = timedelta(days=2)  # between two stage emails to the same person
LIVE = ("scheduled", "sending", "on")


@dataclass(frozen=True)
class Stage:
    key: str
    label: str
    when: str  # said with the number of days in it
    days: int
    until: int  # days after which it is too late to be worth sending
    field: str  # what the days count
    also: tuple[tuple[str, str, Any], ...]
    subject: str
    preheader: str
    heading: str
    body: str
    cta_label: str
    cta_url: str

    def rules(self, days: int | None) -> dict[str, Any]:
        n = self.days if days is None else days
        found = [
            {"field": self.field, "op": ">=", "value": n},
            {"field": self.field, "op": "<=", "value": n + self.until},
            *({"field": f, "op": op, "value": v} for f, op, v in self.also),
        ]
        return {"match": "all", "conditions": found}


# In the order a person meets them. The words are a start: the owner changes them.
STAGES: tuple[Stage, ...] = (
    Stage(
        "first_steps", "First steps", "days after joining", 1, 6, "signed_up_days",
        (("autoapply_on", "is", False),),
        "{first_name}, three steps to your first application",
        "Your CV, your roles, and we do the rest.",
        "Let's get your first application out",
        "Hi {first_name},\n\nSetting up takes a few minutes, and then the job hunt runs for "
        "you.\n\n"
        "- Add your CV: we read it once and use only what is in it.\n"
        "- Say what you want: the roles, the countries and the pay.\n"
        "- Switch on Auto-Apply: watch each application go out.",
        "Finish setting up", "/auto-apply",
    ),
    Stage(
        "no_cv", "No CV yet", "days after joining", 3, 27, "signed_up_days",
        (("has_cv", "is", False),),
        "Your CV is the only thing missing",
        "Upload it once and we can start looking.",
        "Add your CV and we can start",
        "Hi {first_name},\n\nWe can't apply for you without a CV. Upload the one you have, in "
        "Word or "
        "PDF. It doesn't need to be perfect.",
        "Upload my CV", "/auto-apply",
    ),
    Stage(
        "not_started", "Has a CV, not applying", "days after joining", 4, 40, "signed_up_days",
        (("has_cv", "is", True), ("autoapply_on", "is", False)),
        "You're one switch away, {first_name}",
        "Your CV is in. Turn on Auto-Apply.",
        "Your CV is ready to go out",
        "Hi {first_name},\n\nYour CV is in, but nothing is being sent yet. Choose your roles "
        "and switch "
        "on Auto-Apply. You can pause it whenever you like.",
        "Turn on Auto-Apply", "/auto-apply",
    ),
    Stage(
        "applying", "Applications going out", "days after joining", 5, 60, "signed_up_days",
        (("applications", ">=", 3),),
        "Your applications are going out",
        "See where each one went, and what needs you.",
        "Here's how to get more from them",
        "Hi {first_name},\n\nApplications are going out in your name.\n\n"
        "- Answer what is waiting: some forms ask things only you know.\n"
        "- Check your inbox: employers reply to you directly.\n"
        "- Keep your CV fresh: a new project or skill helps every one after it.",
        "See my applications", "/auto-apply/applications",
    ),
    Stage(
        "invite", "Happy enough to share", "days after joining", 10, 80, "signed_up_days",
        (("applications", ">=", 5), ("invited_friends", "=", 0)),
        "Know someone else who's job hunting?",
        "Send them your link.",
        "Bring a friend along",
        "Hi {first_name},\n\nIf RoleQuiver is saving you time, a friend who is looking might "
        "like it "
        "too. Your invite page has a link that is yours.",
        "Get my link", "/invite",
    ),
    Stage(
        "quiet", "Gone quiet", "days without a visit", 7, 14, "days_inactive",
        (),
        "Still looking, {first_name}?",
        "New jobs have come in since your last visit.",
        "Pick up where you left off",
        "Hi {first_name},\n\nIt's been a little while. New jobs come in every day, and your "
        "settings are "
        "just as you left them.",
        "Open RoleQuiver", "/",
    ),
    Stage(
        "win_back", "Gone for a while", "days without a visit", 30, 60, "days_inactive",
        (),
        "Should we keep looking for you?",
        "Come back any time. Your account is still here.",
        "Your account is still here",
        "Hi {first_name},\n\nIf you found a job, congratulations! If you're still looking, "
        "everything you "
        "set up is waiting for you.",
        "Carry on", "/",
    ),
)  # fmt: skip
STAGE = {s.key: s for s in STAGES}


def clean(raw: dict[str, Any]) -> dict[str, Any]:
    """What the owner wrote, checked; ValueError in plain words if something is wrong."""

    def text(key: str, most: int, need: str | None = None) -> str:
        v = str(raw.get(key) or "").strip()
        if need and not v:
            raise ValueError(need)
        if len(v) > most:
            raise ValueError(f"Keep the {key.replace('_', ' ')} under {most} characters.")
        return v

    out: dict[str, Any] = {
        "subject": text("subject", 150, "Write a subject."),
        "preheader": text("preheader", 150),
        "heading": text("heading", 120, "Write a headline."),
        "body": text("body", 6000, "Write the message."),
        "cta_label": text("cta_label", 40) or None,
        "cta_url": text("cta_url", 300) or None,
        "segment_id": raw.get("segment_id"),
        "stage": raw.get("stage") or None,
        "after_days": None,
    }
    out["name"] = text("name", 80) or out["subject"][:80]
    if bool(out["cta_label"]) != bool(out["cta_url"]):
        raise ValueError("A button needs both words and a place to go.")
    url = out["cta_url"]
    if url and (not url.startswith(("/", "https://")) or url.startswith("//") or " " in url):
        raise ValueError("The button must go to a page here (/jobs) or an https:// address.")
    if out["stage"]:
        stage = STAGE.get(out["stage"])
        if stage is None:
            raise ValueError("Choose one of the stages.")
        days = raw.get("after_days")
        days = stage.days if days is None else int(days)
        if not 0 <= days <= 365:
            raise ValueError("Choose between 0 and 365 days.")
        out["after_days"] = days
    return out


def link(settings: Settings, path: str) -> str:
    return settings.web_origin.rstrip("/") + path


def target(settings: Settings, c: EmailCampaign) -> str:
    """Where the button really goes, marked so visits from it can be told apart."""
    url = c.cta_url or "/"
    full = url if url.startswith("https://") else link(settings, url)
    if not full.startswith(settings.web_origin):
        return full
    tail = urlencode({"utm_source": "email", "utm_campaign": segments_slug(c.name)})
    return f"{full}{'&' if '?' in full else '?'}{tail}"


def segments_slug(name: str) -> str:
    return "-".join("".join(ch if ch.isalnum() else " " for ch in name.lower()).split())[:60]


def message(
    settings: Settings,
    c: EmailCampaign,
    to: str,
    name: str | None,
    send_id: uuid.UUID | None = None,
) -> EmailMessage:
    """The email as this person gets it. Without a send (a preview or a test) its button goes
    straight there and its unsubscribe link changes nothing."""
    brand = email_templates.Brand(
        web_origin=settings.web_origin, support_email=settings.support_email
    )
    button = None
    if c.cta_label and c.cta_url:
        path = f"/api/mail/{send_id}/open" if send_id else ""
        button = (c.cta_label, link(settings, path) if path else target(settings, c))
    return email_templates.marketing(
        brand,
        to,
        name,
        subject=c.subject,
        preheader=c.preheader,
        heading=c.heading,
        body=c.body,
        button=button,
        stop_url=link(settings, f"/api/mail/{send_id or 'sample'}/stop"),
    )


# ---------------------------------------------------------------------------------- who


async def _who(db: AsyncSession, c: EmailCampaign, now: datetime) -> Any:
    """The test a person must pass to get this one, whether or not they already had it."""
    tests = [User.marketing_ok.is_(True)]
    if c.stage:
        tests.append(segments.where(STAGE[c.stage].rules(c.after_days), now))
    if c.segment_id is not None:
        seg = await db.get(Segment, c.segment_id)
        if seg is not None:
            tests.append(segments.where(seg.rules, now))
    return and_(*tests)


async def audience(db: AsyncSession, c: EmailCampaign, now: datetime) -> int:
    q = select(func.count()).select_from(User).where(await _who(db, c, now))
    return int((await db.execute(q)).scalar() or 0)


async def _next(db: AsyncSession, c: EmailCampaign, now: datetime, limit: int) -> list[User]:
    had = exists().where(
        EmailCampaignSend.campaign_id == c.id, EmailCampaignSend.user_id == User.id
    )
    q = select(User).where(await _who(db, c, now), ~had)
    if c.stage:
        q = q.where(
            ~exists().where(
                EmailCampaignSend.user_id == User.id, EmailCampaignSend.sent_at > now - QUIET
            )
        )
    return list((await db.execute(q.order_by(User.created_at).limit(limit))).scalars())


async def sent_today(db: AsyncSession, now: datetime) -> int:
    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    q = select(func.count()).where(EmailCampaignSend.sent_at >= start)
    return int((await db.execute(q)).scalar() or 0)


async def stats(db: AsyncSession, ids: list[uuid.UUID]) -> dict[uuid.UUID, dict[str, int]]:
    s = EmailCampaignSend
    rows = await db.execute(
        select(
            s.campaign_id,
            func.count().filter(s.status == "sent"),
            func.count().filter(s.status == "failed"),
            func.count(s.clicked_at),
            func.count(s.unsubscribed_at),
        )
        .where(s.campaign_id.in_(ids))
        .group_by(s.campaign_id)
    )
    return {
        r[0]: {"sent": r[1], "failed": r[2], "clicked": r[3], "unsubscribed": r[4]} for r in rows
    }


# ---------------------------------------------------------------------------------- sending


async def waiting(db: AsyncSession, now: datetime) -> bool:
    """Is there any campaign that could have something to send?"""
    q = select(EmailCampaign.id).where(
        EmailCampaign.status.in_(LIVE),
        (EmailCampaign.send_at.is_(None)) | (EmailCampaign.send_at <= now),
    )
    return (await db.execute(q.limit(1))).first() is not None


async def run(
    maker: async_sessionmaker[AsyncSession],
    settings: Settings,
    sender: EmailSender,
    now: datetime,
    *,
    pace: float = PACE,
) -> int:
    """Send what is due. Returns how many went out."""
    async with maker() as db:
        # an email a stopped worker left half-way: it may have gone, so it is never sent again
        await db.execute(
            update(EmailCampaignSend)
            .where(
                EmailCampaignSend.status == "sending",
                EmailCampaignSend.sent_at < now - timedelta(minutes=15),
            )
            .values(status="failed")
        )
        await db.commit()
        cap = settings.marketing_daily_cap
        left = BATCH if cap <= 0 else min(BATCH, cap - await sent_today(db, now))
        found = (
            await db.execute(
                select(EmailCampaign.id)
                .where(
                    EmailCampaign.status.in_(LIVE),
                    (EmailCampaign.send_at.is_(None)) | (EmailCampaign.send_at <= now),
                )
                # what the owner sent by hand goes before the automatic ones
                .order_by(EmailCampaign.stage.is_not(None), EmailCampaign.created_at)
            )
        ).scalars()
        ids = list(found)
    gone = 0
    for cid in ids:
        if left <= 0:
            break
        async with maker() as db:
            c = await db.get(EmailCampaign, cid)
            if c is None or c.status not in LIVE or c.segment_lost:
                continue
            if c.status == "scheduled":
                c.status, c.started_at = "sending", now
            people = await _next(db, c, now, left)
            if not people and c.status == "sending":
                c.status, c.finished_at = "done", now
            await db.commit()
            todo = [(u.id, u.email, u.full_name) for u in people]
        for uid, email, name in todo:
            async with maker() as db:
                c = await db.get(EmailCampaign, cid)
                u = await db.get(User, uid)
                if c is None or c.status not in ("sending", "on"):
                    break  # paused or stopped while it was going out
                if u is None or not u.marketing_ok:
                    continue
                sid = (
                    await db.execute(
                        insert(EmailCampaignSend)
                        .values(
                            id=uuid.uuid4(),
                            campaign_id=cid,
                            user_id=uid,
                            status="sending",
                            sent_at=now,
                        )
                        .on_conflict_do_nothing()
                        .returning(EmailCampaignSend.id)
                    )
                ).scalar()
                await db.commit()
                if sid is None:
                    continue
                m = message(settings, c, email, name, sid)
            ok = await sender.send(m)
            async with maker() as db:
                await db.execute(
                    update(EmailCampaignSend)
                    .where(EmailCampaignSend.id == sid)
                    .values(status="failed" if ok is False else "sent")
                )
                await db.commit()
            gone += 1
            left -= 1
            await asyncio.sleep(pace)
    return gone
