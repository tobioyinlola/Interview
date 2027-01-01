"""Sharing RoleQuiver to unlock the free applications, and the links people share."""

import html
import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import HTMLResponse, RedirectResponse
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.db import get_db
from app.deps import current_user, require_admin
from app.errors import ApiError
from app.models import User
from app.repositories import AuthRepo
from app.routers.admin import get_admin_db
from app.routers.autoapply import get_now
from app.security import COOKIE_NAME
from app.services import shares
from app.services.devices import observe_device
from app.services.events import record_from

router = APIRouter(prefix="/api", tags=["shares"])
admin_router = APIRouter(prefix="/api/admin", tags=["admin"])

TITLE = "We find the jobs and apply for you"
LINE = (
    "Add your CV and say what you want. We search every day and apply to the roles that fit. "
    "Free every day."
)
# the number makes networks read a new picture instead of showing the one they kept
PICTURE = "/share.png?v=2"


class SharePlaceOut(BaseModel):
    key: str
    label: str
    words: str
    link: str
    compose: str  # opens a new post with the link, and the words where the network allows it
    computer: str  # the same, for a computer
    app: str | None = None  # the same straight in its phone app, when that can be opened
    paste: bool  # the words have to be pasted in
    seen: bool
    opens: int  # how many times other people opened it


class SharesOut(BaseModel):
    locked: bool  # free applications wait for the shares
    needed: int
    done: int
    image: str
    places: list[SharePlaceOut]


@router.get("/shares")
async def mine(
    user: User = Depends(current_user),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> SharesOut:
    locked = await shares.is_locked(db, user.id, settings)
    have = await shares.links(db, user.id)
    places = []
    for p in shares.PLACES.values():
        link = shares.url(settings, have[p.key])
        text = shares.words(p, settings)
        places.append(
            SharePlaceOut(
                key=p.key,
                label=p.label,
                words=text,
                link=link,
                compose=shares.compose(p.compose, text, link),
                computer=shares.compose(p.computer or p.compose, text, link),
                app=shares.compose(p.app, text, link) if p.app else None,
                paste=p.paste,
                seen=have[p.key].seen_at is not None,
                opens=have[p.key].opens,
            )
        )
    return SharesOut(
        locked=locked,
        needed=shares.needed(settings),
        done=sum(x.seen_at is not None for x in have.values()),
        image=f"{settings.web_origin.rstrip('/')}{PICTURE}",
        places=places,
    )


def _preview(settings: Settings, address: str) -> str:
    """What a network reads to draw the card: the words and the picture, nothing else."""
    image = f"{settings.web_origin.rstrip('/')}{PICTURE}"
    e = html.escape
    tags = [
        ("property", "og:site_name", "RoleQuiver"),
        ("property", "og:type", "website"),
        ("property", "og:title", TITLE),
        ("property", "og:description", LINE),
        ("property", "og:url", address),
        ("property", "og:image", image),
        ("property", "og:image:width", "1200"),
        ("property", "og:image:height", "630"),
        ("property", "og:image:alt", "RoleQuiver. Stop filling in job forms. We do it for you."),
        ("name", "twitter:card", "summary_large_image"),
        ("name", "twitter:title", TITLE),
        ("name", "twitter:description", LINE),
        ("name", "twitter:image", image),
        ("name", "robots", "noindex"),
    ]
    metas = "".join(f'<meta {k}="{n}" content="{e(v)}">' for k, n, v in tags)
    return (
        f'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>{e(TITLE)}</title>'
        f'<meta name="description" content="{e(LINE)}">{metas}</head><body><h1>{e(TITLE)}</h1>'
        f'<p>{e(LINE)}</p><p><a href="{e(settings.web_origin)}">RoleQuiver</a></p></body></html>'
    )


@router.get("/s/{token}", response_class=HTMLResponse)
async def follow(
    token: str,
    request: Request,
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> Response:
    """A shared link. A network gets the preview; a person goes to the site, with the code of
    whoever shared it."""
    raw = request.cookies.get(COOKIE_NAME)
    repo = AuthRepo(db, settings.cookie_secret.get_secret_value())
    who = await repo.user_for_session(raw) if raw else None
    link, robot = await shares.opened(
        db,
        token[:40],
        request.headers.get("user-agent", "")[:400],
        observe_device(request, None, settings),
        who.id if who else None,
        now,
        settings,
    )
    fresh = {"cache-control": "no-store"}
    home = settings.web_origin.rstrip("/")
    if robot:
        address = shares.url(settings, link) if link else home
        return HTMLResponse(_preview(settings, address), headers=fresh)
    if link is None:
        return RedirectResponse(home + "/", 302, headers=fresh)
    owner = await db.get(User, link.user_id)
    code = f"ref={owner.referral_code}&" if owner and owner.referral_code else ""
    tags = f"utm_source={link.place}&utm_medium=share&utm_campaign=unlock"
    return RedirectResponse(f"{home}/?{code}{tags}", 302, headers=fresh)


class UnlockedOut(BaseModel):
    unlocked: bool


@admin_router.post("/users/{user_id}/unlock")
async def unlock(
    user_id: uuid.UUID,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_admin_db),  # noqa: B008
) -> UnlockedOut:
    """Open someone's free applications without the shares: they shared and it was not seen, or
    they have none of these accounts."""
    if await db.get(User, user_id) is None:
        raise ApiError(404, "not_found", "Not found.")
    if await shares.unlock(db, user_id):
        await db.commit()
        await record_from(db, "admin.free_unlocked", user_id=user_id, actor_id=admin.id)
    return UnlockedOut(unlocked=True)
