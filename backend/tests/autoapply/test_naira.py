"""Nigerian adverts: pay in naira is read from the text, and places are placed in their country."""

import pytest

from app.autoapply import matching
from app.autoapply.postings import naira_pay


@pytest.mark.parametrize(
    ("text", "want"),
    [
        ("Salary: N250,000 - N300,000 monthly.", (250_000, 300_000, "month")),
        ("Remuneration: ₦4,800,000 per annum", (4_800_000, 4_800_000, "year")),
        ("Monthly net salary of NGN 180,000", (180_000, 180_000, "month")),
        ("Pay is ₦300k – ₦450k/month", (300_000, 450_000, "month")),
        ("Compensation: 300-400k", None),  # no currency said
        ("Annual salary: NGN 6-8 million", (6_000_000, 8_000_000, "year")),
        ("We raised NGN 500,000,000 in funding", None),  # not pay
        ("Salary: competitive. Stationery budget is N2,000", None),
        ("Section N200 applies", None),
    ],
)
def test_naira_pay(text, want):
    assert naira_pay(text) == want


def test_every_country_offered_is_understood():
    for place in ("Kuwait", "Brazil", "Norway", "Australia", "United Arab Emirates"):
        assert matching._named(place), place
    assert matching._covers(matching._named("Dubai, UAE"), "United Arab Emirates")
    assert matching._covers(matching._named("Kano"), "Nigeria")
    assert not matching._covers(matching._named("Oslo, Norway"), "Nigeria")
