"""A box for the year alone takes the year out of the whole date on file."""

import pytest

from app.autoapply import answers, planner
from app.autoapply.meaning import understand
from app.autoapply.package import resolve_answers


@pytest.mark.parametrize(
    ("on_file", "limit", "want"),
    [
        ("2022-03-01", 4, "2022"),
        ("March 2022", 4, "2022"),
        ("2022", 4, "2022"),
        ("2022-03-01", 10, "2022-03-01"),
        ("about 2022, when the company moved", 4, ""),  # a sentence is not a date
    ],
)
def test_the_year_is_taken_from_a_whole_date(on_file, limit, want):
    ask = {"field": "start-date-year-0", "label": "Start date year", "kind": "text",
           "key": "start-date-year-0", "section": "Work experience", "maxlength": limit,
           "required": True}  # fmt: skip
    q = answers.ask_of(ask)
    name = planner.kept_as(planner.asked_key(q, understand(q), ""))
    saved = {name: {"value": on_file, "source": "saved answer"}}
    got, _ = resolve_answers([ask], {}, {}, {}, saved, None)
    assert (got.get("start-date-year-0") or {}).get("value", "") == want
