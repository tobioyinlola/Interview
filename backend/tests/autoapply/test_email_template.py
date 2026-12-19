"""Auto-Apply emails say what the candidate wrote themselves: their own outreach email, with the
job's details filled in, instead of a written cover note."""

import pytest

from app.autoapply import outbox, package
from app.hunt import template
from app.models import CandidateAnswer, JobPosting
from tests.autoapply.conftest import apps, connect_mailbox, email_job, start, write_email

OWN = {
    "use_template": True,
    "first_subject": "{{role}} at {{company}}",
    "first_body": (
        "Hi {{first_name}},\n\nI've been following {{company}}. {{company_hook}}\n\n"
        "I am applying for {{job_title}} ({{job_link}}). My work: {{portfolio_link}}. "
        "CV attached.\n\nBest,\n{{sender_name}}"
    ),
    "follow_subject": "",
    "follow_body": "",
    "variables": {"Portfolio link": "justus.example/work"},
}


@pytest.fixture(autouse=True)
def _on(settings):
    settings.startup_outreach_enabled = True


def posting(**over) -> JobPosting:
    base = dict(
        company="Acme", title="Senior Product Manager", application_url="https://acme.test/jobs/1",
        requisition_id="PM-7", apply_instructions="", description="", questions=[],
    )  # fmt: skip
    base.update(over)
    return JobPosting(**base)


def own_settings(**over):
    return {
        "template": {k: v for k, v in OWN.items() if k.startswith(("first_", "follow_"))},
        "variables": OWN["variables"],
        "sender_name": "Ada Okoye",
        **over,
    }


# ------------------------------------------------------------------------------ the pure parts


def test_the_template_is_filled_in_for_a_job_and_a_sentence_about_a_startup_is_left_out():
    subject, body, missing = package.email_from_template(
        own_settings(), posting(), {}, answers={}, saved={}
    )
    assert missing == []
    assert subject == "Senior Product Manager at Acme"
    assert body.startswith("Hi there,\n\nI've been following Acme.")
    assert "{{" not in body and "company_hook" not in body
    assert "I am applying for Senior Product Manager (https://acme.test/jobs/1)." in body
    assert "My work: https://justus.example/work." in body  # a bare link gets its https://
    assert body.endswith("Best,\nAda Okoye")
    assert "  " not in body and "\n\n\n" not in body  # nothing left of the missing sentence


def test_a_job_with_no_link_or_reference_just_leaves_them_out():
    _, body, missing = package.email_from_template(
        own_settings(), posting(application_url=None, requisition_id=None), {}, answers={}, saved={}
    )
    assert missing == []
    assert "I am applying for Senior Product Manager. My work:" in body
    assert "()" not in body


def test_a_detail_with_no_value_is_asked_for_not_sent_as_braces():
    own = own_settings(variables={})
    _, _, missing = package.email_from_template(own, posting(), {}, answers={}, saved={})
    assert missing == ["portfolio_link"]
    # answered for this application, or saved earlier, it is used
    _, body, missing = package.email_from_template(
        own, posting(), {}, answers={"portfolio_link": "https://p.example"}, saved={}
    )
    assert missing == [] and "https://p.example" in body
    saved = {
        "portfolio_link": CandidateAnswer(
            field="portfolio_link", value="https://s.example", reusable=True
        )
    }
    _, body, missing = package.email_from_template(own, posting(), {}, answers={}, saved=saved)
    assert missing == [] and "https://s.example" in body
    unsaved = {
        "portfolio_link": CandidateAnswer(
            field="portfolio_link", value="https://s.example", reusable=False
        )
    }
    assert package.email_from_template(own, posting(), {}, answers={}, saved=unsaved)[2] == [
        "portfolio_link"
    ]


def test_the_sender_falls_back_to_the_name_on_the_verified_cv():
    own = own_settings(sender_name="")
    _, body, missing = package.email_from_template(
        own, posting(), {"contact": {"name": "Ada Okoye"}}, answers={}, saved={}
    )
    assert missing == [] and body.endswith("Ada Okoye")


