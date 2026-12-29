"""The application package: everything that will be sent for one application, frozen so that what
was submitted can always be shown exactly, whatever the candidate edits afterwards."""

from datetime import datetime
from typing import Any

from app import metrics
from app.adapters.interfaces import LlmProvider
from app.autoapply import answers as answers_mod
from app.autoapply import gaps, tailor
from app.autoapply.browserform import pick
from app.autoapply.postings import apply_to
from app.hunt import template
from app.models import Application, CandidateAnswer, CandidateFacts, JobPosting

# Application states after which the package may never change again.
FROZEN = {"sending", "submitted", "sent_email", "confirmation_pending"}
SUPPORTED_KINDS = {"text", "choice", "declaration"}


def contact_values(facts: dict[str, Any]) -> dict[str, str]:
    """What the verified CV facts can answer on their own, under the names forms use for it. Only
    what the facts really hold: a form asking for anything else is asked of the candidate."""
    c = facts.get("contact") or {}
    name = str(c.get("name") or "").strip()
    parts = name.split()
    location = str(c.get("location") or "").strip()
    links = [str(x) for x in facts.get("links") or [] if isinstance(x, str)]
    linkedin = next((x for x in links if "linkedin.com" in x.lower()), "")
    github = next((x for x in links if "github.com" in x.lower()), "")
    website = next((x for x in links if x not in (linkedin, github)), "")
    latest = (facts.get("history") or [{}])[0]
    out = {
        "name": name,
        "full_name": name,
        "first_name": parts[0] if parts else "",
        "last_name": " ".join(parts[1:]),
        "email": str(c.get("email") or "").strip(),
        "phone": str(c.get("phone") or "").strip(),
        "location": location,
        "country": location.rsplit(",", 1)[-1].strip() if "," in location else "",
        "linkedin": linkedin,
        "github": github,
        "website": website,
        "current_company": str(latest.get("company") or "").strip()
        if isinstance(latest, dict)
        else "",
    }
    return {k: v for k, v in out.items() if v}


class FrozenError(Exception):
    """A package that has already gone out cannot be rebuilt."""


def posting_snapshot(p: JobPosting) -> dict[str, Any]:
    return {
        "id": str(p.id),
        "company": p.company,
        "title": p.title,
        "requisition_id": p.requisition_id,
        "description": p.description,
        "region": p.region,
        "arrangement": p.arrangement,
        "contract": p.contract,
        "salary": [p.salary_min, p.salary_max, p.salary_currency, p.salary_period],
        "sponsorship": p.sponsorship,
        "application_url": p.application_url,
        "apply_email": p.apply_email,
        "apply_instructions": p.apply_instructions,
        "evidence": p.evidence,
    }


