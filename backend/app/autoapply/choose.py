# ruff: noqa: E501 - long patterns are read as rows
"""Which of a form's options says the same as an answer.

By meaning, not by shared words: "5 years" is "5 years or more" and not "Less than 5 years", "Yes"
is not "Yes, but only with sponsorship", "UK" is "Great Britain". When none fits, or two do, the
result is nothing: a choice is never guessed."""

from __future__ import annotations

import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace

from app.autoapply import places
from app.autoapply.places import fold

INF = float("inf")
WORD_NUMBERS = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
    "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "fifteen": 15, "twenty": 20,
}  # fmt: skip
YES = {
    "yes", "y", "true", "yep", "yeah", "ja", "oui", "si", "sim", "i do", "i am", "i have",
    "yes i do", "yes i am", "yes i have", "yes i can", "yes i will", "i agree", "agree",
    "i accept", "accept", "i consent", "i confirm", "i can", "i will",
}  # fmt: skip
NO = {
    "no", "n", "false", "nope", "nein", "non", "nao", "nee", "none", "never", "no i do not",
    "no i am not", "no i have not", "i do not", "i am not", "i have not", "no i don t",
    "no i m not", "not applicable", "nil",
}  # fmt: skip
HEDGE = {
    "but", "only", "if", "except", "however", "though", "although", "unless", "provided",
    "partially", "partly", "limited", "until", "temporary", "temporarily", "conditional",
    "depends", "with", "without", "expired", "expires", "maybe", "possibly", "some", "sometimes",
}  # fmt: skip
NEGATION = {"not", "no", "never", "non", "without", "neither", "none", "t", "cannot", "nicht",
            "kein", "keine", "pas", "sans", "sin", "sem", "nao", "geen", "niet", "senza"}  # fmt: skip
SMALL = {
    "i", "do", "did", "does", "am", "is", "are", "was", "be", "have", "has", "had", "the", "a",
    "an", "to", "will", "would", "can", "this", "that", "my", "me", "of", "in", "for", "you",
    "your", "and", "or", "at", "on", "it", "as", "by", "now", "please", "currently", "m",
    "any", "there", "so", "already", "ve", "s", "don", "doesn", "haven", "won",
}  # fmt: skip
DECLINE = re.compile(
    r"\bdeclin|prefer(red)? not|\bdo not wish|don'?t wish|do(es)? not want to|don'?t want to"
    r"|rather not|not to (say|answer|disclose|identify|specify|state)|choose not|no answer"
    r"|not (declared|disclosed|specified)|undisclosed|wish not to"
    r"|keine angabe|mochte .*nicht (angeben|sagen|beantworten)|ne souhaite pas|prefere ne pas"
    r"|prefiero no|prefiro nao|preferisco non|liever niet|zeg ik niet",
    re.I,
)


def norm(text: str) -> str:
    """Words and numbers only, in small letters without accents."""
    return re.sub(r"[^a-z0-9]+", " ", fold(text)).strip()


def stem(word: str) -> str:
    for end in ("ational", "ation", "ments", "ment", "ing", "ies", "ed", "es", "s", "e"):
        if word.endswith(end) and len(word) - len(end) >= 4:
            return word[: -len(end)]
    return word


def stems(text: str) -> set[str]:
    return {stem(w) for w in norm(text).split() if w not in SMALL}


def yes_no(text: str) -> bool | None:
    """True or False when the text is plainly yes or no and nothing more."""
    t = norm(text)
    return True if t in YES else False if t in NO else None


def leaning(text: str) -> bool | None:
    """The same for an answer with more behind it: "Yes, citizen", "No, never"."""
    plain = yes_no(text)
    if plain is not None:
        return plain
    t = norm(text)
    if re.match(r"(yes|yeah|ja|oui|sim|true)\b", t):
        return None if set(t.split()) & {"but", "if", "only", "unless", "depends"} else True
    if re.match(r"(no|never|none|nope|nein|not?)\b", t):
        return None if set(t.split()) & {"but", "if", "unless", "depends", "sure"} else False
    return None


def decline(options: Sequence[str]) -> int | None:
    """The option that leaves a voluntary question unanswered."""
    for i, o in enumerate(options):
        if DECLINE.search(fold(str(o))):
            return i
    return None


# ------------------------------------------------------------------------------ yes and no


