# ruff: noqa: E501 - long patterns are read as rows
"""What a question on an application form is really asking.

One place decides this for the server, the desktop app and reading ahead, so a question means the
same thing wherever it is met. See docs/auto-apply-engine.md.

`understand` says what is asked, `answer` (in planner.py) what this person truly answers. A contact
box is recognised only when its whole label is one of the usual ways of saying it, so "Referee's
email" is never "email". Other questions are recognised by their words, and anything two readings
fit is left unsure: an unsure question is asked of the person, never guessed."""

from __future__ import annotations

import hashlib
import re
from collections.abc import Mapping
from dataclasses import dataclass, field
from functools import lru_cache
from typing import TYPE_CHECKING, Any

from app.autoapply import places
from app.autoapply import wording as w
from app.autoapply.choose import norm, stem
from app.autoapply.places import fold, tidy

if TYPE_CHECKING:
    from app.autoapply.planner import Answer, Person


@dataclass(frozen=True)
class Question:
    """A question as the form shows it."""

    label: str
    kind: str = "text"  # text | choice | file | declaration
    options: tuple[str, ...] = ()
    required: bool = False
    key: str = ""  # the page's own name for the box
    help: str = ""
    section: str = ""  # the heading it stands under ("References", "Work experience")
    itype: str = ""  # email, tel, number, date, url...
    autocomplete: str = ""
    maxlength: int | None = None


@dataclass(frozen=True)
class Meaning:
    """topic is a canonical name (email, work_authorization, years_experience...) or "" when it is
    the form's own question. An answer on file is used only when `subject` is the applicant."""

    topic: str = ""
    subject: str = "applicant"  # applicant | other
    negated: bool = False  # "without sponsorship", "not subject to"
    place: str = ""  # the country asked about ("united states"); "a/b" when several are named
    about: str = ""  # the skill, tool or licence asked about ("kubernetes")
    sensitive: bool = False  # only the person may answer
    voluntary: bool = False  # equal-opportunity questions
    confidence: float = 0.0
    tags: tuple[str, ...] = field(default=())

    def tag(self, name: str) -> str:
        """The value of a tag such as "min:5", or "" ("yes" for one with no value)."""
        for t in self.tags:
            if t == name:
                return "yes"
            if t.startswith(name + ":"):
                return t[len(name) + 1 :]
        return ""


BOXES = frozenset({*w.CONTACT.values(), "linkedin", "github", "website"})  # the desktop fills these
VOLUNTARY = frozenset(topic for topic, _ in w.EEO_RULES)
# Only the person may answer these. A model never sees them.
SENSITIVE = VOLUNTARY | frozenset(
    "requires_sponsorship work_authorization visa_status citizenship security_clearance"
    " criminal_record background_check non_compete dismissed relocate relocation_help located_in"
    " onsite schedule travel salary_expectation current_salary salary_ok notice_period"
    " years_experience language education_level education_start field_of_study grade graduation"
    " certification driving_licence vehicle health date_of_birth age_over worked_here"
    " education_school relative_here applied_before referred signature consent marketing compound residency"
    " references preferred_location job_reference state postcode street_address middle_name"
    " salutation birth_country contact_employer undertaking eeo_pronouns".split()
)
WORK_TOPICS = ("work_authorization", "requires_sponsorship", "visa_status")

# -------------------------------------------------------------------------------- the text

_ABBR = re.compile(
    r"\b(e\.g|i\.e|etc|incl|approx|no|inc|ltd|co|vs|st|dr|mr|mrs|ms|min|max|yrs?)\.", re.I
)
_NOTE = re.compile(r"\((?:[^()]{0,160})\)|\[(?:[^\[\]]{0,80})\]")
_SKIP = re.compile(r"\(?[^().?]*\b(skip|ignore|leave blank)\b[^().?]*\)?", re.I)


def core(label: str) -> str:
    """A label without brackets, small print and filler words: "What's your e-mail? *" -> "e mail"."""
    t = re.split(r"\be\.g\b|\bex\.? ?:|\bexample\b", _NOTE.sub(" ", label or ""), flags=re.I)[0]
    t = re.sub(r"\be[- ]mail", "email", t, flags=re.I)
    return " ".join(x for x in norm(t).split() if x not in w.FILLERS)


@dataclass(frozen=True)
class _Text:
    main: str  # the sentence that asks, as written ("US" stays in capitals)
    low: str  # the same in small letters without accents
    context: str  # the rest ("We cannot sponsor visas.")
    follow_up: bool  # "If yes, please explain": says nothing alone
    several: bool  # more than one question in one label


