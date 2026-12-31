# ruff: noqa: E501 - long patterns are read as rows
"""What one person truly answers to one question, or a gap: the short question to ask them.

Every answer comes from what the person saved or from the CV they checked, and says which. A detail
of theirs is never given for somebody else, a question about the right to work is answered for the
country it names and the way round it is asked, and "years with Kubernetes" is never the length of
a whole career. What cannot be settled is a gap. A gap a model may try is marked `model`; nothing
only the person can know ever is."""

from __future__ import annotations

import hashlib
import re
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from app.autoapply import choose as ch
from app.autoapply import places
from app.autoapply import wording as w
from app.autoapply.choose import norm
from app.autoapply.meaning import (
    BOXES,
    WORK_TOPICS,
    Meaning,
    Question,
    fact_key,
    question_key,
    understand,
    words_key,
)
from app.autoapply.places import fold

WORK_COUNTRIES = "work_countries"
CV = "your verified CV"


@dataclass(frozen=True)
class Person:
    """What is known about one person: `known` is answers.on_file's {name: {value, source}}, `cv`
    the facts they checked (contact, links, history, education, skills)."""

    known: Mapping[str, Mapping[str, str]] = field(default_factory=dict)
    cv: Mapping[str, Any] = field(default_factory=dict)
    cv_text: str = ""
    now: datetime | None = None

    def own(self, *names: str) -> tuple[str, str]:
        """(value, source) of the first of these that is on file."""
        for n in names:
            hit = self.known.get(n)
            if hit and str(hit.get("value") or "").strip():
                return str(hit["value"]).strip(), str(hit.get("source") or "saved answer")
        return "", ""

    @property
    def history(self) -> list[dict[str, Any]]:
        return [x for x in self.cv.get("history") or [] if isinstance(x, dict)]

    @property
    def location(self) -> tuple[str, str]:
        value, source = self.own("location")
        if value:
            return value, source
        return str((self.cv.get("contact") or {}).get("location") or "").strip(), CV


@dataclass(frozen=True)
class Answer:
    """`value` is what goes on the form, in its own words. With no value, `gap` is the question to
    ask the person and `key` the name their answer is kept under. `skip`: nothing to put, and
    nothing to ask, unless the form insists. `model`: a model may try this from the CV."""

    value: str = ""
    source: str = ""
    why: str = ""
    confidence: float = 0.0
    key: str = ""
    gap: str = ""
    skip: bool = False
    model: bool = False

    @property
    def ok(self) -> bool:
        return bool(self.value)


class _Gap(Exception):
    def __init__(self, ask: str = "", *, key: str = "", why: str = "", model: bool = False) -> None:
        super().__init__(ask)
        self.ask, self.key, self.why, self.model = ask, key, why, model


Said = tuple[str, str, float]  # value, source, confidence


_ASKS = "are|do|does|did|will|would|can|could|have|has|is|may"


@dataclass(frozen=True)
class _Ask:
    q: Question
    m: Meaning
    p: Person
    job: Mapping[str, Any]

    @property
    def low(self) -> str:
        return fold(places.tidy(self.q.label))

    @property
    def yes_no(self) -> bool:
        """Does it want yes or no?"""
        if self.q.options:
            said = [ch.leaning(o) for o in self.q.options]
            return True in said and False in said
        if re.match(rf"\W*({_ASKS})\b", self.low):
            return True
        if re.fullmatch(r"\W*(?!what|which|when|where|how|who|why)[^?]{3,40}\?\W*", self.low):
            return True  # "Visa sponsorship?"
        m = re.search(rf"\b({_ASKS}) (you|your|there)\b|\b(haben|sind|besitzen|durfen|benotigen|konnen) sie\b|\b(avez|etes|disposez|pouvez)[- ]vous\b|\b(heeft|bent) u\b|\bheb je\b|\b(tiene|necesita|tienes|necesitas|puede|possui|precisa|tem|hai|puoi) ", self.low)  # fmt: skip
        return m is not None and not re.search(
            r"\b(what|which|when|where|how|who|why)\b", self.low[: m.start()].split(". ")[-1]
        )

    def put(self, yes: bool) -> str:
        """Yes or no in the form's own words."""
        if not self.q.options:
            if not self.yes_no and self.q.kind != "declaration":
                raise _Gap(why="It is not a yes or no question.")
            return "Yes" if yes else "No"
        i = ch.choose(self.q.options, "Yes" if yes else "No", self.q.label)
        if i is None:
            raise _Gap(why="The form's choices say more than yes or no.")
        return self.q.options[i]


def job_places(job: Mapping[str, Any]) -> list[str]:
    region = str(job.get("region") or "")
    if re.search(r"\b(world ?wide|anywhere|global(ly)?|international)\b", region, re.I):
        return []
    return places.where(region)


# --------------------------------------------------------------------- the right to work


def _listed(text: str) -> set[str]:
    """The places a person's own words claim: "Nigeria, UK; not the US" is Nigeria and the UK."""
    out: set[str] = set()
    for part in re.split(r"[,;.\n]|\bbut\b", places.tidy(text)):
        if not re.search(r"\b(no|not|never|without|except|excluding|need|needs)\b", part, re.I):
            out |= set(places.named(part, people=True) or places.named(part.strip().title()))
            for word in re.findall(r"\b(us|uk|eu)\b", part):  # typed in small letters
                out |= set(places.named(word.upper()))
    return out


def citizenships(p: Person) -> set[str]:
    return _listed(p.own("citizenship")[0])


def may_work(p: Person, place: str) -> bool | None:
    """May they work in this country or region with no visa? None when what they said does not
    settle it."""
    listed, _ = p.own(WORK_COUNTRIES)
    mine, citizen = _listed(listed), citizenships(p)
    free = places.FREE_MOVEMENT
    members = places.REGIONS.get(place)
    for c in citizen:
        if c == place or {c, place} == {"ireland", "united kingdom"}:
            return True
        if c in free and (place in free or (members is not None and members <= free)):
            return True
    for r in mine:
        if places.inside(place, r) and not (place == "united kingdom" and r in ("europe", "emea")):
            return True
        if r == "european union" and (place in free or place == "european economic area"):
            return None if place not in places.EU else True
    if not listed:
        return None
    if place == "united kingdom" and mine & {"europe", "emea"}:
        return None
    if members is not None and any(places.inside(r, place) for r in mine):
        return None  # part of the region only
    if place in free and mine & free and not citizen:
        return None  # an EU citizen may work here, and they may be one
    return False


def _general(p: Person, topic: str) -> bool | None:
    """The saved "yes" or "no" that names no country: it is about the jobs they apply to."""
    value, _ = p.own(topic)
    if not value:
        return None
    if topic == "requires_sponsorship" and re.search(
        r"\b(not (needed|required|necessary)|no need|don'?t (need|require)|without)\b", fold(value)
    ):
        return False
    return None if _listed(value) else ch.leaning(value)


@dataclass(frozen=True)
class _Right:
    may: bool | None  # may work there today
    needs: bool | None  # needs a sponsor or a visa, now or later
    source: str
    where: str