def polarity(option: str, question: str) -> bool | None:
    """Is this option a plain yes, a plain no, or something else (None)? "Yes, I will require
    sponsorship" is a plain yes to "Will you require sponsorship?", and not to anything else."""
    plain = yes_no(option)
    if plain is not None:
        return plain
    words = norm(option).split()
    if not words:
        return None
    asked = stems(question)
    first = {"yes": True, "ja": True, "oui": True, "sim": True, "no": False, "nein": False}.get(
        words[0]
    )
    rest = [w for w in (words[1:] if first is not None else words)]
    said_not = bool(set(rest) & NEGATION)
    body = [w for w in rest if w not in NEGATION and w not in SMALL]
    if set(rest) & (HEDGE - asked - {"with", "without"}) or (
        set(rest) & {"with", "without"} and first is not None
    ):
        return None
    if any(stem(w) not in asked for w in body):
        return None
    if first is None:  # a sentence that says the question back: "I do not require sponsorship"
        return None if not body else not said_not
    if first and said_not:
        return None
    return first


def _by_polarity(options: Sequence[str], want: bool, question: str) -> int | None:
    fits = [i for i, o in enumerate(options) if polarity(str(o), question) is want]
    if len(fits) > 1:  # the shortest is the plain one: "Yes" before "Yes, I do"
        plain = [i for i in fits if yes_no(str(options[i])) is want]
        return plain[0] if len(plain) == 1 else None
    return fits[0] if fits else None


# --------------------------------------------------------------------------------- numbers


@dataclass(frozen=True)
class Span:
    """From lo to hi. `lo_in` and `hi_in`: whether the ends belong to it."""

    lo: float
    hi: float
    lo_in: bool = True
    hi_in: bool = True

    @property
    def point(self) -> bool:
        return self.lo == self.hi

    def holds(self, other: Span) -> bool:
        low = self.lo < other.lo or (self.lo == other.lo and (self.lo_in or not other.lo_in))
        high = self.hi > other.hi or (self.hi == other.hi and (self.hi_in or not other.hi_in))
        return low and high

    def times(self, by: float) -> Span:
        return replace(self, lo=self.lo * by, hi=self.hi * by)


_N = r"(\d+(?:\.\d+)?)"
_LESS = r"(?:less than|fewer than|under|below|lower than|weniger als|unter|moins de|menos de|<)"
_MOST = r"(?:up to|at most|no more than|maximum(?: of)?|max|within|not more than|bis zu|<=|≤)"
_MORE = r"(?:more than|over|above|greater than|exceeding|mehr als|uber|plus de|mas de|mais de|>)"
_LEAST = r"(?:at least|minimum(?: of)?|min|from|no less than|not less than|mindestens|>=|≥)"
_UP = (
    r"(?:\+|plus\b|(?:years?|months?|weeks?|days?)?\s*(?:or|and|&)\s*"
    r"(?:more|above|over|up|longer|greater|higher|older|beyond))"
)
_DOWN = (
    r"(?:(?:years?|months?|weeks?|days?)?\s*(?:or|and)\s*"
    r"(?:less|fewer|below|under|lower|shorter|sooner|younger))"
)


def span(text: str) -> Span | None:
    """The range of plain numbers a text says: "5 years or more", "3-5", "under 2", "7+"."""
    t = f" {text} "
    if m := re.search(
        rf"{_N}\s*(?:years?|months?|weeks?|days?)?\s*(?:-|–|—|to|bis|a|and)\s*{_N}", t
    ):
        a, b = float(m[1]), float(m[2])
        return Span(a, b) if a <= b else None
    if len(re.findall(_N, t)) != 1:
        return None
    if m := re.search(rf"{_LESS}\s*{_N}", t):
        return Span(0, float(m[1]), hi_in=False)
    if m := re.search(rf"{_N}\s*{_DOWN}", t):
        return Span(0, float(m[1]))
    if m := re.search(rf"{_MORE}\s*{_N}", t):
        return Span(float(m[1]), INF, lo_in=False)
    if m := re.search(rf"{_LEAST}\s*{_N}", t) or re.search(rf"{_N}\s*{_UP}", t):
        return Span(float(m[1]), INF)
    if m := re.search(rf"{_MOST}\s*{_N}", t):
        return Span(0, float(m[1]))
    m = re.search(_N, t)
    return Span(float(m[1]), float(m[1])) if m else None