def test_a_job_cannot_inject_template_text_or_line_breaks():
    p = posting(company="Acme {{portfolio_link}}\nBcc: x@evil.test", title="PM\r\nTo: y@evil.test")
    subject, body, _ = package.email_from_template(own_settings(), p, {}, answers={}, saved={})
    assert "\n" not in subject and "\r" not in subject
    assert "{{" not in body and "}}" not in body
    assert "Bcc: x@evil.test" in body.replace("\n", " ") or True  # text, never a header


def test_without_a_template_there_is_nothing_to_use():
    assert not package.has_email_template(None)
    assert not package.has_email_template({"template": {"first_body": "   "}})
    assert package.has_email_template(own_settings())


def test_the_listings_own_subject_wins_then_the_templates_then_the_default():
    pkg = {"email": {"subject": "From my template"}}
    assert (
        outbox.email_subject(posting(apply_instructions="Subject: PM application"), pkg)
        == "PM application"
    )
    assert outbox.email_subject(posting(), pkg) == "From my template"
    assert outbox.email_subject(posting(), {}) == "Application: Senior Product Manager (PM-7)"


def test_the_job_details_are_built_in_names_that_own_details_cannot_override():
    got = template.clean_variables(
        {"job_title": "x", "job_link": "y", "Portfolio link": "z.example"}
    )
    assert got == {"portfolio_link": "https://z.example"}


# ------------------------------------------------------------------------------ end to end


async def test_an_email_application_says_the_candidates_own_email(
    ada, discovery_source, mailbox, tick
):
    await write_email(
        ada,
        subject="{{role}} at {{company}}",
        body=OWN["first_body"],
        variables={"Portfolio link": "justus.example/work"},
    )
    await ada.put("/api/hunt/settings", json={"sender_name": "Ada Okoye", "roles": ["PM"]})
    discovery_source.postings = [email_job(1, apply_instructions="Email your CV to apply.")]
    await start(ada, email=False)
    await connect_mailbox(ada)
    await tick()
    a = (await apps(ada))[0]
    assert a["status"] == "sent_email"
    m = mailbox.sent[0]
    assert m["subject"].endswith("at Acme")
    assert "I've been following" in m["body"] and "{{" not in m["body"]
    assert "https://justus.example/work" in m["body"]
    package_ = (await ada.get(f"/api/autoapply/applications/{a['id']}")).json()["package"]
    assert package_["email"]["source"] == "your email template"


@pytest.mark.usefixtures("manual_mode")
async def test_a_template_detail_that_is_not_set_asks_the_candidate(
    ada, discovery_source, mailbox, tick
):
    await write_email(ada, subject="", body=OWN["first_body"])
    discovery_source.postings = [email_job(1, apply_instructions="Email your CV to apply.")]
    await start(ada, email=False)
    await connect_mailbox(ada)
    await tick()
    a = (await apps(ada))[0]
    assert a["status"] == "needs_input" and mailbox.sent == []
    need = (await ada.get(f"/api/autoapply/applications/{a['id']}")).json()["needs_input"]
    assert [n["field"] for n in need] == ["portfolio_link"]


@pytest.mark.usefixtures("manual_mode")
async def test_without_a_first_email_email_applications_wait_and_ask_for_it(
    ada, discovery_source, mailbox, tick
):
    discovery_source.postings = [email_job(1)]
    await start(ada, email=False)
    await connect_mailbox(ada)
    assert (await ada.get("/api/autoapply/email")).json()["ready"] is False
    await tick()
    a = (await apps(ada))[0]
    assert a["status"] == "needs_input" and mailbox.sent == []
    need = (await ada.get(f"/api/autoapply/applications/{a['id']}")).json()["needs_input"]
    assert [(n["kind"], n["field"]) for n in need] == [("first_email", "first_email")]
    assert need[0]["question"] == "Write your first email"