def work_state(a: _Ask) -> _Right:
    m, p = a.m, a.p
    here = job_places(a.job)
    named = [x for x in m.place.split("/") if x]
    if m.tag("residence"):
        named = places.where(p.location[0])
        if not named:
            return _Right(None, None, "", "")
    target = named or here
    each: list[tuple[bool | None, bool | None, str]] = []
    for place in target:
        slug = place.replace(" ", "_")
        auth, source = p.own(f"work_authorization__{slug}")
        spons, source2 = p.own(f"requires_sponsorship__{slug}")
        if auth or spons:
            may, needs = ch.leaning(auth), ch.leaning(spons)
            each.append(
                (not needs if may is None and needs is not None else may, needs, source or source2)
            )
            continue
        may = may_work(p, place)
        needs, source = None if may is None else not may, "the countries you can work in"
        if may is None and (not named or place in here or not here) and not m.tag("residence"):
            needs, may = _general(p, "requires_sponsorship"), _general(p, "work_authorization")
            if may is None and needs is False:
                may = True
            source = p.own("requires_sponsorship", "work_authorization")[1]
        each.append((may, needs, source))
    if not target:
        needs, may = _general(p, "requires_sponsorship"), _general(p, "work_authorization")
        if may is None and needs is False:
            may = True
        return _Right(may, needs, p.own("requires_sponsorship", "work_authorization")[1], "")
    where = target[0] if len(target) == 1 else ""
    if len({e[:2] for e in each}) == 1:
        return _Right(*each[0], where)
    if named and m.tag("any"):  # "the US or Canada": one of them is enough to be allowed
        if any(e[0] for e in each) and m.topic == "work_authorization":
            return _Right(True, None, each[0][2], "")
    elif named and m.tag("all") and any(e[0] is False for e in each):
        return _Right(False, None, each[0][2], "")
    return _Right(None, None, "", "")


def _work_truth(m: Meaning, r: _Right) -> bool | None:
    if m.topic == "requires_sponsorship":
        if not m.negated:
            return r.needs
        if m.tag("authorized"):  # may work there, and with no sponsor: both have to be so
            if r.may is False or r.needs is True:
                return False
            return True if r.may and r.needs is False else None
        return None if r.needs is None else not r.needs
    said = r.may
    if m.tag("permit"):  # "a valid work permit": not having the right means no; a citizen has none
        said = False if said is False else None
    if m.tag("no_sponsor_offered") and said and r.needs:
        return None
    return None if said is None else said is not m.negated


def _option_facts(option: str, topic: str, negated: bool) -> dict[str, bool]:
    """What one choice says about the person: {"may": .., "needs": .., "citizen": .., ...}."""
    o = fold(places.tidy(option))
    lead = re.match(r"\W*(yes|no)\b", o)
    body = o[lead.end() :] if lead else o
    says: dict[str, bool] = {}
    if re.search(
        r"no restriction|unrestricted|without (any )?(restriction|limitation)|any employer"
        r"|\b(do|does|will|would) not\b.{0,40}\b(need|requir)|not require|no (visa|sponsorship)\b"
        r"|permanent(ly)? (right|authori)|indefinite", body
    ) or (w.WITHOUT.search(body) and "with or without" not in body):  # fmt: skip
        says["needs"] = False
    elif re.search(
        r"\b(need|requir\w*|with|subject to|only if|seeking)\b.{0,60}\b(sponsor|visa|permit|immigration)"
        r"|sponsorship (is )?(required|needed)|(present|current|specific|one|single) employer( only)?"
        r"|limited to", body
    ):  # fmt: skip
        says["needs"] = True
    if re.search(
        r"\bnot\b.{0,30}\b(authori[sz]ed|eligible|permitted|entitled|have (the|a) (legal )?right)"
        r"|\bno (legal )?right|unauthori[sz]ed", body
    ):  # fmt: skip
        says["may"] = False
    elif w.AUTHORISED.search(body) and not re.search(r"(need|requir)\w*\b.{0,60}(authori|right|permit|legally|work)", body):  # fmt: skip
        says["may"] = True
    if re.search(r"(due to|because of|based on|by) (my )?(nationality|citizenship)", body):
        says["by_birth"] = True
    elif re.search(r"\bcitizen|\bnational\b", body):
        says["citizen"] = not re.search(r"\b(not|non)\b.{0,20}(citizen|national)", body)
    elif re.search(r"permanent resid|green card|settled status|indefinite leave", body):
        says["resident"] = True
    elif (
        "may" not in says
        and "needs" not in says
        and re.search(r"\bvisa\b|h-?1b|\bopt\b|\bcpt\b|\bead\b|permit\b", body)
    ):
        says["visa"] = True
    if re.search(r"(based on|with|have|hold) an? (valid )?(work permit|visa)", body):
        says["visa"] = True
    if re.search(r"time[- ]limited|temporary", body) and "sponsor" not in body:
        says["limited"] = True
    if lead:
        yes = lead[1] == "yes"
        if topic == "requires_sponsorship" and not negated:
            says.setdefault("needs", yes)
            if says["needs"] is not yes:
                says["never"] = True  # "Yes, no visa needed" to "do you need a visa?"
        else:
            says.setdefault("may", yes)
            if says["may"] is not yes:
                says["never"] = True
            if topic == "requires_sponsorship" and yes:
                says.setdefault("needs", False)
    if says.get("needs") and re.search(r"\bfuture\b|\blater\b", body) and "now" not in body.split():
        says["may"] = True  # allowed today, and not for ever
    return says


def _work_choice(a: _Ask, r: _Right, topic: str) -> str:
    """The one choice that is true of this person."""
    citizen: bool | None = None
    if r.where and (mine := citizenships(a.p)):
        citizen = r.where in mine or (
            r.where in places.REGIONS and any(places.inside(c, r.where) for c in mine)
        )
    truth: dict[str, bool | None] = {
        "may": r.may,
        "needs": r.needs,
        "citizen": citizen,
        "resident": False if r.may is False or citizen else None,
        "visa": False if r.may is False or citizen else None,
        "limited": False if r.may is False or citizen else None,
        "never": False,
        "by_birth": None if not citizenships(a.p) or not r.where else _by_birth(a.p, r.where),
    }
    if r.may is False:
        truth["citizen"] = False
    true: list[tuple[int, dict[str, bool]]] = []
    open_: list[dict[str, bool]] = []
    for i, o in enumerate(a.q.options):
        says = _option_facts(o, topic, a.m.negated)
        if not says:
            continue
        known = dict(truth)
        if "citizen" in says and (named := places.named(places.tidy(o))) and citizenships(a.p):
            known["citizen"] = any(places.inside(c, x) for c in citizenships(a.p) for x in named)
        got = [None if known[k] is None else known[k] is v for k, v in says.items()]
        if all(g is True for g in got):
            true.append((i, says))
        elif False not in got:
            open_.append(says)
    if len(true) > 1:  # the one that says the most: "authorized with no sponsorship"
        best = [t for t in true if all(o[1].items() <= t[1].items() for o in true)]
        if not best and r.may is False:  # "I need sponsorship" says more than "not authorized"
            best = [t for t in true if t[1].get("needs")]
        true = best if len(best) == 1 else []
    if len(true) != 1 or any(o.get("may") == true[0][1].get("may") and "visa" not in o and "resident" not in o for o in open_):  # fmt: skip
        raise _Gap(why="More than one of the form's choices could be yours.")
    return a.q.options[true[0][0]]


def _by_birth(p: Person, place: str) -> bool:
    """Do they work there as a citizen, of that country or of one that may work there freely?"""
    alone = Person(known={k: v for k, v in p.known.items() if k == "citizenship"})
    return may_work(alone, place) is True


def _here(a: _Ask, r: _Right) -> str:
    if r.where:
        return places.spoken(r.where)
    if a.m.place:
        return " or ".join(places.spoken(x) for x in a.m.place.split("/"))
    return "the country this job is in"