def _digits(text: str) -> str:
    """Number words turned into numbers, and "a month" into "1 month"."""
    t = fold(text).replace("half a year", "6 months").replace("fortnight", "2 weeks")
    t = re.sub(
        r"\b("
        + "|".join(WORD_NUMBERS)
        + r")\b(?=[\s-]*(\+|to\b|-|or\b|years?|months?|weeks?|days?|$))",
        lambda m: str(WORD_NUMBERS[m[1]]),
        t,
    )
    return re.sub(r"\b(?:a|an)\s+(?=(?:year|month|week|day)\b)", "1 ", t)


def years(text: str) -> Span | None:
    """Years of something: "18 months" is one and a half."""
    t = _digits(text)
    if re.fullmatch(r"\W*(none|no|zero|never|n/?a|not any|no (prior |previous )?experience)\W*", t):
        return Span(0, 0)
    if re.search(r"[£€$₦]|\b(usd|eur|gbp|ngn)\b|\d%", t):
        return None
    got = span(t)
    if got and re.search(r"\bmonths?\b", t) and not re.search(r"\byears?\b", t):
        return got.times(1 / 12)
    return got


_UNIT = {"day": 1.0, "week": 7.0, "month": 30.0, "year": 365.0}
_UNIT_WORDS = {
    "day": r"days?|tage?n?|jours?|dias?|dagen|giorni",
    "week": r"weeks?|wks?|wochen?|semaines?|semanas?|weken|settiman[ae]",
    "month": r"months?|monate?n?|mois|mes(?:es)?|maand(?:en)?|mes[ei]",
}
IMMEDIATE = re.compile(
    r"\bimmediate|\bright away|\bstraight away|\bnow\b|\basap\b|\bas soon as possible"
    r"|\bno notice|\bnone\b|\bzero\b|\bsofort|\bimmediat|\binmediat|\bde suite\b|\bsubito\b|\bdirect\b"
)


def days(text: str) -> Span | None:
    """A length of time in days: "two weeks", "1-3 months", "immediately"."""
    t = _digits(text)
    for unit, words in _UNIT_WORDS.items():
        t = re.sub(rf"\b(?:{words})\b", unit + "s", t)
    units = [u for u in ("day", "week", "month") if f"{u}s" in t]
    if not units:
        return Span(0, 0) if IMMEDIATE.search(t) else None
    if len(units) == 1:
        t = re.sub(r"(\d)\s+calendar\s+", r"\1 ", t)
        got = span(t)
        return got.times(_UNIT[units[0]]) if got else None
    # "2 weeks to 1 month": both ends turned into days first
    t = re.sub(r"(\d+)\s*(day|week|month)s", lambda m: str(int(int(m[1]) * _UNIT[m[2]])), t)
    return span(t)


def _same_length(a: Span, b: Span) -> bool:
    return a.point and b.point and abs(a.lo - b.lo) <= 2  # 4 weeks is a month, 30 days is too


# ----------------------------------------------------------------------------------- money

SIGNS = {"£": "GBP", "€": "EUR", "₦": "NGN", "₹": "INR", "¥": "JPY", "$": "$"}
_CODES = "|".join(sorted(set(places.CURRENCY.values())))
DOLLARS = {"USD", "CAD", "AUD", "NZD", "SGD", "HKD"}


@dataclass(frozen=True)
class Money:
    span: Span
    currency: str = ""  # "$" when only the sign is written
    period: str = ""  # year | month | week | day | hour


def currency_of(text: str) -> str:
    t = text.upper()
    if m := re.search(rf"\b({_CODES})\b", t):
        return m[1]
    if m := re.search(r"\b(US|C|CA|A|AU|NZ|S|HK)\$", t):
        return {"US": "USD", "C": "CAD", "CA": "CAD", "A": "AUD", "AU": "AUD", "NZ": "NZD",
                "S": "SGD", "HK": "HKD"}[m[1]]  # fmt: skip
    for sign, code in SIGNS.items():
        if sign in text:
            return code
    low = fold(text)
    for word, code in (
        (r"\beuros?\b", "EUR"), (r"\bpounds?( sterling)?\b", "GBP"), (r"\bnairas?\b", "NGN"),
        (r"\brupees?\b", "INR"), (r"\b(us|american) dollars?\b", "USD"), (r"\bdollars?\b", "$"),
    ):  # fmt: skip
        if re.search(word, low):
            return code
    return ""


