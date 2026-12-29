"""One name per question: the same question in other words finds its answer, and a different one
never does. And what goes on a form is worked out for that form."""

from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any

import pytest

from app.autoapply import answers, gaps
from app.autoapply.adapters import FormField
from app.autoapply.browserform import controls_from, resolve_values
from app.autoapply.meaning import Question, question_key, understand
from app.autoapply.planner import Person, answer, shorten
from app.models import CandidateAnswer

NOW = datetime(2026, 3, 2, tzinfo=UTC)


def key(label: str, **kw: Any) -> str:
    return question_key(Question(label, **kw))


@pytest.mark.parametrize(
    "same",
    [
        ("What is your notice period?", "How soon can you start?", "Kündigungsfrist"),
        ("Expected salary", "What are your salary expectations?", "Desired compensation"),
        (
            "How many years of experience do you have with Kubernetes?",
            "Years of Kubernetes experience",
            "Years of experience with Kubernetes",
        ),
        ("Are you authorized to work in the UK?", "Do you have the right to work in the UK?"),
        (
            "Will you require sponsorship to work in the US?",
            "Do you need a visa to work in the US?",
        ),
        ("Do you hold a PMP certification?", "Are you PMP certified?"),
        ("Why do you want to work here?", "Why would you want to work here?"),
    ],
)
def test_the_same_question_has_one_key(same):
    assert len({key(x) for x in same}) == 1


@pytest.mark.parametrize(
    ("one", "other"),
    [
        ("Are you authorized to work in the UK?", "Are you authorized to work in the US?"),
        ("Do you require sponsorship?", "Can you work without sponsorship?"),
        ("Years of experience with Python", "Years of experience with Java"),
        (
            "Do you have 3+ years of Python experience?",
            "Do you have 8+ years of Python experience?",
        ),
        ("Expected salary", "Current salary"),
        ("Email", "Referee's email"),
        ("Are you willing to relocate?", "Are you unwilling to relocate?"),
        ("Why do you want to work here?", "Why did you leave your last job?"),
        ("Do you speak German?", "Do you speak French?"),
    ],
)
def test_different_questions_never_share_a_key(one, other):
    assert key(one) != key(other)


def test_every_key_fits_its_column():
    long = "How many years of experience do you have with " + "very " * 40 + "large systems?"
    assert len(key(long)) <= 64 and len(key("x" * 900)) <= 64


def test_an_answer_kept_under_the_old_name_is_still_found():
    q = Question("Do you enjoy pair programming at work?", "choice", ("Yes", "No"))
    old = answers.bank_key(q.label)
    me = Person(known={old: {"value": "Yes", "source": "saved answer"}})
    assert answer(q, understand(q), me, {}).value == "Yes"


def control(label: str, k: str, ctl: str = "text", **kw: Any) -> dict[str, Any]:
    base = {"ctl": ctl, "key": k, "label": label, "one": "", "options": [], "multi": False}
    return {**base, "required": True, "selector": f"#{k}", "type": "", **kw}


def names(*controls: dict[str, Any]) -> list[str]:
    return [c.name for c in controls_from({"controls": list(controls)})]


def test_a_box_about_somebody_else_never_gets_the_name_of_a_contact_detail():
    assert names(
        control("Email", "a"),
        control("Referee's email", "b"),
        control("Phone", "phone", section="Emergency contact"),
        control("Start date", "start", section="Work experience 1"),
        control("How many years of experience do you have with Go?", "d"),
    ) == ["email", "b", "q_phone", "start", "d"]


def test_name_beside_last_name_is_the_first_name():
    assert names(control("Name", "a"), control("Last name", "b")) == ["first_name", "last_name"]
    assert names(control("Prénom", "a"), control("Nom", "b")) == ["first_name", "last_name"]
    assert names(control("Name", "a"), control("Email", "b")) == ["name", "email"]


def test_the_only_document_asked_for_is_the_cv():
    cv = control("Attach your document", "f1", "file")
    assert names(cv) == ["resume"]
    assert names(cv, control("Resume", "f2", "file")) == ["f1", "resume"]
    assert names(control("Copy of your driving licence", "f1", "file")) == ["f1"]
    assert names(control("Lebenslauf", "a", "file"), control("Anschreiben", "b", "file")) == [
        "resume",
        "cover_letter",
    ]


def test_a_long_list_of_countries_is_read_whole():
    many = [f"Country {i}" for i in range(250)] + ["South Africa"]
    (c,) = controls_from({"controls": [control("Country", "c", "select", options=many)]})
    assert c.options[-1] == "South Africa"


def test_a_name_means_the_same_question_on_every_step_of_a_form():
    seen: dict[str, str] = {}
    us = control("Are you authorized to work in the US?", "q1", "select", options=["Yes", "No"])
    uk = control("Are you authorized to work in the UK?", "q2", "select", options=["Yes", "No"])
    (a,) = controls_from({"controls": [us]}, seen)
    (b,) = controls_from({"controls": [uk]}, seen)
    assert (a.name, b.name) == ("work_authorization", "q2")


def test_only_real_agreement_is_ticked_without_asking():
    raw = {
        "controls": [
            control("I agree to the privacy policy", "a", "single"),
            control("I agree to receive the newsletter", "b", "single"),
            control("I confirm I have five years of Java", "c", "single"),
            control("By typing my name I sign this application", "d", "single"),
        ]
    }
    assert resolve_values(controls_from(raw), {}) == {"a": "Yes"}