def _work(a: _Ask) -> Said:
    m = a.m
    r = _Right(None, None, "", "") if m.tag("unread") or m.tag("outside") else work_state(a)
    where = _here(a, r)
    place = r.where.replace(" ", "_")
    ask = _Gap(
        f"Can you work in {where} without a visa or a sponsor?",
        key=f"work_authorization__{place}" if place else "",
    )
    if m.tag("unread") or m.tag("outside"):
        raise _Gap(a.q.label, key=question_key(a.q))
    if m.tag("permit") and _work_truth(m, r) is None:
        raise _Gap(a.q.label, key=question_key(a.q))  # a citizen has no permit, and needs none
    topic = "work_authorization" if m.topic == "visa_status" else m.topic
    truth = _work_truth(m, r) if m.topic != "visa_status" else r.may
    if truth is None and r.may is None and r.needs is None:
        raise ask
    if a.q.options:
        said = [ch.yes_no(o) for o in a.q.options]
        if truth is not None and sorted(map(str, said)) == ["False", "True"]:  # Ja / Nein
            return a.q.options[said.index(truth)], r.source, 0.95
        try:
            return _work_choice(a, r, topic), r.source, 0.95
        except _Gap as gap:
            gap.ask, gap.key = _which(a), question_key(a.q)
            raise
    if m.topic == "visa_status" or not a.yes_no:
        there = f" in {where}" if r.where or m.place else ""
        if r.may and r.needs is False:
            return f"I can work{there} without sponsorship", r.source, 0.9
        if r.may is False and r.needs:
            return f"I would need sponsorship{there and ' to work' + there}", r.source, 0.9
        raise ask
    if truth is None:
        raise ask if not m.tag("permit") else _Gap(a.q.label, key=question_key(a.q))
    return a.put(truth), r.source, 0.95


# ------------------------------------------------------------------- yes and no about them


def _flag(a: _Ask, *names: str, gap: str) -> tuple[bool, str]:
    value, source = a.p.own(fact_key(a.m), *names)
    said = ch.leaning(value)
    if said is None or a.m.tag("wider") or a.m.tag("unread"):
        raise _Gap(gap if not (a.m.tag("wider") or a.m.tag("unread")) else a.q.label)
    return said, source


def _citizen_of(a: _Ask) -> tuple[bool | None, str]:
    mine, source = citizenships(a.p), a.p.own("citizenship")[1]
    asked = [x for x in a.m.place.split("/") if x]
    if not asked and re.search(r"\b(this|the) (country|location)\b", a.low):
        asked = job_places(a.job)
    if not asked:
        return None, source
    hit = any(places.inside(c, x) for c in mine for x in asked)
    if hit:
        return True, source
    right = [may_work(a.p, x) for x in asked]
    # a citizen or a permanent resident could work there: someone who cannot is neither
    if all(x is False for x in right):
        return False, source or "the countries you can work in"
    if mine and not a.m.tag("or_resident"):
        return False, source
    return None, source


def _citizenship(a: _Ask) -> Said:
    if a.m.tag("unread"):
        raise _Gap(a.q.label)
    if a.m.place or a.yes_no:
        said, source = _citizen_of(a)
        if said is None:
            raise _Gap(
                "What is your citizenship, and do you have permanent residency anywhere?",
                key="citizenship",
            )
        if a.q.options and not a.yes_no:
            raise _Gap(_which(a))
        return a.put(said is not a.m.negated), source, 0.95
    value, source = a.p.own("citizenship")
    mine = citizenships(a.p)
    if not value:
        raise _Gap("What is your citizenship?", key="citizenship")
    if (
        a.q.options
        and len(mine) == 1
        and len(a.q.options) < 20
        and any(re.search(r"\bcitizen|\bresident", fold(o)) for o in a.q.options)
    ):
        c = next(iter(mine))
        for o in a.q.options:
            if c in places.named(places.tidy(o)) and _option_facts(o, "citizenship", False).get(
                "citizen"
            ):
                return o, source, 0.95
        raise _Gap(_which(a))
    if a.q.options:
        for c in mine if len(mine) == 1 else ():
            for wording in (c, *(n for n, x in places.PEOPLE.items() if x == c)):
                if (i := ch.choose(a.q.options, wording)) is not None:
                    return a.q.options[i], source, 0.95
        raise _Gap(_which(a))
    return value, source, 0.95


def _located(a: _Ask) -> tuple[bool | None, str]:
    where, source = a.p.location
    if not where or a.m.tag("unread"):
        return None, source
    mine = places.where(where)
    asked = [x for x in a.m.place.split("/") if x]
    if a.m.about:
        spot = CITY_SAME.get(a.m.about, a.m.about)
        if re.search(rf"(?<![a-z]){re.escape(spot)}(?![a-z])", fold(where)):
            return True, source
        if mine and asked and mine[0] not in asked:
            return False, source
        if spot in places.US_STATES and (home := _state(where)):
            return home == spot, source
        known_city = places.cities(where) or places.states(where) or "," in where
        return (False if known_city and spot not in places.US_STATES else None), source
    if len(mine) != 1 or not asked:
        return None, source
    said = any(places.inside(mine[0], x) for x in asked)
    return said is not bool(a.m.tag("outside")), source


CITY_SAME = {"new york city": "new york", "nyc": "new york", "munchen": "munich", "koln": "cologne"}


def _located_in(a: _Ask) -> Said:
    said, source = _located(a)
    if said is None:
        raise _Gap(
            "Which city and country do you live in?" if not a.p.location[0] else a.q.label,
            key="" if a.p.location[0] else "location",
        )
    return a.put(said is not a.m.negated), source, 0.9


def _relocate_truth(a: _Ask) -> tuple[bool | None, str]:
    exact, source = a.p.own(fact_key(a.m))
    if exact and a.m.place and (said := ch.leaning(exact)) is not None:
        return said, source
    value, source = a.p.own("relocate", "relocation")
    if not value:
        return None, source
    target = [x for x in a.m.place.split("/") if x] or job_places(a.job)
    within = places.named(places.tidy(value))
    if not within:
        return ch.leaning(value), source
    if ch.leaning(value) is False or not target:
        return None, source
    if all(any(places.inside(t, x) for x in within) for t in target):
        return True, source
    return (False if re.search(r"\b(only|within)\b", fold(value)) else None), source


def _relocate(a: _Ask) -> Said:
    said, source = _relocate_truth(a)
    if a.m.tag("or_there") and not said:
        there, _ = _located(_there(a))
        said = True if there else None if there is None or said is None else False
    if said is None:
        value, source = a.p.own("relocate", "relocation")
        if value and not a.q.options and not a.yes_no and not a.m.place:
            return value, source, 0.8
        where = f" to {places.spoken(a.m.place)}" if a.m.place and "/" not in a.m.place else ""
        raise _Gap(f"Would you move{where} for a job?", key=fact_key(a.m))
    return a.put(said is not a.m.negated), source, 0.9


def _there(a: _Ask) -> _Ask:
    """The same question, asking only whether they live there now."""
    spots = places.cities(a.low) or places.states(a.low)
    one = spots[0] if len(spots) == 1 else ""
    place = a.m.place or "/".join(places.where(a.q.label))
    unread = () if place and (one or not spots) else ("unread",)
    return _Ask(a.q, Meaning(topic="located_in", place=place, about=one, tags=unread), a.p, a.job)


def _travel(a: _Ask) -> Said:
    value, source = a.p.own(fact_key(a.m), "travel", "willing_to_travel")
    if not value or a.m.place:
        raise _Gap(
            "Will you travel for work, and how much of the time?" if not a.m.place else a.q.label,
            key="willing_to_travel" if not a.m.place else "",
        )
    most = re.search(r"(\d+)\s*%", value)
    asked = a.m.tag("percent")
    said = ch.leaning(value)
    if said is None and most:
        said = True
    if asked and said:
        if not most:
            raise _Gap(a.q.label)
        said = int(most[1]) >= int(asked)
    if not a.yes_no and not a.q.options:
        return value, source, 0.9
    if said is None:
        raise _Gap(a.q.label)
    return a.put(said is not a.m.negated), source, 0.85


def _age(a: _Ask) -> tuple[bool | None, str]:
    value, source = a.p.own(fact_key(a.m), f"over_{a.m.about}")
    if value:
        return ch.leaning(value), source
    born, source = a.p.own("date_of_birth")
    m = re.search(r"\b(19|20)\d{2}\b", born)
    if m and a.p.now and a.m.about.isdigit():
        gone = a.p.now.year - int(m[0])
        if gone != int(a.m.about):  # the birthday this year may not have come yet
            return gone > int(a.m.about), source
    return None, source


