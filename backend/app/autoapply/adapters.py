"""The outside world, behind interfaces. Discovery, employer forms and the mailbox are each a
separate adapter that returns normalised results or raises an explicit error. Every adapter has a
deterministic fixture version, so the whole journey runs with no outside effects."""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Protocol


class AdapterError(Exception):
    """An adapter could not do what was asked. `code` is stable; `transient` says whether trying
    again later can help; `message` never contains CV text, credentials or email bodies."""

    def __init__(
        self,
        code: str,
        message: str,
        *,
        transient: bool = False,
        need: list[dict[str, Any]] | None = None,
    ) -> None:
        super().__init__(message)
        self.code, self.message, self.transient = code, message, transient
        # code "needs_input": the questions only the candidate can answer, found while filling in
        self.need = need or []
        # what the page showed when it ended, for an outcome that has to be looked into
        self.page: PagePicture | None = None
        self.sent: list[dict[str, Any]] = []  # what the page held when the button was pressed
        self.refused = False  # the form said what is wrong and is still open: it can be corrected


@dataclass
class PagePicture:
    """The employer's page just after the button was pressed: proof when it says thank you, and the
    way to find out what happened when it does not."""

    url: str = ""
    text: str = ""  # the words that were not there before the press, short
    image: bytes = b""  # a small JPEG


@dataclass
class RawPosting:
    """A job listing as a source reported it, before it is cleaned up."""

    source: str
    source_url: str
    company: str
    title: str
    description: str = ""
    requisition_id: str | None = None
    region: str | None = None
    arrangement: str | None = None
    contract: str | None = None
    seniority: str | None = None
    industry: str | None = None
    salary_min: float | None = None
    salary_max: float | None = None
    salary_currency: str | None = None
    salary_period: str | None = None
    sponsorship: str | None = None
    posted_at: datetime | None = None
    expires_at: datetime | None = None
    application_url: str | None = None
    apply_email: str | None = None
    apply_instructions: str = ""
    hiring_contact: str | None = None
    questions: list[dict[str, Any]] = field(default_factory=list)
    evidence: dict[str, str] = field(default_factory=dict)


class DiscoveryAdapter(Protocol):
    name: str

    async def search(self, criteria: dict[str, Any], now: datetime) -> list[RawPosting]:
        """Roles that might fit. Matching happens afterwards, so an adapter may over-return."""
        ...

    async def fetch(self, url: str) -> RawPosting | None:
        """One listing by its address (a pasted job URL). None when this source cannot read it."""
        ...


@dataclass
class FormField:
    name: str
    label: str
    required: bool = True
    kind: str = "text"  # text | choice | file | declaration | captcha
    options: list[str] = field(default_factory=list)
    key: str = ""  # the page's own name for it; with the rest, what it takes to read it right
    section: str = ""
    help: str = ""
    itype: str = ""
    maxlength: int | None = None
    autocomplete: str = ""
    many: bool = False  # more than one of the choices may be picked
    pick_min: int | None = None
    pick_max: int | None = None
    date: str = ""  # it takes only a date: "day", or "month" for a month and a year


@dataclass
class FormSchema:
    """What the employer's form asks for, read just now (not from a stored copy)."""

    fields: list[FormField]
    version: str  # changes whenever the form changes: a different version means re-check


@dataclass
class FormReceipt:
    reference: str  # the employer's confirmation or application id
    evidence: str = ""  # the confirmation text or page, short
    provider: str = ""  # which applicant-tracking system took it
    steps: int = 1  # screens the form was drawn over
    documents: list[dict[str, Any]] = field(default_factory=list)  # [{name, bytes, sha256}]
    page: PagePicture | None = None
    # what the page held just before it was sent: [{field, label, value, step}]
    sent: list[dict[str, Any]] = field(default_factory=list)


# Called at checkpoints while a form is filled: ("field_completed", label=..., kind=...). It may
# raise to stop the run (skip or stop pressed) at any point before the submit button is pressed.
Progress = Callable[..., Awaitable[None]]
# Questions met while a form is being filled in, each {field, question, options?}: the answers that
# can honestly be given, by field.
Ask = Callable[[list[dict[str, Any]]], Awaitable[dict[str, str]]]


class Watcher(Protocol):
    """Someone looking on while a form is filled in. Pictures are only taken when there is."""

    async def wanted(self) -> bool: ...

    async def show(self, image: bytes) -> None: ...


class FormAdapter(Protocol):
    name: str
    real: bool  # a real form reaches a real employer; the fixture does not

    def supports(self, application_url: str) -> bool:
        """Is this one of the employer forms this adapter is approved to submit?"""
        ...

    async def read_form(self, application_url: str) -> FormSchema: ...

    async def submit(
        self,
        application_url: str,
        *,
        idempotency_key: str,
        values: dict[str, str],
        cv_text: str,
        cv_filename: str,
        cv_file: bytes | None = None,  # the CV as uploaded; else a PDF of the text
        progress: Progress | None = None,
        ask: Ask | None = None,
        watcher: Watcher | None = None,
    ) -> FormReceipt:
        """Submit. Must be safe to call twice with the same idempotency key, or raise
        AdapterError(code='ambiguous') when the outcome is unknown."""
        ...

    async def find_receipt(
        self, application_url: str, *, idempotency_key: str
    ) -> FormReceipt | None:
        """After a timeout: did the employer record this submission? None means it did not."""
        ...


@dataclass
class MailAttachment:
    filename: str
    content: bytes
    mime: str = "application/pdf"


@dataclass
class SentMessage:
    message_id: str  # the Message-ID we set, so a sent message can be found again
    thread_id: str | None = None
    provider_id: str | None = None


@dataclass
class InboundMessage:
    """A message that arrived in the candidate's mailbox. `snippet` is the provider's short
    preview and is read to classify the message; it is never stored."""

    provider_id: str
    thread_id: str | None
    message_id: str
    from_addr: str
    subject: str
    snippet: str
    received_at: datetime
    in_reply_to: str | None = None
    references: list[str] = field(default_factory=list)


class MailboxAdapter(Protocol):
    name: str
    real: bool  # a real mailbox reaches real people; the fixture does not

    async def send(
        self,
        token: str,
        *,
        sender: str,
        to: str,
        subject: str,
        body: str,
        attachments: list[MailAttachment],
        message_id: str,
    ) -> SentMessage:
        """Send. A timeout after the request left must raise AdapterError(code='ambiguous')."""
        ...

    async def find_sent(self, token: str, message_id: str) -> SentMessage | None:
        """Is there a sent message with this Message-ID? Used to settle an unknown outcome."""
        ...

    async def read_since(self, token: str, cursor: str | None) -> tuple[list[InboundMessage], str]:
        """New messages since `cursor` and the cursor to use next."""
        ...

    async def recent(self, token: str, since: datetime) -> list[InboundMessage]:
        """What came in since then, for a code an employer just sent. Moves no cursor."""
        ...

    async def revoke(self, token: str) -> None: ...