def live(*fields: FormField, prepared: dict[str, Any] | None = None, **known: str):
    """What goes on a form for somebody with these answers on file."""
    on_file = {k: {"value": v, "source": "saved answer"} for k, v in known.items()}
    job = SimpleNamespace(title="Engineer", company="Acme", region="United States")
    pkg = {"answers": prepared or {}}
    pkg, extra = answers.for_form(fields, pkg, on_file, {}, job, NOW)
    return {k: v["value"] for k, v in {**pkg["answers"], **extra}.items()}


def test_a_kept_answer_goes_on_a_form_the_way_round_it_is_asked():
    without = FormField("q", "Can you work in the US without sponsorship?", options=["Yes", "No"])
    needs = FormField("q", "Do you need sponsorship to work in the US?", options=["Yes", "No"])
    assert live(without, work_countries="Nigeria") == {"q": "No"}
    assert live(needs, work_countries="Nigeria") == {"q": "Yes"}


def test_an_answer_prepared_under_a_usual_name_is_not_put_into_another_question():
    """Packages made before this carried "requires_sponsorship: Yes" for any box of that name."""
    old = {
        "requires_sponsorship": {"value": "Yes", "source": "saved answer"},
        "notice_period": {"value": "1 month", "source": "saved answer"},
        "email": {"value": "ada@example.com", "source": "your verified CV"},
        "q9": {"value": "Blue", "source": "this application"},
    }
    f = FormField("requires_sponsorship", "Will the Polish office have to sponsor you in Kraków?")
    got = live(f, prepared=old)
    assert got == {"email": "ada@example.com", "q9": "Blue"}


def test_text_is_shortened_at_the_end_of_a_sentence_only():
    said = "I led a team of 12. We shipped v2.5 in 3 months. See https://ada.example.com/work."
    assert shorten(said, 500) == said
    assert shorten(said, 50) == "I led a team of 12. We shipped v2.5 in 3 months."
    assert shorten(said, 25) == "I led a team of 12."
    assert shorten(said, 12) == ""


def test_a_yes_for_here_is_kept_for_that_country_only():
    asked = {
        "field": "auth",
        "label": "Do you have the right to work here?",
        "options": ["Yes", "No"],
    }
    name = answers.reuse_name(asked, "auth", "Lagos, Nigeria")
    me = Person(known={name: {"value": "Yes", "source": "saved answer"}})
    q = answers.ask_of(asked)

    def said(region: str) -> str:
        return answer(q, understand(q), me, {"region": region}).value

    assert said("Abuja, Nigeria") == "Yes"
    assert said("Berlin, Germany") == said("United States") == said("Worldwide") == ""
    # a box to tick is a statement: a yes to a question does not tick it
    box = answers.ask_of({**asked, "kind": "declaration", "options": []})
    assert answer(box, understand(box), me, {"region": "Lagos, Nigeria"}).value == ""


def saved(**kw: str) -> dict[str, dict[str, str]]:
    return {k: {"value": v, "source": "your answer"} for k, v in kw.items()}


def test_a_gap_answered_once_is_good_for_every_form_that_asks_it():
    q = {"field": "a", "question": "How many years of Kubernetes experience do you have?"}
    kept = saved(years_experience__kubernetes="4")
    for label, options, said in (
        ("Years of experience with Kubernetes", [], "4"),
        ("Do you have 3+ years of Kubernetes experience?", ["Yes", "No"], "Yes"),
        ("Do you have at least 6 years of experience with Kubernetes?", ["Yes", "No"], "No"),
    ):
        asked = [{**q, "question": label, "options": options}]
        got, left = gaps.on_file(asked, facts={}, known=kept, region=None)
        assert got["a"]["value"] == said and not left
    other = [{**q, "question": "Years of experience with Terraform"}]
    assert gaps.on_file(other, facts={}, known=kept, region=None)[0] == {}


def test_the_section_a_box_stands_in_makes_it_another_question():
    mine = {"field": "e", "question": "Email"}
    theirs = {**mine, "section": "Emergency contact"}
    kept = saved(email="ada@example.com")
    assert gaps.on_file([mine], facts={}, known=kept, region=None)[0]
    got, left = gaps.on_file([theirs], facts={}, known=kept, region=None)
    assert not got and left


def test_no_question_only_they_can_answer_is_handed_to_a_model():
    asked = [
        {"field": "a", "question": "Do you require sponsorship?"},
        {"field": "b", "question": "What are your salary expectations?"},
        {"field": "c", "question": "Why do you want to work here?"},
    ]
    on_file = saved(requires_sponsorship="No", a="No", b="1")
    assert [q["field"] for q in gaps.for_model(asked, on_file)] == ["c"]


def test_an_answer_kept_under_a_pages_own_name_is_found_by_its_question():
    row = CandidateAnswer(
        field="np", question="What is your notice period?", value="A month", reusable=True
    )
    known = answers.known({"np": row}, None, {}, NOW)
    asked = [{"field": "x7", "question": "What is your  notice period?"}]
    assert gaps.on_file(asked, facts={}, known=known, region=None)[0]["x7"]["value"] == "A month"