def _age_over(a: _Ask) -> Said:
    said, source = _age(a)
    if a.m.tag("unread"):
        raise _Gap(a.q.label)
    if said is None:
        n = a.m.about if a.m.about.isdigit() else ""
        raise _Gap(
            f"Are you {n} or over?" if n else "Are you old enough to work by law?",
            key=fact_key(a.m),
        )
    return a.put(said), source, 0.95


def _truth_of(part: str, a: _Ask) -> bool | None:
    m = Meaning(topic=part, place=a.m.place, tags=tuple(t for t in a.m.tags if ":" not in t))
    b = _Ask(a.q, m, a.p, a.job)
    if part in WORK_TOPICS:
        if a.m.negated and part == "requires_sponsorship":
            m = Meaning(topic=part, place=a.m.place, negated=True, tags=("authorized",))
            b = _Ask(a.q, m, a.p, a.job)
        if m.tag("unread"):
            return None
        return _work_truth(m, work_state(b))
    if part == "citizenship":
        residents = bool(re.search(r"permanent resid|green card", a.low))
        m = Meaning(topic=part, place=a.m.place, tags=("or_resident",) if residents else ())
        return _citizen_of(_Ask(a.q, m, a.p, a.job))[0]
    if part == "located_in":
        return _located(b)[0]
    if part == "relocate":
        return _relocate_truth(b)[0]
    if part == "age_over":
        n = re.search(r"\b(1[4-9]|2[015])\b", a.low)
        return _age(_Ask(a.q, Meaning(topic=part, about=n[1] if n else "legal"), a.p, a.job))[0]
    if part in ("driving_licence", "criminal_record", "security_clearance"):
        return ch.leaning(a.p.own(part)[0])
    return None


def _compound(a: _Ask) -> Said:
    """Two questions in one. Worked out only when every part is known and one word answers both."""
    parts = [t[5:] for t in a.m.tags if t.startswith("part:")]
    if (
        a.m.tag("twofold")
        and a.q.options
        and set(parts) == {"work_authorization", "requires_sponsorship"}
    ):
        if not any(ch.yes_no(o) is not None for o in a.q.options):
            r = work_state(a)
            return _work_choice(a, r, "work_authorization"), r.source, 0.9
    if a.m.tag("twofold") or a.m.tag("unread") or not a.yes_no or len(parts) < 2:
        raise _Gap(a.q.label)
    said = [_truth_of(p, a) for p in parts]
    if a.m.tag("join") == "or":
        whole = True if True in said else False if set(said) == {False} else None
    else:
        whole = False if False in said else True if set(said) == {True} else None
    if whole is None:
        raise _Gap(a.q.label)
    return a.put(whole), "what you told us", 0.85


# ------------------------------------------------------------------- pay, time and numbers


def _amount(x: float) -> str:
    return f"{round(x):,}"


def _salary(a: _Ask) -> Said:
    text = f"{a.q.label} {a.q.help}"
    asked_cur, period = ch.currency_of(text), ch.period_of(text)
    own_cur = f"salary_expectation__{asked_cur.lower()}" if asked_cur.isalpha() else ""
    value, source = a.p.own(own_cur) if own_cur else ("", "")
    if not value:
        value, source = a.p.own("salary_expectation")
    want = f" in {asked_cur}" if asked_cur.isalpha() else ""
    per = f" a {period}" if period else ""
    ask = _Gap(f"What pay would you like{per}{want}?", key=own_cur or "salary_expectation")
    if not value:
        raise ask
    mine = ch.money(value)
    if mine is None:
        if a.q.options or a.q.itype == "number" or asked_cur or period:
            raise ask
        return value, source, 0.9
    cur = asked_cur or str(a.job.get("salary_currency") or "").upper()
    if a.q.options:
        i = ch.choose_money(a.q.options, mine, text, cur)
        if i is None:
            raise _Gap(_which(a))
        return a.q.options[i], source, 0.9
    if asked_cur and not ch.same_currency(asked_cur, mine.currency):
        raise ask
    there = ch.to_period(mine, period)
    if there is None or (period and not mine.period):
        raise ask
    if a.q.itype == "number":
        if (
            not mine.currency
            or not cur
            or not ch.same_currency(cur, mine.currency)
            or not (period or mine.period == "year")
        ):
            raise ask
        return str(round(there.span.lo)), source, 0.85
    if there is mine:
        return value, source, 0.95
    ends = [there.span.lo] if there.span.point else [there.span.lo, there.span.hi]
    said = " - ".join(_amount(x) for x in ends if x != ch.INF)
    return f"{said} {mine.currency} a {period}".replace("  ", " "), source, 0.9


def _salary_ok(a: _Ask) -> Said:
    ask = _Gap(a.q.label)
    text = a.q.label
    offer, mine = ch.money(text), ch.money(a.p.own("salary_expectation")[0])
    if not offer or not mine or not a.yes_no:
        raise ask
    offer_cur = offer.currency or str(a.job.get("salary_currency") or "").upper()
    there = ch.to_period(mine, offer.period or "year")
    if there is None or not offer_cur or not ch.same_currency(offer_cur, mine.currency):
        raise ask
    if offer.span.hi < there.span.lo:
        raise ask  # less than they asked for: theirs to decide
    return a.put(True), a.p.own("salary_expectation")[1], 0.85


def _notice(a: _Ask) -> Said:
    value, source = a.p.own("notice_period")
    ask = _Gap("How soon could you start a new job?", key="notice_period")
    if not value:
        raise ask
    mine = ch.days(value)
    if a.m.tag("yesno"):
        wanted = ch.days(a.low)
        if (
            not mine
            or not wanted
            or re.search(
                r"\b(january|february|march|april|may|june|july|august|september|october|november|december|20\d\d)\b",
                a.low,
            )
        ):
            raise _Gap(a.q.label)
        return a.put(mine.hi <= wanted.hi), source, 0.85
    if a.q.options:
        i = ch.choose(a.q.options, value)
        if i is None:
            raise _Gap(_which(a))
        return a.q.options[i], source, 0.9
    unit = re.search(r"\b(day|week|month)s?\b", fold(f"{a.q.label} {a.q.help}"))
    if a.q.itype == "number" or (
        unit
        and re.search(
            r"\(?in (days|weeks|months)|\((days|weeks|months)\)|number of (days|weeks|months)|how many (days|weeks|months)",
            a.low,
        )
    ):
        if not mine or not mine.point or not unit:
            raise ask
        n = mine.lo / {"day": 1, "week": 7, "month": 30}[unit[1]]
        if abs(n - round(n)) > 0.01:
            raise ask
        return str(round(n)), source, 0.9
    if a.q.itype in ("date", "datetext"):
        from app.autoapply.browserform import a_date

        if not a.p.now or not a_date(value, a.p.now.date()):
            raise ask
    return value, source, 0.95


# --------------------------------------------------------------------- work and learning

_MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split()
_MONTH_NAMES = (
    "January February March April May June July August September October November December".split()
)


def month_of(text: str) -> tuple[int, int | None] | None:
    """(year, month) of "Jan 2021", "03/2019", "2021-05" or "2018"."""
    t = fold(text)
    y = re.search(r"(19|20)\d{2}", t)
    if not y:
        return None
    for i, name in enumerate(_MONTHS):
        if re.search(rf"\b{name}", t):
            return int(y[0]), i + 1
    m = re.search(
        r"\b(0?[1-9]|1[0-2])\s*[/.-]\s*(?:19|20)\d{2}|(?:19|20)\d{2}\s*[/.-]\s*(0[1-9]|1[0-2])\b", t
    )
    return int(y[0]), int(m[1] or m[2]) if m else None


_PRESENT = re.compile(r"present|current|now|today|ongoing|heute|aujourd|actual|atual", re.I)