def _read(q: Question) -> _Text:
    t = _ABBR.sub(lambda m: m[1].replace(".", ""), tidy(q.label or ""))
    t = re.sub(
        r"[*✱]|\((required|optional|pflichtfeld|obligatoire|obligatorio)\)", " ", t, flags=re.I
    )
    t = re.sub(r"[\u200b-\u200f\u202a-\u202e\u2060\ufeff]", "", t)
    t = re.sub(r"[“”]", '"', t.replace("’", "'"))
    if re.search(r"\b(skip|ignore|leave blank)\b", t, re.I) and re.sub(r"\W", "", _SKIP.sub("", t)):
        t = _SKIP.sub(" ", t)  # "(Skip this question if you are applying in Canada)"
    parts = [
        p.strip() for p in re.split(r"(?<=[.!?)])\s+(?=[^a-z])|\n+|\s*¿", t) if p.strip(" .:!?-")
    ]
    parts = [
        p
        for p in parts
        if not re.match(r"\W*(please )?(do not|don't) (disclose|include|provide|share)", fold(p))
    ]
    asks = [p for p in parts if "?" in p[-3:] and not p.startswith("(")]
    follow = [p for p in asks if w.FOLLOW.search(fold(p))]
    first = [p for p in asks if p not in follow]
    if first:
        return _said(" ".join(first), " ".join(p for p in parts if p not in first), len(first) > 1)
    # no question mark: what the employer says of itself is not what is asked
    own = [p for p in parts if w.NO_SPONSOR.search(fold(p))]
    rest = [p for p in parts if p not in own]
    if own and rest:
        return _said(" ".join(rest), " ".join(own), False)
    whole = " ".join(parts)
    return _Text(whole, fold(whole), "", bool(parts and w.FOLLOW.search(fold(whole))), False)


def _said(main: str, context: str, several: bool) -> _Text:
    return _Text(main, fold(main), context, False, several)


# --------------------------------------------------------------- agreement and declarations


def is_consent(label: str) -> bool:
    """An agreement the person gave by turning Auto-Apply on: to the privacy notice, the terms of
    applying, or that what is sent is true. Never a statement of fact about them, never marketing,
    a talent pool, a background check or anything else that was not part of that."""
    low = fold(tidy(label))
    if w.EXTRA.search(low) or w.FACT.search(low):
        return False
    if re.search(r"\bsign(ature|ing|ed)?\b|\binitials", low):
        return False
    if w.AGREE.search(low) and (w.POLICY.search(low) or w.TRUTH.search(low)):
        return True
    # "Privacy policy" or "Terms and conditions" beside a box, with no question in it
    return bool(w.POLICY.search(low)) and "?" not in low and len(low.split()) <= 8


# ------------------------------------------------------------------- the questions, by words


def _strip(text: str, *patterns: str) -> str:
    for p in patterns:
        text = re.sub(p, " ", text)
    return re.sub(r"\s+", " ", text).strip(" .,-")


def _years_about(low: str) -> str | None:
    """What the years are of: "" for work in general, None when the words cannot be read."""
    t = _strip(
        low,
        r"\([^)]*\)",
        r"[?*:]",
        r"\b(how many|number of|do you have|have you got|you have|did you have|have you had"
        r"|please (state|enter|indicate|specify)|at least|minimum( of)?|a minimum of|over"
        r"|more than|\d+\s*\+?( or more)?( ?- ?\d+)?|in total|to date|so far|currently"
        r"|approximately|roughly|full[- ]time|professional|commercial)\b\s*\+?",
    )
    for rx in (
        r"experience\s+(?:do you have\s+)?(?:with|in|using|of|as|on|doing|(?=managing|leading|working|building))\s*(.+)",
        r"years?'?\s+(?:have you\s+)?(?:been\s+)?(?:worked|working|used|using|spent|coded|programmed"
        r"|built|building|practi[sc]ed)\s*(?:with|in|as|using|on|for)?\s+(.+)",
        r"years?'?\s+(?:have you\s+)(?:been\s+)?((?:managed|led|managing|leading|sold|taught|run) .+)",
        r"years?'?\s+(?:of\s+)?(.+?)\s+experience",
        r"years?'?\s+(?:with|in|as|using|of)\s+(.+)",
        r"how long have you (?:been )?(?:worked|working|used|using|coding|coded)\s*(?:with|in|as|on)?\s+(.+)",
        r"^(.+?)\s+experience\b.*years?",
    ):
        if m := re.search(rx, t):
            return clean_about(m[1])
    if re.search(
        r"^((work |total |overall )*(years?'?)( of)?( work| working| total| overall)*( experience)?"
        r"|(work |total )*experience( in)?( years)?)$",
        t,
    ) or re.search(
        r"berufserfahrung|jahre erfahrung|annees d'experience$|anos de experiencia$"
        r"|anni di esperienza$|jaren? (werk)?ervaring$",
        t,
    ):
        return ""
    return None


_GENERAL = frozenset(
    "work working professional total overall full time fulltime paid post graduate graduation"
    " qualification career employment commercial industry any years year of".split()
)
_TRIM = re.compile(
    r"^(the|a|an|any|hands[- ]on|professional|commercial|proven|solid|total|overall|full[- ]time"
    r"|paid|direct|practical|prior|previous|demonstrable|strong|working|work|good|deep"
    r"|extensive|using|with|in|of|as|your)\s+"
)
_TAIL = re.compile(
    r"\s+(do you have|have you|you have|did you|experience|skills?|professionally|commercially"
    r"|in a (commercial|professional|production|corporate|business)( \w+)?( environment| setting"
    r"| role)?|at work|in years|years|environment|please.*|and if so.*)$"
)
_VAGUE = re.compile(
    r"(this|the|a|an|your)?\s*(relevant|similar|related|comparable|same|equivalent)?\s*"
    r"(field|role|area|position|industry|capacity|job|discipline|sector|profession|relevant"
    r"|similar|related|directly related)?s?"
)


