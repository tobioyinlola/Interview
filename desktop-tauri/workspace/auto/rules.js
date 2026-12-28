"use strict";
// What the server's browser engine knows about forms, in JavaScript, so the desktop workspace
// reads and fills a form the same way. Pure functions, no Electron: test/parity.test.js checks them
// against the Python originals (backend/app/autoapply/browserform.py and ats.py) on shared cases.

const MAX_OPTIONS = 80;
const MAX_STEPS = 8;
const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

const CANON = [
  ["first_name", /first.?name|given.?name/],
  ["last_name", /last.?name|family.?name|surname/],
  ["email", /e-?mail/],
  ["phone", /phone|mobile|telephone/],
  ["linkedin", /linked.?in/],
  ["github", /github/],
  ["website", /website|portfolio|personal (site|url)/],
  ["current_company", /current (company|employer)|^org$|^employer/],
  ["country", /^country/],
  ["location", /location|^city\b|where are you (based|located)|^address/],
  ["name", /^(legal |full |your )?name$/],
];
const SYSTEM_FIELDS = {
  _systemfield_name: "name",
  _systemfield_email: "email",
  _systemfield_location: "location",
};

function canonical(label, key) {
  const low = String(label || "").toLowerCase().trim();
  const k = String(key || "").toLowerCase();
  if (SYSTEM_FIELDS[k]) return SYSTEM_FIELDS[k];
  if (low.length <= 40) for (const [name, re] of CANON) if (re.test(low)) return name;
  for (const [name, re] of CANON.slice(0, 7)) {
    const m = k.match(re);
    if (k === name || (m && m[0] === k)) return name;
  }
  return key;
}

// Questions forms ask in their own words, under one name each, so one saved answer fits every form.
const QUESTIONS = [
  ["requires_sponsorship", /sponsor/],
  ["work_authorization", /(legally|authori[sz]ed|eligible|right) .*work|work authori[sz]ation|work (in|within) the (us|u\.s\.|united states|uk|country)/],
  ["citizenship", /citizen|nationality|permanent resident|green card/],
  ["security_clearance", /clearance/],
  ["criminal_record", /criminal|convicted|conviction|felony|misdemeanou?r/],
  ["relocate", /relocat/],
  ["salary_expectation", /(salary|compensation|pay) (expectation|requirement|range)|expected (salary|compensation)|desired (salary|compensation)|salary (are you|do you|would you)|salary .*(target|looking)/],
  ["notice_period", /notice period|how soon can you start|available to start|earliest .*start|start date|when (can|could|would|are) you .*start/],
  ["years_experience", /years of .*experience|how many years/],
  ["how_heard", /how did you (hear|find|learn)|where did you (hear|find|learn)|how .*hear about/],
  ["cover_letter", /cover letter/],
  ["eeo_gender", /\bgender\b/],
  ["eeo_race", /\brace\b|ethnic|hispanic|latino/],
  ["eeo_veteran", /veteran/],
  ["eeo_disability", /disabilit/],
  ["eeo_orientation", /sexual orientation|lgbt/],
  ["eeo_transgender", /transgender/],
  ["eeo_age", /\byour (current )?age\b|\bage (range|group|bracket)/],
];

/** The name a question goes by, when it is one of the usual ones: null otherwise. */
function semantic(label) {
  const low = String(label || "").toLowerCase();
  for (const [name, re] of QUESTIONS) if (re.test(low)) return name;
  return null;
}

// A voluntary self-identification question always has a way to decline; choosing it is honest and
// is what the form offers for exactly this.
const DECLINE = /decline|prefer not|do not wish|don'?t wish|do not want to (answer|say|disclose)|rather not|not to (say|answer|disclose|identify)|choose not|no answer/;
const HEARD = [/job board/, /\bother\b/, /internet|online|search|website/];

/** The option that declines a voluntary question: its index, or null when there is none. */
function declineIndex(options) {
  for (let i = 0; i < options.length; i++) if (DECLINE.test(String(options[i]).toLowerCase())) return i;
  return null;
}

/** How the candidate heard about the job: the app found it on a job board. Never a named person
 *  or a company. */
function heardIndex(options) {
  for (const re of HEARD) {
    for (let i = 0; i < options.length; i++) if (re.test(String(options[i]).toLowerCase())) return i;
  }
  return null;
}

/** Answers the app can give by itself, for the questions it can honestly answer: declining a
 *  voluntary self-identification, and where the job was found. Everything else is the candidate's
 *  (their own saved answer) or is asked of them. Never overrides an answer the candidate has. */
