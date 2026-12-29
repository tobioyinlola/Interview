"""What the page says around a question reaches whoever answers it: the heading it stands under, its
help, its limit, its kind and its autocomplete hint. Without them "Email" under "Emergency contact"
is the person's own."""

from datetime import UTC, datetime

from app.autoapply import answers
from app.autoapply import browserform as b


def box(key, label, **more):
    base = {"ctl": "text", "type": "text", "required": True, "selector": f"#{key}"}
    return {"key": key, "label": label, "options": [], "multi": False, "one": "", **base, **more}


ALL = {"section": "Reference", "help": "Work phone", "maxlength": 20, "autocomplete": "tel"}


def test_the_schema_and_the_question_asked_carry_everything():
    raw = {"controls": [box("p1", "Phone", type="tel", **ALL)]}
    controls = b.controls_from(raw)
    (f,) = b.schema_from(controls, False).fields
    (q,) = b._unanswered(controls, {})
    for k, v in {**ALL, "itype": "tel", "key": "p1"}.items():
        assert getattr(f, k) == v and q[k] == v, k


def test_an_id_like_the_persons_own_never_fills_somebody_elses_box():
    raw = {
        "controls": [
            box("email", "Email", section="Emergency contact", autocomplete="email"),
            box("phone", "Phone", section="Reference", type="tel"),
        ]
    }
    controls = b.controls_from(raw)
    mine = {"email": "ada@example.com", "phone": "+2348012345678"}
    assert b.resolve_values(controls, mine) == {}
    assert len(b._unanswered(controls, mine)) == 2  # the person is asked


def test_the_server_leaves_somebody_elses_details_to_the_person():
    """What the desktop app asks (DraftQuestion) and what the server's own engine asks go here."""
    known = {
        "email": {"value": "ada@example.com", "source": "your answers"},
        "phone": {"value": "+2348012345678", "source": "your answers"},
    }
    person = answers.person_of(known, {"email": "ada@example.com"}, "", datetime.now(UTC))
    raw = {
        "controls": [
            box("e", "Email", section="Your details"),
            box("email", "Email", section="Emergency contact", autocomplete="email"),
            box("phone", "Phone", section="Reference", type="tel"),
        ]
    }
    asked = b._unanswered(b.controls_from(raw), {})
    done, left = answers.settle(asked, person, {})
    assert {k: v["value"] for k, v in done.items()} == {"email": "ada@example.com"}
    assert [q["field"] for q, _ in left] == ["q_email", "q_phone"]
