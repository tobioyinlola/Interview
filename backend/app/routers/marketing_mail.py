"""Marketing emails: writing, previewing, testing, sending and following them in the back office,
and the two links inside each email (its button, and the way to stop them)."""

import html
import uuid
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, Response
from fastapi.responses import HTMLResponse, RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.adapters.email import EmailSender
from app.config import Settings, get_settings
from app.db import get_db
from app.deps import current_user, get_email_sender, require_admin
from app.errors import ApiError
from app.models import EmailCampaign, EmailCampaignSend, Segment, User
from app.routers.admin import get_admin_db
from app.routers.autoapply import get_now
from app.services import marketing_mail as mm
from app.services.events import record_from

admin_router = APIRouter(prefix="/api/admin/marketing/emails", tags=["admin"])
public_router = APIRouter(prefix="/api/mail", tags=["mail"])
account_router = APIRouter(prefix="/api/account", tags=["account"])

Status = Literal["draft", "scheduled", "sending", "done", "on", "paused", "cancelled"]


class MailCampaignIn(BaseModel):
    name: str = Field(default="", max_length=80)
    stage: str | None = None
    after_days: int | None = None
    segment_id: uuid.UUID | None = None
    subject: str = Field(max_length=150)
    preheader: str = Field(default="", max_length=150)
    heading: str = Field(max_length=120)
    body: str = Field(max_length=6000)
    cta_label: str | None = Field(default=None, max_length=40)
    cta_url: str | None = Field(default=None, max_length=300)


class MailCampaignOut(BaseModel):
    id: uuid.UUID
    name: str
    stage: str | None
    after_days: int | None
    segment_id: uuid.UUID | None
    subject: str
    preheader: str
    heading: str
    body: str
    cta_label: str | None
    cta_url: str | None
    status: Status
    audience_label: str
    audience: int  # who it would go to if it went now, unsubscribed people left out
    problem: str | None
    send_at: datetime | None
    started_at: datetime | None
    finished_at: datetime | None
    updated_at: datetime
    sent: int
    failed: int
    clicked: int
    unsubscribed: int


class MailStageOut(BaseModel):
    key: str
    label: str
    when: str
    days: int
    subject: str
    preheader: str
    heading: str
    body: str
    cta_label: str
    cta_url: str


class MailCampaignListOut(BaseModel):
    items: list[MailCampaignOut]
    stages: list[MailStageOut]
    sent_today: int
    daily_cap: int  # 0: no limit
    subscribed: int  # people who said yes to marketing emails
    ready: bool  # the email provider is set up


class MailCampaignPreviewOut(BaseModel):
    subject: str
    html: str
    text: str
    audience: int


class MailStartIn(BaseModel):
    at: datetime | None = None


class MailSendOut(BaseModel):
    email: str
    status: str
    sent_at: datetime
    clicked: bool
    unsubscribed: bool


def _bad(message: str) -> ApiError:
    return ApiError(422, "invalid", message)


def _cleaned(body: MailCampaignIn) -> dict[str, object]:
    try:
        return mm.clean(body.model_dump())
    except ValueError as e:
        raise _bad(str(e)) from e


async def _get(db: AsyncSession, campaign_id: uuid.UUID) -> EmailCampaign:
    c = await db.get(EmailCampaign, campaign_id)
    if c is None:
        raise ApiError(404, "not_found", "Not found.")
    return c


async def _out(
    db: AsyncSession, c: EmailCampaign, now: datetime, n: dict[str, int] | None = None
) -> MailCampaignOut:
    n = n if n is not None else (await mm.stats(db, [c.id])).get(c.id, {})
    seg = await db.get(Segment, c.segment_id) if c.segment_id else None
    stage = mm.STAGE.get(c.stage or "")
    who = seg.name if seg else "Everyone"
    if stage:
        who = f"{stage.label}: {c.after_days} {stage.when}" + (f", {seg.name}" if seg else "")
    return MailCampaignOut(
        **{
            k: getattr(c, k)
            for k in (
                "id",
                "name",
                "stage",
                "after_days",
                "segment_id",
                "subject",
                "preheader",
                "heading",
                "body",
                "cta_label",
                "cta_url",
                "status",
                "send_at",
                "started_at",
                "finished_at",
                "updated_at",
            )
        },  # fmt: skip
        audience_label=who,
        audience=0 if c.segment_lost else await mm.audience(db, c, now),
        problem="Its segment was deleted. Choose who gets it." if c.segment_lost else None,
        sent=n.get("sent", 0),
        failed=n.get("failed", 0),
        clicked=n.get("clicked", 0),
        unsubscribed=n.get("unsubscribed", 0),
    )


