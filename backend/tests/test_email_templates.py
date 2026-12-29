import re
from datetime import UTC, datetime

import pytest

from app.adapters.email import EmailMessage
from app.services import email_templates as t

BRAND = t.Brand(web_origin="https://app.example.com")
WITH_SUPPORT = t.Brand(web_origin="https://app.example.com", support_email="help@example.com")
LINK = "https://app.example.com/login/verify?token=Tok_en-123"
WHEN = datetime(2026, 11, 17, 9, 5, tzinfo=UTC)


def all_messages(brand: t.Brand = BRAND, name: str | None = "Jordan Reyes") -> list[EmailMessage]:
    return [
        t.signup_confirmation(brand, "a@b.com", name, LINK, 15),
        t.sign_in_link(brand, "a@b.com", name, LINK, 15),
        t.password_reset(brand, "a@b.com", name, LINK, 15),
        t.welcome(brand, "a@b.com", name),
        t.password_changed(brand, "a@b.com", name, WHEN),
        t.account_deleted(brand, "a@b.com", name),
        t.brief_ready(brand, "a@b.com", name, "Northwind", "c-1"),
        t.review_ready(brand, "a@b.com", name, "s-1", 4, 71),
        t.friend_joined(brand, "a@b.com", name, "Sam", 2, 5, 50),
        t.reward_earned(brand, "a@b.com", name, 5, 50),
        t.wallet_low(brand, "a@b.com", name, 10, 3),
        t.needs_you(brand, "a@b.com", name, t.Waiting(2, 7, 1, 1)),
        t.free_days_over(brand, "a@b.com", name, 7, 0, 5, 50),
        t.trial_used(brand, "a@b.com", name),
        t.credit_granted(brand, "a@b.com", name, 2, "Thanks for the feedback."),
        t.interviews_approved(brand, "a@b.com", name, 45),
        t.outreach_approved(brand, "a@b.com", name),
    ]


KINDS = [
    "signup",
    "login",
    "reset",
    "welcome",
    "password_changed",
    "account_deleted",
    "brief_ready",
    "review_ready",
    "friend_joined",
    "reward_earned",
    "wallet_low",
    "needs_you",
    "free_days_over",
    "trial_used",
    "credit_granted",
    "interviews_approved",
    "outreach_approved",
]


def test_there_is_one_message_per_core_action_with_the_right_kind() -> None:
    assert [m.kind for m in all_messages()] == KINDS


@pytest.mark.parametrize("m", all_messages(), ids=KINDS)
def test_every_message_is_a_complete_branded_html_email(m: EmailMessage) -> None:
    h = m.html
    assert h.startswith("<!doctype html>") and '<html lang="en">' in h
    assert "<title>" in h and 'name="viewport"' in h
    assert 'name="color-scheme"' in h and "prefers-color-scheme: dark" in h  # dark mode
    assert "#1A1A1C" in h and "#66666E" in h and "#F4F4F5" in h  # the brand palette
    assert "RoleQuiver" in h
    assert 'role="presentation"' in h  # layout tables are not read out as data
    assert 'alt=""' in h  # the logo is decorative
    assert "max-width:560px" in h
    assert "https://app.example.com/terms" in h and "https://app.example.com/privacy" in h
    assert t.PRACTICE_RULE in h
    assert len(h.encode()) < 40_000  # Gmail clips messages near 102 KB; stay far below


@pytest.mark.parametrize("m", all_messages(), ids=KINDS)
def test_every_message_has_a_hidden_preview_line(m: EmailMessage) -> None:
    pre = re.search(r'<div style="display:none[^>]*>(.*?)&#8199;', m.html, re.S)
    assert pre and len(pre.group(1)) > 10


@pytest.mark.parametrize("m", all_messages(), ids=KINDS)
def test_every_message_has_a_plain_text_version_that_says_the_same(m: EmailMessage) -> None:
    assert "<" not in m.text.replace("https://", "")  # no markup leaked into the text part
    assert t.PRACTICE_RULE in m.text and "Terms: https://app.example.com/terms" in m.text
    heading = re.search(r"<h1[^>]*>(.*?)</h1>", m.html, re.S)
    assert heading and m.text.startswith(heading.group(1).replace("&#x27;", "'").upper())
    for url in re.findall(r'href="(https://app\.example\.com/[^"]*)"', m.html):
        assert url in m.text or url.endswith(("/terms", "/privacy"))