// an agreement box (privacy policy, terms, "the information is accurate") the candidate already gave
// by turning Auto-Apply on; never a legal statement such as the right to work
const CONSENT = /\b(i )?(agree|consent|acknowledge|accept|certify|confirm|attest|understand|have read)\b|privacy|terms|data (processing|protection)|accurate|true and (complete|correct)/i;
const LEGAL = /sponsor|visa|legally|authori[sz]|eligib|right to work|citizen|permanent resident|green card|clearance|criminal|convict|felony|background check|non-?compete|work permit/i;
const isConsent = (label) => CONSENT.test(label || "") && !LEGAL.test(label || "");

function resolve(controls, values) {
  const out = {};
  for (const c of controls) {
    if (!values[c.name] && c.kind === "declaration" && isConsent(c.label)) { out[c.name] = "yes"; continue; }
    if (values[c.name] || !c.options.length || c.kind !== "choice") continue;
    let i = null;
    if (c.name.startsWith("eeo_")) i = declineIndex(c.options);
    else if (c.name === "how_heard") i = heardIndex(c.options);
    if (i != null) out[c.name] = c.options[i];
  }
  return out;
}

function norm(text) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function pick(options, wanted) {
  const w = norm(wanted);
  if (!w) return null;
  for (let i = 0; i < options.length; i++) if (norm(options[i]) === w) return i;
  for (let i = 0; i < options.length; i++) {
    const n = norm(options[i]);
    // whole words only: "No" is not found inside "Nigeria"
    if (n && Math.min(n.length, w.length) >= 2 && (` ${n} `.includes(` ${w} `) || ` ${w} `.includes(` ${n} `))) return i;
  }
  return null;
}

/** The scan turned into controls. Two different questions on one form never share a name
 *  ("authorized in the US?", "authorized in the UK?"): each keeps its own answer. */
const SHARED = new Set(QUESTIONS.map(([name]) => name));
function controlsFrom(raw) {
  const out = eachControl(raw);
  const seen = new Map();
  out.forEach((c, i) => {
    const key = raw.controls[i].key;
    if (SHARED.has(c.name) && seen.has(c.name) && seen.get(c.name) !== c.label && key !== c.name) c.name = key;
    if (!seen.has(c.name)) seen.set(c.name, c.label);
  });
  return out;
}

function eachControl(raw) {
  const out = [];
  for (const c of raw.controls) {
    const label = c.label;
    const ctl = c.ctl;
    const options = c.options.length <= 400 ? c.options.filter(Boolean).slice(0, MAX_OPTIONS) : [];
    const mk = (name, lab, kind, extra = {}) => ({
      name, label: lab, kind, required: !!c.required, selector: c.selector, ctl,
      options: [], multi: false, one: "", itype: "", ...extra,
    });
    if (ctl === "file") {
      const hay = `${label} ${c.key}`;
      const name = /cover/i.test(hay) ? "cover_letter" : /resume|cv|curriculum/i.test(hay) ? "resume" : c.key;
      out.push(mk(name, label || name, "file"));
    } else if (ctl === "single") {
      out.push(mk(c.key, c.one || label, "declaration"));
    } else if (ctl === "buttons") {
      const slug = "q_" + label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 50);
      out.push(mk(semantic(label) || slug, label || slug, "choice", { options }));
    } else if (ctl === "group" || ctl === "select" || ctl === "combo") {
      const std = ctl !== "group" ? canonical(label, c.key) : c.key;
      const name = std === c.key ? semantic(label) || std : std;
      out.push(mk(name, label || c.key, "choice", { options, multi: !!c.multi }));
    } else {
      const std = canonical(label, c.key);
      out.push(mk(std === c.key ? semantic(label) || std : std, label || c.key, "text", { itype: String(c.type || "") }));
    }
  }
  return out;
}

function unanswered(controls, values) {
  const need = [];
  for (const c of controls) {
    if (!c.required || c.kind === "file" || c.kind === "captcha" || values[c.name]) continue;
    const item = {
      kind: c.kind === "declaration" ? "declaration" : "answer",
      field: c.name,
      question: c.label,
      reason: "The form asks this and you have not answered it yet.",
    };
    if (c.options.length) item.options = [...c.options];
    need.push(item);
  }
  return need;
}

function isoDate(value) {
  const v = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const months = ["january","february","march","april","may","june","july","august","september","october","november","december"];
  const pad = (n) => String(n).padStart(2, "0");
  let m = v.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m && +m[2] >= 1 && +m[2] <= 12) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  m = v.match(/^(\d{1,2}) ([A-Za-z]+),? (\d{4})$/);
  if (m) {
    const i = months.findIndex((x) => x === m[2].toLowerCase() || x.slice(0, 3) === m[2].toLowerCase());
    if (i >= 0) return `${m[3]}-${pad(i + 1)}-${pad(m[1])}`;
  }
  m = v.match(/^([A-Za-z]+) (\d{1,2}),? (\d{4})$/);
  if (m) {
    const i = months.findIndex((x) => x === m[1].toLowerCase() || x.slice(0, 3) === m[1].toLowerCase());
    if (i >= 0) return `${m[3]}-${pad(i + 1)}-${pad(m[2])}`;
  }
  return v;
}

