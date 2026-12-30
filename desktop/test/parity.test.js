"use strict";
// The workspace reads a form as the server does, and leaves what a question means to the server. It
// names the contact details only: each name it gives must be the server's own, and nothing else may
// have one. Skipped when the backend (and Python) is not beside this folder.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const rules = require("../src/auto/rules");

const backend = path.join(__dirname, "..", "..", "backend");
const have = fs.existsSync(path.join(backend, "app", "autoapply", "browserform.py"));
// Python with the backend's own dependencies (CI's desktop job has neither): otherwise skipped
const py3 = have && spawnSync("python3", ["-c", "import sys; sys.path.insert(0, sys.argv[1]); import app.autoapply.browserform", backend], { cwd: backend }).status === 0;

const PICKS = [[["Yes", "No"], "yes"], [["Yes", "No"], "N"], [["I am a veteran", "I am not a veteran"], "I am not a veteran"],
  [["United Kingdom", "United States", "Nigeria"], "Nigeria"], [["United Kingdom", "United States"], "United"], [["A"], "b"], [["Yes"], ""],
  [["Male", "Female"], "female"], [["Prefer not to say"], "prefer not to say"]];
PICKS.push([["Yes, I need sponsorship", "Yes, I am a citizen", "No"], "Yes"], [["United States of America", "United Kingdom"], "United States"],
  [["Niger", "Nigeria"], "Niger"], [["Congo", "Congo, Democratic Republic"], "Congo"], [["Nigeria (+234)", "Niger (+227)"], "Nigeria"],
  [["Guinea-Bissau", "Papua New Guinea"], "Guinea"], [["Prefer not to say", "Male"], "male"]);
const DATES = ["2026-03-05", "05/03/2026", "5-3-2026", "5 March 2026", "March 5, 2026", "5 Mar 2026", "Mar 5, 2026", "soon"];
const PLACES = [
  [["Lagos, Faro, PRT", "Lagos, NGA"], "Lagos, Nigeria"], [["London, England, GBR"], "London, UK"], [["Lagos, PRT"], "Lagos, Nigeria"],[["Paris, Texas, United States", "Paris, France"], "Paris, France"], [["Lagos, Lagos, Nigeria"], "Lagos, Nigeria"], [["Lagos, Algarve, Portugal"], "Lagos, Nigeria"], [["Berlin"], "Berlin"]];
const SOON = ["Two weeks", "1 month", "Immediately", "It depends", "5 March 2027", "a week"];
const FILE = (key, label) => ({ key, label, ctl: "file", type: "file", required: true, selector: "x", options: [], multi: false, one: "" });
const BOX = (key, label, over = {}) => ({ key, label, ctl: "text", type: "text", required: true, selector: "x", options: [], multi: false, one: "", ...over });
// whole forms: a name for a box can depend on the others
const FORMS = [
  [BOX("a", "Name"), BOX("b", "Last name"), BOX("c", "Email")], [BOX("a", "Prénom"), BOX("b", "Nom")], [BOX("a", "Name"), BOX("b", "E-mail *")],
  [FILE("f1", "Attach your document")], [FILE("f1", "Attach your document"), FILE("f2", "Resume")], [FILE("f1", "Copy of your driving licence")],
  [FILE("a", "Lebenslauf"), FILE("b", "Anschreiben")], [BOX("a", "Email"), BOX("b", "Referee's email"), BOX("phone", "Phone", { section: "Emergency contact" })],
  [BOX("a", "Email"), BOX("email", "Your manager's email")], [BOX("_systemfield_name", "Legal Name")], [BOX("first_name", ""), BOX("x", "Surname")],
  [BOX("a", "Email"), BOX("b", "Confirm email")], [BOX("a", "LinkedIn Profile URL"), BOX("b", "Website / portfolio"), BOX("c", "Other website")],
];
const LABELLED = path.join(backend, "tests", "autoapply", "questions.json");
const QUESTIONS = fs.existsSync(LABELLED) ? JSON.parse(fs.readFileSync(LABELLED, "utf8")).questions : [];
const URLS = ["https://jobs.lever.co/a/1", "https://boards.greenhouse.io/x/jobs/1", "https://jobs.ashbyhq.com/x/1", "https://acme.wd1.myworkdayjobs.com/en/x",
  "https://x.bamboohr.com/careers/1", "https://x.bamboohr.com/about", "https://apply.workable.com/x/j/1", "https://example.com/careers", "https://jobs.eu.lever.co/x"];