def resolve_answers(
    questions: list[dict[str, Any]],
    facts: dict[str, Any],
    per_application: dict[str, Any],
    saved: dict[str, CandidateAnswer],
    extra: dict[str, dict[str, str]] | None = None,
    region: str | None = None,
) -> tuple[dict[str, dict[str, str]], list[dict[str, Any]]]:
    """Fill in the form's questions from what is known, and list exactly what is still missing.

    Order: an answer given for this application; then a saved answer the candidate approved for
    reuse; then a verified CV fact. A declaration is only ever the candidate's own, given for this
    application, and an answer is never invented."""
    answers: dict[str, dict[str, str]] = {}
    missing: list[dict[str, Any]] = []
    for q in questions:
        field = str(q.get("field", ""))
        label = str(q.get("label") or field)
        required = bool(q.get("required", True))
        kind = str(q.get("kind", "text"))
        if kind not in SUPPORTED_KINDS:
            missing.append(
                {
                    "kind": "unsupported",
                    "field": field,
                    "question": label,
                    "reason": f"This form has a {kind} step that cannot be done automatically.",
                }
            )
            continue
        if field in per_application:
            answers[field] = {"value": str(per_application[field]), "source": "this application"}
            continue
        opts = [str(o) for o in q.get("options") or []]
        own = gaps.own_answer(label, kind, opts, region, extra)
        if own is not None:  # what they said when we asked them exactly this
            if kind == "declaration" and gaps.is_no(own["value"]):
                if required:
                    missing.append({"kind": "declined", "field": field, "question": label})
                continue
            answers[field] = own
            metrics.autoapply_answers.labels("gap").inc()
            continue
        right = answers_mod.apply_work_right([(field, label)], region, extra or {})
        if right and (not opts or pick(opts, right[field]["value"]) is not None):
            answers[field] = right[field]
            metrics.autoapply_answers.labels("profile").inc()
            continue
        if extra and field in extra and (not opts or pick(opts, extra[field]["value"]) is not None):
            # a saved answer (under any of its names), a search preference or a CV fact
            answers[field] = dict(extra[field])
            metrics.autoapply_answers.labels("profile").inc()
            continue
        # the same question in other words ("When can you start?" is the notice period), and the
        # voluntary diversity questions, answered by decline: no model needed for either
        alias = answers_mod.field_for_label(label)
        if extra and alias and alias in extra and kind != "declaration":
            if not opts or pick(opts, extra[alias]["value"]) is not None:
                answers[field] = {**extra[alias], "source": extra[alias]["source"]}
                metrics.autoapply_answers.labels("wording").inc()
                continue
        bank = (extra or {}).get(answers_mod.bank_key(label))
        if bank and kind != "declaration" and (not opts or pick(opts, bank["value"]) is not None):
            answers[field] = {"value": bank["value"], "source": "your earlier answer"}
            metrics.autoapply_answers.labels("remembered").inc()
            continue
        if opts and answers_mod.is_eeo(label) and answers_mod.decline_option(opts):
            answers[field] = {
                "value": answers_mod.decline_option(opts),
                "source": "left undisclosed, as is your default",
            }
            metrics.autoapply_answers.labels("decline").inc()
            continue
        if kind == "declaration" and answers_mod.consent(label):
            answers[field] = {"value": "Yes", "source": "you turned on Auto-Apply"}
            continue
        if extra and field in extra and kind != "declaration":
            # on file, but not in the form's own words: put into them below (never guessed)
            missing.append(
                {
                    "kind": "answer",
                    "field": field,
                    "question": label,
                    "reason": "Your saved answer does not match the form's choices.",
                }
            )
            continue
        if kind == "declaration" and answers_mod.is_legal(field, label):
            if required:
                missing.append(
                    {
                        "kind": "declaration",
                        "field": field,
                        "question": label,
                        "reason": "Only you can make this declaration.",
                    }
                )
            continue
        if kind == "declaration":
            if required:
                missing.append(
                    {
                        "kind": "declaration",
                        "field": field,
                        "question": label,
                        "reason": "The form needs this and it could not be answered from your CV.",
                    }
                )
            continue
        if field in saved and saved[field].reusable:
            answers[field] = {"value": saved[field].value, "source": "saved answer"}
            continue
        known = contact_values(facts)
        if field in known:
            answers[field] = {"value": known[field], "source": "your verified CV"}
            continue
        if required:
            missing.append(
                {
                    "kind": "answer",
                    "field": field,
                    "question": label,
                    "reason": "The form needs this and you have not answered it yet.",
                }
            )
    return answers, missing


def has_email_template(own: dict[str, Any] | None) -> bool:
    """Does this candidate have their own first-note email written?"""
    return bool(str(((own or {}).get("template") or {}).get("first_body") or "").strip())


def email_from_template(
    own: dict[str, Any],
    posting: JobPosting,
    facts: dict[str, Any],
    *,
    answers: dict[str, Any],
    saved: dict[str, CandidateAnswer],
) -> tuple[str, str, list[str]]:
    """(subject, body, missing) for an email about this job, from the candidate's own template,
    their own details, and anything they answered for this application or saved. Missing: names
    that still have no value."""
    tpl = own.get("template") or {}
    wanted = template.used(str(tpl.get("first_subject") or "") + "\n" + str(tpl.get("first_body")))
    have = template.clean_variables(own.get("variables") or {})
    extra: dict[str, str] = {}
    for n in wanted:  # what this application or the saved answers already hold
        if n in have or n in template.BUILTIN or n in template.JOB_BUILTIN:
            continue
        v = answers.get(n)
        if not v and n in saved and saved[n].reusable:
            v = saved[n].value
        if v:
            extra[n] = str(v)
    sender = str(own.get("sender_name") or "") or str(
        (facts.get("contact") or {}).get("name") or ""
    )
    vals = template.job_values(
        own.get("variables") or {},
        sender_name=sender,
        company=posting.company,
        role=posting.title,
        link=posting.application_url or "",
        ref=posting.requisition_id or "",
        extra=extra,
    )
    return template.compose_job(tpl, vals)