def clean_about(text: str) -> str:
    """ "hands-on Kubernetes experience" -> "kubernetes"; "" when it is only work in general."""
    t = re.sub(r"\s+", " ", re.sub(r"[?!:;\"“”*]", " ", text)).strip(" .,'-")
    before = None
    while before != t:
        before = t
        t = _TAIL.sub("", _TRIM.sub("", t)).strip(" .,'-")
    if all(x in _GENERAL for x in t.split()):
        return ""
    return "relevant" if _VAGUE.fullmatch(t) else t[:60]


def _places(text: _Text, topic: str) -> tuple[str, tuple[str, ...]]:
    """(the place or places asked about, tags on how they are joined)."""
    said = re.sub(
        r"\b(us|american|canadian|australian) dollars?\b|\bbritish pounds?\b", " ", text.main,
        flags=re.I,
    )  # fmt: skip
    got = places.named(said, people=topic == "citizenship")
    tags: list[str] = []
    if not got and topic in (*WORK_TOPICS, "located_in", "relocate", "onsite", "driving_licence"):
        got = places.where(said)
    if "european union" in got and "european economic area" in got:
        got.remove("european economic area")
    if len(got) > 1:
        joined = fold(said)
        both = re.search(r"\band\b|\bboth\b|\beach\b", joined) and not re.search(r"\bor\b", joined)
        tags.append("all" if both else "any")
    if got and re.search(r"\b(outside( of)?|other than|not in|anywhere but|except)\b", text.low):
        tags.append("outside")
    if topic in WORK_TOPICS and not got:
        if w.EARLIER.search(text.low):
            tags.append("unread")  # a place chosen somewhere else on the page
        elif w.RESIDENCE.search(text.low):
            tags.append("residence")
        elif re.search(r"\b(based|live|located|working|work) in [A-Z]|\bthere\b", text.main):
            tags.append("unread")  # a place with a name this does not know
    return "/".join(got), tuple(tags)


def _file_topic(q: Question) -> str:
    split = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", f"{q.label} {q.key} {q.section}")
    low = fold(re.sub(r"[_\-\[\]]+", " ", split))
    if w.FILE_LETTER.search(low):
        return "cover_letter"
    return "resume" if w.FILE_CV.search(low) else ""


def _work(text: _Text) -> tuple[str, bool, list[str]] | None:
    """The right to work and sponsorship: (topic, negated, tags)."""
    low = text.low
    sponsor = bool(w.SPONSOR.search(low)) and not w.NOT_SPONSOR.search(low)
    auth = bool(w.AUTHORISED.search(low))
    tags = ["no_sponsor_offered"] if w.NO_SPONSOR.search(fold(text.context)) else []
    if re.search(r"independent contractor|own business", fold(text.main)) and (auth or sponsor):
        return "work_authorization", False, [*tags, "unread"]
    if re.search(r"\bauthori[sz]ed to travel|visa to travel", low):
        return "visa_status", False, [*tags, "unread"]
    if re.search(r"passport country|country\b.{0,30}\bpassport", low):
        return None  # a question about citizenship, whatever it is for
    if w.VISA_STATUS.search(low) and not re.search(
        r"\b(are|do|will|can) you\b.{0,60}(authori[sz]ed|eligib|legally|need|requir)", low
    ):
        exact = re.search(
            r"expir|\b(type|kind|category|class|number|which|when)\b|what visa|ablauf", low
        )
        return "visa_status", False, [*tags, "unread"] if exact else tags
    without = bool(w.WITHOUT.search(low))
    needs = re.search(
        r"\b(need|requir)\w*\b|benotig|besoin|necessit|necesit|precis|nodig|bisogno", low
    )
    if re.search(r"\bvisas?\b", low) and re.search(r"refus|denied|\breject|overstay|deport", low):
        return "visa_status", False, [*tags, "unread"]
    if sponsor or without:
        if without and re.search(r"\bwith or without\b", low):
            return ("work_authorization" if auth else "compound"), False, tags
        if without and (auth or re.search(r"\b(can|could|able)\b.{0,40}\bwork\b", low)):
            return "requires_sponsorship", True, [*tags, "authorized"]
        # "sponsorship for work authorization", "to extend your work authorization" is one
        # question; "are you authorized to work, and will you need sponsorship" is two
        if auth and re.search(r"\b(authori[sz]ed|eligible|entitled|right|permitted)\b", low) and (
            not needs or re.search(r"\b(are|do|have) you\b.{0,80}\b(authori[sz]ed|eligible|right|entitled)\b", low)
        ):  # fmt: skip
            return "compound", False, [*tags, "join:and", "part:work_authorization", "part:requires_sponsorship", "twofold"]  # fmt: skip
        return "requires_sponsorship", without, tags
    if auth:
        if w.PERMIT.search(low) and not re.search(r"authori[sz]|\beligible|right to work", low):
            tags.append("permit")
        no = re.search(
            r"\b(not|n't|un)\s?(be |currently |legally )*(authori[sz]ed|eligible|permitted|entitled|allowed)",
            low,
        )
        return "work_authorization", bool(no), tags
    if w.PERMIT.search(low) and re.search(r"\bwork|\bvisa", low):
        return "work_authorization", False, [*tags, "permit"]
    return None


def _minimum(low: str) -> str:
    """ "Do you have 5+ years..." asks for at least 5; "How many years" asks for a number."""
    if re.search(r"\bhow many|number of years|what is", low):
        return ""
    m = re.search(
        r"(\d+(?:\.\d+)?)\s*(?:\+|-\s*\d+|to \d+)?\s*(?:or more |plus )?(?:years?|yrs?)", low
    )
    return m[1] if m else ""


