"use strict";
// What became of an application after its button was pressed: "confirmed", "refused",
// "human_check" or "unknown". The same rules as the server's judge.py, line for line, with the same
// words (judge_words.json); backend/tests/autoapply/judge_cases.json is run against both.
//
// page: { url, text, errors, bad, form, challenge } as page_state.js reads it.
// requests: [{ method, url, status, kind }] sent since the press, or null when nobody watched.
const fs = require("node:fs");
const path = require("node:path");

const RAW = JSON.parse(fs.readFileSync(path.join(__dirname, "judge_words.json"), "utf8"));
const RX = Object.fromEntries(Object.entries(RAW).filter(([k]) => k !== "about")
  .map(([k, v]) => [k, new RegExp(typeof v === "string" ? v : v.map((p) => `(?:${p})`).join("|"), "g")]));
const BREAK = /[\n\r.!?;|\u2026\u2022\u00b7\u3002]+/;
// answers that leave it open whether the site kept the application: too slow, already there, busy
const OPEN = new Set([408, 409, 425, 429, 499]);

const has1 = (name, s) => { RX[name].lastIndex = 0; return RX[name].test(s); };

function fold(text) {
  return String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\u00df/g, "ss")
    .replace(/[\u2018\u2019\u00b4`]/g, "'").replace(/[\u2010-\u2015]/g, "-").replace(/[\s\u00a0\ufeff]+/g, " ").trim();
}

const news = (parts, before) => parts.filter((p) => fold(p) && !before.includes(fold(p))).map((p) => p.trim());

/** The first sentence that says it (and not "if it does not..."), or "". */
function has(name, sentences) {
  for (const s of sentences) {
    const low = fold(s);
    for (const m of low.matchAll(RX[name])) if (!has1("not_yet", low.slice(0, m.index))) return s.slice(0, 200);
  }
  return "";
}

/** The first sentence that says it happened: not that it will, and not that it did not. */
function says(name, sentences) {
  for (const s of sentences) {
    const low = fold(s);
    for (const m of low.matchAll(RX[name])) {
      if (has1("not_yet", low.slice(0, m.index)) || has1("negated", low.slice(0, m.index + m[0].length))) continue;
      return s.slice(0, 200);
    }
  }
  return "";
}

/** The last two parts of the address's path (and of a path kept after the #). */
function places(url) {
  let u;
  try { u = new URL(url || ""); } catch { return []; }
  const tail = u.hash.slice(1).replace(/^!+/, "");
  const out = [];
  for (const p of [u.pathname, tail.startsWith("/") ? tail : ""]) {
    for (let x of p.split("?")[0].split("/").filter(Boolean).slice(-2)) {
      try { x = decodeURIComponent(x); } catch { /* as it is */ }
      out.push(fold(x).replace(/\.(html?|php|aspx?|jsp)$/, "").replace(/[_ ]/g, "-"));
    }
  }
  return out;
}

/** A new address with a part that is exactly "thanks", "confirmation"...: never a piece of a longer
 *  word (/appliedintuition/) and never one the form's own address already had. */
function arrivedAt(before, after) {
  if (!after || after === before) return false;
  const old = places(before);
  return places(after).some((x) => has1("place", x) && !old.includes(x));
}

/** The requests that could have carried the application: not reading, not measuring visits. */
function writes(requests) {
  const out = requests.filter((r) => !["GET", "HEAD", "OPTIONS"].includes(String(r.method || "GET").toUpperCase())
    && r.kind !== "ping" && !has1("noise", fold(r.url)));
  return out.length ? out : requests.filter((r) => r.kind === "document" && String(r.url).includes("?")); // an old-fashioned form
}

const status = (r) => (Number.isInteger(r.status) ? r.status : null);
const no = (s) => s !== null && s >= 400 && s < 500 && !OPEN.has(s);

/** The employer's own words that it has the application, or its confirmation address, or "". */
function proof(before, after) {
  const said = says("confirmed", news(String(after.text || "").split(BREAK), fold(before.text)));
  if (said) return said;
  return !after.form && arrivedAt(before.url, after.url) ? String(after.url).slice(0, 200) : "";
}

const verdict = (outcome, evidence = "", clear = false, why = "") => ({ outcome, evidence, clear, why });

function judge(before, after, requests = null, { final = false } = {}) {
  const old = fold(before.text);
  const fresh = news(String(after.text || "").split(BREAK), old);
  // an error counts only if it came up after the press: many forms always show "* is required"
  const wrong = news([...(after.errors || [])], [...(before.errors || [])].map(fold).join("\n") + "\n" + old);
  const said = [...fresh, ...wrong];
  const sent = Array.isArray(requests) ? writes(requests) : null;
  const clear = sent !== null && sent.every((r) => no(status(r))); // nothing went, or all refused
  const some = Boolean(sent && sent.length);
  const last = some ? status(sent[sent.length - 1]) : null;
  const waiting = some && sent.some((r) => status(r) === null);
  const answeredNo = some && !waiting && no(last);
  const held = sent !== null && !sent.length; // the form itself kept it: nothing left the browser
  const here = after.form === true;

  const strong = says("confirmed", fresh);
  const nope = has("not_sent", said);
  const settled = !waiting && (!some || (last !== null && last > 0 && last < 500));
  // --- the page wants a person
  const flagged = has("flagged", said);
  if (flagged) {
    const told = Boolean(nope) && settled && !strong; // it says itself that it did not take it
    return verdict("human_check", flagged, (clear && here) || told, "flagged");
  }
  const code = has("code", said);
  if (code) return verdict("human_check", code, clear, "code");
  if (after.challenge && !before.challenge && !strong) return verdict("human_check", "", clear, "challenge");
  // --- it says no
  const why = declined(fresh);
  const words = nope || has("went_wrong", said) || why;
  if (words) {
    if (strong) return verdict("unknown", words, false, "conflict");
    if (why && !here && settled) return verdict("refused", why, true, "declined");
    if (here && (held || answeredNo || (nope && settled))) return verdict("refused", words, true);
    return verdict("unknown", words);
  }
  // --- it says yes
  const turnedDown = some && clear;
  if (strong || (!after.form && arrivedAt(before.url, after.url))) {
    const w = strong || String(after.url).slice(0, 200);
    return turnedDown ? verdict("unknown", w, false, "conflict") : verdict("confirmed", w);
  }
  const took = some && sent.some((r) => status(r) !== null && r.status >= 200 && r.status < 400);
  if (after.form === false && took) {
    const thanks = says("thanks", fresh);
    if (thanks) return verdict("confirmed", thanks);
  }
  // --- the form is still open and marks something as wrong
  const complaint = has("complaint", wrong);
  const redrawn = some && sent[sent.length - 1].kind === "document" && last !== null && last >= 200 && last < 400;
  if (here && complaint && (held || answeredNo || redrawn)) return verdict("refused", complaint, true);
  if (here && (after.bad || 0) > (before.bad || 0) && (held || answeredNo)) return verdict("refused", "", true);
  if (final && here && (turnedDown || (held && after.bad > 0))) return verdict("refused", "", true);
  const stays = final && here && held ? has("complaint", after.errors || []) : "";
  if (stays) return verdict("refused", stays, true); // the same message as after the press before
  // it was pressed long ago and nothing has left the browser: the page waits for its own check
  if (final && held && after.checker && after.form !== false && after.url === before.url) return verdict("human_check", "", true, "checking");
  const already = has("already", fresh);
  if (already) return verdict("unknown", already, false, "already");
  return verdict("unknown", "", false, took ? "accepted" : "");
}

/** The page took the form away and says outright that the application was not submitted: its words and
 *  the reason after them, or "". */
function declined(sentences) {
  for (let i = 0; i < sentences.length; i++) {
    if (!has1("declined", fold(sentences[i]))) continue;
    const rest = sentences.slice(i + 1, i + 3).map((x) => x.trim()).filter(Boolean);
    if (!rest.length) return ""; // it may as well be a page that lost the answer
    return [sentences[i].trim(), ...rest].map((x) => x.replace(/\.+$/, "")).join(". ").slice(0, 240);
  }
  return "";
}

/** The same two pages with only what the verdict needs, small enough to send to the server, which
 *  judges them again: the words that are new, and every message about something being wrong. */
function compact(before, after) {
  const old = fold(before.text);
  const errors = [...(after.errors || [])];
  const page = (p, text, errs) => ({ url: String(p.url || "").slice(0, 2000), text, errors: errs.slice(0, 24),
    bad: p.bad || 0, form: p.form === undefined ? null : p.form, challenge: Boolean(p.challenge), checker: Boolean(p.checker) });
  return {
    before: page(before, "", [...(before.errors || []), ...errors.filter((e) => old.includes(fold(e)))]),
    after: page(after, news(String(after.text || "").split(BREAK), old).join("\n").slice(0, 8000), errors),
  };
}

module.exports = { judge, proof, fold, writes, compact };
