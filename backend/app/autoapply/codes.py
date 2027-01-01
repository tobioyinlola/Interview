"""A code the employer emails while an application is being sent.

Some hiring systems email a code after the button is pressed, and only take the application once it
is typed in. When the page only checks that the address is the person's own, the code is read from
their connected mailbox and typed in. When the page says it wants to know that a person is there,
that is for the person to say: the code is found for them, and they send it on with one tap.

If it is not in the mailbox (or no mailbox is connected) nothing has reached the employer. The
person gets an email and a notice at once; when they open it and press the button, the application
is filled in again, a new code comes, and the page waits for them.

A code is matched, never guessed: it has to come after the press, from the hiring system or the
employer, be as long as the page says, and be the only one. It is encrypted while the page waits,
wiped after, and never logged."""

import asyncio
import logging
import re
import uuid
from collections.abc import Awaitable, Callable, Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta
from email.utils import parseaddr
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.autoapply import crypto, mailbox
from app.autoapply.adapters import AdapterError, InboundMessage, MailboxAdapter
from app.config import Settings
from app.models import Application, EmailedCode, JobPosting

log = logging.getLogger("app.autoapply.codes")

READ_FOR = timedelta(seconds=45)  # how long the mailbox alone is looked at
PERSON_FOR = timedelta(minutes=4)  # how long the page waits for a person who said they are there
EVERY_S = 3.0
NAMED_FOR = timedelta(seconds=20)  # until then only an email that names the employer counts
HERE = timedelta(minutes=20)  # how long "I am here" holds
SKEW = timedelta(seconds=90)  # clocks differ
ASKED = "code"  # the kind of thing the person is asked for
ON_PAGE = "The employer's site asks for a code it sent you."
QUESTION = "The employer emailed you a code"
REASON = (
    "They only take the application with that code. Open this job when you can check your email, "
    "and we send it together."
)

_CODE = r"(?:code|c[oó]digo|pin|passcode|sicherheitscode|best[aä]tigungscode)"
_NEAR = re.compile(rf"\b{_CODE}\b", re.I)
_TOKEN = re.compile(r"(?<![A-Za-z0-9@./_-])[A-Za-z0-9]{4,10}(?![A-Za-z0-9@/_-]|\.[A-Za-z])")
_SUBJECT = re.compile(
    rf"(security|verif\w*|confirm\w*|one[- ]time|access|login)\W+(\w+\W+)?{_CODE}|{_CODE}\b", re.I
)
_LEGAL = re.compile(
    r"\b(inc|ltd|llc|limited|gmbh|plc|corp|corporation|company|co|group|the|technologies|labs?)\b"
)


@dataclass(frozen=True)
class Wanted:
    """What the page asks for."""

    length: int | None = None
    person: bool = False
    words: str = ""