_Topic = tuple[str, bool, str, list[str], float]  # topic, negated, about, tags, confidence
_NONE: _Topic = ("", False, "", [], 0.0)
_LEGAL_WITH_WORK = ("citizenship", "security_clearance", "criminal_record", "age_over", "relocate",
                    "driving_licence", "background_check")  # fmt: skip
_ONE_AT_A_TIME = (*_LEGAL_WITH_WORK, "salary_expectation", "notice_period", "travel", "dismissed",
                  "vehicle")  # fmt: skip
_PAST_WORK = ("travel", "schedule", "onsite", "vehicle", "health", "relocate", "relative_here",
              "worked_here", "background_check", "security_clearance", "salary_expectation",
              "referred", "references", "salary_ok", "preferred_location", "job_reference",
              "contact_employer", "notice_period", "non_compete")  # fmt: skip


def _topic(q: Question, text: _Text, section: str) -> _Topic:
    """What a question about the applicant is about."""
    low = text.low
    declared = q.kind == "declaration"
    whole = fold(tidy(q.label or ""))
    if w.SOLEMN.search(whole) or (w.STORY.search(whole) and len(whole) > 60):
        return _NONE
    if not (w.SECTION_SCHOOL.search(section) or w.SECTION_WORK.search(section)):
        if box := _box(q.label):
            return box, False, "", [], 0.95
        # a box whose label says little is known by what the browser may fill in
        by = w.AUTOCOMPLETE.get(q.autocomplete.split(" ")[-1].lower())
        if by and not declared and len(low) <= 60 and "?" not in low and not w.ONLY_YOU.search(low):
            return by, False, "", [], 0.8
    if w.LETTER.search(low) and q.kind != "choice":
        return "cover_letter", False, "", [], 0.9
    if found := _agreement(q, low, declared):
        return found, False, "", [], 0.9
    if not w.EEO_NOT.search(low) or w.SECTION_EEO.search(section):
        for topic, rx in w.EEO_RULES:
            if rx.search(low):
                return topic, False, "", [], 0.9
    # every subject the question touches, to notice one that asks two things
    hits = [t for t, rx in w.RULES if rx.search(low)]
    if (work := _work(text)) and "signature" not in hits:
        return _with_others(work, hits, low)
    if found_years := _years(low, hits):
        return found_years
    if re.search(r"passport country", low):
        return "citizenship", False, "", [], 0.85
    if lives := _living(low):
        return lives, False, "", [], 0.9
    if re.search(r"\b(what|which) (type|kind) of (visa )?sponsorship\b", low):
        return _NONE
    if re.search(r"\bexpected comp\b|\bcomp expectations?\b", low):
        return "salary_expectation", False, "", [], 0.85
    if "current_salary" in hits and re.search(r"expect|desired|target", low):
        return "compound", False, "", ["part:current_salary", "part:salary_expectation"], 0.7
    if "commut" not in low and "relocat" not in low and (here := _based(text)):
        return here
    if (language := _language(low)) or (language := _schooling(low)):
        return language
    if hits:
        return _by_hits(text, hits)
    return _other(text)


def _agreement(q: Question, low: str, declared: bool) -> str:
    if re.search(r"note ?taker", low):
        return "undertaking"
    if w.KEEPS_DATA.search(low) and re.search(r"\bagree\b|\bconsent\b|\ballow\b", low):
        return "marketing"  # being kept on file or written to, for months or years
    said = fold(q.options[0]) if q.kind == "choice" and 1 <= len(q.options) <= 2 else ""
    ticks = bool(w.AGREE.search(said)) or re.fullmatch(
        r"\W*(i )?(agree|accept|confirm|yes)\W*", said
    )
    agrees = bool(w.AGREE.search(low))
    if (declared or agrees or w.AGREE.search(said)) and is_consent(q.label):
        return "consent"
    if ticks and not w.YEARS.search(low) and is_consent(f"{q.label} {q.options[0]}"):
        return "consent"  # "Candidate privacy notice" with the one choice "I have read it"
    about_work = "experience" in low or w.SKILL.search(low) or w.EXPERIENCE.search(low)
    if (
        w.MARKETING.search(low)
        and not about_work
        and not re.search(
            r"background check|\bsalary|relocat|\btravel|weekend|sponsor|\bvisa\b", low
        )
    ):
        if declared or w.MARKETING_ASK.search(low) or re.search(r"\bconsent\b|\bagree\b", low):
            return "marketing"
    if w.AGREE.search(low) and re.match(
        r"\W*(i |by |please (confirm|acknowledge|review)|do you (agree|consent|acknowledge))", low
    ):
        # an undertaking that is not part of applying: arbitration, being recorded, an AI policy
        if (
            not any(rx.search(low) for t, rx in w.RULES if t in _FACTS)
            and not _work(_read(q))
            and not w.YEARS.search(low)
        ):
            return "undertaking"
    if re.search(r"\brecord(ed|ing)\b|arbitrat|attestation", low) and not about_work:
        return "undertaking"
    return ""


_FACTS = ("citizenship", "driving_licence", "criminal_record", "security_clearance", "age_over",
          "background_check", "non_compete", "relocate", "travel", "onsite", "schedule",
          "worked_here", "signature", "salary_ok", "vehicle", "health")  # fmt: skip


