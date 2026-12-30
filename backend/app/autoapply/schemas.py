"""Request and response shapes for the Auto-Apply routes."""

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class SearchProfileIn(BaseModel):
    criteria: dict[str, Any] | None = None
    timezone: str | None = Field(default=None, max_length=64)
    active_hours: dict[str, int] | None = None
    channels: dict[str, bool] | None = None
    daily_application_cap: int | None = None
    daily_outreach_cap: int | None = None
    pick_first: bool | None = None  # true: apply only to jobs they swiped right on


class ProfileOut(BaseModel):
    criteria: dict[str, Any]
    timezone: str
    active_hours: dict[str, int]
    channels: dict[str, bool]
    daily_application_cap: int
    daily_outreach_cap: int
    paused: bool
    version: int
    pick_first: bool = False


class FactsIn(BaseModel):
    data: dict[str, Any]
    verified: bool = False  # true only when the person has checked it and says it is right


class FactsOut(BaseModel):
    data: dict[str, Any]
    version: int
    verified_at: datetime | None
    from_model: bool = True  # false: only patterns read the CV, so more needs checking
    cv_changed: bool = False  # the CV changed after these facts were confirmed


class AnswerIn(BaseModel):
    question: str = Field(default="", max_length=300)
    value: str = Field(min_length=1, max_length=2000)
    reusable: bool = False  # saved for reuse only when the person approves it


class AnswerOut(BaseModel):
    field: str
    question: str
    value: str
    provenance: str
    reusable: bool
    confirmed_at: datetime | None
    version: int


class EnableIn(BaseModel):
    policy_version: str = Field(max_length=20)
    accept: bool  # the explicit confirmation


class Disclosure(BaseModel):
    policy_version: str
    shared: list[str]
    channels: dict[str, bool]
    daily_application_cap: int
    daily_outreach_cap: int
    mailbox: str | None
    problems: list[str]  # what is still missing before it can be switched on


class CampaignOut(BaseModel):
    state: str  # none | active | paused | ended
    day: int | None = None
    days_total: int | None = None
    activated_at: datetime | None = None
    ends_at: datetime | None = None
    timezone: str | None = None


class StatusOut(BaseModel):
    enabled: bool
    demo: bool = False
    campaign: CampaignOut


class PostingOut(BaseModel):
    id: str
    company: str
    title: str
    region: str | None
    arrangement: str | None
    application_url: str | None
    source: str
    summary: str = ""  # the first lines of the description, for a card
    contract: str | None = None
    seniority: str | None = None
    # as the employer wrote it; never estimated
    salary_min: float | None = None
    salary_max: float | None = None
    salary_currency: str | None = None
    salary_period: str | None = None


class ApplicationOut(BaseModel):
    id: str
    status: str
    saved: bool = False  # bookmarked by the candidate
    picked: bool = False  # they said yes to this job
    fit: int | None = None  # percent, when fit scoring is on
    fits: list[str] = []  # which of their wishes the listing meets: role, location, salary...
    channel: str | None
    posting: PostingOut
    score: float
    needs_input: list[dict[str, Any]]
    skip_reason: str | None
    recruiting_stage: str | None
    # everything is ready, and it waits for them to pass a human check at their own computer
    waits_for_check: bool = False
    # only such a check stopped it on our servers: their computer can fill it in and wait for them
    can_finish_there: bool = False
    by_hand: bool = False  # the site turns our server away: their own browser only
    quick_check: bool = False  # a check or an emailed code is all that is left, for a screen
    in_queue: bool = False  # Auto-Apply sends it by itself, when its turn comes
    # why the way to the employer is kept back for now: share, tomorrow or credits
    locked: Literal["share", "tomorrow", "credits"] | None = None
    created_at: datetime
    updated_at: datetime


class ApplicationEventOut(BaseModel):
    kind: str
    detail: dict[str, Any]
    created_at: datetime


class ApplicationDetail(ApplicationOut):
    description: str = ""
    match: dict[str, Any]
    attempts: list["AttemptOut"] = []
    outreach: "OutreachOut | None" = None
    package: dict[str, Any] | None  # the exact package: what was or will be sent
    package_frozen_at: datetime | None
    history: list[ApplicationEventOut]
    proof: dict[str, Any] | None = None  # see autoapply.delivery
    code: "CodeStep | None" = None  # the employer emailed a code, and the page waits for it now
    check_until: datetime | None = None  # the page waits for them to pass a check, until then
    page_picture: bool = False  # a picture of the employer's page after sending is kept


class CodeStep(BaseModel):
    """Sending an application that needs a code from an email, while the person looks on."""

    # opening: the form is being filled in | waiting: for the code | found: in their mailbox, for
    # them to send on | sending: it has been typed in
    state: Literal["opening", "waiting", "found", "sending"]
    code: str | None = None
    length: int | None = None
    until: datetime | None = None


