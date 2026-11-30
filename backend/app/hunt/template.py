"""The candidate's own startup emails.

A template is plain text with {{variables}}. The company and the first name always come from the
startup and the person being written to; everything else is a detail the candidate set (their
portfolio link, phone, LinkedIn...). Rules that keep this safe:

* One pass only: a value is never read again as template text, so a company named "{{x}}" or a
  contact name with a link in it cannot change what is sent.
* What comes from a startup's public page (its name, a contact's name) is cleaned: no braces, no
  line breaks, a short length.
* A variable with no value is never sent as "{{...}}": the note is held for the candidate with
  the missing names listed.
* An opt-out and postal-address block is added by code after the template only when the operator
  switches it on (STARTUP_OUTREACH_FOOTER); otherwise the email is exactly what the candidate wrote.
"""

import re
from typing import Any

from app.models import HuntSettings, Startup, StartupContact

VAR = re.compile(r"\{\{\s*([^{}]*?)\s*\}\}")
NAME_OK = re.compile(r"^[a-z][a-z0-9_]{0,39}$")
MAX_VALUE = 500
MAX_TEXT = 4000

# what every candidate can use without setting anything up
BUILTIN = {
    "company": "The startup's name",
    "first_name": "The first name of the person written to ('there' for a team address)",
    "company_hook": "One plain sentence about what the startup does, from what it published",
    "role": "The role you are looking for",
    "sender_name": "Your name, as set up",
}
# extra details for Auto-Apply emails (a job, not a startup): the same template is used for both
JOB_BUILTIN = {
    "job_title": "The job's title (Auto-Apply emails)",
    "job_link": "The job's own link (Auto-Apply emails)",
    "job_ref": "The job's reference number, when it has one (Auto-Apply emails)",
}
ALIASES = {
    "company_name": "company",
    "startup": "company",
    "first": "first_name",
    "firstname": "first_name",
    "name": "first_name",
    "specific_thing": "company_hook",
    "hook": "company_hook",
    "my_name": "sender_name",
}
# A generic starting point, shown in the editor. It holds nothing about anybody.
STARTER = {
    "first_subject": "{{role}} interested in {{company}}",
    "first_body": (
        "Hi {{first_name}},\n\n"
        "I've been following {{company}}. {{company_hook}}\n\n"
        "I'm {{sender_name}}, exploring {{role}} roles, and I would love to contribute to "
        "{{company}}. Here is some of my work: {{portfolio_link}}. My CV is attached.\n\n"
        "If there is an opening on the team, I would really appreciate a pointer to the right "
        "person.\n\nBest regards,\n{{sender_name}}"
    ),
    "follow_subject": "Re: {{role}} interested in {{company}}",
    "follow_body": (
        "Hi {{first_name}},\n\n"
        "Following up on my earlier note. I'm still very interested in {{company}}. "
        "Portfolio: {{portfolio_link}}\n\n"
        "If there is any opening, I would be grateful for a recommendation.\n\n"
        "Best regards,\n{{sender_name}}"
    ),
}


def key(name: str) -> str:
    """'Portfolio link', 'portfolio-link' and 'portfolio_link' are the same variable; anything after
    a colon is a note to the writer ('{{specific thing: a launch}}'), not part of the name."""
    base = name.split(":", 1)[0].strip().lower()
    k = re.sub(r"[^a-z0-9]+", "_", base).strip("_")
    return ALIASES.get(k, k)


def used(text: str) -> list[str]:
    seen: list[str] = []
    for m in VAR.finditer(text or ""):
        k = key(m.group(1))
        if k and k not in seen:
            seen.append(k)
    return seen


def clean_public(text: str, limit: int = 120) -> str:
    """Text taken from a web page, made harmless to put in an email line."""
    t = re.sub(r"[{}<>\r\n\t]+", " ", text or "")
    return " ".join(t.split())[:limit]


LINKY = ("link", "url", "site", "website", "portfolio", "linkedin", "github", "calendly", "cal")
BARE_DOMAIN = re.compile(
    r"^(?:www\.)?[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:[/?#]\S*)?$", re.I
)


def as_link(name: str, value: str) -> str:
    """A detail meant to be a link gets its https:// so mail programs make it clickable."""
    if any(w in name for w in LINKY) and " " not in value and BARE_DOMAIN.match(value):
        return "https://" + value
    return value


def clean_variables(raw: dict[str, Any]) -> dict[str, str]:
    """The candidate's own details: names normalised, values one line (a link is fine)."""
    out: dict[str, str] = {}
    for name, value in (raw or {}).items():
        k = key(str(name))
        v = " ".join(str(value).replace("{", "").replace("}", "").split())[:MAX_VALUE]
        if NAME_OK.match(k) and k not in BUILTIN and k not in JOB_BUILTIN and v:
            out[k] = as_link(k, v)
    return out


