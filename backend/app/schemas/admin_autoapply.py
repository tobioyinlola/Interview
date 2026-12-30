import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class SwitchOut(BaseModel):
    name: str
    on: bool
    reason: str
    set_at: datetime | None = None


class SwitchIn(BaseModel):
    on: bool
    reason: str = Field(default="", max_length=300)


class UnresolvedRow(BaseModel):
    application_id: str
    person: str
    company: str
    title: str
    channel: str
    state: str
    age_hours: float


class ExecutorRow(BaseModel):
    """What each place that carries out applications did in the last 7 days. The desktop costs the
    platform nothing; the cloud row is the one worker's browser time."""

    executor: str  # cloud | desktop
    channel: str
    attempts: int
    confirmed: int
    ambiguous: int
    failed: int
    avg_seconds: float | None  # claim to result
    total_minutes: float  # time spent carrying them out


class AutoApplyAdminOut(BaseModel):
    enabled: bool
    dispatch: dict[str, bool]  # which real channels the server allows
    provider: str
    campaigns_active: int
    campaigns_paused: int
    campaigns_started: int
    campaigns_ended: int
    applications_by_status: dict[str, int]
    applications_sent: int
    interviews: int
    invitations_per_100: (
        float | None
    )  # of applications sent 30-60 days ago; None until there are any
    cohort_size: int
    hours_to_first_application: float | None
    attempts_unresolved: int
    attempts_failed: int
    executors: list[ExecutorRow] = []
    cloud_seconds_per_application: float | None = None  # server browser time per confirmed form
    desktop_share: float | None = None  # share of confirmed forms done on the person's computer
    unresolved: list[UnresolvedRow]
    mailboxes: dict[str, int]
    discovery_runs: dict[str, int]
    events_needing_review: int
    switches: list[SwitchOut]


class FormCounts(BaseModel):
    """What happened to applications sent through a form. Counts of the forms, never of people."""

    seen: int
    confirmed: int
    refused: int
    unknown: int
    human_check: int
    handed_over: int


class FormVersionRow(FormCounts):
    id: uuid.UUID
    system: str
    host: str
    version: int
    status: str  # trial | trusted | suspended
    off: bool
    reason: str
    questions: int
    median_seconds: int | None
    waiting: int  # ready applications this version holds back while it is stopped
    updated_at: datetime


class FormSystemRow(FormCounts):
    system: str
    versions: int
    stopped: int


class FormsOut(BaseModel):
    systems: list[FormSystemRow]
    forms: list[FormVersionRow]  # stopped ones first, then the busiest
    total: int
    read_ahead: int  # open jobs whose form is already known
    read_today: int


class LessonRow(BaseModel):
    """One cause that stopped applications, and what became of it."""

    system: str
    sample: str
    times: int
    tries: int
    released: int  # applications sent out again once it was solved
    state: str  # solved | testing | waiting | look
    last_at: datetime
    try_at: datetime | None


class WayRow(BaseModel):
    system: str
    control: str
    best: str  # mouse | keys | script
    worked: int
    failed: int


class LessonsOut(BaseModel):
    engine: str  # the version of the form filler that is running
    sent_week: int  # forms confirmed in the last 7 days
    failed_week: int
    sent_before: int  # and in the 7 days before
    failed_before: int
    solved: int
    lessons: list[LessonRow]
    ways: list[WayRow]  # only where the usual way was not the best


class FormSwitchIn(BaseModel):
    off: bool
    reason: str = Field(default="", max_length=300)
