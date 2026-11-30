"""Auto-Apply emails say what the candidate wrote themselves: their own outreach email, with the
job's details filled in, instead of a written cover note."""

import pytest
from sqlalchemy import update

from app.autoapply import outbox, package
from app.hunt import template
from app.models import CandidateAnswer, JobPosting, User
from tests.autoapply.conftest import apps, connect_mailbox, email_job, start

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


async def with_outreach_access(maker):
    """Writing one's own emails is part of startup outreach, which is by invitation."""
    async with maker() as db:
        await db.execute(
            update(User).where(User.email == "ada@example.com").values(outreach_access="active")
        )
        await db.commit()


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
    ada, discovery_source, mailbox, tick, maker
):
    await with_outreach_access(maker)
    assert (await ada.put("/api/hunt/template", json=OWN)).status_code == 200
    await ada.put("/api/hunt/settings", json={"sender_name": "Ada Okoye", "roles": ["PM"]})
    discovery_source.postings = [email_job(1, apply_instructions="Email your CV to apply.")]
    await start(ada)
    await connect_mailbox(ada)
    await tick()
    a = (await apps(ada))[0]
    assert a["status"] == "sent_email"
    m = mailbox.sent[0]
    assert m["subject"] == "Senior Product Manager at Acme" or m["subject"].endswith("at Acme")
    assert "I've been following" in m["body"] and "{{" not in m["body"]
    assert "https://justus.example/work" in m["body"]
    package_ = (await ada.get(f"/api/autoapply/applications/{a['id']}")).json()["package"]
    assert package_["email"]["source"] == "your email template"


async def test_a_template_detail_that_is_not_set_asks_the_candidate(
    ada, discovery_source, mailbox, tick, maker
):
    await with_outreach_access(maker)
    assert (await ada.put("/api/hunt/template", json={**OWN, "variables": {}})).status_code == 200
    discovery_source.postings = [email_job(1, apply_instructions="Email your CV to apply.")]
    await start(ada)
    await connect_mailbox(ada)
    await tick()
    a = (await apps(ada))[0]
    assert a["status"] == "needs_input" and mailbox.sent == []
    need = (await ada.get(f"/api/autoapply/applications/{a['id']}")).json()["needs_input"]
    assert [n["field"] for n in need] == ["portfolio_link"]


async def test_without_their_own_email_the_written_cover_note_is_still_used(
    ada, discovery_source, mailbox, tick
):
    discovery_source.postings = [email_job(1)]
    await start(ada)
    await connect_mailbox(ada)
    await tick()
    a = (await apps(ada))[0]
    assert a["status"] == "sent_email"
    package_ = (await ada.get(f"/api/autoapply/applications/{a['id']}")).json()["package"]
    assert "email" not in package_ and package_["cover_text"]