class QuickChecksOut(BaseModel):
    """Applications a person finishes in a moment, one after another."""

    items: list[ApplicationOut]
    by_hand: list[ApplicationOut] = []  # prepared, to send from their own browser
    blocked: str | None = None  # why none can be started now
    uses_tomorrow: bool = False  # today is full: the next one is one of tomorrow's


class TapIn(BaseModel):
    """A tap on the picture of the check, as a share of its width and height."""

    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    at: int = Field(ge=0, lt=10**14)  # the picture they tapped (its x-taken-at)


class CodeIn(BaseModel):
    code: str = Field(min_length=3, max_length=20)


class ChooseIn(BaseModel):
    choice: Literal["apply", "pass", "undo"]


class DeckOut(BaseModel):
    """The matches still waiting for a yes or a no, best first."""

    items: list[ApplicationOut]
    total: int


class SaveIn(BaseModel):
    saved: bool


class ApplicationPage(BaseModel):
    items: list[ApplicationOut]
    next_cursor: str | None


class AnswerApplicationIn(BaseModel):
    field: str = Field(min_length=1, max_length=60)
    value: str = Field(min_length=1, max_length=2000)
    save_for_reuse: bool = False  # saved as a reusable answer only when the person ticks this


class RecheckIn(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=50)


class RecheckOut(BaseModel):
    checked: int  # judged again
    now_ready: int  # no longer skipped: queued, waiting for an answer or handed to you
    still_skipped: int
    left_alone: int  # already sent, not skipped, or not yours


class RetryFailedIn(BaseModel):
    ids: list[str] = Field(default_factory=list, max_length=200)  # empty: every failed one


class RetryFailedOut(BaseModel):
    retried: int  # given another go
    queued: int  # of those, ready to go out again
    need_you: int  # of those, now waiting for an answer or a decision
    left_alone: int  # it may have reached the employer, so it is never repeated


class ApproveIn(BaseModel):
    rule: str = Field(min_length=1, max_length=60)


class JobUrlIn(BaseModel):
    url: str = Field(min_length=8, max_length=2000)


class RunOut(BaseModel):
    local_day: str
    status: str
    found: int
    new: int
    eligible: int
    needs_input: int
    skipped: int
    error: str | None
    started_at: datetime
    finished_at: datetime | None


class SmtpProviderOut(BaseModel):
    id: str
    label: str
    help: str  # where the person makes an app password


class ConnectSmtpIn(BaseModel):
    provider: str = Field(max_length=20)
    address: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=4, max_length=200)  # an app password, never their own


class MailboxOut(BaseModel):
    connected: bool
    provider: str | None = None
    address: str | None = None
    status: str | None = None  # connected | reauth_needed | disconnected
    last_synced_at: datetime | None = None
    can_connect: bool = True
    smtp_providers: list[SmtpProviderOut] = []  # app-password mailboxes, when they are switched on


class MailboxCheckOut(MailboxOut):
    checked_at: datetime | None = None  # when we last logged in to confirm it works


class ConnectIn(BaseModel):
    """Sent by an installed app: the hash of a secret it keeps (see services/app_handoff.py)."""

    app_challenge: str | None = Field(default=None, pattern=r"^[A-Za-z0-9_-]{43}$")
    back: Literal["founder"] | None = None  # the website page to come back to (else Auto-Apply)


class FinishConnectIn(BaseModel):
    ticket: str = Field(min_length=20, max_length=4000)
    verifier: str = Field(pattern=r"^[A-Za-z0-9_-]{43,128}$")


class ConnectOut(BaseModel):
    connected: bool
    url: str | None = None  # where to send the browser to approve access


class AttemptOut(BaseModel):
    channel: str
    state: str
    provider_ref: str | None
    failure_message: str | None
    claimed_at: datetime
    finished_at: datetime | None


class OutreachIn(BaseModel):
    recipient: str = Field(min_length=3, max_length=320)


class OutreachOut(BaseModel):
    id: str
    application_id: str | None
    company: str
    title: str
    recipient: str
    recipient_source: str
    subject: str
    body: str
    status: str
    reason: str | None
    sent_at: datetime | None


class ResolveIn(BaseModel):
    sent: bool  # true: it did go through; false: it did not, so it may be sent again


class InterviewOut(BaseModel):
    id: str
    application_id: str
    company: str
    title: str
    round: int
    status: str  # invited | scheduled | cancelled | completed
    scheduling_url: str | None
    meeting_url: str | None
    scheduled_at: datetime | None
    time_zone_unclear: bool
    company_id: str | None
    last_event_id: str | None  # the message to confirm a time zone against
    action: str | None  # book | prepare | confirm_time
    history: list[dict[str, Any]]