def period_of(text: str) -> str:
    t = fold(text)
    for name, rx in (
        ("hour", r"\bhour|/\s*h(r|our)?\b|\bp/?h\b|stundenlohn|taux horaire|\bhr\b"),
        ("day", r"\bper day|\bdaily|\ba day\b|/\s*day|day rate|tagessatz|\btjm\b"),
        ("week", r"\bper week|\bweekly|\ba week\b|/\s*(wk|week)"),
        ("month", r"\bmonth|\bpcm\b|/\s*mo\b|monatlich|mensuel|mensual|mensal|mensile|maand"),
        ("year", r"\byear|\bannual|\bannum|\bp\.?a\.?\b|/\s*(yr|y)\b|jahres|annuel|anual|annuo|jaar|annua|\blpa\b|\bctc\b"),
    ):  # fmt: skip
        if re.search(rx, t):
            return name
    return ""


def money(text: str) -> Money | None:
    t = text.replace("\u00a0", " ")
    t = re.sub(r"(?<=\d)[,.'’ ](?=\d{3}(?!\d))", "", t)
    low = fold(t)
    # "50-60k": the k belongs to both
    low = re.sub(r"(\d+)\s*(-|–|—|to)\s*(\D{0,3})(\d+(?:\.\d+)?)\s*k\b", r"\1k \2 \3\4k", low)
    low = re.sub(r"(\d+(?:\.\d+)?)\s*k\b", lambda m: f"{float(m[1]) * 1000:.0f}", low)
    low = re.sub(r"(\d+(?:\.\d+)?)\s*(m|million)\b", lambda m: f"{float(m[1]) * 1e6:.0f}", low)
    bare = re.sub(
        rf"[£€$₦₹¥]|\b(?:{_CODES.lower()}|us|euros?|pounds?|dollars?|nairas?)\b", " ", low
    )
    bare = re.sub(
        r"\s+", " ", re.sub(r"\bper \w+|\ba (year|month|week|day)\b|\bp\.?a\.?", " ", bare)
    )
    got = span(bare)
    if got is None or (got.hi != INF and got.hi == 0):
        return None
    return Money(got, currency_of(text), period_of(text))


def same_currency(a: str, b: str) -> bool:
    return a == b or (a == "$" and b in DOLLARS) or (b == "$" and a in DOLLARS)


def to_period(m: Money, period: str) -> Money | None:
    """The same pay for another period. Only year and month: hours and days depend on the job."""
    if not period or not m.period or m.period == period:
        return m
    by = {("year", "month"): 1 / 12, ("month", "year"): 12.0}.get((m.period, period))
    return replace(m, span=m.span.times(by), period=period) if by else None


# ------------------------------------------------------------------- degrees and languages

_DEGREES = (
    (5, r"ph\.?\s?d|doctor(ate|al)|dphil|doktor|doctorat|doctorado|doutorado|dottorato"),
    (4, r"master|\bm\.?sc\b|\bm\.?a\b|\bm\.?eng\b|\bmba\b|\bmphil\b|\bllm\b|\bm\.?s\b|\bm\.?tech\b"
        r"|postgraduate degree|maestria|mestrado|laurea magistrale"),
    (3, r"bachelor|\bb\.?sc\b|\bb\.?a\b|\bb\.?eng\b|\bb\.?s\b|\bb\.?tech\b|\bllb\b|undergraduate"
        r"|\bbba\b|\bbcom\b|first degree|licenciatura|laurea triennale|\bgrado\b|universitair"),
    (2, r"associate|diploma|\bhnd\b|\bond\b|foundation degree|vocational|ausbildung|\bbts\b|\bhnc\b"),
    (1, r"high ?school|secondary|\bged\b|\ba[- ]?levels?\b|\bgcses?\b|\bwaec\b|\bssce\b|abitur"
        r"|baccalaureat|leaving cert"),
)  # fmt: skip
NOT_FINISHED = re.compile(
    r"\b(expected|in progress|ongoing|not completed|incomplete|candidate|studying|pursuing|some "
    r"college|dropped|present|current)\b",
    re.I,
)


def degree(text: str) -> int | None:
    """1 school, 2 diploma, 3 bachelor's, 4 master's, 5 doctorate."""
    t = fold(text)
    if "some college" in t or "post graduate diploma" in t or "postgraduate diploma" in t:
        return None
    for rank, rx in _DEGREES:
        if re.search(rx, t):
            return rank
    return None