def _stretch(entry: Mapping[str, Any], now: datetime | None) -> tuple[int, int] | None:
    start = month_of(str(entry.get("start") or ""))
    end_text = str(entry.get("end") or "")
    end = month_of(end_text)
    if end is None and now is not None and (_PRESENT.search(end_text)):
        end = (now.year, now.month)
    if not start or not end:
        return None
    a, b = start[0] * 12 + (start[1] or 1), end[0] * 12 + (end[1] or 1)
    return (a, b) if b >= a else None


def _has(text: str, what: str) -> bool:
    """Is this skill or role named in the text, as whole words?"""
    t, x = f" {fold(text)} ", fold(what)
    if re.search(rf"(?<![a-z0-9+#]){re.escape(x)}(?![a-z0-9+#])", t):
        return True
    return f" {norm(what)} " in f" {norm(text)} " and len(norm(what)) > 2


def _split(about: str) -> tuple[list[str], str]:
    """ "python or java" -> (["python", "java"], "or")."""
    parts = [
        x.strip()
        for x in re.split(r"\s*(?:,|/|\band/or\b|\bor\b|\band\b|&)\s*", about)
        if x.strip()
    ]
    either = bool(re.search(r"/|\bor\b", about))
    return parts, "or" if either else "and"


def years_with(p: Person, about: str) -> int | None:
    """Whole years the CV shows for one skill or role: the jobs whose title or description names
    it. None when it shows none. The whole career is never used."""
    said = re.search(
        rf"(\d{{1,2}})\+?\s+years?(?:'|\s+of)?\s+(?:[\w-]+\s+){{0,2}}?(?:experience\s+)?(?:(?:with|in|of|as an?|using)\s+)?{re.escape(about)}(?![a-z0-9+#])",
        fold(p.cv_text),
    )
    if said:
        return int(said[1])
    spans = sorted(
        s
        for e in p.history
        if _has(f"{e.get('title') or ''} . {e.get('summary') or ''}", about)
        and (s := _stretch(e, p.now))
    )
    months, reach = 0, 0
    for a, b in spans:
        a = max(a, reach)
        if b > a:
            months += b - a
            reach = b
    return months // 12 if months >= 12 else None


def _relevant_years(a: _Ask) -> int | None:
    from app.autoapply import matching

    title = str(a.job.get("title") or "")
    if not title:
        return None
    same = [
        e for e in a.p.history if matching.role_fit(title, str(e.get("title") or ""))[0] == "pass"
    ]
    months = sum(s[1] - s[0] for e in same if (s := _stretch(e, a.p.now)))
    return months // 12 if months >= 12 else None


def _years(a: _Ask) -> Said:
    about = a.m.about
    shown = "this kind of work" if about == "relevant" else about
    ask = _Gap(
        f"How many years have you worked with {shown}?" if about and about != "relevant"
        else f"How many years have you done {shown}?" if about
        else "How many years of work experience do you have?",
        key=fact_key(a.m),
    )  # fmt: skip
    if a.m.tag("unread"):
        raise _Gap(a.q.label)
    value, source = a.p.own(fact_key(a.m)) if about else a.p.own("years_experience")
    least = float(a.m.tag("min") or 0)
    exact = bool(value)
    count: float | None = None
    if value:
        got = ch.years(value)
        if got is None:
            raise ask
        count = got.lo
    elif about == "relevant":
        count, source = _relevant_years(a), CV
    elif about:
        parts, join = _split(about)
        each = [ch.years(v) for x in parts if (v := a.p.own(f"years_experience__{x.replace(' ', '_')}")[0])]  # fmt: skip
        found = [years_with(a.p, x) for x in parts]
        whole = years_with(a.p, about)
        seen = [f for f in found if f is not None]
        if whole is not None:
            count = whole
        elif seen and (join == "or" or len(seen) == len(found)):
            count = max(seen) if join == "or" else min(seen)
        elif each and len(each) == len(parts) and all(each):
            nums = [e.lo for e in each if e]
            count = max(nums) if join == "or" else min(nums)
        source = CV
    if count is None:
        raise ask
    if least or (a.yes_no and a.q.options):
        if not least:
            raise _Gap(a.q.label)
        if count >= least:
            return a.put(True), source, 0.9
        if exact or not about:
            return a.put(False), source, 0.9
        raise ask  # the CV shows less, and may not show it all
    n = f"{count:g}"
    if not a.q.options and a.q.itype != "number" and re.search(r"how (long|much)", a.low):
        n = f"{n} years"
    if a.q.options:
        i = ch.choose(a.q.options, f"{n} years")
        if i is None:
            raise _Gap(_which(a))
        return a.q.options[i], source, 0.9
    return (
        (value if exact and a.q.itype != "number" else n),
        source,
        0.9 if exact or not about else 0.75,
    )


def _schools(p: Person) -> list[str]:
    return [str(x) for x in p.cv.get("education") or [] if str(x).strip()]


_SUBJECT = re.compile(
    r"\b(bachelor|master|doctor)('?s)? of (science|arts|engineering|technology)\b", re.I
)


def _education(a: _Ask) -> Said:
    entries = [(ch.degree(e), e) for e in _schools(a.p) if not ch.NOT_FINISHED.search(e)]
    ranked = [(r, e) for r, e in entries if r]
    own, source = a.p.own(fact_key(a.m), "education_level")
    if own and not ranked and (r := ch.degree(own)):
        ranked = [(r, own)]
    source = CV if _schools(a.p) else source
    if a.m.tag("school"):  # a box in the list of schools
        entry = _entry_of(a, _schools(a.p))
        if a.q.options:
            i = ch.choose(a.q.options, entry)
            if i is None:
                raise _Gap(_which(a))
            return a.q.options[i], CV, 0.85
        head = re.split(r",|\s[-–|]\s|\bat\b", entry)[0].strip()
        if not ch.degree(head):
            raise _Gap("What degree or diploma do you have?")
        return head, CV, 0.8
    ask = _Gap("What is the highest level of education you have finished?", key="education_level")
    if not ranked:
        raise ask
    top, entry = max(ranked)
    if a.m.tag("yesno"):
        if places.named(places.tidy(a.q.label)) or re.search(r"accredited|recogni[sz]ed", a.low):
            raise _Gap(a.q.label)
        need = ch.degree(a.low) or 3
        if top < need:
            return a.put(False), source, 0.8
        if a.m.about:
            subjects = [x for x in _split(a.m.about)[0] if x]
            if not any(
                r >= need and any(_has(_SUBJECT.sub(" ", e), x) for x in subjects)
                for r, e in ranked
            ):
                raise _Gap(a.q.label)
        elif re.search(r"\b(relevant|related|this field|similar)\b", a.low):
            raise _Gap(a.q.label)
        return a.put(True), source, 0.9
    if a.q.options:
        i = ch.choose(a.q.options, entry)
        if i is None:
            raise _Gap(_which(a))
        return a.q.options[i], source, 0.9
    return entry, source, 0.9


def _entry_of(a: _Ask, entries: list[Any]) -> Any:
    n = int(a.m.tag("entry") or 0)
    if n >= len(entries):
        raise _Gap(a.q.label)
    return entries[n]


def _month_or_year(a: _Ask, text: str) -> str:
    """A date asked for as a month, a year, or whole."""
    got = month_of(text)
    hint = fold(f"{a.q.label} {a.q.key}")
    if "month" in hint:
        if not got or not got[1]:
            raise _Gap(a.q.label)
        return _MONTH_NAMES[got[1] - 1]
    if "year" in hint:
        if not got:
            raise _Gap(a.q.label)
        return str(got[0])
    if a.q.itype == "month":
        if not got or not got[1]:
            raise _Gap(a.q.label)
        return f"{_MONTH_NAMES[got[1] - 1]} {got[0]}"
    if a.q.itype in ("date", "datetext"):
        raise _Gap(a.q.label)  # the CV gives no day
    return text