@pytest.mark.parametrize("m", all_messages(), ids=KINDS)
def test_subjects_are_short_plain_and_on_brand(m: EmailMessage) -> None:
    assert 10 < len(m.subject) <= 70 and "\n" not in m.subject and "\r" not in m.subject
    # most subjects name the product; the ones about a specific thing name that instead
    assert "RoleQuiver" in m.subject or m.kind in {
        "login",
        "brief_ready",
        "review_ready",
        "friend_joined",
        "reward_earned",
        "wallet_low",
        "needs_you",
        "free_days_over",
        "trial_used",
        "credit_granted",
        "interviews_approved",
        "outreach_approved",
    }


def test_the_action_emails_carry_their_link_in_the_button_the_fallback_and_the_text() -> None:
    for m in all_messages()[:3]:
        assert m.link == LINK
        assert m.html.count(f'href="{LINK}"') == 2  # the button, and the paste-this-link fallback
        assert "Button not working?" in m.html and LINK in m.text


def test_the_other_emails_have_no_one_time_link_so_it_can_never_be_logged() -> None:
    assert [m.link for m in all_messages()[3:]] == [None] * 14


def test_expiry_is_stated_and_the_ignore_advice_is_there() -> None:
    for m in all_messages()[:3]:
        assert "expires in 15 minutes" in m.text and "works once" in m.text
        assert "ignore this email" in m.text.lower()


def test_each_message_says_what_it_is_for() -> None:
    signup, login, reset, welcome, changed, deleted, *_ = all_messages()
    assert (
        "Confirm email and sign in" in signup.html and "no account will be created" in signup.text
    )
    assert ">Sign in<" in login.html and "no password to type" in login.text
    assert "Choose a new password" in reset.html and "signed out everywhere else" in reset.text
    assert "Upload your CV" in welcome.text and "Say what you want" in welcome.text
    assert "Swipe right" in welcome.text and "/dashboard" in welcome.html
    assert "November 17, 2026 at 09:05 UTC" in changed.text and "/forgot-password" in changed.html
    assert "signed you out of your other devices" in changed.text
    assert "deleted" in deleted.text and "/signup" in deleted.html


def test_the_name_is_used_for_the_greeting_the_heading_and_the_subject() -> None:
    signup, login, _reset, welcome, *_ = all_messages()
    assert "Hi Jordan," in signup.text and "WELCOME, JORDAN. CONFIRM YOUR EMAIL" in signup.text
    assert "Welcome, Jordan. Confirm your email" in signup.html and "Hi Jordan," in login.html
    assert (
        welcome.subject == "Welcome to RoleQuiver, Jordan" and "YOU'RE IN, JORDAN" in welcome.text
    )


def test_without_a_name_the_emails_still_read_naturally() -> None:
    for m in all_messages(name=None):
        assert "Hi there," in m.text
        assert "None" not in m.text and "None" not in m.html and ", ," not in m.text
    assert all_messages(name=None)[3].subject == "Welcome to RoleQuiver"


def test_anything_a_person_typed_is_escaped_in_the_html() -> None:
    evil = '<script>alert(1)</script>"&'
    for m in all_messages(name=evil)[:4]:
        assert "<script>" not in m.html and "&lt;script&gt;" in m.html
    link = 'https://app.example.com/x?a="><img src=x onerror=alert(1)>'
    m = t.sign_in_link(BRAND, "a@b.com", "Jo", link, 15)
    assert "<img src=x" not in m.html and "&quot;&gt;&lt;img" in m.html


@pytest.mark.parametrize(
    "bad", ["javascript:alert(1)", "data:text/html,hi", "//evil.example.com", "ftp://x.test/a"]
)
def test_a_link_that_is_not_http_is_refused(bad: str) -> None:
    with pytest.raises(ValueError):
        t.sign_in_link(BRAND, "a@b.com", "Jo", bad, 15)


def test_line_breaks_in_a_name_cannot_reach_the_subject_line() -> None:
    m = t.welcome(BRAND, "a@b.com", "Jo\r\nBcc: x@evil.example Smith")
    assert "\n" not in m.subject and "\r" not in m.subject


