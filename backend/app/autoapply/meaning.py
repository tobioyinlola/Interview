"""What a question on an application form is really asking.

One place decides this for the server, the desktop app and reading ahead, so a question means the
same thing wherever it is met. See docs/auto-apply-engine.md."""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class Question:
    """A question as the form shows it."""

    label: str
    kind: str = "text"  # text | choice | file | declaration
    options: tuple[str, ...] = ()
    required: bool = False
    key: str = ""  # the page's own name for the box
    help: str = ""
    section: str = ""  # the heading it stands under ("References", "Work experience")
    itype: str = ""  # email, tel, number, date, url...
    autocomplete: str = ""
    maxlength: int | None = None


@dataclass(frozen=True)
class Meaning:
    """topic is a canonical name (email, work_authorization, years_experience...) or "" when it is
    the form's own question. An answer on file is used only when `subject` is the applicant."""

    topic: str = ""
    subject: str = "applicant"  # applicant | other
    negated: bool = False  # "without sponsorship", "not subject to"
    place: str = ""  # the country asked about
    about: str = ""  # the skill, tool or licence asked about ("Kubernetes")
    sensitive: bool = False  # only the person may answer
    voluntary: bool = False  # equal-opportunity questions
    confidence: float = 0.0
    tags: tuple[str, ...] = field(default=())


def understand(q: Question) -> Meaning:
    """The meaning of one question. Unsure is low confidence, never a guess."""
    from app.autoapply.browserform import canonical, semantic

    topic = semantic(q.label) or canonical(q.label, "")
    return Meaning(topic=topic, confidence=0.5 if topic else 0.0)


def question_key(q: Question) -> str:
    """One key for the same question asked in different words, on any form."""
    m = understand(q)
    if m.topic:
        return "|".join((m.topic, m.subject, "not" if m.negated else "", m.place, m.about))
    from app.autoapply.answers import bank_key

    return bank_key(q.label)