const SOON = /immediate|right away|straight away|\bnow\b|\basap\b|as soon as/i;
const COUNT = { one: 1, two: 2, three: 3, four: 4, six: 6, a: 1 };

/** A date (yyyy-mm-dd) for a box that takes only a date: the date in the answer, or the notice period
 *  counted from today. "" when the answer is not one. `today` is yyyy-mm-dd. */
function aDate(value, today) {
  const iso = isoDate(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  if (SOON.test(value)) return today;
  const m = String(value).match(/\b(\d{1,3}|one|two|three|four|six|a)\s*(day|week|month)/i);
  if (!m) return "";
  const days = (COUNT[m[1].toLowerCase()] || Number(m[1])) * { day: 1, week: 7, month: 30 }[m[2].toLowerCase()];
  return new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** The place in a list that is the one meant: the same city, and the same country when both say one. */
function pickPlace(options, wanted) {
  const parts = String(wanted).split(",").map(norm).filter(Boolean);
  if (!parts.length) return null;
  for (let i = 0; i < options.length; i++) {
    const have = String(options[i]).split(",").map(norm).filter(Boolean);
    if (have.length && have[0] === parts[0] && (parts.length === 1 || have.slice(1).includes(parts[parts.length - 1]))) return i;
  }
  return null;
}

// The page's own words for "this was not sent", read from what appeared after the press
const NOT_SENT = /needs? corrections?|missing entry for required field|(could ?n[o']t|unable to|failed to) (be )?(submit|send|process)[^.\n]{0,40}|application (could not|was not|wasn'?t) (be )?(submitted|sent)|(fix|correct) the (errors?|following|highlighted)[^.\n]{0,40}/i;

/** What the pattern finds in the page that was not there before the button was pressed, or "". */
function fresh(rx, text, beforeText) {
  const low = String(beforeText || "").toLowerCase();
  for (const m of String(text).matchAll(new RegExp(rx.source, "gi"))) {
    if (!low.includes(m[0].toLowerCase())) return text.slice(m.index, m.index + 160).split("\n")[0].trim() || m[0];
  }
  return "";
}

// ------------------------------------------------------------------------------------ the ATS

const PROVIDERS = [
  { key: "greenhouse", hosts: ["boards.greenhouse.io", "job-boards.greenhouse.io", "job-boards.eu.greenhouse.io"],
    markers: ["greenhouse.io/embed", "gh_jid", 'id="application_form"'], submit: "#submit_app, button[type=submit]",
    next: "", successUrl: "/confirmation|/thanks", successText: "thank you for applying|your application has been submitted",
    support: "live", defaultOn: true },
  { key: "ashby", hosts: ["jobs.ashbyhq.com"], markers: ["ashby-application-form", "ashbyhq.com"],
    submit: ".ashby-application-form-submit-button", next: "", successUrl: "",
    successText: "application (was )?successfully submitted|thank you for applying", support: "fixture", defaultOn: true },
  { key: "lever", hosts: ["jobs.lever.co", "jobs.eu.lever.co"], markers: ["lever-application-form", "postings-btn", "lever.co"],
    submit: "#btn-submit, button.postings-btn[type=submit], button[data-qa=btn-submit]", next: "", successUrl: "/thanks",
    successText: "application submitted|thanks for applying|we've received your application", support: "fixture", defaultOn: true },
  { key: "smartrecruiters", hosts: ["jobs.smartrecruiters.com", "careers.smartrecruiters.com"], markers: ["smartrecruiters"],
    submit: "button[type=submit]:has-text('Submit'), button:has-text('Submit application')",
    next: "button:has-text('Next'), button:has-text('Continue')", successUrl: "",
    successText: "thank you|application (has been )?(submitted|received)", support: "untested", defaultOn: false },
  { key: "workable", hosts: ["apply.workable.com", "jobs.workable.com"], markers: ["workable.com", 'data-ui="application-form"'],
    submit: "button[data-ui=apply-button], button:has-text('Submit application')",
    next: "button:has-text('Next'), button:has-text('Continue')", successUrl: "",
    successText: "thank you for applying|application (was )?(submitted|received)", support: "untested", defaultOn: false },
  { key: "recruitee", hosts: ["recruitee.com"], markers: ["recruitee"],
    submit: "button:has-text('Send application'), button[type=submit]", next: "", successUrl: "",
    successText: "thank you for (applying|your application)|application (has been )?sent", support: "untested", defaultOn: false },
  { key: "workday", hosts: ["myworkdayjobs.com", "myworkdaysite.com"], markers: ["data-automation-id", "workday", "myworkdayjobs"],
    submit: "button[data-automation-id=bottom-navigation-next-button]", next: "button[data-automation-id=bottom-navigation-next-button]",
    successUrl: "", successText: "", needsAccount: true, support: "untested", defaultOn: false },
  { key: "bamboohr", hosts: ["bamboohr.com"], path: "/(careers|jobs)", markers: ["bamboohr"],
    submit: "button:has-text('Submit Application'), button[type=submit]", next: "", successUrl: "",
    successText: "thank you|application (has been )?(submitted|received)", support: "untested", defaultOn: false },
];
const GENERIC = { key: "generic", hosts: [], markers: [], submit: "", next: "", successUrl: "", successText: "", support: "untested", defaultOn: false };
const BY_KEY = Object.fromEntries([...PROVIDERS, GENERIC].map((p) => [p.key, p]));

const SUCCESS_URL = /\/(confirmation|thank|submitted|success|applied)/i;
const SUCCESS_TEXT = /thank you for (applying|your application|your interest|submitting)|thanks for (applying|your application|submitting)|(your )?application (was |has been |is )?(successfully )?(submitted|received|sent|complete|completed)|(successfully )?submitted (your )?application|we(?:'ve| have)? (received|got) your application|you(?:'ve| have) (successfully )?applied|successfully submitted/i;

function hostMatches(p, url) {
  let u;
  try { u = new URL(url); } catch { return false; }
  const host = u.hostname.toLowerCase();
  if (!p.hosts.some((h) => host === h || host.endsWith("." + h))) return false;
  return !p.path || new RegExp(p.path, "i").test(u.pathname || "");
}

function detect(url, html = "") {
  for (const p of PROVIDERS) if (hostMatches(p, url)) return p;
  if (html) {
    const low = html.toLowerCase();
    for (const p of PROVIDERS) if (p.markers.filter((m) => low.includes(m.toLowerCase())).length >= 2) return p;
  }
  return GENERIC;
}

function confirmation(system, url, text, beforeUrl = "", beforeText = "") {
  // words already on the page before the button was pressed (a note on what happens once you apply)
  // are not proof
  const fresh = (rx) => {
    for (const m of text.matchAll(rx)) if (!beforeText.toLowerCase().includes(m[0].toLowerCase())) return m[0].slice(0, 200);
    return null;
  };
  const got = fresh(new RegExp(SUCCESS_TEXT.source, "gi")) || (system.successText ? fresh(new RegExp(system.successText, "gi")) : null);
  if (got) return got;
  if (url !== beforeUrl && (SUCCESS_URL.test(url) || (system.successUrl && new RegExp(system.successUrl, "i").test(url)))) return url.slice(0, 200);
  return null;
}

const GENERIC_SUBMIT = "button[type=submit], input[type=submit], button:has-text('Submit'), button:has-text('Apply')";
const GENERIC_NEXT = "button:has-text('Next'), button:has-text('Continue'), input[type=button][value=Next], [role=button]:has-text('Next')";
const submitSelector = (s) => [s.submit, GENERIC_SUBMIT].filter(Boolean).join(", ");
const nextSelector = (s) => [s.next, GENERIC_NEXT].filter(Boolean).join(", ");

const STOP = new Set(["and", "the", "for", "with", "senior", "junior", "lead", "remote", "hybrid", "full", "time", "part", "contract", "role", "job"]);
/** Does the page name this role? Half the title's own words (the distinctive ones) are enough. */
function titleOnPage(title, text) {
  const words = norm(title).split(" ").filter((w) => w.length >= 3 && !STOP.has(w));
  if (!words.length) return true;
  const hay = ` ${norm(text)} `;
  const found = words.filter((w) => hay.includes(` ${w} `) || hay.includes(` ${w}s `)).length;
  return found * 2 >= words.length;
}

module.exports = {
  titleOnPage,
  isConsent, LEGAL,
  MAX_OPTIONS, MAX_STEPS, MAX_DOCUMENT_BYTES, canonical, semantic, declineIndex, heardIndex, resolve, norm, pick, controlsFrom, unanswered, isoDate, aDate, pickPlace, fresh, NOT_SENT,
  PROVIDERS, GENERIC, BY_KEY, detect, confirmation, submitSelector, nextSelector,
};
