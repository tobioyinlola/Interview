"""Emails the platform sends on its own when something finishes or changes, from places that are
not a web request (the research and scoring jobs) or that act for someone else (telling an inviter a
friend joined). Everything here is best effort: a message that cannot be built or sent is logged and
dropped, and never breaks the work that triggered it."""

import logging
import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.adapters.email import EmailSender
from app.autoapply.clock import utcnow
from app.config import Settings
from app.models import (
    Company,
    Event,
    PracticeSession,
    Referral,
    Score,
    SupportMessage,
    SupportTicket,
    User,
)
from app.services import email_templates as emails
from app.services import plans
from app.services.names import first_name

log = logging.getLogger("app.notify")


class Notifier:
    def __init__(
        self,
        sf: async_sessionmaker[AsyncSession],
        settings: Settings,
        sender: EmailSender,
    ) -> None:
        self.sf = sf
        self.settings = settings
        self.sender = sender
        self.brand = emails.Brand(
            web_origin=settings.web_origin, support_email=settings.support_email
        )

    async def _send(self, build, *args) -> None:  # type: ignore[no-untyped-def]
        try:
            await self.sender.send(build(self.brand, *args))
        except Exception as exc:
            log.warning("notification not sent", extra={"fields": {"error": type(exc).__name__}})

    async def _user(self, user_id: uuid.UUID) -> User | None:
        async with self.sf() as db:
            return await db.get(User, user_id)

    async def brief_ready(self, company_id: uuid.UUID) -> None:
        try:
            async with self.sf() as db:
                company = await db.get(Company, company_id)
                user = await db.get(User, company.user_id) if company else None
            if company and user:
                await self._send(
                    emails.brief_ready, user.email, user.full_name, company.name, str(company.id)
                )
        except Exception as exc:
            log.warning("brief email failed", extra={"fields": {"error": type(exc).__name__}})

    async def review_ready(self, session_id: uuid.UUID) -> None:
        try:
            async with self.sf() as db:
                session = await db.get(PracticeSession, session_id)
                user = await db.get(User, session.user_id) if session else None
                n, avg = (
                    (
                        await db.execute(
                            select(func.count(), func.avg(Score.overall)).where(
                                Score.session_id == session_id
                            )
                        )
                    ).one()
                    if session
                    else (0, None)
                )
            if session and user and n:
                await self._send(
                    emails.review_ready,
                    user.email,
                    user.full_name,
                    str(session_id),
                    int(n),
                    round(float(avg)) if avg is not None else None,
                )
        except Exception as exc:
            log.warning("review email failed", extra={"fields": {"error": type(exc).__name__}})

    async def friend_joined(self, referrer_id: uuid.UUID, friend_id: uuid.UUID) -> None:
        """Tell an inviter that someone counted. When that completes a set, also say they earned
        free credits."""
        try:
            per = max(1, self.settings.referrals_per_reward)
            async with self.sf() as db:
                referrer = await db.get(User, referrer_id)
                friend = await db.get(User, friend_id)
                counted = int(
                    (
                        await db.execute(
                            select(func.count())
                            .select_from(Referral)
                            .where(
                                Referral.referrer_id == referrer_id, Referral.status == "counted"
                            )
                        )
                    ).scalar_one()
                )
            if referrer is None:
                return
            if counted % per == 0:
                await self._send(
                    emails.reward_earned, referrer.email, referrer.full_name, per,
                    self.settings.referral_reward_credits,
                )  # fmt: skip
            else:
                await self._send(
                    emails.friend_joined,
                    referrer.email,
                    referrer.full_name,
                    first_name(friend.full_name) if friend else None,
                    counted % per,
                    per,
                    self.settings.referral_reward_credits,
                )
        except Exception as exc:
            log.warning("friend email failed", extra={"fields": {"error": type(exc).__name__}})

    async def trial_used(self, user_id: uuid.UUID) -> None:
        """Once, when the free interview is used up and nothing is left."""
        try:
            async with self.sf() as db:
                user = await db.get(User, user_id)
                already = (
                    await db.execute(
                        select(func.count())
                        .select_from(Event)
                        .where(
                            Event.user_id == user_id,
                            Event.kind == "email.sent",
                            Event.data["email_kind"].astext == "trial_used",
                        )
                    )
                ).scalar_one()
            if user and not already:
                await self._send(
                    emails.trial_used,
                    user.email,
                    user.full_name,
                )
        except Exception as exc:
            log.warning("trial email failed", extra={"fields": {"error": type(exc).__name__}})

    async def wallet_low(self, user_id: uuid.UUID, left: int) -> bool:
        """Credits are running out. True when the email went out."""
        user = await self._user(user_id)
        if user is None:
            return False
        try:
            async with self.sf() as db:
                today = await plans.today_for(db, user_id, utcnow())
                free = await plans.free_today(db, user_id, today, self.settings)
            await self.sender.send(
                emails.wallet_low(self.brand, user.email, user.full_name, left, free)
            )
        except Exception as exc:
            log.warning("wallet email failed", extra={"fields": {"error": type(exc).__name__}})
            return False
        return True

    async def needs_you(self, user_id: uuid.UUID, what: emails.Waiting) -> bool:
        """Applications wait for something only the person can do. True when the email went out."""
        user = await self._user(user_id)
        if user is None or not what:
            return False
        try:
            await self.sender.send(emails.needs_you(self.brand, user.email, user.full_name, what))
        except Exception as exc:
            log.warning("waiting email failed", extra={"fields": {"error": type(exc).__name__}})
            return False
        return True

    async def code_needed(
        self, user_id: uuid.UUID, application_id: str, title: str, company: str
    ) -> bool:
        """An employer takes one application only with a code it emailed. True when we said so."""
        user = await self._user(user_id)
        if user is None:
            return False
        try:
            await self.sender.send(
                emails.code_needed(
                    self.brand, user.email, user.full_name, application_id, title, company
                )
            )
        except Exception as exc:
            log.warning("code email failed", extra={"fields": {"error": type(exc).__name__}})
            return False
        return True

    async def free_days_over(self, user_id: uuid.UUID, credits: int) -> bool:
        """The free days have ended. True when the email went out."""
        user = await self._user(user_id)
        if user is None:
            return False
        try:
            await self.sender.send(
                emails.free_days_over(
                    self.brand,
                    user.email,
                    user.full_name,
                    self.settings.free_application_days,
                    credits,
                    self.settings.referrals_per_reward,
                    self.settings.referral_reward_credits,
                )
            )
        except Exception as exc:
            log.warning("free days email failed", extra={"fields": {"error": type(exc).__name__}})
            return False
        return True

    async def outreach_approved(self, user_id: uuid.UUID) -> None:
        user = await self._user(user_id)
        if user:
            await self._send(emails.outreach_approved, user.email, user.full_name)

    async def interviews_approved(self, user_id: uuid.UUID) -> None:
        user = await self._user(user_id)
        if user:
            await self._send(
                emails.interviews_approved,
                user.email,
                user.full_name,
                self.settings.interview_max_minutes,
            )

    async def credit_granted(self, user_id: uuid.UUID, count: int, reason: str | None) -> None:
        user = await self._user(user_id)
        if user:
            await self._send(emails.credit_granted, user.email, user.full_name, count, reason)

    # ---- support

    def _support_recipients(self) -> list[str]:
        raw = self.settings.support_email or self.settings.admin_emails
        return [e.strip() for e in raw.split(",") if e.strip()][:10]

    async def support_opened(self, ticket_id: uuid.UUID) -> None:
        """Tell the support list that someone wrote in; the thread lives in the back office."""
        try:
            async with self.sf() as db:
                ticket = await db.get(SupportTicket, ticket_id)
                user = await db.get(User, ticket.user_id) if ticket and ticket.user_id else None
                first = (
                    await db.execute(
                        select(SupportMessage.body)
                        .where(SupportMessage.ticket_id == ticket_id)
                        .order_by(SupportMessage.created_at)
                        .limit(1)
                    )
                ).scalar_one_or_none()
            sender = user.email if user else ticket.guest_email if ticket else None
            if ticket is None or sender is None:
                return
            platform = str((ticket.context or {}).get("platform") or "")
            for to in self._support_recipients():
                await self._send(
                    emails.support_new,
                    to,
                    sender,
                    ticket.subject,
                    first or "",
                    ticket.category,
                    platform,
                    str(ticket.id),
                )
        except Exception as exc:
            log.warning("support email failed", extra={"fields": {"error": type(exc).__name__}})

    async def support_replied(self, ticket_id: uuid.UUID, reply: str) -> None:
        """Tell the person the team answered."""
        try:
            async with self.sf() as db:
                ticket = await db.get(SupportTicket, ticket_id)
                user = await db.get(User, ticket.user_id) if ticket and ticket.user_id else None
            to = user.email if user else ticket.guest_email if ticket else None
            if ticket and to:
                await self._send(
                    emails.support_reply,
                    to,
                    user.full_name if user else ticket.guest_name,
                    ticket.subject,
                    reply,
                    str(ticket.id) if user else None,  # without an account there is no page to open
                )
        except Exception as exc:
            log.warning("support email failed", extra={"fields": {"error": type(exc).__name__}})