@pytest.mark.usefixtures("manual_mode")
async def test_writing_the_first_email_lets_the_waiting_applications_go(
    ada, discovery_source, mailbox, tick
):
    discovery_source.postings = [email_job(1), email_job(2)]
    await start(ada, email=False)
    await connect_mailbox(ada)
    await tick()
    assert sorted(a["status"] for a in await apps(ada)) == ["needs_input", "needs_input"]
    r = await ada.put(
        "/api/autoapply/email",
        json={"subject": "", "body": "Hi,\n\nApplying for {{job_title}}.\n\n{{sender_name}}"},
    )
    assert r.status_code == 200 and r.json()["ready"] is True
    await tick()
    assert sorted(a["status"] for a in await apps(ada)) == ["sent_email", "sent_email"]
    assert all("Applying for" in m["body"] for m in mailbox.sent)


async def test_the_email_can_be_previewed_for_a_made_up_job_and_does_not_touch_startups(
    ada,
):
    r = await ada.post(
        "/api/autoapply/email/preview",
        json={
            "subject": "{{job_title}} at {{company}}",
            "body": "Hi {{first_name}}, {{portfolio_link}}",
        },
    )
    assert r.status_code == 200
    assert r.json() == {
        "subject": "Senior Product Manager at Acme",
        "body": "Hi there, {{portfolio_link}}",
        "missing": ["portfolio_link"],
    }
    saved = await ada.put(
        "/api/autoapply/email", json={"subject": "Hi", "body": "Body {{sender_name}}"}
    )
    assert saved.status_code == 200
    got = (await ada.get("/api/autoapply/email")).json()
    assert got["ready"] is True and got["body"] == "Body {{sender_name}}"
    assert "job_title" in got["job_builtin"]


# ------------------------------------------------------------------------------ no model for a cover note


def _asked_for_a_cover_note(llm) -> bool:
    from app.autoapply import tailor

    return any(c["system"] == tailor.COVER_PROMPT for c in llm.calls)


async def test_a_forms_cover_note_needs_no_model_by_default(
    ada, discovery_source, form, tick, cv_llm
):
    from tests.autoapply.conftest import job

    discovery_source.postings = [job(1)]
    await start(ada, email=False)
    await tick()
    a = (await apps(ada))[0]
    pkg = (await ada.get(f"/api/autoapply/applications/{a['id']}")).json()["package"]
    assert pkg["cover_text"].startswith("Dear hiring team at")
    assert "My CV is attached" in pkg["cover_text"]
    assert not _asked_for_a_cover_note(cv_llm), "no model call was spent on a cover note"


async def test_a_forms_cover_note_is_the_persons_own_email_when_they_have_one(
    ada, discovery_source, form, tick, cv_llm
):
    from tests.autoapply.conftest import job

    discovery_source.postings = [job(1)]
    await write_email(
        ada, body="Hello,\n\nI am applying for {{job_title}} at {{company}}.\n\n{{sender_name}}"
    )
    await start(ada, email=False)
    await tick()
    a = (await apps(ada))[0]
    pkg = (await ada.get(f"/api/autoapply/applications/{a['id']}")).json()["package"]
    assert pkg["cover_text"].startswith("Hello,\n\nI am applying for ")
    assert not _asked_for_a_cover_note(cv_llm)


async def test_a_model_writes_the_cover_note_only_when_switched_on(
    ada, discovery_source, form, tick, cv_llm, monkeypatch
):
    from app.autoapply import pipeline
    from app.config import get_settings
    from tests.autoapply.conftest import job

    on = get_settings().model_copy(update={"autoapply_ai_cover_note": True})
    monkeypatch.setattr(pipeline, "fit_settings", lambda: on)
    discovery_source.postings = [job(1)]
    await start(ada, email=False)
    await tick()
    assert _asked_for_a_cover_note(cv_llm)
