"""The emails we send, with their copy. Every message has an HTML body and a plain-text body built
from the same blocks, so the two always say the same thing.

The HTML is built for real inboxes: table layout, inline styles, a 560px column, a button that also
works in Outlook, a hidden preview line, and dark-mode styles for clients that support them. Every
value that came from a person (a name, an address) is escaped. Links must be http(s)."""

import html
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from typing import Any

from app.adapters.email import EmailMessage
from app.services.names import first_name

# Role Orange with ink words on it (white is too faint to read there); LINK is the same orange, deep
# enough for words on white. Inboxes without our font show their own.
ACCENT, LINK, SOFT = "#FF4D1F", "#B02C09", "#FFF1EC"
INK, MUTED, CANVAS, LINE = "#1A1A1C", "#66666E", "#F4F4F5", "#E9E9EC"
FONT = "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
PRACTICE_RULE = "RoleQuiver is for mock interviews with a partner who knows the assistant is on."


@dataclass(frozen=True)
class Brand:
    """Where the web app lives, and who answers questions (optional)."""

    web_origin: str
    support_email: str = ""
    office_path: str = ""  # the back office's private address, for emails to staff only


# A body is a list of blocks: ("p", text) a paragraph, ("steps", [(title, text), ...]) a numbered
# list, ("button", label, url) the one call to action, ("note", text) small print.
Block = tuple[Any, ...]


def _e(value: object) -> str:
    return html.escape(str(value), quote=True)


def _check_url(url: str) -> str:
    if not url.startswith(("https://", "http://")):
        raise ValueError("email links must be http(s)")
    return url


def _subject_word(first: str | None) -> str | None:
    """A first name made safe for a subject line: no control characters, no line breaks."""
    if not first:
        return None
    cleaned = "".join(ch for ch in first if ch.isprintable()).strip()
    return cleaned or None


def _greeting(name: str | None) -> str:
    first = first_name(name)
    return f"Hi {first}," if first else "Hi there,"


def _button_html(label: str, url: str) -> str:
    return (
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 4px">'
        f'<tr><td bgcolor="{ACCENT}" class="bt" style="border-radius:999px">'
        f'<a href="{_e(_check_url(url))}" class="ba" style="display:inline-block;padding:14px 28px;'
        f"font-family:{FONT};font-size:16px;font-weight:600;line-height:1.2;color:{INK};"
        f'text-decoration:none;border-radius:999px">{_e(label)}</a></td></tr></table>'
        f'<p class="m" style="margin:14px 0 0;font-size:13px;line-height:1.5;color:{MUTED}">'
        "Button not working? Paste this link into your browser:<br>"
        f'<a href="{_e(url)}" class="lk" style="color:{LINK};word-break:break-all">{_e(url)}</a></p>'
    )


