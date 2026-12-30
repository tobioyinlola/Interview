"""The back office's Auto-Apply page: how it is doing, what is stuck, and the kill switches."""

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.autoapply import formbook, switches
from app.config import Settings, get_settings
from app.db import get_db
from app.deps import require_admin
from app.errors import ApiError
from app.models import FormTemplate, User
from app.routers.autoapply import get_now
from app.schemas.admin_autoapply import (
    AutoApplyAdminOut,
    FormsOut,
    FormSwitchIn,
    FormVersionRow,
    LessonsOut,
    SwitchIn,
    SwitchOut,
)
from app.services import admin_autoapply
from app.services.events import record_from

router = APIRouter(prefix="/api/admin/autoapply", tags=["admin"])


@router.get("")
async def overview(
    days: int = Query(30, ge=1, le=365),
    _: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> AutoApplyAdminOut:
    return await admin_autoapply.overview(db, settings, now, days)


@router.put("/switches/{name}")
async def flip(
    name: str,
    body: SwitchIn,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
) -> SwitchOut:
    """Turn a kill switch on or off. Takes effect on the next claim, without a deploy; attempts
    already sent are still settled."""
    if not switches.valid(name):
        raise ApiError(
            422,
            "unknown_switch",
            "That is not a switch. Use global, channel:<name> or provider:<name>.",
        )
    row = await switches.set_switch(db, name, on=body.on, reason=body.reason, by=admin.id)
    await record_from(
        db,
        "admin.switch",
        user_id=None,
        actor_id=admin.id,
        name=name,
        on=body.on,
        reason=body.reason,
    )
    return SwitchOut(name=row.name, on=row.on, reason=row.reason, set_at=row.set_at)


@router.get("/lessons")
async def list_lessons(
    _: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> LessonsOut:
    """What Auto-Apply has learned from its own failures. Causes and counts only."""
    return await admin_autoapply.lessons_out(db, now)


@router.get("/forms")
async def list_forms(
    system: str = Query("", max_length=20),
    _: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> FormsOut:
    """How each hiring system and each version of a form is doing. Counts only."""
    return await admin_autoapply.forms(db, now, system)


@router.put("/forms/{form_id}")
async def switch_form(
    form_id: uuid.UUID,
    body: FormSwitchIn,
    admin: User = Depends(require_admin),  # noqa: B008
    db: AsyncSession = Depends(get_db),  # noqa: B008
    now: datetime = Depends(get_now),  # noqa: B008
) -> FormVersionRow:
    """Stop sending to one version of a form, or let it go again. Ready applications wait."""
    row = await db.get(FormTemplate, form_id)
    if row is None:
        raise ApiError(404, "not_found", "That form is not here.")
    await formbook.switch(db, row, off=body.off, reason=body.reason, by=admin.id, now=now)
    await db.refresh(row)
    return admin_autoapply.form_row(row)