def _living(low: str) -> str:
    """The country, state, town or postcode somebody lives in, asked as a question."""
    lives = r"you (currently |now |would )?(live|reside|are (currently )?(based|located|living|residing))"
    if re.search(r"\bin (which|what) city and state\b", low) and re.search(r"\breside|\blive", low):
        return "location"
    if re.search(r"\bzip ?code\b|\bpostal code\b|\bpostcode\b", low):
        return "postcode"
    if re.match(r"\W*(do|are|did|have|can|will) you\b", low):
        return ""
    if not re.search(
        r"\b(what|which|please (select|choose|note|provide|enter|indicate)|where)\b", low
    ):
        return ""
    if not re.search(rf"{lives}|do {lives}|are you (currently )?(based|located)|of residence", low):
        return ""
    for topic, word in (("state", r"states?|province"), ("country", "country"), ("city", "city")):
        if m := re.search(rf"\b({word})\b", low):
            both = topic == "state" and re.search(r"\b(city|country)\b", low)
            return "location" if both or "and" in low[m.end() : m.end() + 5] else topic
    return ""


def _with_others(work: tuple[str, bool, list[str]], hits: list[str], low: str) -> _Topic:
    topic, negated, tags = work
    legal = [h for h in hits if h in _LEGAL_WITH_WORK]
    if "citizenship" in legal and re.search(r"\beg\b|\bie\b|for example", low):
        legal.remove("citizenship")  # "(e.g. you are a citizen, you have a visa)" is an example
    if "relocate" in legal and topic == "requires_sponsorship":
        legal.remove("relocate")
    if topic == "compound":
        return topic, False, "", [*tags, *(f"part:{h}" for h in legal)], 0.8
    if re.search(r"\b(are|do) you\b.{0,20}\b(based|live|located|reside)\b.{0,60}\band\b", low):
        legal.append("located_in")
    if legal and topic != "visa_status":
        join = "or" if re.search(r"\bor\b", low) else "and"
        parts = [f"join:{join}", f"part:{topic}", *(f"part:{h}" for h in legal)]
        return "compound", negated, "", [*tags, *parts], 0.7
    return topic, negated, "", tags, 0.9


_NUMBERS = "zero one two three four five six seven eight nine ten".split()


def _years(low: str, hits: list[str]) -> _Topic | None:
    if not w.YEARS.search(low):
        return None
    if re.search(r"\b(live[ds]?|living|resid(ed|ent|ing)|stayed)\b", low):
        return "residency", False, "", [], 0.8
    if "age_over" in hits or re.search(r"\byears? old|\bago\b|(last|past) \w+ years", low):
        return None
    if set(hits) & {"criminal_record", "dismissed", "non_compete", "applied_before"}:
        return None
    for i, word in enumerate(_NUMBERS):
        low = re.sub(rf"\b{word}\b(?=\+? (or more )?years)", str(i), low)
    about = _years_about(low)
    if about is None:
        return "years_experience", False, "", ["unread"], 0.4
    least = _minimum(low)
    if not least and re.match(r"\W*(do|have|are) you\b", low) and "how many" not in low:
        return "years_experience", False, about, ["unread"], 0.4
    return "years_experience", False, about, ([f"min:{least}"] if least else []), 0.9


def _based(text: _Text) -> _Topic | None:
    m = re.search(
        r"\b(are|do) you\b(?:\W+\w+){0,3}?\W+(based|located|living|live|reside|resident|residing)\b",
        text.low,
    )
    if not m or re.search(r"\b(willing|able|open|happy|prepared) to\b", text.low):
        return None
    if re.search(r"\btax resident|\b(what|which|where)\b.{0,40}$", text.low[: m.start()]):
        return None
    if re.search(r"\btax\b", text.low):
        return None
    if len(re.findall(r"\b[A-Z]{2}\b(?=\s*(?:,|or\b|and\b))", text.main)) >= 3:
        return "located_in", False, "", ["unread"], 0.4  # one of a list of states
    named = _places(text, "located_in")[0]
    where = places.cities(text.low) or places.states(text.low)
    if not named and not where:
        return "located_in", False, "", ["unread"], 0.5
    no = bool(re.search(r"\bnot\b", m[0]))
    return "located_in", no, (where[0] if where else ""), [], 0.9


def _language(low: str) -> _Topic | None:
    low = re.sub(r"(?<=[a-z])kenntnisse", " kenntnisse", low)
    if not w.LANGUAGE.search(low) or re.search(r"citizen|national|passport", low):
        return None
    bare = not w.LANGUAGE.sub("", low).strip(" ?:.-*")
    if not bare and not w.LANGUAGE_ASK.search(low):
        return None
    found = {w.LANGUAGES[x] for x in w.LANGUAGE.findall(low)}
    if len(found) == 1:
        return "language", False, found.pop(), [], 0.9
    return "language", False, "+".join(sorted(found)), ["several"], 0.6


def _schooling(low: str) -> _Topic | None:
    if not w.DEGREE_ASK.search(low) or "certif" in low:
        return None
    subject = ""
    if s := re.search(
        r"\b(?:degree|bachelor'?s?|master'?s?|phd|doctorate|diploma)\b(?: degree)?\s+"
        r"(?:or higher |or above |or equivalent )?in\s+(?:an? )?([^?.(]+)",
        low,
    ):
        subject = clean_about(re.split(r"\bfield\b|\bfrom\b", s[1])[0])
    asked = re.search(r"\b(do|have|are) you\b|^i ", low)
    exact = asked and not re.search(r"\bwhat\b|\bwhich\b|highest", low)
    return "education_level", False, subject, (["yesno"] if exact else []), 0.9


