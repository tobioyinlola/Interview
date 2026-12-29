"""Choosing a form's option by what it means."""

import pytest

from app.autoapply.choose import choose, decline

Y = "Yes, but only with sponsorship"
CASES = [
    (["Less than 5 years", "5 years or more"], "5 years", 1),
    (["Yes, I will require sponsorship", "No"], "Yes", None),
    (["I do not have the right to work", "I have the right to work"], "have the right to work", 1),
    (["Not Nigeria", "Nigeria"], "Nigeria", 1),
    (["No notice", "2 weeks", "1 month"], "1 month notice", 2),
    ([Y, "Yes, without sponsorship", "No"], "Yes", None),
    (["Yes", Y], "Yes", 0),
    ([Y, "No"], "Yes", None),
    (["Yes", "No"], "no", 1),
    (["United States", "Nigeria"], "Nigeria", 1),
    (["Prefer not to disclose", "Man"], "prefer not to", 0),
    (["Yes", "No"], "maybe", None),
    (["United Kingdom", "United States"], "United", None),
    (["I am a veteran", "I am not a veteran"], "I am not a veteran", 1),
    (["0-1", "2-4", "5-7", "8+"], "8", 3),
    (["0-2 years", "3-5 years", "5-10 years"], "5", None),
    (["Under 1 year", "1 to 3 years", "More than 3 years"], "6 months", 0),
    (["None", "1-2", "3+"], "0", 0),
    (["Level 1", "Level 10"], "1", 0),
    (["Great Britain", "France", "Germany"], "UK", 0),
    (["US", "CA", "Other"], "Lagos, Nigeria", 2),
    (["US", "Europe", "Other"], "Lagos, Nigeria", 2),
    (["Europe", "Africa", "Asia"], "Nigeria", 1),
    (["Africa", "EMEA"], "Nigeria", 0),
    (["Nigeria (+234)", "Niger (+227)"], "Nigeria", 0),
    (["Outside the US", "In the US"], "Lagos, Nigeria", 0),
    (["Deutschland", "Vereinigtes Königreich"], "UK", 1),
    (["£40,000 - £50,000", "£50,001 - £60,000", "£60,001+"], "£55,000 a year", 1),
    (["$80k-$100k", "$100k-$120k"], "90,000 USD a year", 0),
    (["€80k-€100k", "€100k+"], "90,000 USD a year", None),
    (["$80,000 - $90,000", "$90,000 - $100,000"], "90,000 USD a year", None),
    (["Under $5,000 per month", "$5,000 - $8,000 per month"], "90,000 USD a year", 1),
    (["Under $40 per hour", "$40+ per hour"], "90,000 USD a year", None),
    (["High school", "Bachelor's degree", "Master's degree", "PhD"], "BSc Computer Science", 1),
    (["Master's", "MBA", "Bachelor's"], "MSc", 0),
    (["Bachelor's or higher", "Less than Bachelor's"], "MSc", 0),
    (["Basic", "Intermediate", "Advanced", "Native"], "C1", 2),
    (["B2", "C1", "C2"], "Fluent", None),
    (["Immediately", "Within 2 weeks", "Within 1 month", "More than 1 month"], "Two weeks", 1),
    (["Immediately", "1-2 weeks", "3-4 weeks", "1-3 months"], "1 month", 3),
    (["Immediate", "15 days", "30 days", "60 days", "90 days"], "1 month", 2),
    (["Less than 1 month", "1-2 months", "3 months or more"], "Three months", 2),
    (["Male", "Female", "Decline"], "Woman", 1),
    (["Male", "Female"], "Male", 0),
    (["Ja", "Nein"], "No", 1),
    (["Oui", "Non"], "Yes", 0),
    (["A"], "b", None),
    (["Yes"], "", None),
]


@pytest.mark.parametrize(("options", "value", "want"), CASES)
def test_the_option_that_means_the_answer(options, value, want):
    assert choose(options, value) == want


def test_a_yes_that_says_the_question_back_is_a_plain_yes():
    ask = "Will you now or in the future require visa sponsorship?"
    assert choose(["Yes, I will require sponsorship", "No"], "Yes", ask) == 0
    assert choose(["I require sponsorship", "I do not require sponsorship"], "No", ask) == 1
    assert choose(["I require sponsorship", "I do not require sponsorship"], "Yes", ask) == 0


def test_the_way_to_decline():
    assert decline(["Male", "I don't wish to answer"]) == 1
    assert decline(["Weiblich", "Keine Angabe"]) == 1
    assert decline(["Yes", "I am not a veteran"]) is None
    assert decline(["Woman", "Prefer to self-describe"]) is None