def _history(a: _Ask) -> Said:
    entry = _entry_of(a, a.p.history)
    name = {
        "history_company": "company", "history_title": "title", "history_start": "start",
        "history_end": "end", "history_summary": "summary",
    }.get(a.m.topic, "")  # fmt: skip
    value = str(entry.get(name) or "").strip() if name else ""
    if not value:
        raise _Gap(a.q.label)
    if name in ("start", "end"):
        if (
            name == "end"
            and _PRESENT.search(value)
            and (a.q.options or a.q.itype or "month" in a.low or "year" in a.low)
        ):
            raise _Gap(a.q.label)
        value = _month_or_year(a, value)
    return _offered(a, value), CV, 0.85


def works_there_now(p: Person, entry: int = 0) -> bool:
    """Does the CV say they still do this job?"""
    jobs = p.history
    return entry < len(jobs) and bool(_PRESENT.search(str(jobs[entry].get("end") or "")))


def _history_now(a: _Ask) -> Said:
    """ "I currently work here", beside the dates of a job."""
    if works_there_now(a.p, int(a.m.tag("entry") or 0)):
        return "Yes", CV, 0.9
    if a.q.kind == "declaration" or not a.p.history:
        raise _Gap(a.q.label)  # an empty box says no
    return _offered(a, "No"), CV, 0.85


def _school_part(a: _Ask) -> Said:
    entry = str(_entry_of(a, _schools(a.p)))
    if a.m.topic == "education_school":
        parts = [
            x.strip()
            for x in re.split(
                r",|\s[-–|]\s|\(|\bat\b(?=.*(?:univers|college|school|institut))", entry, flags=re.I
            )
        ]
        named = [
            x
            for x in parts
            if re.search(r"universit|college|school|institut|polytechnic|academy", fold(x))
        ]
        if len(named) != 1:
            raise _Gap("Which school or university did you go to?")
        return _offered(a, named[0]), CV, 0.85
    if a.m.topic == "graduation":
        years = re.findall(r"\b(?:19|20)\d{2}\b", entry)
        if not years or "month" in a.low or ch.NOT_FINISHED.search(entry):
            raise _Gap("When did you finish your studies?")
        return _offered(a, years[-1]), CV, 0.8
    raise _Gap(a.q.label)


def _offered(a: _Ask, value: str) -> str:
    if not a.q.options:
        return value
    i = ch.choose(a.q.options, value)
    if i is None:
        raise _Gap(_which(a))
    return a.q.options[i]


_CV_LEVEL = r"(native(?: or bilingual)?|mother tongue|bilingual|fluent|professional(?: working)?(?: proficiency)?|advanced|upper[- ]intermediate|intermediate|conversational|basic|beginner|[abc][12])"


def _language(a: _Ask) -> Said:
    name = a.m.about
    ask = _Gap(f"How well do you speak {name.title()}?", key=fact_key(a.m))
    if a.m.tag("several") or not name:
        raise _Gap(a.q.label)
    value, source = a.p.own(fact_key(a.m), name)
    if not value:
        facts = fold(" ; ".join([*(str(s) for s in a.p.cv.get("skills") or []), a.p.cv_text]))
        m = re.search(rf"\b{name}\b\s*[-:(–,]?\s*\(?{_CV_LEVEL}\b", facts) or re.search(
            rf"\b{_CV_LEVEL}\s+(?:in\s+)?{name}\b", facts
        )
        if not m:
            raise ask
        value, source = m[1].upper() if len(m[1]) == 2 else m[1].capitalize(), CV
    mine = ch.language_level(value)
    if a.yes_no and re.search(r"\b(first|native) language|mother tongue|\bnative\b", a.low):
        if re.search(r"native|mother", fold(value)):
            return a.put(True), source, 0.9
        raise ask
    if a.yes_no:
        if mine is None:
            said = ch.leaning(value)
            if said is None or re.search(r"fluen|native|business|level|c1|c2|b2", a.low):
                raise ask
            return a.put(said), source, 0.85
        need = ch.language_level(re.sub(r"\blevel\b", " ", a.low))
        low = need.lo if need else 3.0
        if mine.lo >= low:
            return a.put(True), source, 0.9
        if mine.hi < low:
            return a.put(False), source, 0.85
        raise ask
    if a.q.options:
        i = ch.choose(a.q.options, value)
        if i is None:
            raise _Gap(_which(a))
        return a.q.options[i], source, 0.9
    return value, source, 0.9


def _held(a: _Ask) -> Said:
    """A licence or certificate: what they saved, or its own name in the CV they checked."""
    what = a.m.about or a.m.topic.replace("_", " ")
    value, source = a.p.own(
        fact_key(a.m),
        *(("drivers_license", "driving_license") if a.m.topic == "driving_licence" else ()),
    )
    ask = _Gap(a.q.label, key=fact_key(a.m) if a.m.about or a.m.topic == "driving_licence" else "")
    if value:
        said = ch.leaning(value)
        if said is not None and a.yes_no:
            return a.put(said), source, 0.95
        if not a.q.options and not a.yes_no:
            return value, source, 0.9
        raise ask
    facts = " ; ".join([*(str(s) for s in a.p.cv.get("skills") or []), *_schools(a.p)])
    if a.m.topic == "certification" and a.m.about and a.yes_no and _has(facts, what):
        return a.put(True), CV, 0.85
    raise ask


def _worked_here(a: _Ask) -> Said:
    company = str(a.job.get("company") or "").strip()
    about = norm(re.sub(r"^(the|a|an)\s+", "", a.m.about, flags=re.I))
    ask = _Gap(f"Have you worked for {company} before?" if company else a.q.label, key="")
    if a.m.tag("unread") or not a.p.history:
        raise ask
    us = {
        "",
        "us",
        "our company",
        "this company",
        "company",
        "our organisation",
        "our organization",
        "this organisation",
        "this organization",
        "our firm",
        "our team",
    }
    if about in us:
        about = norm(company)
    elif about != norm(company) and not a.m.about[:1].isupper():
        raise _Gap(a.q.label)
    if not about or not a.yes_no:
        raise ask
    mine = [norm(str(e.get("company") or "")) for e in a.p.history]
    if any(x and (f" {about} " in f" {x} " or f" {x} " in f" {about} ") for x in mine):
        if re.search(r"\bcurrent(ly)?\b", a.low):
            raise ask
        return a.put(True), CV, 0.9
    return a.put(False), CV, 0.8


# ------------------------------------------------------------------- boxes and the rest


def _state(where: str) -> str:
    """The US state in "Austin, TX"."""
    if named := places.states(where):
        return named[0]
    m = re.search(r",\s*([A-Z]{2})\b", where)
    code = m[1].lower() if m and places.where(where) == ["united states"] else ""
    return next((s for s, c in places.US_STATES.items() if c.lower() == code), "")


