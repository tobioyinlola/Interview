"""Sharing to unlock the free applications.

Each person has their own link for each place they can post to. No network tells other sites who
posted what, so a share is counted by what can be seen from here: the network itself reading that
person's link to draw its preview (it does so when the link is put in a post), or somebody else
opening it. Opening your own link counts for nothing."""

import re
import secrets
import uuid
from dataclasses import dataclass
from datetime import datetime
from urllib.parse import quote

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings
from app.models import ShareLink, User, UserDevice
from app.services.devices import DeviceInfo


@dataclass(frozen=True)
class Place:
    key: str
    label: str
    reader: re.Pattern[str]  # how its own preview reader introduces itself
    words: str = ""  # {free}: how many applications are free each day
    compose: str = ""  # where a new post is written; {url} {text} and {both} are filled in
    computer: str = ""  # the same at a computer, where that is another address
    app: str = ""  # the same straight in its phone app
    paste: bool = False  # it takes no words from a link: they are copied for the person to paste


def _is(p: str) -> re.Pattern[str]:
    return re.compile(p, re.I)


PLACES: dict[str, Place] = {
    p.key: p
    for p in (
        Place(
            "whatsapp",
            "WhatsApp Status",
            _is(r"^WhatsApp/"),
            "Still filling in job forms one by one? 😩\n\nI just joined RoleQuiver. You add your "
            "CV once. It finds jobs that fit you and applies for you.\n\n{free} free applications "
            "a day. Start here 👇",
            "https://wa.me/?text={both}",
            computer="https://web.whatsapp.com/send?text={both}",
            app="whatsapp://send?text={both}",
        ),
        Place(
            "x",
            "X (Twitter)",
            _is(r"^Twitterbot/"),
            "Job hunting is a full-time job. So I'm giving mine to RoleQuiver.\n\nAdd your CV "
            "once. It finds roles that fit and applies for you.\n\n{free} free applications a "
            "day 👇",
            "https://x.com/intent/post?text={text}&url={url}",
            app="twitter://post?message={both}",
        ),
        Place(
            "linkedin",
            "LinkedIn",
            _is(r"^LinkedInBot/"),
            "Same CV. Same questions. A different form every time.\n\nThat is most of job hunting, "
            "so I'm handing that part to RoleQuiver. You add your CV once. It finds roles that "
            "fit, fills in the forms and applies, so your time goes to the interviews.\n\nLooking, "
            "or know someone who is? You get {free} free applications a day:",
            "https://www.linkedin.com/sharing/share-offsite/?url={url}",
            paste=True,
        ),
    )
}
# No longer offered, but links people already posted there still work and still count.
RETIRED: dict[str, Place] = {
    "facebook": Place(
        "facebook",
        "Facebook",
        _is(r"^(facebookexternalhit|facebookcatalog|meta-externalagent)/"),
    ),
    "telegram": Place("telegram", "Telegram", _is(r"^TelegramBot\b")),
}
# Programs, not people. A place's own reader is recognised before this is asked.
_ROBOT = _is(
    r"bot\b|crawl|spider|preview|externalhit|externalagent|whatsapp|slurp|scan|monitor|headless"
    r"|curl|wget|python|okhttp|axios|java/|go-http|node|libwww|httpclient"
)


def needed(s: Settings) -> int:
    return min(len(PLACES), max(1, s.shares_to_unlock))


def locked(user: User, s: Settings) -> bool:
    return s.share_to_unlock and user.share_needed


async def is_locked(db: AsyncSession, user_id: uuid.UUID, s: Settings) -> bool:
    if not s.share_to_unlock:
        return False
    q = select(User.share_needed).where(User.id == user_id)
    return bool((await db.execute(q)).scalar())


async def links(db: AsyncSession, user_id: uuid.UUID) -> dict[str, ShareLink]:
    """This person's link for each place, made the first time they are asked for. Commits."""
    q = select(ShareLink).where(ShareLink.user_id == user_id)
    have = {x.place: x for x in (await db.execute(q)).scalars()}
    if missing := [p for p in PLACES if p not in have]:
        await db.execute(
            insert(ShareLink)
            .values([
                {"token": secrets.token_urlsafe(8), "user_id": user_id, "place": p, "opens": 0}
                for p in missing
            ])
            .on_conflict_do_nothing()
        )  # fmt: skip
        await db.commit()
        have = {x.place: x for x in (await db.execute(q)).scalars()}
    return have


def url(s: Settings, link: ShareLink) -> str:
    return f"{s.web_origin.rstrip('/')}/s/{link.token}"


def words(p: Place, s: Settings) -> str:
    return p.words.format(free=s.free_daily_applications)


def compose(way: str, text: str, link: str) -> str:
    """The address that opens a new post (one of a place's compose, computer or app)."""
    q = {"url": link, "text": text, "both": f"{text} {link}"}
    return way.format(**{k: quote(v, safe="") for k, v in q.items()})


async def _own(db: AsyncSession, user_id: uuid.UUID, d: DeviceInfo) -> bool:
    """Is this the person themselves: a browser or a network they have signed in from?"""
    seen = await db.execute(
        select(UserDevice.cookie_hash, UserDevice.ip_hash).where(UserDevice.user_id == user_id)
    )
    return any((c and c == d.cookie_hash) or (ip and ip == d.ip_hash) for c, ip in seen.all())


async def opened(
    db: AsyncSession,
    token: str,
    agent: str,
    device: DeviceInfo,
    signed_in: uuid.UUID | None,
    now: datetime,
    s: Settings,
) -> tuple[ShareLink | None, bool]:
    """Somebody or something opened a link. Returns the link and whether it was a program (which
    gets the preview, not the site). Counts the share when it shows one. Commits."""
    link = await db.get(ShareLink, token)
    if link is None:
        return None, bool(_ROBOT.search(agent))
    by = None
    robot = True
    if (PLACES | RETIRED)[link.place].reader.search(agent):
        by = "place"
    elif agent and not _ROBOT.search(agent):
        robot = False
        if signed_in != link.user_id and not await _own(db, link.user_id, device):
            by = "person"
    if by is None:
        return link, robot
    await db.execute(
        update(ShareLink)
        .where(ShareLink.token == token)
        .values(
            opens=ShareLink.opens + int(by == "person"),
            seen_at=func.coalesce(ShareLink.seen_at, now),
            seen_by=func.coalesce(ShareLink.seen_by, by),
        )
        .execution_options(synchronize_session=False)
    )
    done = select(func.count()).where(
        ShareLink.user_id == link.user_id, ShareLink.seen_at.is_not(None)
    )
    if int((await db.execute(done)).scalar_one()) >= needed(s):
        await unlock(db, link.user_id)
    await db.commit()
    return link, robot


async def unlock(db: AsyncSession, user_id: uuid.UUID) -> bool:
    """Open the free applications for good. The caller commits."""
    done = await db.execute(
        update(User)
        .where(User.id == user_id, User.share_needed.is_(True))
        .values(share_needed=False)
        .returning(User.id)
        .execution_options(synchronize_session=False)
    )
    return done.first() is not None