def _by_hits(text: _Text, hits: list[str]) -> _Topic:
    low, topic = text.low, hits[0]
    if topic == "notice_period" and re.search(
        r"\bwas\b|\bhad to\b|last (job|role|working day)|interview|\bcall\b|\bchat\b", low
    ):
        return "", False, "", [], 0.0
    if topic == "how_heard" and re.search(
        r"\b(last|previous|current) (job|role|employer)|values|culture", low
    ):
        return "", False, "", [], 0.0
    if (
        topic in _PAST_WORK
        and w.EXPERIENCE.search(low)
        and not (topic == "notice_period" and re.search(r"\bearliest|how soon|\bstart", low))
    ):
        return _other(text)
    if topic == "security_clearance" and re.search(
        r"\b(obtain|able to|willing to|eligible|undergo|gain|get)\b", low
    ):
        return topic, False, "obtaining", [], 0.7
    about, tags = "", []
    if topic == "worked_here":
        m = re.search(
            r"\b(?:for|at|by|with|of)\s+(.+?)(?: before| in the past| previously)?\s*\??$",
            text.main,
            re.I,
        )
        about = re.sub(r"\s+", " ", m[1]).strip(" .?*") if m else ""
        about = re.split(
            r",? (?:in any capacity|for any length|as an? |before\b|previously|in the past)", about
        )[0][:80]
        if re.search(r"subsidiar|affiliat|group compan|\bor\b|its |contractor", fold(about)):
            tags.append("unread")
    if topic == "age_over":
        n = re.search(r"\b(1[4-9]|2[015])\b", low)
        about = n[1] if n else "legal"
        if topic == "age_over" and re.search(r"\band\b.{0,30}\b(legal|eligib|authori)", low):
            tags.append("unread")
    if topic == "criminal_record" and re.search(
        r"pending|charge|arrest|accus|investigat|caution|dismiss|bankrupt|spent", low
    ):
        tags.append("wider")
    if topic == "travel" and (p := re.search(r"(\d+)\s*%", low)):
        tags.append(f"percent:{p[1]}")
    if topic == "how_heard" and re.search(r"^\W*did you", low):
        tags.append("unread")
    if topic == "citizenship":
        if re.search(
            r"permanent resid|green card|settled status|indefinite leave|us persons?\b", low
        ):
            tags.append("or_resident")
        if re.search(r"\bnumber|expir|\bdual\b|\bsecond|\bother citizenship", low):
            tags.append("unread")
    if topic == "notice_period" and re.search(r"^\W*(are|can|could|would|will|do) you\b", low):
        tags.append("yesno")
    parts = [h for h in hits if h in _ONE_AT_A_TIME]
    if len(parts) > 1:
        join = "or" if re.search(r"\bor\b", low) else "and"
        return "compound", False, "", [f"join:{join}", *(f"part:{h}" for h in parts)], 0.6
    if topic == "relocate" and re.search(
        r"\b(located|based|liv(e|ing)|reside|resident)\b.{0,60}\bor\b", low
    ):
        tags.append("or_there")  # "based in, or willing to move to, New York"
        return topic, False, "", tags, 0.85
    negated = (
        topic in ("criminal_record", "dismissed", "relocate", "travel", "citizenship")
        and bool(
            re.search(
                r"\b(not|never|unwilling|unable)\b|n't\b", re.sub(r"\bif (you are )?not\b", "", low)
            )
        )
        and not re.search(r"whether or not|\bor not\b", low)
    )
    return topic, negated, about, tags, 0.85


def _other(text: _Text) -> _Topic:
    low = text.low
    if re.search(
        r"\b(school|university|college)\b.{0,30}\b(you )?(last )?attend(ed)?\b", low
    ) and re.search(r"\b(most recent|last)\b", low):
        return "education_school", False, "", [], 0.8
    if re.search(r"\b(grade point|gpa|final grade|degree class(ification)?|abschlussnote)\b", low):
        return "grade", False, "", [], 0.8
    if w.CERTIFICATE.search(low) and not w.EXPERIENCE.search(low):
        for rx in (
            r"(?:hold|have|possess|got|obtained)\s+(?:an?|the|any|your|valid|current|active|\s)*"
            r"(.+?)\s*(?:certif\w*|licen[cs]e|accreditation|registration|membership|qualification)",
            r"(?:certified|chartered|registered|licen[cs]ed|accredited|qualified)\s+(?:as an? |in |with (?:the )?)?(.+)",
            r"(?:are you|i am)\s+(?:an? )?(.+?)[- ](?:certified|qualified|registered|accredited|licen[cs]ed|chartered)",
        ):
            if m := re.search(rx, low):
                return "certification", False, clean_about(m[1]), [], 0.8
        return "certification", False, "", [], 0.6
    if w.SKILL.search(low) and not text.several and not w.ONLY_YOU.search(low):
        m = re.search(
            r"\b(?:experience|knowledge|familiar(?:ity)?|proficien(?:t|cy)|experienced|skilled"
            r"|expertise|understanding|background|comfortable)\b(?:\s+(?:working with|with|in|of|using"
            r"|on|at)\b)?\s*(.+)|\b(?:used?|worked with|know|working with)\s+(.+)",
            low,
        )
        about = clean_about((m[1] or m[2]) if m else "")
        return "has_skill", False, about, [], 0.7
    return _NONE