def _plain(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", _LEGAL.sub(" ", text.lower()))


def from_them(msg_from: str, subject: str, company: str, sites: Iterable[str]) -> bool:
    """Is this email from the hiring system or the employer?"""
    from app.autoapply.mailsync import ATS_DOMAINS, registrable

    name, addr = parseaddr(msg_from)
    domain = registrable(addr.rpartition("@")[2].lower())
    if domain in ATS_DOMAINS or domain in {registrable(s) for s in sites if s}:
        return True
    who = _plain(company)
    return (
        len(who) >= 4
        and bool(_SUBJECT.search(subject))
        and (who in _plain(name) or who in _plain(subject) or who in _plain(domain))
    )


_NAMES = {"linkedin", "whatsapp", "facebook", "youtube", "github", "paypal", "tiktok", "iphone"}


def _is_code(token: str, length: int | None) -> bool:
    if token.lower() in _NAMES:
        return False
    if length and len(token) != length:
        return False
    digits = sum(ch.isdigit() for ch in token)
    if digits:
        # "2026" beside the word code is a year, not a code
        return not (length is None and re.fullmatch(r"(19|20)\d\d", token))
    # letters only: a word is not a code; "kQxZbTwd" is
    return bool(length) and not (token.islower() or token.isupper() or token.istitle())


_SAID_FIRST = re.compile(r"([A-Za-z0-9]{4,12})\s+is\s+(?:your|the)\s+(?:[A-Za-z]+\s+){0,3}$")


def code_in(subject: str, text: str, length: int | None) -> set[str]:
    """The codes an email holds: what stands close after the word "code", or before it."""
    out: set[str] = set()
    for part in (subject, text):
        for m in _NEAR.finditer(part):
            for t in _TOKEN.findall(part[m.end() : m.end() + 220]):
                if _is_code(t, length):
                    out.add(t)
                    break
            # "482913 is your verification code"
            before = _SAID_FIRST.search(part[max(0, m.start() - 60) : m.start()])
            if before and _is_code(before[1], length):
                out.add(before[1])
    return out


def _names(m: InboundMessage, company: str) -> bool:
    """Does the email name this employer? ("Razorpay" for Razorpay Software Private Limited)"""
    said = _plain(f"{m.from_addr} {m.subject} {m.snippet[:600]}")
    first = next((w for w in re.split(r"[^\w]+", _LEGAL.sub(" ", company.lower())) if w), "")
    who = [_plain(company), _plain(first) if len(first) >= 4 else ""]
    return any(len(w) >= 3 and w in said for w in who)


def find(
    messages: Iterable[InboundMessage],
    want: Wanted,
    company: str,
    sites: Iterable[str],
    after: datetime,
    used: Iterable[str] = (),
    named: bool = False,
) -> str | None:
    """The one code in the newest email that has one, or None when it is not certain."""
    sites, spent = list(sites), set(used)
    ours = [
        m
        for m in messages
        if m.received_at >= after - SKEW and from_them(m.from_addr, m.subject, company, sites)
    ]
    # several sent at once from one hiring system: another company's code opens nothing here
    if theirs := [m for m in ours if _names(m, company)]:
        ours = theirs
    elif named:
        return None
    for m in sorted(ours, key=lambda m: m.received_at, reverse=True):
        got = code_in(m.subject, m.snippet, want.length) - spent
        if len(got) == 1:
            return got.pop()
        if got:
            return None  # two that could be it: ask, never guess
    return None


def person_is_here(app: Application, now: datetime) -> bool:
    """They pressed "Send it now" a moment ago, and are looking at the screen."""
    raw = (app.match or {}).get("code_now")
    try:
        return bool(raw) and now - datetime.fromisoformat(str(raw)) < HERE
    except ValueError:
        return False


def ask(words: str = "") -> dict[str, Any]:
    return {"kind": ASKED, "field": ASKED, "question": QUESTION, "reason": REASON, "words": words}


def waits(app: Application) -> bool:
    return any(n.get("kind") == ASKED for n in app.needs_input or [])


class Desk:
    """Gets one application the code its page asks for. The browser calls it while the page waits;
    no database transaction stays open."""

    def __init__(
        self,
        maker: async_sessionmaker[AsyncSession],
        settings: Settings,
        adapter: MailboxAdapter,
        app: Application,
        posting: JobPosting,
        alive: Callable[[], Awaitable[None]],
    ) -> None:
        self.maker, self.settings, self.adapter, self.alive = maker, settings, adapter, alive
        self.user_id, self.app_id = app.user_id, app.id
        self.here = person_is_here(app, datetime.now().astimezone())
        self.company = posting.company
        self.used: list[str] = []

    async def __call__(self, want: Wanted, pressed: datetime) -> str | None:
        """The code, or None when it did not come in time."""
        start = datetime.now().astimezone()
        until = start + (PERSON_FOR if self.here else READ_FOR)
        row_id = uuid.uuid4()
        async with self.maker() as db:
            db.add(
                EmailedCode(
                    id=row_id,
                    user_id=self.user_id,
                    application_id=self.app_id,
                    asked_at=start,
                    until=until,
                    length=want.length,
                    person=want.person,
                    words=want.words[:300],
                )
            )
            conn = await mailbox.get(db, self.user_id)
            token = ""
            if conn is not None and conn.status == "connected":
                try:
                    token = mailbox.token(self.settings, conn)
                except AdapterError:
                    token = ""
            await db.commit()
        got: str | None = None
        found = False
        try:
            while datetime.now().astimezone() < until:
                await self.alive()  # still at it: nobody takes it over, and "stop" is heard
                got = await self._typed(row_id)
                if got:
                    break
                if token and not found:
                    try:
                        mail = await self.adapter.recent(token, pressed - SKEW)
                    except AdapterError as exc:
                        if not exc.transient:
                            token = ""
                        mail = []
                    early = datetime.now().astimezone() - start < NAMED_FOR
                    code = find(mail, want, self.company, (), pressed, self.used, named=early)
                    if code and not want.person:
                        got = code
                        break
                    if code:
                        found = True
                        if not self.here:
                            break  # it is there, but only they may send it on
                        await self._put(row_id, code)
                if not token and not self.here:
                    break  # nowhere to look, and nobody to ask
                await asyncio.sleep(EVERY_S)
        finally:
            await self._close(row_id, "done" if got else "missed")
        if got:
            self.used.append(got)
        return got

    async def _typed(self, row_id: uuid.UUID) -> str | None:
        async with self.maker() as db:
            row = await db.get(EmailedCode, row_id)
            if row is None or row.state != "given" or not row.code:
                return None
            return crypto.decrypt(self.settings, row.code)

    async def _put(self, row_id: uuid.UUID, code: str) -> None:
        async with self.maker() as db:
            await db.execute(
                update(EmailedCode)
                .where(EmailedCode.id == row_id, EmailedCode.state == "waiting")
                .values(code=crypto.encrypt(self.settings, code), state="found")
            )
            await db.commit()

    async def _close(self, row_id: uuid.UUID, state: str) -> None:
        async with self.maker() as db:
            await db.execute(
                update(EmailedCode).where(EmailedCode.id == row_id).values(code=None, state=state)
            )
            await db.commit()


async def open_for(
    db: AsyncSession, app: Application, now: datetime, *, lock: bool = False
) -> EmailedCode | None:
    """The page that is waiting for this application's code right now."""
    q = (
        select(EmailedCode)
        .where(
            EmailedCode.application_id == app.id,
            EmailedCode.state.in_(("waiting", "found", "given")),
            EmailedCode.until > now,
        )
        .order_by(EmailedCode.asked_at.desc())
        .limit(1)
    )
    return (await db.execute(q.with_for_update() if lock else q)).scalar_one_or_none()