const CONF = [["greenhouse", "https://x/confirmation", "", "https://x/apply"], ["generic", "https://x/apply", "Thank you for applying!", "https://x/apply"],
  ["lever", "https://jobs.lever.co/x/thanks", "", "https://jobs.lever.co/x/apply"], ["generic", "https://x/apply", "Working on it", "https://x/apply"],
  ["ashby", "https://x", "Your application was successfully submitted.", "https://x"], ["workable", "https://x", "Thank you", "https://x"],
  ["generic", "https://x", "Application submitted", "https://x"], ["generic", "https://x", "Your application has been submitted!", "https://x"],
  ["generic", "https://x", "Thanks for applying to Acme", "https://x"], ["generic", "https://x", "You've applied", "https://x"],
  ["generic", "https://x", "We got your application", "https://x"], ["generic", "https://x", "Submitted application", "https://x"],
  ["generic", "https://x", "Once your application is submitted you will hear from us", "https://x", "Once your application is submitted you will hear from us"],
  ["generic", "https://x", "Once your application is submitted, wait. Application submitted", "https://x", "Once your application is submitted, wait."]];

test("the JavaScript rules give the same answers as the Python ones", { skip: (!have && "backend not present") || (!py3 && "backend not importable here") }, () => {
  const py = `
import json, sys
sys.path.insert(0, ${JSON.stringify(backend)})
from app.autoapply import browserform as b, ats, wording as w, meaning as m
d = json.load(sys.stdin)
print(json.dumps({
  "table": [w.CONTACT, sorted(w.FILLERS), sorted(w.LINK_WORDS), sorted(w.SITE_WORDS), sorted(m.VOLUNTARY)],
  "forms": [[c.name for c in b.controls_from({"controls": f})] for f in d["forms"]],
  "said": [b.name_of(m.Question(q["label"], q.get("kind", "text"), tuple(q.get("options") or []), key="page_key", section=q.get("section", ""), help=q.get("help", ""))) for q in d["questions"]],
  "pick": [b.pick(o, w) for o, w in d["picks"]],
  "places": [b.pick_place(o, w) for o, w in d["places"]],
  "soon": [b.a_date(x, __import__("datetime").date(2026, 12, 28)) for x in d["soon"]],
  "date": [b._iso_date(x) for x in d["dates"]],
  "detect": [ats.detect(u).key for u in d["urls"]],
  "conf": [ats.confirmation(ats.BY_KEY[c[0]], c[1], c[2], c[3], c[4] if len(c) > 4 else "") for c in d["conf"]],
  "enabled": sorted(ats.enabled("")),
  "submit": {k: b._submit_selector(ats.BY_KEY[k]) for k in ats.BY_KEY},
  "next": {k: b._next_selector(ats.BY_KEY[k]) for k in ats.BY_KEY},
  "support": {k: [p.support, p.default_on, p.needs_account] for k, p in ats.BY_KEY.items()},
}))`;
  const r = spawnSync("python3", ["-c", py], { input: JSON.stringify({ places: PLACES, soon: SOON, forms: FORMS, questions: QUESTIONS, picks: PICKS, dates: DATES, urls: URLS, conf: CONF }), encoding: "utf8", cwd: backend, maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, r.stderr);
  const want = JSON.parse(r.stdout);
  const [table, ...words] = want.table;
  assert.deepEqual(Object.fromEntries(Object.entries(rules.CONTACT).flatMap(([t, ls]) => ls.split(",").map((l) => [l, t]))), table);
  assert.deepEqual([rules.FILLERS, rules.LINK_WORDS, rules.SITE_WORDS].map((x) => [...x].sort()), words.slice(0, 3));
  assert.deepEqual(FORMS.map((f) => rules.controlsFrom({ controls: f }).map((c) => c.name)), want.forms);
  // over every labelled question: a name given here is the one the server gives, never another
  let named = 0, could = 0;
  QUESTIONS.forEach((q, i) => {
    const mine = rules.contact(q.label, "page_key", q.section || "");
    const theirs = want.said[i];
    if (mine && q.kind !== "declaration" && q.kind !== "file") assert.equal(mine, theirs, JSON.stringify(q));
    if (theirs in rules.CONTACT) { could += 1; if (mine) named += 1; }
  });
  assert.ok(named / could > 0.6, `most contact boxes are named without asking: ${named} of ${could}`);
  // the choice taken here is one the server would take; when unsure this side takes none and asks
  PICKS.forEach(([o, w], i) => { const got = rules.pick(o, w); if (got != null) assert.equal(got, want.pick[i], `${w} in ${o}`); });
  assert.deepEqual(PLACES.map(([o, w]) => rules.pickPlace(o, w)), want.places);
  assert.deepEqual(SOON.map((x) => rules.aDate(x, "2026-12-28")), want.soon);
  assert.deepEqual(DATES.map((x) => rules.isoDate(x)), want.date);
  assert.deepEqual(URLS.map((u) => rules.detect(u).key), want.detect);
  assert.deepEqual(CONF.map(([k, u, t, bu, bt]) => rules.confirmation(rules.BY_KEY[k], u, t, bu, bt || "")), want.conf);
  assert.deepEqual(rules.PROVIDERS.filter((p) => p.defaultOn).map((p) => p.key).sort(), want.enabled);
  for (const k of Object.keys(want.submit)) {
    assert.equal(rules.submitSelector(rules.BY_KEY[k]), want.submit[k], `submit ${k}`);
    assert.equal(rules.nextSelector(rules.BY_KEY[k]), want.next[k], `next ${k}`);
  }
  for (const [k, [support, on, acct]] of Object.entries(want.support)) {
    const p = rules.BY_KEY[k];
    assert.deepEqual([p.support, !!p.defaultOn, !!p.needsAccount], [support, on, acct], k);
  }
});

test("answers are written and read back as the server does it", { skip: (!have && "backend not present") || (!py3 && "backend not importable here") }, () => {
  const hands = require("../src/auto/hands");
  const long = "One sentence here. Another one follows it. And a third that is cut in the middle of";
  const d = {
    cut: [[long, 60, null], [long, null, 9], [long, 25, null], ["short", 60, 9], ["Unbroken".repeat(9), 20, null]],
    month: ["March 2021", "03/2021", "2021-03", "mars 2021", "Soon", "13/2021", "Sept. 2019"],
    read: [["04/03/2027", "dmy"], ["04/03/2027", "mdy"], ["2027-03-04", ""], ["4 March 2027", ""], ["Mar 4, 2027", ""], ["04.03.2027", "dmy"], ["06/2022", "my"], ["", "dmy"]],
    dial: [[["Ghana +233", "Nigeria +234"], "+234 801 234 5678", "Ghana"], [["United Kingdom", "Nigeria"], "+2348012345678", ""],
      [["Canada +1", "United States +1"], "+1 555 010 0100", "United States"], [["Ghana"], "0801", "Ghana"], [["Ghana"], "0801", ""]],
    short: [[[...Array(120)].map((_, i) => `Land ${i}`).concat("Nigeria", "Niger"), "Nigerian"]],
  };
  const py = `
import json, sys
sys.path.insert(0, ${JSON.stringify(backend)})
from app.autoapply import browserform, formfill as f
d = json.load(sys.stdin)
print(json.dumps({"cut": [f.cut(*x) for x in d["cut"]], "month": [f.month_year(x) for x in d["month"]], "read": [f.read_date(*x) for x in d["read"]],
  "dial": [f.dial_choice(*x) for x in d["dial"]], "short": [f.shortlist(*x) for x in d["short"]]}))`;
  const r = spawnSync("python3", ["-c", py], { input: JSON.stringify(d), encoding: "utf8", cwd: backend });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual({ cut: d.cut.map((x) => hands.cut(...x)), month: d.month.map(hands.monthYear), read: d.read.map((x) => hands.readDate(...x)),
    dial: d.dial.map((x) => hands.dialChoice(...x)), short: d.short.map((x) => hands.shortlist(...x)) }, JSON.parse(r.stdout));
});

test("the scan and validation scripts are the server's own, byte for byte", { skip: !have && "backend not present" }, () => {
  for (const f of ["scan_form.js", "validate_form.js", "verify_form.js", "choices.js", "settle_form.js", "next_button.js", "submit_button.js", "banner.js", "judge.js", "judge_words.json", "page_state.js"]) {
    assert.equal(
      fs.readFileSync(path.join(__dirname, "..", "src", "auto", f), "utf8"),
      fs.readFileSync(path.join(backend, "app", "autoapply", f), "utf8"),
      `${f} drifted from the backend copy`,
    );
  }
});

test("only what is asked of the person is left to them: the brain is not written twice", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "src", "auto", "rules.js"), "utf8");
  for (const word of ["sponsor", "citizen", "veteran", "clearance", "salary", "convicted"]) {
    assert.ok(!src.toLowerCase().includes(word), `rules.js decides about "${word}"; the server does that`);
  }
  assert.equal(rules.controlsFrom({ controls: [{ key: "k", label: "Do you need sponsorship?", ctl: "text", type: "text", required: true, selector: "x", options: [], one: "" }] })[0].name, "k");
});