async def build(
    *,
    app: Application,
    posting: JobPosting,
    facts_row: CandidateFacts | None,
    cv_text: str,
    saved: dict[str, CandidateAnswer],
    llm: LlmProvider,
    channel: str,
    match: dict[str, Any],
    profile_version: int,
    now: datetime,
    criteria: dict[str, Any] | None = None,
    email_template: dict[str, Any] | None = None,
    ai_cover: bool = False,
    autonomous: bool = False,
    allow: answers_mod.Allow | None = None,
) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
    """(package, missing). `missing` empty means the package is complete; the caller freezes it.

    `email_template` is the candidate's own first-note email (their outreach template, with their
    own details): when they have one, an email application says exactly that, with the job's
    details filled in, instead of a written cover note."""
    if app.status in FROZEN:
        raise FrozenError("this application has already gone out")
    if facts_row is None or facts_row.verified_at is None:
        return None, [
            {
                "kind": "verify_facts",
                "field": "",
                "question": "Check the details read from your CV",
                "reason": "Confirm your work history, contact details and skills before applying.",
            }
        ]
    facts = facts_row.data
    extra = answers_mod.known(saved, criteria, facts, now)
    answers, missing = resolve_answers(
        posting.questions or [], facts, app.answers or {}, saved, extra, posting.region
    )
    if missing:
        # what nothing on file answers is written from the CV and the job (never a legal statement)
        options = {str(q.get("field")): q.get("options") or [] for q in posting.questions or []}
        drafted = await answers_mod.draft(
            llm,
            [
                {**m, "options": options.get(m["field"], [])}
                for m in gaps.for_model(missing, extra)
                if m["kind"] not in ("unsupported", "declined")
            ],
            facts=facts,
            cv_text=cv_text,
            saved=extra,
            autonomous=autonomous,
            allow=allow,
            job={
                "title": posting.title,
                "company": posting.company,
                "description": posting.description,
            },
        )
        for field, value in drafted.items():
            answers[field] = {"value": value, "source": "written from your CV"}
            metrics.autoapply_answers.labels("model").inc()
        missing = [
            {**m, "options": options[m["field"]]} if options.get(m["field"]) else m
            for m in missing
            if m["field"] not in drafted
        ]
        for _ in missing:
            metrics.autoapply_answers.labels("skipped").inc()
    if missing:
        return None, missing
    # everything else already known travels too, for questions only the live form asks
    for field, a in extra.items():
        answers.setdefault(field, dict(a))
    # The contact details every form asks for always travel with the package, taken from the
    # facts the candidate verified, so a form that asks for them later can be filled honestly.
    for field, value in contact_values(facts).items():
        answers.setdefault(field, {"value": value, "source": "your verified CV"})
    # what the candidate answered for this application, including questions only the live form asked
    for field, value in (app.answers or {}).items():
        answers.setdefault(field, {"value": str(value), "source": "this application"})
    # The CV is sent as the candidate uploaded and confirmed it: no rewording, no reordering. (Only
    # the cover note is written for the role.)
    cv_out, note = cv_text, {"mode": "as_uploaded", "reverted": []}
    email_note: dict[str, Any] | None = None
    if channel == "email" and has_email_template(email_template):
        subject, cover, absent = email_from_template(
            email_template or {},
            posting,
            facts,
            answers=app.answers or {},
            saved=saved,
        )
        if absent:
            return None, [
                {
                    "kind": "answer",
                    "field": n,
                    "save_as": n,
                    "question": f"What should {{{{{n}}}}} say in your emails?",
                    "reason": "Your email template uses it and it has no value yet. You can set "
                    "it once under Startups, Emails.",
                }
                for n in absent
            ]
        email_note = {"subject": subject, "source": "your email template"}
    elif channel == "email" and autonomous:
        # no template written yet: a short plain note from the verified facts (nothing invented)
        # goes out instead of waiting for the person, who never has to approve a job
        cover = tailor.plain_cover(facts, posting)
    elif channel == "email":
        # an application by email says what the candidate wrote: it waits until they have written it
        return None, [
            {
                "kind": "first_email",
                "field": "first_email",
                "question": "Write your first email",
                "reason": "Emails to employers say exactly what you write, with the job filled "
                "in. Write it once and your email applications go out.",
            }
        ]
    else:
        # the cover letter box of a form: the person's own first email when they have written
        # one, else a short plain note from the verified facts. A model writes it only when
        # AUTOAPPLY_AI_COVER_NOTE is switched on (it is a model call for every application).
        cover = ""
        if has_email_template(email_template):
            _, body, absent = email_from_template(
                email_template or {}, posting, facts, answers=app.answers or {}, saved=saved
            )
            if not absent:
                cover = body
        if not cover:
            cover = (
                await tailor.cover_note(llm, facts, cv_text, posting)
                if ai_cover
                else tailor.plain_cover(facts, posting)
            )
    if channel == "form":
        destination = {"channel": "form", "url": posting.application_url}
    elif channel == "manual":
        destination = {"channel": "manual", "url": posting.application_url}
    else:
        destination = {
            "channel": "email",
            "to": apply_to(posting),
            "instructions": posting.apply_instructions,
        }
    return {
        "posting": posting_snapshot(posting),
        "destination": destination,
        "cv": {
            "original_text": cv_text,  # the CV as it was when this was prepared
            "submitted_text": cv_out,  # exactly what is sent
            "facts_version": facts_row.version,
            "tailoring": note,
        },
        "answers": answers,
        "cover_text": cover,
        **({"email": email_note} if email_note else {}),
        "match": match,
        "profile_version": profile_version,
        "prepared_at": now.isoformat(),
    }, []


def freeze(app: Application, package: dict[str, Any], now: datetime) -> None:
    if app.status in FROZEN:
        raise FrozenError("this application has already gone out")
    app.package = package
    app.package_frozen_at = now