def _box(label: str) -> str:
    """The usual contact box whose whole label this is, or ""."""
    c = core(label)
    if not c:
        return ""
    whole, label = label, _NOTE.sub(" ", label).split("|")[0]
    if re.search(r"\bpreferred\b.*\bname\b", fold(label)):
        if re.search(r"\b(last|family|sur ?name)\b", fold(label)):
            return "last_name"
        return "name" if re.search(r"\bfull\b", fold(label)) else "preferred_name"
    if re.fullmatch(r"\W*(title|titel|position|role|region|number|land|cap|o?rt)\W*", fold(label)):
        return ""  # one word that could mean several things
    if c in w.CONTACT:
        return w.CONTACT[c]
    if re.fullmatch(r"(share )?(a )?(link to )?(your )?linkedin (profile|url|link)( (or )?n a)?|(share )?link to linkedin( profile)?", c):  # fmt: skip
        return "linkedin"
    if re.fullmatch(r"github gitlab( profile| url| link)*", c):
        return "github"
    if re.fullmatch(r"(full )?legal name", c):
        return "name"
    if c in ("current designation", "designation"):
        return "current_title"
    exact = re.split(
        r"\b(as (it )?(appears?|shown|written|stated|on|in|per)|exactly as)\b", label, flags=re.I
    )[0]
    if exact != label and core(exact) in (
        "name",
        "full name",
        "legal name",
        "first name",
        "last name",
    ):
        return w.CONTACT[core(exact)]  # "Full name as it appears on your passport"
    halves = [w.CONTACT.get(core(x), "") for x in label.split("/")]
    if len(halves) == 2 and halves[0] and halves[0] == halves[1]:
        return halves[0]  # "Family name / Surname"
    if c in w.MORE_BOXES:
        return w.MORE_BOXES[c]
    said = set(norm(whole).replace("linked in", "linkedin").split()) - w.FILLERS
    either = w.LINK_WORDS | w.SITE_WORDS | {"linkedin", "github"}
    if "other" in said and "or" not in said:
        return ""  # "Other website" is one more, not the same one again
    for topic, own in (
        ("linkedin", {"linkedin"}),
        ("github", {"github"}),
        ("website", w.SITE_WORDS),
    ):
        if said & own and said <= either:
            return topic
    return ""


def _in_section(low: str, rules: tuple[tuple[str, str], ...]) -> str:
    if rules is w.HISTORY and re.search(
        r"^(this is my |my )?current (role|job|position)$|^(i )?(currently|still) work|^present$",
        low,
    ):
        return "history_current"
    if re.search(
        r"phone|e-?mail|website|address|supervisor|manager|reason for|may we|contact|current(ly)? work"
        r"|present", low
    ):  # fmt: skip
        return ""
    return next((topic for topic, rx in rules if re.search(rx, low)), "")


def _entry(q: Question) -> tuple[str, ...]:
    """Which entry of a list this box is in, when the page says ("jobs[1][title]" is the 2nd)."""
    if m := re.search(r"(\d+)\W*$", q.section):
        return (f"entry:{int(m[1]) - 1}",)
    if m := re.search(r"\[(\d{1,2})\]|(?<=[a-z])-{1,2}(\d{1,2})$|(?<=[a-z])[-_.](\d{1,2})(?=[-_.])", q.key):  # fmt: skip
        return (f"entry:{m[1] or m[2] or m[3]}",)
    return ()


@lru_cache(maxsize=4096)
def understand(q: Question) -> Meaning:
    """The meaning of one question. Unsure is low confidence, never a guess."""
    text = _read(q)
    low, section, key = text.low, fold(q.section), q.key.lower()
    if q.kind == "file":
        topic = _file_topic(q)
        return Meaning(topic=topic, confidence=0.95 if topic else 0.0)
    if w.KEY_SCHOOL.search(key):
        section = section or "education"
    elif w.KEY_WORK.search(key):
        section = section or "employment"
    work, school = w.SECTION_WORK.search(section), w.SECTION_SCHOOL.search(section)
    about_other = w.SECTION_OTHER.search(section) and not re.search(
        r"\bhow did you\b|\bdo you know\b", low
    )
    if (w.OTHER.search(low) and not w.NOT_OTHER.search(low)) or (about_other and not work):
        return Meaning(topic=_box(q.label), subject="other", sensitive=True, confidence=0.9)
    if (work or school) and len(low) <= 60 and "?" not in low and not w.PAY_WANTED.search(low):
        topic = _in_section(low, w.HISTORY if work else w.SCHOOLING)
        tags = ("work" if work else "school", *_entry(q))
        if topic:
            return Meaning(topic=topic, confidence=0.9, tags=tags, sensitive=True)
        return Meaning(subject="other", sensitive=True, confidence=0.6, tags=tags)
    topic, negated, about, found, confidence = _topic(q, text, section)
    if not topic:
        topic, confidence = _by_key(q, low)
    asked = fold(q.label)
    if (
        topic == "located_in"
        and re.search(r"\bif not\b.{0,40}\b(open|willing|able|would you)\b", asked)
    ) or (
        topic in WORK_TOPICS
        and re.match(r"\W*if you('re| are) (currently |already )?(based|living|located)\b", low)
    ):
        found = [*found, "unread"]  # "based in Delhi? If not, would you move?": a plain No misleads
    if text.follow_up:
        found, confidence = [*found, "follow_up"], 0.4
    if _twisted(topic, negated, low):
        found = [*found, "unread"]
    if text.several:
        found = [*found, "several"]
    if q.kind == "declaration" and topic not in ("consent", "marketing"):
        found = [*found, "statement"]
    place, how = "", tuple[str, ...]()
    if topic in _PLACED or topic == "compound":
        place, how = _places(
            text, _parts(found)[0] if topic == "compound" and _parts(found) else topic
        )
    sensitive = topic in SENSITIVE or topic.startswith("history_")
    return Meaning(
        topic=topic,
        negated=negated,
        place=place,
        about=about,
        sensitive=sensitive
        or (not topic and bool(w.ONLY_YOU.search(low) or w.SOLEMN.search(fold(q.label)))),
        voluntary=topic in VOLUNTARY,
        confidence=confidence,
        tags=(*found, *how),
    )