def _degree_span(option: str) -> Span | None:
    rank = degree(option)
    t = fold(option)
    if rank is None:
        return Span(0, 0) if re.fullmatch(r"\W*(none|no degree|no formal.*)\W*", t) else None
    if re.search(r"or (higher|above|more|equivalent or higher)|and above|minimum|at least", t):
        return Span(rank, 5)
    if re.search(r"or (lower|below|less)|below|less than", t):
        return Span(0, rank, hi_in="less than" not in t and not t.startswith("below"))
    return Span(rank, rank)


_LEVELS = (
    (
        Span(7, 7),
        r"native|mother tongue|muttersprach|langue maternelle|materno|moedertaal|madrelingua",
    ),
    (Span(4, 4), r"upper[- ]intermediate|\bb2\b"),
    (Span(3, 3), r"\bb1\b|conversational"),
    (Span(1, 1), r"\ba1\b|beginner"),
    (Span(2, 2), r"\ba2\b"),
    (Span(5, 5), r"\bc1\b|advanced"),
    (Span(6, 6), r"\bc2\b"),
    (Span(4, 5), r"professional working|business"),
    (Span(5, 6), r"fluent|fliessend|courant|fluido|fluente|vloeiend|full professional|proficient"),
    (Span(3, 4), r"intermediate|limited working"),
    (Span(1, 2), r"basic|elementary|grundkenntnisse|notions"),
    (Span(0, 0), r"^\W*(none|no|not at all|no (knowledge|proficiency))\W*$"),
)


def language_level(text: str) -> Span | None:
    t = fold(text)
    for level, rx in _LEVELS:
        if re.search(rx, t):
            return level
    return None


# ----------------------------------------------------------------------------- the choice


def _tightest(fits: list[tuple[int, Span]]) -> int | None:
    """The one option that is inside every other one that fits ("Within 2 weeks" before "Within 1
    month"). None when two fit side by side."""
    for i, s in fits:
        if all(o.holds(s) for _, o in fits) and sum(o == s for _, o in fits) == 1:
            return i
    return None


def _by_span(options: Sequence[str], want: Span, read: Callable[[str], Span | None]) -> int | None:
    fits = [(i, s) for i, o in enumerate(options) if (s := read(str(o))) and s.holds(want)]
    return _tightest(fits)


def _mostly(options: Sequence[str], read: Callable[[str], object]) -> bool:
    return sum(read(str(o)) is not None for o in options) * 2 >= max(2, len(options))


def _pure_place(option: str) -> tuple[str, bool] | None:
    """(place, outside) when the option is a country or a region and nothing else."""
    out = bool(re.match(r"\s*(outside( of)?|not( in)?|non[- ])\b", fold(option)))
    got = places.named(option)
    if not got:
        got = [places.ISO[option.strip()]] if option.strip() in places.ISO else []
    if len(got) != 1:
        return None
    if out:
        return got[0], True
    left = norm(option)
    for n, c in {**places.NAMES, **{r: r for r in places.REGIONS}}.items():
        if c == got[0]:
            left = re.sub(rf"\b{norm(n)}\b", " ", left)
    extra = set(left.split()) - {"the", "of", "republic", "us", "uk", "eu", "gb", "eea", "emea",
                                 "apac", "latam", "nz", "and"}  # fmt: skip
    return None if any(not w.isdigit() and len(w) > 2 for w in extra) else (got[0], False)


def _by_place(options: Sequence[str], value: str) -> int | None:
    mine = places.where(value) or places.named(value, people=True)
    if len(mine) != 1:
        return None
    read = [_pure_place(str(o)) for o in options]
    fits = [i for i, r in enumerate(read) if r and places.inside(mine[0], r[0]) is not r[1]]
    exact = [i for i in fits if read[i] == (mine[0], False)]
    if len(exact) == 1 or len(fits) == 1:
        return (exact or fits)[0]
    if fits:
        size = {
            i: len(places.REGIONS.get(r[0], ()))
            for i, r in enumerate(read)
            if i in fits and r and not r[1]
        }
        small = [i for i in size if size[i] == min(size.values())] if size else []
        return small[0] if len(small) == 1 else None
    other = [
        i
        for i, o in enumerate(options)
        if re.fullmatch(r"(other|other country|rest of (the )?world|somewhere else|elsewhere|none of the above)", norm(str(o)))
    ]  # fmt: skip
    if len(other) == 1 and all(r is not None for i, r in enumerate(read) if i != other[0]):
        return other[0]
    return None