def _box(a: _Ask) -> Said:
    from app.autoapply.package import contact_values

    topic = a.m.topic
    value, source = a.p.own(topic)
    if not value:
        value, source = contact_values(dict(a.p.cv)).get(topic, ""), CV
    where, where_source = a.p.location
    if topic in ("city", "state", "location", "postcode", "street_address"):
        asked, home = places.named(places.tidy(a.q.label)), places.where(where)
        if asked and not (home and any(places.inside(home[0], x) for x in asked)):
            raise _Gap()  # "Which city in India do you live in?" to somebody in Lagos
    if topic == "country" and not value and (got := places.where(where)):
        value, source = places.spoken(got[0]).removeprefix("the "), where_source
    if topic == "current_title" and not value and a.p.history:
        value = str(a.p.history[0].get("title") or "")
    if topic == "city" and not value and "," in where:
        value, source = where.split(",")[0].strip(), where_source
    if topic == "state" and not value and (own := _state(where)):
        value, source = own.title(), where_source
    if topic == "preferred_name" and not value:
        value = contact_values(dict(a.p.cv)).get("first_name", "")
    if topic == "phone_country" and not value:
        phone = a.p.own("phone")[0] or str((a.p.cv.get("contact") or {}).get("phone") or "")
        country = places.dialled(phone) or (places.where(where) or [""])[0]
        if not country or not phone:
            raise _Gap("Which country is your phone number from?")
        if not a.q.options:
            return f"+{places.DIAL[country]}", CV, 0.85
        i = ch.choose(a.q.options, country)
        if i is None:
            fits = [
                j
                for j, o in enumerate(a.q.options)
                if re.search(rf"\+\s*{places.DIAL[country]}(?!\d)", o)
            ]
            i = fits[0] if len(fits) == 1 else None
        if i is None:
            raise _Gap("Which country is your phone number from?")
        return a.q.options[i], CV, 0.85
    if not value:
        raise _Gap(_ASK_BOX.get(topic, a.q.label), key=topic)
    if topic in ("linkedin", "github", "website") and "." not in value:
        raise _Gap()
    if a.q.options:
        from app.autoapply.browserform import pick_place

        i = ch.choose(a.q.options, value)
        if i is None and topic in ("location", "city"):
            i = pick_place(list(a.q.options), value)
        if i is None:
            raise _Gap(_which(a))
        return a.q.options[i], source, 0.9
    return value, source, a.m.confidence


_ASK_BOX = {
    "phone": "What is your phone number?",
    "location": "Which city and country do you live in?",
    "linkedin": "What is your LinkedIn link?",
    "github": "What is your GitHub link?",
    "website": "What is the link to your website or portfolio?",
    "street_address": "What is your street address?",
    "postcode": "What is your postcode?",
    "state": "Which state or region do you live in?",
    "middle_name": "What is your middle name, if you have one?",
}


def _voluntary(a: _Ask) -> Said:
    """What they chose to say, else the form's own way of not saying."""
    value, source = a.p.own(a.m.topic, a.m.topic.removeprefix("eeo_"))
    if value and not ch.DECLINE.search(fold(value)):
        if not a.q.options:
            return value, source, 0.95
        i = ch.choose(a.q.options, value, a.q.label)
        if i is not None:
            return a.q.options[i], source, 0.95
    if a.q.options:
        i = ch.decline(a.q.options)
        if i is not None:
            return a.q.options[i], "left undisclosed, as is your default", 0.95
        raise _Gap(_which(a))
    if a.q.required:
        return "Prefer not to say", "left undisclosed, as is your default", 0.8
    raise _Gap()


HEARD = (
    r"^\W*(online |external |other |a )*job[- ]?(boards?|sites?|portal)\b",
    r"^\W*other\b(?!.*(event|school|referr))",
    r"\bjob[- ]?(boards?|sites?|portal)\b(?<!school job board)(?<!university job board)",
    r"^\W*(the )?(internet|online|web)( search)?\W*$",
)


def heard(options: list[str] | tuple[str, ...]) -> int | None:
    """How they heard about the job: the app found it on a job board. Never a named person."""
    for rx in HEARD:
        for i, o in enumerate(options):
            if re.search(rx, fold(o)):
                return i
    return None


def _how_heard(a: _Ask) -> Said:
    value, source = a.p.own("how_heard")
    if a.m.tag("unread"):
        raise _Gap(a.q.label)
    if a.q.options:
        i = ch.choose(a.q.options, value) if value else None
        i = heard(a.q.options) if i is None else i
        if i is None:
            raise _Gap(_which(a))
        return a.q.options[i], source or "Auto-Apply found this job", 0.85
    return value or "Job board", source or "Auto-Apply found this job", 0.85


def _consent(a: _Ask) -> Said:
    source = "you turned on Auto-Apply"
    if not a.q.options or a.q.kind == "declaration":
        return "Yes", source, 0.95
    if len(a.q.options) == 1 and not re.match(r"\W*no\b", fold(a.q.options[0])):
        return a.q.options[0], source, 0.9
    for said in (
        "Yes",
        "I agree",
        "I accept",
        "I consent",
        "Agree",
        "Accept",
        "I acknowledge",
        "Acknowledge",
        "I confirm",
        "Confirm",
    ):
        if (i := ch.choose(a.q.options, said, a.q.label)) is not None:
            return a.q.options[i], source, 0.9
    raise _Gap(_which(a))


def _marketing(a: _Ask) -> Said:
    """Never agreed to on their behalf. A form that insists on an answer is told no."""
    value, source = a.p.own(question_key(a.q))
    if not value and a.q.options and a.q.kind != "declaration" and a.q.required:
        return a.put(False), "you have not asked for this", 0.85
    raise _Gap(a.q.label if a.q.required else "")


def _skill(a: _Ask) -> Said:
    """ "Do you know SQL?" is yes when the CV they checked says SQL. Anything less plain is put to
    the model with the CV, and otherwise asked."""
    about = a.m.about
    value, source = a.p.own(fact_key(a.m)) if about else ("", "")
    if value:
        said = ch.leaning(value)
        return (a.put(said) if said is not None and a.yes_no else _offered(a, value)), source, 0.9
    ask = _Gap(a.q.label, key=fact_key(a.m) if about else "", model=True)
    if not about or not a.yes_no or about == "relevant":
        raise ask
    facts = " ; ".join(
        [*(str(s) for s in a.p.cv.get("skills") or []), a.p.cv_text]
        + [f"{e.get('title') or ''} ; {e.get('summary') or ''}" for e in a.p.history]
    )
    parts, join = _split(about)
    seen = [_has(facts, x) for x in parts]
    if _has(facts, about) or (any(seen) if join == "or" else all(seen) and bool(seen)):
        return a.put(True), CV, 0.85
    raise ask


def _saved_flag(ask: str, *names: str) -> Callable[[_Ask], Said]:
    def run(a: _Ask) -> Said:
        if not a.yes_no and not a.q.options:  # "Security clearance": in their own words
            value, source = a.p.own(fact_key(a.m), *names)
            if value and not a.m.negated and not a.m.tag("wider"):
                return value, source, 0.9
        if a.q.options and not a.yes_no:
            value, source = a.p.own(fact_key(a.m), *names)
            i = ch.choose(a.q.options, value, a.q.label) if value else None
            if i is None:
                raise _Gap(_which(a) if value else ask)
            return a.q.options[i], source, 0.9
        said, source = _flag(a, *names, gap=ask)
        return a.put(said is not a.m.negated), source, 0.95

    return run


def _only_saved(a: _Ask) -> Said:
    """Kept only when they answered this very thing before."""
    value, source = a.p.own(fact_key(a.m), a.m.topic)
    if not value or a.m.tag("unread") or a.m.place:
        raise _Gap(a.q.label, key="" if a.m.tag("unread") else fact_key(a.m))
    said = ch.leaning(value)
    if a.yes_no and said is not None:
        return a.put(said), source, 0.85
    return _offered(a, value), source, 0.85


def _never(a: _Ask) -> Said:
    raise _Gap(a.q.label)


_HANDLERS: dict[str, Callable[[_Ask], Said]] = {
    **{t: _work for t in WORK_TOPICS},
    **{t: _box for t in (*BOXES, "city", "state", "postcode", "street_address", "phone_country",
                         "middle_name", "preferred_name", "current_title")},
    **{t: _history for t in ("history_company", "history_title", "history_start", "history_end",
                             "history_location", "history_summary")},
    "history_current": _history_now,
    **{t: _school_part for t in ("education_school", "graduation", "education_start",
                                 "field_of_study")},
    "compound": _compound, "citizenship": _citizenship, "located_in": _located_in,
    "relocate": _relocate, "travel": _travel, "age_over": _age_over, "salary_ok": _salary_ok,
    "salary_expectation": _salary, "notice_period": _notice, "years_experience": _years,
    "education_level": _education, "language": _language, "certification": _held,
    "driving_licence": _held, "worked_here": _worked_here, "how_heard": _how_heard,
    "consent": _consent, "marketing": _marketing, "has_skill": _skill,
    "criminal_record": _saved_flag("Have you ever been convicted of a crime?", "criminal_record"),
    "security_clearance": _saved_flag("Do you hold a security clearance?", "security_clearance"),
    "signature": _never, "undertaking": _never, "residency": _never, "references": _never,
}  # fmt: skip