def _render_html(
    brand: Brand, *, preheader: str, heading: str, blocks: list[Block], why: str
) -> str:
    body: list[str] = []
    for block in blocks:
        kind = block[0]
        if kind == "p":
            body.append(
                f'<p class="t" style="margin:0 0 16px;font-size:16px;line-height:1.6;color:{INK}">'
                f"{_e(block[1])}</p>"
            )
        elif kind == "steps":
            rows = "".join(
                "<tr>"
                f'<td valign="top" style="padding:0 14px 16px 0"><div style="width:28px;height:28px;'
                f"border-radius:14px;background:{SOFT};color:{LINK};font-family:{FONT};"
                f'font-size:14px;font-weight:700;line-height:28px;text-align:center">{i}</div></td>'
                f'<td valign="top" style="padding:0 0 16px"><div class="t" style="font-size:16px;'
                f'font-weight:600;line-height:1.4;color:{INK}">{_e(title)}</div>'
                f'<div class="m" style="font-size:15px;line-height:1.55;color:{MUTED}">{_e(text)}</div></td>'
                "</tr>"
                for i, (title, text) in enumerate(block[1], start=1)
            )
            body.append(
                f'<table role="presentation" cellpadding="0" cellspacing="0" border="0">{rows}</table>'
            )
        elif kind == "button":
            body.append(_button_html(block[1], block[2]))
        elif kind == "link":
            body.append(
                f'<p class="m rule" style="margin:24px 0 0;padding-top:16px;border-top:1px solid {LINE};'
                f'font-size:13px"><a href="{_e(_check_url(block[2]))}" class="fl" style="color:{MUTED}">'
                f"{_e(block[1])}</a></p>"
            )
        elif kind == "note":
            body.append(
                f'<p class="m rule" style="margin:24px 0 0;padding-top:16px;border-top:1px solid {LINE};'
                f'font-size:14px;line-height:1.55;color:{MUTED}">{_e(block[1])}</p>'
            )
    support = (
        f'Questions? Write to <a href="mailto:{_e(brand.support_email)}" class="lk" style="color:{LINK}">'
        f"{_e(brand.support_email)}</a>."
        if brand.support_email
        else ""
    )
    origin = _e(brand.web_origin.rstrip("/"))
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">
<title>{_e(heading)}</title>
<style>
@media (prefers-color-scheme: dark) {{
  .bg {{ background:#111113 !important }} .card {{ background:#1F1F22 !important }}
  .t {{ color:#F4F4F5 !important }} .m {{ color:#B4B4BC !important }}
  .rule {{ border-top-color:#3A3A40 !important }} .lk {{ color:#FF9676 !important }} .fl {{ color:#B4B4BC !important }}
}}
@media only screen and (max-width:600px) {{ .card {{ padding:24px 20px !important }} }}
</style></head>
<body class="bg" style="margin:0;padding:0;background:{CANVAS}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">{_e(preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="bg" bgcolor="{CANVAS}">
<tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px">
<tr><td style="padding:0 4px 20px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td valign="middle" style="padding-right:10px"><img src="{origin}/email-logo.png" width="36" height="36" alt="" style="display:block;border:0;border-radius:10px"></td>
<td valign="middle" class="t" style="font-family:{FONT};font-size:20px;font-weight:700;color:{INK}">RoleQuiver</td>
</tr></table></td></tr>
<tr><td class="card" style="background:#FFFFFF;border-radius:16px;padding:36px 32px;font-family:{FONT}">
<h1 class="t" style="margin:0 0 18px;font-size:26px;line-height:1.25;font-weight:700;color:{INK}">{_e(heading)}</h1>
{"".join(body)}
</td></tr>
<tr><td class="m" style="padding:20px 8px 0;font-family:{FONT};font-size:12px;line-height:1.6;color:{MUTED};text-align:center">
{_e(why)}<br>{_e(PRACTICE_RULE)}<br>
<a href="{origin}/terms" class="fl" style="color:{MUTED}">Terms</a> &nbsp;·&nbsp; <a href="{origin}/privacy" class="fl" style="color:{MUTED}">Privacy</a>{("<br>" + support) if support else ""}
</td></tr>
</table></td></tr></table></body></html>"""


def _render_text(brand: Brand, *, heading: str, blocks: list[Block], why: str) -> str:
    out = [heading.upper(), ""]
    for block in blocks:
        kind = block[0]
        if kind == "p":
            out += [block[1], ""]
        elif kind == "steps":
            out += [
                f"{i}. {t}: {x}" if x else f"{i}. {t}" for i, (t, x) in enumerate(block[1], start=1)
            ] + [""]
        elif kind == "button":
            out += [f"{block[1]}:", _check_url(block[2]), ""]
        elif kind == "link":
            out += ["--", f"{block[1]}: {_check_url(block[2])}", ""]
        elif kind == "note":
            out += ["--", block[1], ""]
    origin = brand.web_origin.rstrip("/")
    out += ["--", why, PRACTICE_RULE, f"Terms: {origin}/terms   Privacy: {origin}/privacy"]
    if brand.support_email:
        out.append(f"Questions? Write to {brand.support_email}")
    return "\n".join(out) + "\n"


def _message(
    kind: str,
    brand: Brand,
    to: str,
    *,
    subject: str,
    preheader: str,
    heading: str,
    blocks: list[Block],
    why: str,
    link: str | None = None,
) -> EmailMessage:
    return EmailMessage(
        kind=kind,
        to=to,
        subject=subject,
        html=_render_html(brand, preheader=preheader, heading=heading, blocks=blocks, why=why),
        text=_render_text(brand, heading=heading, blocks=blocks, why=why),
        link=link,
        reply_to=brand.support_email or None,
    )


def marketing(
    brand: Brand,
    to: str,
    name: str | None,
    *,
    subject: str,
    preheader: str,
    heading: str,
    body: str,
    button: tuple[str, str] | None,
    stop_url: str,
) -> EmailMessage:
    """A marketing email in the owner's own words. "{first_name}" becomes the person's name; a line
    starting with "- " is a list item ("- Title: words"), a blank line starts a new paragraph."""
    first = first_name(name)

    def fill(text: str, fallback: str = "there") -> str:
        return text.replace("{first_name}", first or fallback)

    blocks: list[Block] = []
    for part in body.replace("\r\n", "\n").split("\n\n"):
        lines = [ln.strip() for ln in part.split("\n") if ln.strip()]
        items: list[tuple[str, str]] = []
        words: list[str] = []
        for line in lines:
            if line.startswith("- "):
                title, _, rest = fill(line[2:]).partition(": ")
                items.append((title, rest))
            else:
                words.append(fill(line))
        if words:
            blocks.append(("p", " ".join(words)))
        if items:
            blocks.append(("steps", items))
    if button:
        blocks.append(("button", button[0], button[1]))
    blocks.append(("link", "Don't want emails like this? Unsubscribe", stop_url))
    head = _subject_word(first)
    m = _message(
        "marketing",
        brand,
        to,
        subject=" ".join(subject.replace("{first_name}", head or "there").split()),
        preheader=fill(preheader),
        heading=fill(heading),
        blocks=blocks,
        why="You got this email because you have a RoleQuiver account.",
    )
    return replace(
        m,
        headers={
            "List-Unsubscribe": f"<{_check_url(stop_url)}>",
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
    )


# ---------------------------------------------------------------------------------- the messages


def signup_confirmation(
    brand: Brand, to: str, name: str | None, link: str, ttl_minutes: int
) -> EmailMessage:
    first = first_name(name)
    return _message(
        "signup",
        brand,
        to,
        subject="Confirm your email for RoleQuiver",
        preheader="One click and your account is ready.",
        heading=f"Welcome, {first}. Confirm your email" if first else "Confirm your email",
        blocks=[
            ("p", _greeting(name)),
            (
                "p",
                "You're one click away from having jobs found and applied to for you. "
                "Confirm your email address to create your account.",
            ),
            ("button", "Confirm email and sign in", link),
            (
                "note",
                f"This link works once and expires in {ttl_minutes} minutes. If you didn't sign up "
                "for RoleQuiver, ignore this email: no account will be created.",
            ),
        ],
        why="You got this email because someone used this address to sign up for RoleQuiver.",
        link=link,
    )


def sign_in_link(
    brand: Brand, to: str, name: str | None, link: str, ttl_minutes: int
) -> EmailMessage:
    return _message(
        "login",
        brand,
        to,
        subject="Your RoleQuiver sign-in link",
        preheader="Use this link to sign in. It works once.",
        heading="Sign in to RoleQuiver",
        blocks=[
            ("p", _greeting(name)),
            ("p", "Use the button below to sign in. There's no password to type."),
            ("button", "Sign in", link),
            (
                "note",
                f"This link works once and expires in {ttl_minutes} minutes. If you didn't ask for "
                "it, you can ignore this email: nobody can sign in to your account without it.",
            ),
        ],
        why="You got this email because someone asked for a sign-in link for this address.",
        link=link,
    )


def staff_sign_in_link(
    brand: Brand, to: str, name: str | None, link: str, ttl_minutes: int
) -> EmailMessage:
    return _message(
        "staff_login",
        brand,
        to,
        subject="Your RoleQuiver back-office sign-in link",
        preheader="Use this link to open the back office. It works once.",
        heading="Sign in to the back office",
        blocks=[
            ("p", _greeting(name)),
            ("p", "Use the button below to open the RoleQuiver back office."),
            ("button", "Open the back office", link),
            (
                "note",
                f"This link works once and expires in {ttl_minutes} minutes. If you didn't ask for "
                "it, ignore this email and tell the owner: someone typed your address.",
            ),
        ],
        why="You got this email because someone asked to sign in to the back office as you.",
        link=link,
    )


def have_account(
    brand: Brand, to: str, name: str | None, link: str, ttl_minutes: int
) -> EmailMessage:
    return _message(
        "have_account",
        brand,
        to,
        subject="You already have a RoleQuiver account",
        preheader="Sign in with your password, or choose a new one.",
        heading="You already have an account",
        blocks=[
            ("p", _greeting(name)),
            (
                "p",
                "Someone tried to sign up with this address, but it already has an account. Sign in "
                "with your password. If you have forgotten it, or never made one, choose a new one.",
            ),
            ("button", "Choose a new password", link),
            (
                "note",
                f"This link works once and expires in {ttl_minutes} minutes. If it wasn't you, "
                "ignore this email: nothing has changed.",
            ),
        ],
        why="You got this email because someone used this address to sign up for RoleQuiver.",
        link=link,
    )


def password_reset(
    brand: Brand, to: str, name: str | None, link: str, ttl_minutes: int
) -> EmailMessage:
    return _message(
        "reset",
        brand,
        to,
        subject="Reset your RoleQuiver password",
        preheader="Choose a new password for your account.",
        heading="Choose a new password",
        blocks=[
            ("p", _greeting(name)),
            (
                "p",
                "We got a request to reset the password for your RoleQuiver account. Use the "
                "button below to choose a new one. You'll be signed in, and signed out everywhere else.",
            ),
            ("button", "Choose a new password", link),
            (
                "note",
                f"This link works once and expires in {ttl_minutes} minutes. If you didn't ask for "
                "a reset, ignore this email: your password stays exactly as it is.",
            ),
        ],
        why="You got this email because someone asked to reset the password for this address.",
        link=link,
    )


def welcome(brand: Brand, to: str, name: str | None) -> EmailMessage:
    first = first_name(name)
    subject_first = _subject_word(first)
    return _message(
        "welcome",
        brand,
        to,
        subject=f"Welcome to RoleQuiver, {subject_first}"
        if subject_first
        else "Welcome to RoleQuiver",
        preheader="Three steps to your first application.",
        heading=f"You're in, {first}" if first else "You're in",
        blocks=[
            ("p", _greeting(name)),
            (
                "p",
                "Your account is ready. Here's the quickest way to your first application:",
            ),
            (
                "steps",
                [
                    (
                        "Upload your CV",
                        "Everything we write about you comes only from it.",
                    ),
                    (
                        "Say what you want",
                        "The roles, the places and the pay.",
                    ),
                    (
                        "Swipe right",
                        "We apply for you. Up to 3 applications a day are free.",
                    ),
                ],
            ),
            ("button", "Go to your dashboard", f"{brand.web_origin.rstrip('/')}/dashboard"),
            ("note", "Got an interview coming up? Ask for help with it on the Interview page."),
        ],
        why="You got this email because you created a RoleQuiver account.",
    )


def password_changed(brand: Brand, to: str, name: str | None, when: datetime) -> EmailMessage:
    stamp = when.strftime("%B %-d, %Y at %H:%M UTC")
    return _message(
        "password_changed",
        brand,
        to,
        subject="Your RoleQuiver password was changed",
        preheader="If this wasn't you, reset it right away.",
        heading="Your password was changed",
        blocks=[
            ("p", _greeting(name)),
            (
                "p",
                f"The password for your RoleQuiver account was changed on {stamp}. We also "
                "signed you out of your other devices.",
            ),
            ("p", "If that was you, there's nothing more to do."),
            ("p", "If it wasn't you, reset your password now to lock the account down:"),
            ("button", "Reset my password", f"{brand.web_origin.rstrip('/')}/forgot-password"),
        ],
        why="You got this email because the password on your account changed.",
    )


def account_deleted(brand: Brand, to: str, name: str | None) -> EmailMessage:
    return _message(
        "account_deleted",
        brand,
        to,
        subject="Your RoleQuiver account has been deleted",
        preheader="Your CV, companies and sessions are gone.",
        heading="Your account has been deleted",
        blocks=[
            ("p", _greeting(name)),
            (
                "p",
                "As you asked, we've deleted your RoleQuiver account along with your CV text, "
                "companies and interview sessions. Backups age out within 30 days.",
            ),
            (
                "p",
                "We kept nothing except this message. You're welcome back any time: you can "
                "create a new account whenever you like.",
            ),
            ("button", "Create a new account", f"{brand.web_origin.rstrip('/')}/signup"),
            (
                "note",
                "If you didn't delete your account, write to us straight away"
                + (f" at {brand.support_email}." if brand.support_email else "."),
            ),
        ],
        why="You got this email because your RoleQuiver account was deleted.",
    )


def _origin(brand: Brand) -> str:
    return brand.web_origin.rstrip("/")


def brief_ready(
    brand: Brand, to: str, name: str | None, company: str, company_id: str
) -> EmailMessage:
    word = _subject_word(company) or "your company"
    return _message(
        "brief_ready",
        brand,
        to,
        subject=f"Your brief on {word} is ready",
        preheader="What they do, who they sell to, and the questions to expect.",
        heading=f"{word} is researched",
        blocks=[
            ("p", _greeting(name)),
            (
                "p",
                f"We've finished researching {word}: what the company does and how, who it sells "
                "to, recent news, and the questions it is likely to ask. Every fact shows its "
                "source.",
            ),
            (
                "steps",
                [
                    (
                        "Read the brief",
                        "Check the facts, and pin the ones you want answers to use.",
                    ),
                    ("Run a mock interview", f"Pick {word} when you start, so answers fit them."),
                ],
            ),
            ("button", "Open the brief", f"{_origin(brand)}/companies/{company_id}"),
        ],
        why=f"You got this email because you asked RoleQuiver to research {word}.",
    )


def review_ready(
    brand: Brand,
    to: str,
    name: str | None,
    session_id: str,
    answers: int,
    average: int | None,
) -> EmailMessage:
    blocks: list[Block] = [
        ("p", _greeting(name)),
        (
            "p",
            f"Your interview review is ready. We scored {answers} of your answers on structure, "
            "specificity, impact, relevance and pace, with a specific fix for each.",
        ),
    ]
    if average is not None:
        blocks.append(("p", f"Your average score was {average} out of 100."))
    blocks.append(("button", "See your review", f"{_origin(brand)}/sessions/{session_id}"))
    return _message(
        "review_ready",
        brand,
        to,
        subject="Your interview review is ready",
        preheader="Your answers are scored, with a fix for each.",
        heading="Your review is ready",
        blocks=blocks,
        why="You got this email because you asked RoleQuiver to score an interview.",
    )


def friend_joined(
    brand: Brand,
    to: str,
    name: str | None,
    friend_first: str | None,
    progress: int,
    per_reward: int,
    reward: int,
) -> EmailMessage:
    who = _subject_word(friend_first) or "A friend"
    return _message(
        "friend_joined",
        brand,
        to,
        subject=f"{who} started with your code",
        preheader=f"{progress} of {per_reward} toward {reward} free credits.",
        heading=f"{who} started",
        blocks=[
            ("p", _greeting(name)),
            ("p", f"{who} signed up with your referral code and switched on Auto-Apply."),
            ("p", f"That's {progress} of {per_reward} toward {reward} free credits."),
            ("button", "See your invites", f"{_origin(brand)}/referrals"),
        ],
        why="You got this email because someone used your referral code.",
    )


def reward_earned(
    brand: Brand, to: str, name: str | None, per_reward: int, reward: int
) -> EmailMessage:
    return _message(
        "reward_earned",
        brand,
        to,
        subject=f"You earned {reward} free credits",
        preheader="Claim them whenever you're ready.",
        heading=f"You earned {reward} free credits",
        blocks=[
            ("p", _greeting(name)),
            (
                "p",
                f"{per_reward} friends have started with your code, so {reward} credits are "
                "yours, free.",
            ),
            (
                "p",
                "Claim them to add them to your wallet. One credit sends one application.",
            ),
            ("button", "Claim your credits", f"{_origin(brand)}/referrals"),
        ],
        why="You got this email because you earned a reward by inviting friends.",
    )


def wallet_low(brand: Brand, to: str, name: str | None, left: int, free: int) -> EmailMessage:
    unit = "credit" if left == 1 else "credits"
    if left <= 0:
        subject = "You're out of credits"
        line = (
            f"Auto-Apply carries on with your {free} free applications a day."
            if free
            else "Auto-Apply is waiting. It carries on as soon as you add credits."
        )
    else:
        subject = f"{left} {unit} left"
        line = (
            f"You have {left} {unit}, enough for {left} more application{'' if left == 1 else 's'}"
            + (f" on top of your {free} free ones a day." if free else ".")
        )
    return _message(
        "wallet_low",
        brand,
        to,
        subject=subject,
        preheader="Top up to keep applying to more jobs each day.",
        heading=subject,
        blocks=[
            ("p", _greeting(name)),
            ("p", line),
            ("p", "Nothing is ever charged by itself: top up if you want to send more."),
            ("button", "Top up", f"{_origin(brand)}/plans"),
        ],
        why="You got this email because your RoleQuiver credits are running low.",
    )


@dataclass(frozen=True)
class Waiting:
    """What an email about waiting applications has to say."""

    questions: int = 0  # asked once for every job that needs them
    jobs: int = 0  # how many jobs wait for those answers
    checks: int = 0  # filled in: a person has to pass a check on the employer's page
    decisions: int = 0  # something about one job that only they can decide
    one: str | None = None  # the application to open, when it is just one

    def __bool__(self) -> bool:
        return self.questions + self.checks + self.decisions > 0


def _count(n: int, one: str) -> str:
    return f"{n} {one}" if n == 1 else f"{n} {one}s"


def needs_you(brand: Brand, to: str, name: str | None, w: Waiting) -> EmailMessage:
    """Each button goes straight to the thing itself; signing in first leads there too."""
    each = w.checks + w.decisions
    origin = _origin(brand)
    blocks: list[Block] = [("p", _greeting(name))]
    if w.questions:
        subject = f"Answer {_count(w.questions, 'question')}, unlock {_count(w.jobs, 'job')}"
        blocks += [
            ("p", "Some employers ask what only you can answer. Answer once and we carry on."),
            ("button", "Answer now", f"{origin}/questions"),
        ]
    else:
        subject = "An application needs you" if each == 1 else f"{each} applications need you"
    if w.checks:
        what = "One is" if w.checks == 1 else f"{w.checks} are"
        blocks.append(
            (
                "p",
                f"{what} filled in and ready. The employer's site wants a person to pass a quick "
                "check. Open the app on your computer and we do the rest.",
            )
        )
    if w.decisions:
        what = "One needs" if w.decisions == 1 else f"{w.decisions} need"
        blocks.append(("p", f"{what} a quick decision from you."))
    if each:
        there = f"/auto-apply/applications/{w.one}" if w.one else "/notifications"
        blocks.append(("button", "Open it" if w.one else "See them", f"{origin}{there}"))
    return _message(
        "needs_you",
        brand,
        to,
        subject=subject,
        preheader="It only takes a moment. We keep applying for you.",
        heading=subject,
        blocks=[
            *blocks,
            ("note", "We send this at most once a day, and only when something new is waiting."),
        ],
        why="You got this email because an application of yours is waiting for you.",
    )


def code_needed(
    brand: Brand, to: str, name: str | None, application_id: str, title: str, company: str
) -> EmailMessage:
    subject = f"{company} needs a code from you"
    return _message(
        "code_needed",
        brand,
        to,
        subject=subject,
        preheader="Your application is ready. It takes two minutes.",
        heading=subject,
        blocks=[
            ("p", _greeting(name)),
            ("p", f"Your application for {title} is filled in. {company} emails a code to finish."),
            ("p", "Open it when you can check your email. A new code comes, and we send it."),
            ("button", "Finish it", f"{_origin(brand)}/auto-apply/applications/{application_id}"),
        ],
        why="You got this email because an application of yours is waiting for you.",
    )


def free_days_over(
    brand: Brand, to: str, name: str | None, days: int, credits: int, friends: int, reward: int
) -> EmailMessage:
    subject = f"Your {days} free days are done"
    unit = "credit" if credits == 1 else "credits"
    line = (
        f"Auto-Apply carries on with your {credits} {unit}. Each application uses one."
        if credits
        else "Auto-Apply is waiting. Add credits to carry on: each application uses one."
    )
    return _message(
        "free_days_over",
        brand,
        to,
        subject=subject,
        preheader="Here is how to keep applying.",
        heading=subject,
        blocks=[
            ("p", _greeting(name)),
            ("p", line),
            ("p", f"Or invite {friends} friends who start applying and get {reward} credits free."),
            ("button", "See your wallet", f"{_origin(brand)}/plans"),
            ("note", "Nothing is ever charged by itself."),
        ],
        why="You got this email because your free RoleQuiver applications have ended.",
    )


def trial_used(brand: Brand, to: str, name: str | None) -> EmailMessage:
    return _message(
        "trial_used",
        brand,
        to,
        subject="Your free interview is done",
        preheader="Your review and transcript are saved.",
        heading="Your free interview is done",
        blocks=[
            ("p", _greeting(name)),
            (
                "p",
                "You've used your free interview. We hope it helped.",
            ),
            ("button", "See your interviews", f"{_origin(brand)}/sessions"),
            ("note", "Your review and transcript stay on your Sessions page."),
        ],
        why="You got this email because you used your free RoleQuiver interview.",
    )


def credit_granted(
    brand: Brand, to: str, name: str | None, count: int, reason: str | None
) -> EmailMessage:
    many = count != 1
    blocks: list[Block] = [
        ("p", _greeting(name)),
        (
            "p",
            f"We've added {count} free {'interviews' if many else 'interview'} to your account.",
        ),
    ]
    if reason:
        blocks.append(("p", reason))
    blocks.append(("button", "Start an interview", f"{_origin(brand)}/session/new"))
    return _message(
        "credit_granted",
        brand,
        to,
        subject="We added a free interview to your account",
        preheader="It's ready to use.",
        heading="A free interview, on us",
        blocks=blocks,
        why="You got this email because the RoleQuiver team added a free interview to your account.",
    )


def interviews_approved(brand: Brand, to: str, name: str | None, minutes: int) -> EmailMessage:
    return _message(
        "interviews_approved",
        brand,
        to,
        subject="Your interview is ready",
        preheader="We switched it on for you.",
        heading="Your interview is ready",
        blocks=[
            ("p", _greeting(name)),
            ("p", "You asked, and we switched interviews on for your account."),
            *([("p", f"Each one can last up to {minutes} minutes.")] if minutes else []),
            ("button", "Start an interview", f"{_origin(brand)}/session/new"),
        ],
        why="You got this email because you asked for interviews on RoleQuiver.",
    )


def outreach_approved(brand: Brand, to: str, name: str | None) -> EmailMessage:
    return _message(
        "outreach_approved",
        brand,
        to,
        subject="You now have access to startup outreach",
        preheader="Connect your Gmail and start reaching startups.",
        heading="Startup outreach is open to you",
        blocks=[
            ("p", _greeting(name)),
            (
                "p",
                "Your request was approved. You can now reach startups that are hiring for your "
                "role, with a short note written from your CV.",
            ),
            (
                "p",
                "Connect your Gmail with an app password, then look at each note before it goes.",
            ),
            ("button", "Open startup outreach", f"{_origin(brand)}/startups"),
        ],
        why="You got this email because the RoleQuiver team approved your request for startup outreach.",
    )


def _one_line(text: str, limit: int = 120) -> str:
    return " ".join(text.split())[:limit]


def _paragraphs(text: str, limit: int = 1500) -> list[Block]:
    parts = [p.strip() for p in text[:limit].split("\n\n") if p.strip()]
    return [("p", p) for p in parts] or [("p", "")]


def support_reply(
    brand: Brand, to: str, name: str | None, subject: str, reply: str, ticket_id: str | None
) -> EmailMessage:
    return _message(
        "support_reply",
        brand,
        to,
        subject=f"Re: {_one_line(subject, 80)}",
        preheader="The team has replied to your message.",
        heading="We replied to your message",
        blocks=[
            ("p", _greeting(name)),
            ("p", f"About: {_one_line(subject)}"),
            *_paragraphs(reply),
            *(
                [
                    ("button", "Open the conversation", f"{_origin(brand)}/support/{ticket_id}"),
                    ("p", "You can answer inside the app. We read every message."),
                ]
                if ticket_id
                else [("button", "Write to us again", f"{_origin(brand)}/contact")]
            ),
        ],
        why="You got this email because you asked RoleQuiver support for help.",
    )


def support_new(
    brand: Brand,
    to: str,
    from_email: str,
    subject: str,
    body: str,
    category: str,
    platform: str,
    ticket_id: str,
) -> EmailMessage:
    return _message(
        "support_new",
        brand,
        to,
        subject=f"Support: {_one_line(subject, 80)}",
        preheader=f"{from_email} wrote to support.",
        heading="A new support message",
        blocks=[
            ("p", f"From {from_email} ({category}, {platform or 'unknown app'})"),
            *_paragraphs(body, 800),
            (
                "button",
                "Open it in the back office",
                f"{_origin(brand)}/{brand.office_path}/admin/support/{ticket_id}",
            ),
        ],
        why="You got this email because you are on the RoleQuiver support list.",
    )


# ---------------------------------------------------------------------------- the catalogue

# Every message the platform sends, for the admin console: what it is, when it goes out, who gets it,
# and a builder that fills it with obviously-sample data so it can be previewed.
SAMPLE_LINK = "https://example.com/login/verify?token=SAMPLE-TOKEN"

CATALOG: list[tuple[str, str, str, str]] = [
    (
        "signup",
        "Confirm your email",
        "Someone creates an account with a password.",
        "The new person",
    ),
    (
        "login",
        "Sign-in link",
        "Someone asks for an emailed sign-in link.",
        "Anyone with an account",
    ),
    (
        "staff_login",
        "Back-office sign-in link",
        "A staff member asks to sign in to the back office.",
        "Staff only",
    ),
    (
        "have_account",
        "You already have an account",
        "Someone signs up with an address that has an account.",
        "Account owner",
    ),
    ("reset", "Reset password", "Someone asks to reset their password.", "Account owner"),
    ("welcome", "Welcome", "An account is created (link, password or Google).", "The new person"),
    ("password_changed", "Password changed", "A password is reset or changed.", "Account owner"),
    ("account_deleted", "Account deleted", "Someone deletes their account.", "The person who left"),
    ("brief_ready", "Company brief ready", "Company research finishes.", "Who added the company"),
    ("review_ready", "Interview review ready", "Answer scoring finishes.", "Who ran the interview"),
    ("friend_joined", "A friend joined", "A friend signs up with an invite link.", "The inviter"),
    (
        "reward_earned",
        "Free interview earned",
        "A set of invited friends is complete.",
        "The inviter",
    ),
    (
        "trial_used",
        "Free interview used",
        "The last available interview ends (once).",
        "The person",
    ),
    (
        "free_days_over",
        "Free days over",
        "The free applications end (once).",
        "The person",
    ),
    (
        "needs_you",
        "Applications need you",
        "A human check or a question waits for someone (at most once a day).",
        "The person",
    ),
    ("credit_granted", "Free interview added", "An admin adds free interviews.", "The person"),
    (
        "interviews_approved",
        "Interviews switched on",
        "An admin approves someone's request for interviews.",
        "The person",
    ),
    (
        "outreach_approved",
        "Startup outreach approved",
        "An admin switches startup outreach on for someone.",
        "The person",
    ),
    (
        "support_reply",
        "Support replied",
        "The team answers someone's support message.",
        "The person who asked",
    ),
    (
        "support_new",
        "New support message",
        "Someone writes to support.",
        "Staff on the support list",
    ),
]


def sample_message(kind: str, brand: Brand, to: str = "jordan@example.com") -> EmailMessage:
    """The message for `kind` filled with sample data, for previews."""
    name = "Jordan Reyes"
    builders = {
        "signup": lambda: signup_confirmation(brand, to, name, SAMPLE_LINK, 15),
        "login": lambda: sign_in_link(brand, to, name, SAMPLE_LINK, 15),
        "staff_login": lambda: staff_sign_in_link(brand, to, name, SAMPLE_LINK, 15),
        "reset": lambda: password_reset(brand, to, name, SAMPLE_LINK, 15),
        "have_account": lambda: have_account(brand, to, name, SAMPLE_LINK, 15),
        "welcome": lambda: welcome(brand, to, name),
        "password_changed": lambda: password_changed(
            brand, to, name, datetime(2026, 11, 17, 9, 5, tzinfo=UTC)
        ),
        "account_deleted": lambda: account_deleted(brand, to, name),
        "brief_ready": lambda: brief_ready(brand, to, name, "Northwind Payments", "sample"),
        "review_ready": lambda: review_ready(brand, to, name, "sample", 4, 71),
        "friend_joined": lambda: friend_joined(brand, to, name, "Sam", 2, 3, 50),
        "reward_earned": lambda: reward_earned(brand, to, name, 5, 50),
        "wallet_low": lambda: wallet_low(brand, to, name, 10, 3),
        "needs_you": lambda: needs_you(brand, to, name, Waiting(2, 7, 1)),
        "free_days_over": lambda: free_days_over(brand, to, name, 7, 0, 5, 50),
        "trial_used": lambda: trial_used(brand, to, name),
        "credit_granted": lambda: credit_granted(brand, to, name, 2, "Thanks for your feedback."),
        "interviews_approved": lambda: interviews_approved(brand, to, name, 45),
        "outreach_approved": lambda: outreach_approved(brand, to, name),
        "support_reply": lambda: support_reply(
            brand,
            to,
            name,
            "My CV will not upload",
            "Thanks for telling us. Try exporting it as a PDF and uploading it again.",
            "sample",
        ),
        "support_new": lambda: support_new(
            brand,
            to,
            "jordan@example.com",
            "My CV will not upload",
            "It says it could not read the file.",
            "bug",
            "desktop",
            "sample",
        ),
    }
    if kind not in builders:
        raise KeyError(kind)
    return builders[kind]()