_SAME = (
    {"female", "woman", "women", "f", "weiblich", "femme", "mujer", "mulher", "vrouw", "donna"},
    {"male", "man", "men", "m", "mannlich", "homme", "hombre", "homem", "uomo"},
    {"he him", "he", "he him his"},
    {"she her", "she", "she her hers"},
    {"they them", "they", "they them theirs"},
    {"non binary", "nonbinary", "non binary third gender", "genderqueer"},
)


def _by_words(options: Sequence[str], value: str) -> int | None:
    w = norm(value)
    for group in _SAME:
        if w in group:
            hit = [i for i, o in enumerate(options) if norm(str(o)) in group]
            if len(hit) == 1:
                return hit[0]
    fits = []
    for i, o in enumerate(options):
        n = norm(str(o))
        if not n or min(len(n), len(w)) < 2:
            continue
        if f" {w} " in f" {n} ":
            extra = f" {n} ".replace(f" {w} ", " ", 1).split()
        elif f" {n} " in f" {w} ":
            extra = f" {w} ".replace(f" {n} ", " ", 1).split()
        else:
            continue
        if set(extra) & (NEGATION | HEDGE | {"or", "other"}) or any(x.isdigit() for x in extra):
            continue
        fits.append(i)
    return fits[0] if len(fits) == 1 else None


def choose(options: Sequence[str], value: str, question: str = "") -> int | None:
    """The option that is this answer, or None when none is, or when two could be."""
    opts = [str(o) for o in options]
    w = norm(value)
    if not w and not re.search(r"\d", value):
        return None
    for i, o in enumerate(opts):
        if norm(o) == w:
            return i
    said = yes_no(value)
    if said is not None:
        hit = _by_polarity(opts, said, question)
        if hit is not None or w in YES - {"y"} or w in {"no", "n", "false"}:
            return hit
    mine = money(value)
    if mine and (mine.currency or mine.span.lo >= 1000) and _mostly(opts, money):
        return choose_money(opts, mine, question)
    length = days(value)
    if length and _mostly(opts, days):
        same = [i for i, o in enumerate(opts) if (s := days(o)) and _same_length(s, length)]
        return same[0] if len(same) == 1 else _by_span(opts, length, days)
    count = years(value)
    if count and _mostly(opts, years):
        return _by_span(opts, count, years)
    if re.search(r"\d", value) and sum(bool(re.search(r"\d", o)) for o in opts) * 2 >= len(opts):
        return None  # numbers on both sides that could not be compared: never by shared words
    if language_level(value) and _mostly(opts, language_level):
        level = language_level(value)
        assert level is not None
        fits = [i for i, o in enumerate(opts) if (s := language_level(o)) and (s.holds(level) or level.holds(s))]  # fmt: skip
        return fits[0] if len(fits) == 1 else None
    rank = degree(value)
    if rank and _mostly(opts, degree):
        mba = bool(re.search(r"\bmba\b", fold(value)))
        fits_d = [
            (i, s)
            for i, o in enumerate(opts)
            if (s := _degree_span(o))
            and s.holds(Span(rank, rank))
            and (mba or fold(o).strip() not in ("mba", "m.b.a."))
        ]
        return _tightest(fits_d)
    if (hit := _by_place(opts, value)) is not None:
        return hit
    return _by_words(opts, value)


def choose_money(
    options: Sequence[str], mine: Money, question: str = "", currency: str = ""
) -> int | None:
    """The pay band an amount falls in, in the same currency and for the same period. `currency` is
    the one the form means when it does not say."""
    asked_period, asked_currency = period_of(question), currency_of(question) or currency
    fits = []
    for i, o in enumerate(options):
        band = money(str(o))
        if band is None:
            continue
        cur = band.currency or asked_currency
        if not cur or not mine.currency or not same_currency(cur, mine.currency):
            continue
        want = to_period(mine, band.period or asked_period or "year")
        if want is not None and band.span.holds(want.span):
            fits.append((i, band.span))
    return _tightest(fits)


def pick(options: Sequence[str], wanted: str) -> int | None:
    return choose(options, wanted)