def _which(a: _Ask) -> str:
    """The question itself, for when only the person can say which choice is theirs."""
    return re.sub(r"\s+", " ", a.q.label).strip(" *")[:200]


# --------------------------------------------------------------------------- length limits


def shorten(text: str, limit: int | None) -> str:
    """Text that fits a box, ended at the end of a sentence. "" when no whole sentence fits: words,
    numbers and links are never cut."""
    t = (text or "").strip()
    if not limit or len(t) <= limit:
        return t
    ends = [
        m.end()
        for m in re.finditer(r"[.!?](?=\s)", t[: limit + 1])
        if m.end() <= limit
        and not re.search(r"\b(e\.g|i\.e|etc|mr|mrs|dr|inc|ltd|no|vs)\.$", t[: m.end()], re.I)
    ]
    return t[: ends[-1]].strip() if ends else ""


def may_write(q: Question, m: Meaning) -> bool:
    """May a model answer this from the CV? Only questions about their work and themselves in their
    own words, and only when nothing in it is the person's alone to say."""
    if m.sensitive or m.voluntary or m.subject != "applicant" or q.kind == "file":
        return False
    if m.tag("follow_up") or m.tag("statement") or m.tag("unread") or q.kind == "declaration":
        return False
    if w.TWIST.search(fold(q.label)) and any(ch.yes_no(o) is not None for o in q.options):
        return False  # asked the other way round: a yes meant as no is a wrong answer
    return m.topic == "has_skill" or (not m.topic and bool(w.OPEN.search(fold(q.label))))


def answer(q: Question, m: Meaning, p: Person, job: Mapping[str, Any]) -> Answer:
    """What this person truly answers to one question, or a gap."""
    a, key = _Ask(q, m, p, job), question_key(q)
    label = _which(a)
    if q.kind == "file":
        return Answer(key=m.topic, gap=label, skip=not q.required)
    for name in _asked_before(a, key):
        said, source = p.own(name)
        if said and (put := _direct(a, said)):
            source = "your earlier answer" if name.startswith("qa_") else source
            why = "You answered this question before."
            return _fits(a, Answer(put, source, why, 0.95, key))
    if m.subject == "other":
        why = "This is about somebody else, so your own details do not go here."
        return Answer(key=key, gap=label, why=why, skip=not q.required)
    if m.tag("statement"):
        why = "This is a statement about you, and only you can make it."
        return Answer(key=key, gap=label, why=why, skip=not q.required)
    if m.tag("follow_up") or (m.tag("several") and m.sensitive and m.topic not in ("consent",)):
        return Answer(key=key, gap=label, skip=not q.required)
    if m.tag("unread") and m.topic != "consent":
        return Answer(
            key=key, gap=label, why="It is asked in a way only you can answer.", skip=not q.required
        )
    handler = _HANDLERS.get(m.topic)
    if handler is None and m.voluntary:
        handler = _voluntary
    if handler is None and m.topic and m.topic != "cover_letter":
        handler = _only_saved
    if handler is None:
        return Answer(
            key=key,
            gap=label,
            skip=not q.required,
            model=may_write(q, m),
        )
    try:
        value, source, sure = handler(a)
    except _Gap as gap:
        return Answer(
            key=gap.key or key,
            gap=gap.ask or label,
            why=gap.why,
            skip=not q.required,
            model=gap.model and may_write(q, m),
        )
    return _fits(a, Answer(value, source, _why(a), sure, fact_key(m) if m.topic else key))


# "Do you have the right to work here?" is another question for a job in another country.
HERE = frozenset((*WORK_TOPICS, "citizenship", "compound", "residency", "located_in", "onsite"))


def job_place(q: Question, m: Meaning, region: str) -> str:
    """The place a question means without naming it, when its answer hangs on it: the job's."""
    if m.topic not in HERE or m.place or m.subject != "applicant" or places.where(q.label):
        return ""
    return ", ".join(sorted(job_places({"region": region}))) or norm(region) or "unknown"


def asked_key(q: Question, m: Meaning, region: str) -> str:
    """The name the person's answer to this question is kept under for later forms: the question's
    key, with the place when only the job says it. An answer to tick a box is apart from a plain
    yes or no, since ticking it is a statement."""
    key, place = question_key(q), job_place(q, m, region)
    if place:
        key += "__in_" + norm(place).replace(" ", "_")
    if q.kind == "declaration" and m.topic != "consent":
        key += "__tick"
    if len(key) > 60:
        key = f"{key[:43]}_{hashlib.sha256(key.encode()).hexdigest()[:16]}"
    return key


def kept_as(key: str, options: tuple[str, ...] = ()) -> str:
    """The name an answer the person gave to a gap is kept under: `key` is `asked_key`. With the
    options they chose from, since another form may offer others."""
    shape = "|".join(sorted({norm(o) for o in options}))
    return "qk_" + hashlib.sha256(f"{key}#{shape}".encode()).hexdigest()[:20]


def _asked_before(a: _Ask, key: str) -> tuple[str, ...]:
    """The names an answer to this very question is kept under, old ones too. A fact ("notice
    period") is not one: it is worked out for the question by its handler."""
    from app.autoapply.answers import bank_key

    q, m = a.q, a.m
    region = str(a.job.get("region") or "")
    kept = asked_key(q, m, region)
    given = (kept_as(kept, q.options), kept_as(kept))
    if kept != key:
        return (*given, kept)
    names = [words_key(q.label), bank_key(q.label)]
    if re.search(r"\d{6}", q.key):
        names.append(q.key)  # one box of one form ("question_30412345"): kept so before
    if key != fact_key(m) or not m.topic:
        names.insert(0, key)
    return (*given, *names) if m.subject == "applicant" else (*given, key)


def _direct(a: _Ask, value: str) -> str:
    if not a.q.options or a.q.kind == "declaration":
        return value
    many = [x.strip() for x in value.split(";")] if ";" in value else [value]
    got = [ch.choose(a.q.options, x, a.q.label) for x in many]
    if None in got and (plain := re.match(r"(yes|no)[.,:] ", value, re.I)):
        got = [ch.choose(a.q.options, plain[1], a.q.label)]  # "Yes. I built one": here just "Yes"
    return ";".join(a.q.options[i] for i in got if i is not None) if None not in got else ""


def _fits(a: _Ask, said: Answer) -> Answer:
    limit = a.q.maxlength
    if a.q.options or not limit or len(said.value) <= limit:
        return said
    if limit == 4 and (when := month_of(said.value)) and len(said.value) <= 20:
        # a box for the year alone, and the whole date is on file
        return Answer(str(when[0]), said.source, said.why, said.confidence, said.key)
    short = shorten(said.value, limit)
    if short:
        return Answer(short, said.source, said.why, said.confidence, said.key)
    return Answer(
        key=said.key,
        gap=_which(a),
        why="Your answer is too long for this box.",
        skip=not a.q.required,
    )


def _why(a: _Ask) -> str:
    if a.m.topic in WORK_TOPICS:
        return f"Worked out for {_here(a, work_state(a))}."
    if a.m.topic == "years_experience" and a.m.about:
        return f"Only the time your CV or your own answer gives for {a.m.about}."
    return ""


__all__ = ["Answer", "Person", "answer", "may_work", "shorten", "understand", "years_with"]