def _twisted(topic: str, negated: bool, low: str) -> bool:
    """Is it asked the other way round in a way that has not been read? "Do you have fewer than two
    years of experience?" and "any restrictions on your right to work?" would get the opposite of
    the truth."""
    if not topic or negated or topic in (*BOXES, *VOLUNTARY, "consent", "marketing", "undertaking",
                                         "salary_expectation", "requires_sponsorship", "notice_period",
                                         "how_heard", "worked_here", "criminal_record", "dismissed"):  # fmt: skip
        return False
    return bool(w.TWIST.search(low) or re.search(r"n't\b|(?<!if )\bnot\b(?! limited)", low))


_PLACED = frozenset(
    (*WORK_TOPICS, "citizenship", "located_in", "relocate", "onsite", "driving_licence", "travel",
     "security_clearance")
)  # fmt: skip


def _parts(tags: list[str]) -> list[str]:
    return [t[5:] for t in tags if t.startswith("part:")]


def _by_key(q: Question, low: str) -> tuple[str, float]:
    """The page's own name for a box says what it is when its label says nothing."""
    k = q.key.lower()
    if k in w.SYSTEM_FIELDS:
        return w.SYSTEM_FIELDS[k], 0.95
    if not norm(q.label) or norm(q.label) == norm(k):
        for name, rx in w.KEYS:
            if k == name or re.fullmatch(rx, k):
                return name, 0.8
        if k in SENSITIVE or k in BOXES:
            return k, 0.7
    return "", 0.0


# ------------------------------------------------------------------------- one key per question

_DROP = frozenset(
    "a an the do does did are is was were be been have has had you your yours we our us this that"
    " these those to of in on at for with and or please any would will can could should may it its"
    " as by if here there tell describe briefly explain share what which how give provide indicate"
    " select choose answer enter state role position job company currently ever".split()
)


def _slug(text: str) -> str:
    t = fold(text).replace("+", "p").replace("#", "sharp")
    return re.sub(r"[^a-z0-9]+", "_", t).strip("_")


def _short(key: str) -> str:
    """A key that fits its column."""
    digest = hashlib.sha1(key.encode()).hexdigest()[:16]  # noqa: S324 - a name
    return key if len(key) <= 60 else f"{key[:43]}_{digest}"


def fact_key(m: Meaning) -> str:
    """The name one fact about the person is kept under: "years_experience__kubernetes",
    "work_authorization__germany". The usual ones keep the names of the quick answers."""
    return _short("__".join(x for x in (m.topic, _slug(m.place), _slug(m.about)) if x))


def words_key(label: str) -> str:
    """The same key for the same question in slightly different words: its telling words, in order."""
    words = [stem(x) for x in norm(re.sub(r"n't\b", " not", fold(label))).split() if x not in _DROP]
    said = " ".join(words) or norm(label)
    return "qa_" + hashlib.sha1(said.encode()).hexdigest()[:16]  # noqa: S324 - a name


_OWN_WORDS = {
    "unread",
    "follow_up",
    "several",
    "statement",
    "wider",
    "outside",
    "permit",
    "twofold",
}


def question_key(q: Question) -> str:
    """One key for the same question asked in different words, on any form. An answer kept under it
    is the answer to the question as asked; `answer(...).key` names the fact behind it."""
    m = understand(q)
    if m.subject == "other":
        return words_key(f"{q.section} {q.label}")
    if (
        not m.topic
        or _OWN_WORDS & set(m.tags)
        or m.topic in ("compound", "consent", "undertaking", "signature", "marketing", "salary_ok")
        or (m.topic == "notice_period" and m.tag("yesno"))
    ):
        return words_key(q.label)
    extra = "".join(
        (
            f"__min{m.tag('min')}" if m.tag("min") else "",
            "__yesno" if m.tag("yesno") else "",
            "__not" if m.negated else "",
            "__or_resident" if m.tag("or_resident") else "",
            "__where_you_live" if m.tag("residence") else "",
            f"__{m.tag('percent')}pc" if m.tag("percent") else "",
        )
    )
    return _short(fact_key(m) + extra)


def answer(question: Question, meaning: Meaning, facts: Person, job: Mapping[str, Any]) -> Answer:
    """What this person truly answers, or a gap with a short question for them (planner.py)."""
    from app.autoapply import planner

    return planner.answer(question, meaning, facts, job)
