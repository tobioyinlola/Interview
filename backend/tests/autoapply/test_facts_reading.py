"""Reading a CV without a model (when the AI service is busy or out of credit): the name, place,
links and skills still come through, and a link is never listed twice."""

import asyncio

import pytest

from app.adapters.interfaces import ProviderError
from app.autoapply import facts

CV = """JUSTUS OYINLOLA
Lagos, Nigeria | +234 703 244 7412 | justus@example.com | linkedin.com/in/justusoyinlola
https://linkedin.com/in/justusoyinlola

PROFESSIONAL SUMMARY
Product manager with years of fintech work.

CORE COMPETENCIES
Product Strategy • Roadmapping • User Research • SQL • A/B Testing
Tools: Jira, Figma, Amplitude

EXPERIENCE
Senior Product Manager, Acme - 2021 - Present
- Led payments onboarding
"""


class Busy:
    async def generate_json(self, **kw):  # type: ignore[no-untyped-def]
        raise ProviderError("The AI service is busy. Try again in a minute.")


class NoSkills:
    async def generate_json(self, **kw):  # type: ignore[no-untyped-def]
        import json

        return json.dumps(
            {
                "contact": {"name": "Justus Oyinlola", "email": "", "phone": "", "location": ""},
                "links": [
                    "linkedin.com/in/justusoyinlola",
                    "https://www.linkedin.com/in/justusoyinlola/",
                ],
                "skills": [],
                "history": [
                    {"title": "PM", "company": "Acme", "start": "2021", "end": "", "summary": ""}
                ],
                "education": [],
            }
        )


def test_without_the_ai_the_cv_still_gives_its_name_place_links_and_skills():
    d, by_model = asyncio.run(facts.extract(Busy(), CV, email="acct@x.co", name="Tobi"))
    assert by_model is False
    assert d["contact"]["name"] == "Justus Oyinlola"  # the CV's own name, not the account's
    assert d["contact"]["location"] == "Lagos, Nigeria"
    assert d["contact"]["email"] == "justus@example.com"
    assert d["links"] == ["https://linkedin.com/in/justusoyinlola"]  # once, written in full
    assert d["skills"] == [
        "Product Strategy", "Roadmapping", "User Research", "SQL", "A/B Testing",
        "Jira", "Figma", "Amplitude",
    ]  # fmt: skip


def test_a_model_reading_with_no_skills_gets_the_skills_heading_and_one_of_each_link():
    d, by_model = asyncio.run(facts.extract(NoSkills(), CV, email="acct@x.co", name="Tobi"))
    assert by_model is True
    assert "SQL" in d["skills"] and "Jira" in d["skills"]
    assert d["links"] == ["https://linkedin.com/in/justusoyinlola"]


@pytest.mark.parametrize(
    ("said", "place"),
    [
        ("Lagos, Nigeria", "Lagos, Nigeria"),
        ("Available across timezones", ""),
        ("Remote", ""),
        ("Lagos, Nigeria (Remote)", "Lagos, Nigeria"),
        ("Remote | Accra, Ghana", "Accra, Ghana"),
        ("Lagos, Nigeria - open to relocation", "Lagos, Nigeria"),
        ("Stoke-on-Trent, UK", "Stoke-on-Trent, UK"),
        ("", ""),
    ],
)
def test_what_is_no_place_is_never_given_as_one(said, place):
    from app.autoapply.package import contact_values

    data = {"contact": {"name": "Ada Okoye", "location": said}}
    assert facts.place_of(data) == place
    assert contact_values(data).get("location", "") == place