class CandidateApp(BaseModel):
    id: str
    company: str
    title: str


class RecruitingOut(BaseModel):
    id: str
    kind: str
    status: str
    received_at: datetime
    sender: str
    subject: str
    matched_by: str | None
    application_id: str | None
    candidates: list[CandidateApp]
    scheduled_at: datetime | None
    time_zone_unclear: bool
    links: dict[str, str]


class LinkEventIn(BaseModel):
    application_id: str


class ConfirmTimeIn(BaseModel):
    timezone: str = Field(max_length=64)


class PrepareOut(BaseModel):
    interview_id: str
    company_id: str
    session_url: str
    research_started: bool


class UsageOut(BaseModel):
    applications_used: int
    applications_cap: int
    outreach_used: int
    outreach_cap: int


class PrimaryAction(BaseModel):
    kind: str
    label: str
    href: str | None = None
    application_id: str | None = None
    interview_id: str | None = None


class StartupSentOut(BaseModel):
    """A pitch sent to a startup, shown beside the job applications in one activity list."""

    id: str
    company: str
    to_name: str = ""  # the person it was written to, when the site named one
    status: str  # sent | replied | declined
    subject: str = ""
    sent_at: datetime | None = None


class DaySentOut(BaseModel):
    day: str  # YYYY-MM-DD, in the person's own time zone
    sent: int


class DashboardOut(BaseModel):
    demo: bool  # sample jobs and simulated sending only: nothing reaches a real employer
    sources: list[str] = []  # where jobs are looked for, as readable names
    state: str
    primary: PrimaryAction
    campaign: CampaignOut
    paused: bool
    mailbox: MailboxOut
    channels: dict[str, bool]
    last_run: RunOut | None
    usage: UsageOut | None
    next_interview: InterviewOut | None
    open_invites: list[InterviewOut]
    needs_input: list[ApplicationOut]
    checks: list[ApplicationOut] = []  # prepared: a human check is all that is left to do
    recent: list[ApplicationOut]
    replies: list[ApplicationOut] = []  # the ones an employer has answered, latest first
    replied: int = 0  # how many employers have answered
    daily: list[DaySentOut] = []  # sent on each of the last 14 days, oldest first
    counts: dict[str, int]
    to_choose: int = 0  # matches waiting for a swipe
    queue: int = 0  # jobs Auto-Apply will send by itself, today or on a later day
    used_up: Literal["share", "tomorrow", "credits"] | None = None  # why nothing more goes today
    missing_answers: list[str] = []  # basics most forms ask and nobody has answered yet
    review_count: int
    startups: dict[str, int] | None = None  # startup outreach, when it is switched on
    startup_recent: list[StartupSentOut] = []  # the latest pitches that went out


class EarlierOut(BaseModel):
    question: str
    answer: str  # "" when nothing on file answers it


class GapJobOut(BaseModel):
    application_id: str
    posting: PostingOut


class GapQuestionOut(BaseModel):
    """A question that stops some of their applications, asked once for all of them."""

    key: str
    question: str
    help: str
    control: Literal["yesno", "choice", "number", "country", "text", "long"]
    options: list[str]
    jobs: int  # waiting jobs that ask it
    unlocks: int  # jobs that can go once this and the questions before it are answered
    companies: list[str]
    note: str = ""  # what the employer says beside it
    multi: bool = False  # several of the options may be picked: sent with ";" between them
    pick_min: int | None = None
    pick_max: int | None = None
    details: bool = False  # yes or no, and then a few words: "Yes. I built..."
    typed: bool = False  # the form has a list that could not be read: it has to be written
    may_not_apply: bool = False  # "If yes...": "N/A" is an answer
    date: Literal["day", "month"] | None = None  # the answer is a date: a day, or a month and year
    soon: bool = False  # when they can start: "in two weeks" is an answer too
    limit: int | None = None  # letters the box takes
    after: list[EarlierOut] = []  # the questions it leans on, with their answers
    asked_by: list[GapJobOut] = []  # the first is the one the note and the options are from
    about: str = ""  # that job's advert


class GapsOut(BaseModel):
    questions: list[GapQuestionOut] = []
    unlocks: int = 0  # jobs that can go once all of these are answered
    waiting: int = 0  # jobs waiting for an answer
    more: int = 0  # questions left for later


class GapAnswerIn(BaseModel):
    key: str = Field(min_length=1, max_length=40)
    value: str = Field(min_length=1, max_length=1500)


class GapAnswersIn(BaseModel):
    # every question that waits can be answered in one go, and there is no cap on how many wait
    answers: list[GapAnswerIn] = Field(min_length=1, max_length=500)


class GapAnswersOut(BaseModel):
    saved: int
    queued: int  # jobs that went back in the queue
    gaps: GapsOut