def test_the_support_address_appears_and_becomes_the_reply_to_only_when_set() -> None:
    plain, helped = all_messages(BRAND), all_messages(WITH_SUPPORT)
    assert all(m.reply_to is None for m in plain)
    assert all(m.reply_to == "help@example.com" for m in helped)
    assert all("mailto:help@example.com" in m.html and "help@example.com" in m.text for m in helped)
    assert all("mailto:" not in m.html for m in plain)


def test_only_the_logo_is_loaded_from_outside_and_there_is_no_tracking() -> None:
    for m in all_messages():
        assert re.findall(r'<img src="([^"]+)"', m.html) == [
            "https://app.example.com/email-logo.png"
        ]
        assert "utm_" not in m.html and "pixel" not in m.html.lower()


def test_the_origin_with_a_trailing_slash_does_not_double_up() -> None:
    m = t.welcome(t.Brand(web_origin="https://app.example.com/"), "a@b.com", "Jo")
    assert "https://app.example.com//" not in m.html.replace("https://", "")


# ---------------------------------------------------------------------------- the newer messages


def newer() -> dict[str, EmailMessage]:
    return {m.kind: m for m in all_messages()[6:]}


def test_the_brief_email_names_the_company_and_opens_its_page() -> None:
    m = newer()["brief_ready"]
    assert m.subject == "Your brief on Northwind is ready"
    assert "https://app.example.com/companies/c-1" in m.html
    assert "what the company does and how" in m.text and "source" in m.text
    assert "Hi Jordan," in m.text


def test_the_review_email_says_how_many_answers_and_the_average() -> None:
    m = newer()["review_ready"]
    assert "4 of your answers" in m.text and "71 out of 100" in m.text
    assert "https://app.example.com/sessions/s-1" in m.html
    without = t.review_ready(BRAND, "a@b.com", "Jo", "s-1", 4, None)
    assert "out of 100" not in without.text and "4 of your answers" in without.text


def test_the_friend_email_shows_progress_toward_the_reward() -> None:
    m = newer()["friend_joined"]
    assert m.subject == "Sam started with your code"
    assert "That's 2 of 5 toward 50 free credits." in m.text
    assert "https://app.example.com/referrals" in m.html
    nameless = t.friend_joined(BRAND, "a@b.com", "Jo", None, 1, 5, 50)
    assert nameless.subject == "A friend started with your code"


def test_the_reward_email_points_to_claiming() -> None:
    m = newer()["reward_earned"]
    assert "5 friends have started" in m.text and "Claim" in m.html
    assert "https://app.example.com/referrals" in m.html


def test_the_wallet_email_says_how_many_are_left_and_that_nothing_is_charged_by_itself() -> None:
    m = newer()["wallet_low"]
    assert m.subject == "10 credits left" and "10 more applications" in m.text
    assert "Nothing is ever charged by itself" in m.text
    assert "https://app.example.com/plans" in m.html
    last = t.wallet_low(BRAND, "a@b.com", "Jo", 0, 3)
    assert last.subject == "You're out of credits" and "3 free applications a day" in last.text
    assert "waiting" in t.wallet_low(BRAND, "a@b.com", "Jo", 0, 0).text
    assert "free ones" not in t.wallet_low(BRAND, "a@b.com", "Jo", 9, 0).text


def test_the_free_days_email_says_how_to_carry_on() -> None:
    m = newer()["free_days_over"]
    assert m.subject == "Your 7 free days are done" and "Add credits to carry on" in m.text
    assert (
        "carries on with your 12 credits"
        in t.free_days_over(BRAND, "a@b.com", "Jo", 7, 12, 5, 50).text
    )


def test_the_credit_email_says_how_many_and_why() -> None:
    m = newer()["credit_granted"]
    assert "added 2 free interviews" in m.text and "Thanks for the feedback." in m.text
    assert "https://app.example.com/session/new" in m.html
    one = t.credit_granted(BRAND, "a@b.com", "Jo", 1, None)
    assert "added 1 free interview " in one.text + " "


def test_a_company_name_cannot_inject_html_or_break_the_subject_line() -> None:
    evil = "<img src=x onerror=alert(1)>\r\nBcc: x@y.z"
    m = t.brief_ready(BRAND, "a@b.com", "Jo", evil, "c-1")
    assert "<img src=x" not in m.html and "\n" not in m.subject and "\r" not in m.subject
    f = t.friend_joined(BRAND, "a@b.com", "Jo", evil, 1, 5, 50)
    assert "<img src=x" not in f.html and "\n" not in f.subject