@admin_router.get("")
async def list_campaigns(
    _: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> MailCampaignListOut:
    rows = list(
        (
            await db.execute(
                select(EmailCampaign).order_by(EmailCampaign.updated_at.desc()).limit(200)
            )
        ).scalars()
    )
    stats = await mm.stats(db, [c.id for c in rows])
    out = await db.execute(select(User.id).where(User.marketing_ok.is_(True)))
    return MailCampaignListOut(
        items=[await _out(db, c, now, stats.get(c.id, {})) for c in rows],
        stages=[
            MailStageOut(**{k: getattr(s, k) for k in MailStageOut.model_fields}) for s in mm.STAGES
        ],
        sent_today=await mm.sent_today(db, now),
        daily_cap=max(0, settings.marketing_daily_cap),
        subscribed=len(out.all()),
        ready=bool(settings.resend_api_key.get_secret_value() and settings.email_from),
    )


@admin_router.post("/preview")
async def preview(
    body: MailCampaignIn,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> MailCampaignPreviewOut:
    """The email exactly as it would arrive, before anything is saved, and how many would get it."""
    c = EmailCampaign(**_cleaned(body))
    m = mm.message(settings, c, admin.email, admin.full_name or "Ada")
    return MailCampaignPreviewOut(
        subject=m.subject, html=m.html, text=m.text, audience=await mm.audience(db, c, now)
    )


@admin_router.post("", status_code=201)
async def create(
    body: MailCampaignIn,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> MailCampaignOut:
    c = EmailCampaign(**_cleaned(body), created_at=now, updated_at=now)
    if c.segment_id and await db.get(Segment, c.segment_id) is None:
        raise _bad("That segment no longer exists.")
    db.add(c)
    await db.commit()
    await record_from(db, "admin.email_campaign_created", actor_id=admin.id, campaign=c.name)
    return await _out(db, c, now)


@admin_router.put("/{campaign_id}")
async def edit(
    campaign_id: uuid.UUID,
    body: MailCampaignIn,
    _: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> MailCampaignOut:
    c = await _get(db, campaign_id)
    if c.status not in ("draft", "scheduled", "paused"):
        raise ApiError(409, "not_editable", "Pause it first, or make a copy to change.")
    new = _cleaned(body)
    if c.started_at is not None and bool(new["stage"]) != bool(c.stage):
        raise _bad("It has already gone to people, so its kind can't change. Make a copy.")
    for k, v in new.items():
        setattr(c, k, v)
    if c.segment_id and await db.get(Segment, c.segment_id) is None:
        raise _bad("That segment no longer exists.")
    c.segment_lost, c.updated_at = False, now
    await db.commit()
    return await _out(db, c, now)


@admin_router.delete("/{campaign_id}", status_code=204)
async def remove(
    campaign_id: uuid.UUID,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
) -> None:
    """Only one that never went to anybody: the links in a sent email must keep working."""
    c = await _get(db, campaign_id)
    if c.started_at is not None:
        raise ApiError(409, "already_sent", "It has gone to people, so it is kept.")
    name = c.name
    await db.delete(c)
    await db.commit()
    await record_from(db, "admin.email_campaign_deleted", actor_id=admin.id, campaign=name)


@admin_router.post("/{campaign_id}/test")
async def send_test(
    campaign_id: uuid.UUID,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    sender: EmailSender = Depends(get_email_sender),  # noqa: B008
) -> dict[str, str]:
    """Send it to yourself, and nobody else."""
    c = await _get(db, campaign_id)
    ok = await sender.send(mm.message(settings, c, admin.email, admin.full_name))
    if ok is False:
        raise ApiError(502, "email_failed", "The email could not be sent. Check Emails for why.")
    return {"to": admin.email}


@admin_router.post("/{campaign_id}/start")
async def start(
    campaign_id: uuid.UUID,
    body: MailStartIn,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> MailCampaignOut:
    """Send now, at a time, or (for a stage) switch on. Also carries on after a pause."""
    c = await _get(db, campaign_id)
    if c.status not in ("draft", "scheduled", "paused"):
        raise ApiError(409, "already_running", "It is already running or finished.")
    if c.segment_lost:
        raise _bad("Its segment was deleted. Choose who gets it first.")
    if body.at is not None and body.at.tzinfo is None:
        raise _bad("The time needs a time zone.")
    later = body.at if body.at is not None and body.at > now else None
    if c.stage:
        c.status = "on"
        c.started_at = c.started_at or now
    elif c.started_at is not None:
        c.status, later = "sending", None  # carrying on
    else:
        c.status = "scheduled"
    c.send_at, c.updated_at = later, now
    await db.commit()
    await record_from(db, "admin.email_campaign_started", actor_id=admin.id, campaign=c.name)
    return await _out(db, c, now)


@admin_router.post("/{campaign_id}/{action}")
async def change(
    campaign_id: uuid.UUID,
    action: Literal["pause", "stop", "copy"],
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> MailCampaignOut:
    c = await _get(db, campaign_id)
    if action == "copy":
        keep = ("stage", "after_days", "segment_id", "segment_lost", "subject", "preheader",
                "heading", "body", "cta_label", "cta_url")  # fmt: skip
        new = EmailCampaign(
            **{k: getattr(c, k) for k in keep},
            name=f"{c.name[:73]} (copy)",
            created_at=now,
            updated_at=now,
        )
        db.add(new)
        await db.commit()
        return await _out(db, new, now)
    if action == "pause" and c.status not in mm.LIVE:
        raise ApiError(409, "not_running", "It is not running.")
    if action == "stop" and c.status not in (*mm.LIVE, "paused"):
        raise ApiError(409, "not_running", "It is not running.")
    if action == "pause":
        c.status = "paused"
    else:
        c.status, c.finished_at = "cancelled", now
    c.updated_at = now
    await db.commit()
    await record_from(db, f"admin.email_campaign_{action}", actor_id=admin.id, campaign=c.name)
    return await _out(db, c, now)


@admin_router.get("/{campaign_id}/people")
async def people(
    campaign_id: uuid.UUID,
    _: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
) -> list[MailSendOut]:
    """Who it went to, newest first, and what they did."""
    s = EmailCampaignSend
    rows = await db.execute(
        select(User.email, s.status, s.sent_at, s.clicked_at, s.unsubscribed_at)
        .join(User, User.id == s.user_id)
        .where(s.campaign_id == campaign_id)
        .order_by(s.sent_at.desc())
        .limit(200)
    )
    return [
        MailSendOut(email=e, status=st, sent_at=at, clicked=bool(c), unsubscribed=bool(x))
        for e, st, at, c, x in rows
    ]


# ------------------------------------------------------------------ the links in the emails


def _page(title: str, words: str, form: str = "") -> HTMLResponse:
    return HTMLResponse(
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" '
        'content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1">'
        f"<title>{html.escape(title)}</title></head>"
        '<body style="margin:0;background:#F4F4F5;color:#1A1A1C;font-family:system-ui,sans-serif">'
        '<main style="max-width:420px;margin:15vh auto;padding:32px;background:#fff;'
        f'border-radius:16px"><h1 style="font-size:24px;margin:0 0 12px">{html.escape(title)}</h1>'
        f'<p style="line-height:1.6;margin:0 0 20px">{html.escape(words)}</p>'
        f"{form}</main></body></html>"
    )


async def _send(db: AsyncSession, send_id: str) -> EmailCampaignSend | None:
    try:
        return await db.get(EmailCampaignSend, uuid.UUID(send_id))
    except ValueError:
        return None


@public_router.get("/{send_id}/open", response_class=RedirectResponse, status_code=302)
async def follow(
    send_id: str,
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> Response:
    """The button in an email: counts the first use, then goes where the campaign says."""
    s = await _send(db, send_id)
    c = await db.get(EmailCampaign, s.campaign_id) if s else None
    if s is None or c is None:
        return RedirectResponse(settings.web_origin, 302)
    if s.clicked_at is None:
        s.clicked_at = now
        await db.commit()
    return RedirectResponse(mm.target(settings, c), 302, headers={"cache-control": "no-store"})


@public_router.get("/{send_id}/stop", response_class=HTMLResponse)
async def ask_to_stop(send_id: str) -> HTMLResponse:
    """A page with one button. Opening it changes nothing: mail scanners open every link."""
    return _page(
        "Stop marketing emails?",
        "You'll still get emails about your account, like password resets.",
        '<form method="post"><button style="font:inherit;font-weight:600;padding:12px 24px;'
        'border:0;border-radius:999px;background:#FF4D1F;color:#1A1A1C">Unsubscribe</button></form>',
    )


@public_router.post("/{send_id}/stop", response_class=HTMLResponse)
async def stop(
    send_id: str,
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> HTMLResponse:
    """That button, and the one mail apps show by themselves (RFC 8058)."""
    s = await _send(db, send_id)
    if s is not None:
        u = await db.get(User, s.user_id)
        if u is not None:
            u.marketing_ok = False
        s.unsubscribed_at = s.unsubscribed_at or now
        await db.commit()
    return _page("You're unsubscribed", "We won't send you marketing emails any more.")


class MarketingChoice(BaseModel):
    on: bool


@account_router.put("/marketing-emails")
async def choose(
    body: MarketingChoice,
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> MarketingChoice:
    u = await db.get(User, user.id)
    if u is not None:
        u.marketing_ok = body.on
        await db.commit()
    return body