def values(
    st: HuntSettings, startup: Startup, contact: StartupContact, hook: str = ""
) -> dict[str, str]:
    first = ""
    if contact.kind == "person" and contact.name:
        first = clean_public(contact.name.split(" ")[0], 40)
    return {
        **clean_variables(st.variables or {}),
        "company": clean_public(startup.name, 80),
        "first_name": first or "there",
        "company_hook": clean_public(hook, 400),
        "role": clean_public((st.roles or [""])[0], 80),
        "sender_name": clean_public(st.sender_name, 80),
    }


def render(
    text: str, vals: dict[str, str], optional: frozenset[str] = frozenset()
) -> tuple[str, list[str]]:
    """The text with each {{variable}} filled in, and the names that had no value. A missing one is
    left as it was written so the person sees exactly where. A name in `optional` with no value
    is simply left out (it is never reported as missing)."""
    missing: list[str] = []

    def sub(m: re.Match[str]) -> str:
        k = key(m.group(1))
        v = vals.get(k, "")
        if v:
            return v
        if k in optional:
            return ""
        if k not in missing:
            missing.append(k)
        return m.group(0)

    return VAR.sub(sub, text or ""), missing


def hook(startup: Startup) -> str:
    """What the startup says it does, in its own words, as one plain sentence: 'Acme builds payments
    for marketplaces.' It is the startup's published description, cleaned; nothing is written or
    invented, and nothing is said about the candidate."""
    what = clean_public(startup.one_liner or "", 160).strip().rstrip(".")
    if not what:
        return ""
    return f"{clean_public(startup.name, 80)} builds {what[0].lower() + what[1:]}."


def compose(
    st: HuntSettings,
    startup: Startup,
    contact: StartupContact,
    which: str,
    hook_text: str,
    first_subject: str = "",
) -> tuple[str, str, list[str]]:
    """(subject, body, missing) for the first note ('first') or the follow-up ('follow')."""
    t = st.template or {}
    vals = values(st, startup, contact, hook_text)
    subject, m1 = render(str(t.get(f"{which}_subject") or ""), vals)
    body, m2 = render(str(t.get(f"{which}_body") or ""), vals)
    if not subject.strip() and first_subject:
        subject = "Re: " + first_subject[:290]
    subject = " ".join(subject.split())[:300]  # one line: a break in a header forges mail
    return subject, body.strip(), [*m1, *[m for m in m2 if m not in m1]]


def has_placeholder(text: str) -> bool:
    return bool(VAR.search(text or ""))


def tidy(text: str) -> str:
    """What is left when an optional detail is left out: no doubled spaces or blank-line runs."""
    t = re.sub(r"[ \t]*[(\[][ \t]*[)\]]", "", text)  # "()" left by an empty detail
    t = re.sub(r"[ \t]{2,}", " ", t)
    t = re.sub(r"[ \t]+([.,;:!?])", r"\1", t)
    t = re.sub(r" +\n", "\n", t)
    return re.sub(r"\n{3,}", "\n\n", t).strip()


def job_values(
    variables: dict[str, Any],
    *,
    sender_name: str,
    company: str,
    role: str,
    link: str = "",
    ref: str = "",
    extra: dict[str, str] | None = None,
) -> dict[str, str]:
    """The values for an Auto-Apply email: the candidate's own details first, then anything they
    answered for this application, with the job's own facts under the built-in names. Nothing is
    written about the candidate or the company that was not given."""
    return {
        **clean_variables(extra or {}),
        **clean_variables(variables or {}),
        "company": clean_public(company, 80),
        "first_name": "there",  # job listings give an address, not a person
        "role": clean_public(role, 120),
        "job_title": clean_public(role, 120),
        "job_link": clean_public(link, 300),
        "job_ref": clean_public(ref, 60),
        "sender_name": clean_public(sender_name, 80),
    }


def compose_job(tpl: dict[str, Any], vals: dict[str, str]) -> tuple[str, str, list[str]]:
    """(subject, body, missing) for an Auto-Apply email from the candidate's own first-note
    template. `company_hook` (a sentence about a startup) does not exist for a job, and a job may
    have no link or reference number: those are left out. Any other variable with no value is
    reported, and the caller asks the candidate."""
    optional = frozenset({"company_hook", "job_link", "job_ref"})
    subject, m1 = render(str(tpl.get("first_subject") or ""), vals, optional)
    body, m2 = render(str(tpl.get("first_body") or ""), vals, optional)
    subject = " ".join(tidy(subject).split())[:300]  # one line: a break in a header forges mail
    return subject, tidy(body)[:MAX_TEXT], [*m1, *[m for m in m2 if m not in m1]]
