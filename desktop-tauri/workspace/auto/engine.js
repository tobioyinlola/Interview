"use strict";
// Carries one application out in the visible workspace: reads the form, fills it screen by screen
// from the candidate's answers, hands anything it cannot honestly answer back, checks the form,
// asks the server for the final go-ahead, presses submit and waits for the employer's own proof.
//
// It never invents an answer, never gets round a CAPTCHA or a sign-in, and never reports success
// without the confirmation text or address of the employer (the server checks that again).
const crypto = require("node:crypto");
const rules = require("./rules");
const fs = require("node:fs");
const path = require("node:path");

const read = (f) => fs.readFileSync(path.join(__dirname, f), "utf8");
const SCAN = read("scan_form.js");
const VALIDATE = read("validate_form.js");
const BANNER = read("banner.js");
const SUBMIT = read("submit_button.js"); // which button sends the application (the server's own)
const SUBMIT_AT = "[data-im-submit]";

const CLOSED = /no longer (accepting|available|open)|position (has been |is )?(filled|closed)|job (is |has been )?(closed|removed)|this (job|position|role) (is|has been) (closed|filled)|page (you are looking for )?(was )?not found|404/i;
const BLOCK_TITLE = /just a moment|access denied|attention required|are you a robot/i;
const LOGIN = /\b(sign in|log in|create an account) to (apply|continue)\b/i;
const SPAM = /flagged|possible spam|suspicious|unusual activity|automated (request|submission)|are you a (human|robot)/i;
const OPTIONS = "[role=option], [class*=select__option], [id*='-option-']";
const SUBMIT_MS = 40_000;
const ERROR_TEXT = /(is|are) required|required field|missing entry|please (enter|select|choose|fill|provide|complete|answer)|must (be|select|choose)|invalid|cannot be (blank|empty)|can'?t be (blank|empty)|this field/i;

class Stop extends Error {
  constructor(outcome) { super(outcome.message || outcome.status); this.outcome = outcome; }
}
const out = (status, message, extra = {}) => new Stop({ status, message, ...extra });

async function runJob({ page, job, say, command, authorize, intervene, draft = null, now = Date.now, limits = {} }) {
  const system = rules.BY_KEY[job.ats] || rules.GENERIC;
  const submitMs = limits.submitMs || SUBMIT_MS;
  const values = job.values || {};
  const documents = [];
  const filled = new Set(); // what was actually put on the form, by name
  let steps = 1;
  let provider = system.key;

  // after each checkpoint the candidate's skip or stop is looked for; never after the submit press
  const checkpoint = async (kind, data = {}) => {
    const c = await say(kind, data);
    if (kind !== "submission_started" && (c === "skip" || c === "stop")) {
      throw out("interrupted", "Interrupted", { command: c });
    }
  };

  try {
    let scan = await page.fnValue(SCAN);
    if (await dismissBanner(page, say)) scan = await page.fnValue(SCAN);
    // a "verify you are human" page: the person passes it, and the real form loads in its place
    if (BLOCK_TITLE.test(scan.title || "")) {
      await person("The employer's site asked for a human check.");
      scan = await afterCheck(page);
    }
    const system0 = rules.detect(job.url);
    let sys = system0.key === "generic" ? rules.detect(job.url, (await page.ev("__im.html()")) || "") : system0;
    provider = sys.key;
    // the form may be behind the page's own Apply button: press it (or follow its link), up to twice
    for (let hop = 0; hop < 2 && scan.apply && (!scan.controls.length || (!scan.upload && scan.controls.length < 3)); hop++) {
      await say("step_completed", { step: 0, label: `Opening the application: ${scan.apply.text}` }).catch(() => {});
      try {
        if (scan.apply.href && /^https:\/\//i.test(scan.apply.href)) await page.ev(`location.assign(${JSON.stringify(scan.apply.href)})`);
        else await page.click(scan.apply.selector, "first");
      } catch { break; }
      try { scan = await afterCheck(page); } catch { break; }
    }
    if (LOGIN.test(scan.text) || sys.needsAccount) {
      throw out("handed_over", "The employer asks you to sign in to apply.", { provider });
    }
    if (!scan.controls.length) {
      throw out("failed", CLOSED.test(scan.text) ? "This job is no longer open." : "No application form was found on that page.", { provider });
    }
    // the right page: a form with no CV upload on a page that never names the role is not this
    // job's application (a newsletter, a search, another job)
    if (!scan.upload && job.title && !rules.titleOnPage(job.title, `${scan.title || ""} ${scan.text || ""}`)) {
      throw out("handed_over", `This page does not look like the application for ${job.title}.`, { provider });
    }

    const seen = new Set();
    let slowRetry = false;
    for (;;) {
      // a notice that came up late (or on this step) hides things too
      if (steps > 1 || seen.size) { if (await dismissBanner(page, say)) scan = await page.fnValue(SCAN); }
      if (scan.captcha) {
        await person("The form asks for a human check (CAPTCHA).");
        scan = await afterCheck(page);
      }
      const controls = rules.controlsFrom(scan);
      const digest = crypto.createHash("sha256").update(JSON.stringify(controls.map((c) => [c.name, c.kind, c.required, c.options]))).digest("hex").slice(0, 16);
      if (seen.has(digest)) {
        if (!slowRetry) {
          slowRetry = true; // a slow page: give it longer and read it again once
          await page.sleep(4000);
          scan = await page.fnValue(SCAN);
          seen.delete(digest);
          continue;
        }
        throw out("failed", "The form did not move on to its next step.", { provider });
      }
      seen.add(digest);
      if (steps === 1) await checkpoint("form_discovered", { fields: controls.length, steps: 1, provider });
      Object.assign(values, rules.resolve(controls, values)); // what can honestly be answered for them
      // an answer on file that is not one of the form's choices ("Nigerian citizen" for Yes/No):
      // put into the form's own words by the server, from that answer only, or asked for
      const odd = controls.filter((c) => c.kind === "choice" && c.options.length && values[c.name]
        && rules.pick(c.options, String(values[c.name])) == null);
      for (const c of odd) delete values[c.name];
      const optional = odd.filter((c) => !c.required)
        .map((c) => ({ kind: "answer", field: c.name, question: c.label, options: [...c.options] }));
      if (optional.length) await written(optional);
      let need = rules.unanswered(controls, values);
      if (need.length) need = await written(need);
      if (need.length) throw out("needs_input", "The form asks something that has not been answered.", { need, provider });
      // every field the candidate's CV and answers can honestly fill, the optional ones too (never a
      // legal statement, never a box to tick); what nothing can answer stays empty
      const open = controls.filter((c) => !c.required && !values[c.name] && c.name !== "cover_letter" && (c.kind === "text" || c.kind === "choice"));
      if (open.length) {
        await written(open.map((c) => ({ kind: "answer", field: c.name, question: c.label, options: [...c.options] })));
      }
      for (const c of controls) {
        let done;
        try { done = await fill(page, c, job, values); }
        catch (e) {
          // a cookie notice that came up while the form was being filled covers the box: accept it
          // (with the mouse) and try this one again
          if (e instanceof Stop && e.outcome.status === "failed" && (await dismissBanner(page, say))) done = await fill(page, c, job, values);
          else throw e;
        }
        if (!done) continue;
        filled.add(c.name);
        if (done.document) {
          documents.push(done.document);
          await checkpoint("document_uploaded", { name: done.document.name, role: c.name });
        } else {
          await checkpoint("field_completed", { field: c.name, label: c.label, field_kind: c.kind });
        }
      }
      // a notice that came up while the form was being filled may have swallowed some of it: accept
      // it, then put every answer in again (typing replaces, ticked boxes stay ticked)
      if (await dismissBanner(page, say)) {
        for (const c of controls) {
          if (c.kind === "file") continue;
          try { await fill(page, c, job, values); } catch (e) { if (e instanceof Stop && e.outcome.status !== "failed") throw e; }
        }
      }
      let missing = await page.fnValue(VALIDATE).catch(() => []);
      if (missing.length) {
        // the page still wants something: answer those questions and fill them again, once
        const norm = (t) => rules.norm(t);
        const want = controls.filter((c) => c.kind !== "file" && missing.some((m) => norm(c.label).includes(norm(m)) || norm(m).includes(norm(c.label))));
        for (const c of want) delete values[c.name];
        const left = await written(want.map((c) => ({ kind: c.kind === "declaration" ? "declaration" : "answer", field: c.name, question: c.label, options: [...c.options] })));
        if (!left.length) {
          for (const c of want) { if (values[c.name] && (await fill(page, c, job, values))) filled.add(c.name); }
          missing = await page.fnValue(VALIDATE).catch(() => []);
        }
      }
      if (missing.length) throw out("failed", `The form still needs '${missing[0]}', which cannot be filled.`, { provider });
      if (steps < rules.MAX_STEPS && (await wantsNext(page, sys))) {
        await checkpoint("step_completed", { step: steps });
        await goNext(page, sys);
        scan = await page.fnValue(SCAN);
        steps += 1;
        continue;
      }
      break;
    }
    await checkpoint("application_validated", { steps });

    // the server decides, once more, that this application may go
    const go = await authorize();
    if (!go.ok) throw out("interrupted", go.reason || "Not allowed now", { command: go.reason === "stop" ? "stop" : "skip", released: true });
    await dismissBanner(page, say); // one may have come up while the form was being filled
    const beforeState = await page.state().catch(() => ({ url: "", text: "" }));
    const before = beforeState.url || (await page.url());
    // the application's own button, in its form: never a cookie notice's or a newsletter's
    try {
      if (!(await findSubmit(page, sys))) throw new Error("no button");
      await page.click(SUBMIT_AT, "first");
    } catch {
      throw out("failed", "The form's submit button could not be pressed.", { provider, sent: false });
    }
    // from here the employer may have it: an unclear end is "ambiguous", never a plain failure
    let t0 = now();
    let checked = false;
    let retried = false;
    for (;;) {
      await page.sleep(500);
      if (now() - t0 >= submitMs) {
        throw out("ambiguous", "The form did not show a confirmation in time.", { provider, steps, documents });
      }
      let st;
      try { st = await page.state(); } catch { continue; }
      const proof = rules.confirmation(sys, st.url, st.text, before, beforeState.text || "");
      if (!proof && st.challenge && !checked) {
        // a picture puzzle came up only on the press (invisible reCAPTCHA unsure of the score):
        // the form is not sent until it is passed. The person does it, then it is waited for again.
        checked = true;
        await person("The form asks for a human check (CAPTCHA) before it sends.");
        t0 = now();
        continue;
      }
      if (proof) return { status: "confirmed", provider, evidence: around(st.text, proof), url: st.url, before_url: before, steps, documents, message: proof };
      if (rules.fresh(SPAM, st.text, beforeState.text)) throw out("failed", "The employer's site flagged the submission as automated.", { provider, sent_unknown: true });
      // the page says something is missing or wrong and has not moved on: nothing was sent
      const complaint = st.errors.find((e) => ERROR_TEXT.test(e)) || rules.fresh(rules.NOT_SENT, st.text, beforeState.text)
        || (st.bad ? "A field is marked as wrong." : "");
      if (complaint && st.url === before && now() - t0 >= 1500) {
        let left = await missingNow(page, filled);
        if (left.length && !retried) {
          // the page names questions it did not mark as required: answer them once and press again
          retried = true;
          left = await written(left);
          if (!left.length) {
            const scanNow = await page.fnValue(SCAN);
            for (const c of rules.controlsFrom(scanNow)) {
              if (filled.has(c.name) || c.kind === "file" || !values[c.name]) continue;
              if (await fill(page, c, job, values)) filled.add(c.name);
            }
            await findSubmit(page, sys);
            await page.click(SUBMIT_AT, "first").catch(() => {});
            t0 = now();
            continue;
          }
        }
        if (left.length) {
          throw out("needs_input", "The form still asks for something that has not been answered.", { need: left, provider, steps });
        }
        throw out("failed", `The form did not accept it: ${complaint.slice(0, 160)}`, { provider, steps, documents });
      }
      if (st.bad && now() - t0 >= 2000) throw out("failed", "The form refused the application as filled in.", { provider, sent_unknown: true });
    }
  } catch (e) {
    if (e instanceof Stop) return { provider, steps, documents, ...e.outcome };
    return { status: "failed", provider, steps, documents, message: "The form could not be carried out here." };
  }

  /** Ask the server to write answers for these questions (from the CV and the job; never a legal
   *  statement). Returns the questions still without an answer. */
  async function written(need) {
    if (!draft) return need;
    let got = {};
    try { got = (await draft(need.map((n) => ({ field: n.field, question: n.question, kind: n.kind, options: n.options || [] })))) || {}; }
    catch { got = {}; }
    for (const n of need) {
      const v = got[n.field];
      if (typeof v === "string" && v.trim()) values[n.field] = v;
    }
    const left = need.filter((n) => !values[n.field]);
    if (left.length < need.length) await checkpoint("answers_written", { count: need.length - left.length });
    return left;
  }

  async function person(reason) {
    // a check only a person can pass: they are looking at the window, so ask them to do it
    const answer = await intervene(reason);
    if (answer !== "continue") throw out(answer === "stop" ? "interrupted" : "handed_over", reason, { command: answer === "stop" ? "stop" : undefined, provider });
  }
}

/** After the person passed a check: the page may reload or move on. Wait for it to settle, then read
 *  the form again (up to ~20 seconds). */
/** A cookie notice over the page is accepted first, with the mouse, as a person would: it hides
 *  buttons and swallows clicks. Up to three in a row (some sites stack two). Returns how many were
 *  pressed; never throws, and never touches anything that is not a cookie notice (see banner.js). */
async function dismissBanner(page, say) {
  let pressed = 0;
  for (let i = 0; i < 3; i++) {
    let b = null;
    try { b = await page.fnValue(BANNER); } catch { return pressed; }
    if (!b) return pressed;
    if (say) await say("step_completed", { step: 0, label: `Accepting the cookie notice: ${b.text}` }).catch(() => {});
    try { await page.click(b.selector, "first"); }
    catch { try { await page.clickScript(b.selector, 0); } catch { return pressed; } }
    pressed += 1;
    await page.sleep(700); // it slides away, or a second one comes up
  }
  return pressed;
}
async function afterCheck(page) {
  let scan = null;
  for (let i = 0; i < 40; i++) {
    await page.sleep(500);
    try {
      scan = await page.fnValue(SCAN);
      if (!BLOCK_TITLE.test(scan.title || "") && scan.controls.length) break;
    } catch { /* the page is reloading: look again */ }
  }
  if (!scan) throw out("failed", "The page did not come back after the check.");
  await page.sleep(500);
  return scan;
}

/** After the page complained: read the form again and name what is required and was never filled in. */
async function missingNow(page, filled) {
  let scan;
  try { scan = await page.fnValue(SCAN); } catch { return []; }
  const controls = rules.controlsFrom(scan);
  return controls
    .filter((c) => c.required && c.kind !== "captcha" && !filled.has(c.name) && c.kind !== "file")
    .map((c) => ({ kind: c.kind === "declaration" ? "declaration" : "answer", field: c.name, question: c.label,
      reason: "The form asked for this and it could not be filled in.", ...(c.options.length ? { options: c.options } : {}) }));
}

/** Mark the button that sends the application (submit_button.js). Its words, or null. */
async function findSubmit(page, sys) {
  try { return await page.ev(`(${SUBMIT})(${JSON.stringify([sys.submit || "", rules.submitSelector(rules.GENERIC)])})`); } catch { return null; }
}

/** The part of the page's words with the employer's confirmation in it (the server checks it again). */
function around(text, proof) {
  const i = text.toLowerCase().indexOf(String(proof).toLowerCase());
  return i < 0 ? text.slice(0, 3000) : text.slice(Math.max(0, i - 200), i + 2700);
}

async function wantsNext(page, sys) {
  if (await findSubmit(page, sys)) return false;
  return page.visible(rules.nextSelector(sys));
}

async function goNext(page, sys) {
  const before = (await page.state()).len;
  try { await page.click(rules.nextSelector(sys), "first"); }
  catch { throw out("failed", "The form's next step could not be opened."); }
  for (let i = 0; i < 20; i++) {
    await page.sleep(300);
    try { if ((await page.state()).len !== before) break; } catch { /* navigating */ }
  }
  await page.sleep(500);
}

async function fill(page, c, job, values) {
  if (c.kind === "file") {
    const doc = c.name === "resume" || c.name === "cv" ? job.documents && job.documents.resume
      : c.name === "cover_letter" ? job.documents && job.documents.cover_letter : null;
    if (!doc) return null;
    const bytes = Buffer.from(doc.b64, "base64");
    if (bytes.length > rules.MAX_DOCUMENT_BYTES) throw out("failed", `'${doc.name}' is too large to upload.`);
    const sha = crypto.createHash("sha256").update(bytes).digest("hex");
    if (doc.sha256 && doc.sha256 !== sha) throw out("failed", "A document did not match what the server prepared.");
    try { await page.setFile(c.selector, doc.name, bytes); }
    catch { throw out("failed", `'${c.label}' could not be filled in.`); }
    return { document: { name: doc.name, bytes: bytes.length, sha256: sha } };
  }
  const value = values[c.name];
  if (value == null || value === "") return null;
  const bad = () => out("failed", `'${c.label}' has no choice matching your answer.`);
  try {
    if (c.ctl === "text") {
      let v = String(value);
      if (c.itype === "date" || c.itype === "datetext") {
        v = rules.aDate(v, new Date().toISOString().slice(0, 10));
        if (!v) throw out("failed", `'${c.label}' needs a date.`);
        if (c.itype === "date") { await page.setDate(c.selector, v); return {}; }
        if (!(await typeDate(page, c.selector, v))) throw out("failed", `'${c.label}' needs a date.`);
        return {};
      }
      if (c.itype === "number") v = v.replace(/[^0-9.\-]/g, "");
      // a link box wants a full address
      if ((c.itype === "url" || /linkedin|github|website|portfolio/i.test(c.name)) && /^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(v)) v = `https://${v}`;
      try { await page.type(c.selector, v); }
      catch { if (!(await page.call("setValue", c.selector, v))) throw new Error("not filled"); } // another way
    } else if (c.ctl === "select") {
      const i = rules.pick(c.options, value);
      if (i == null) throw bad();
      await page.select(c.selector, c.options[i]);
    } else if (c.ctl === "combo") {
      await chooseInCombo(page, c, String(value), bad);
    } else if (c.ctl === "single") {
      if (["yes", "true", "agree", "i agree", "accept", "i accept", "1"].includes(rules.norm(value))) {
        if (!(await page.call("checked", c.selector, 0))) await page.click(c.selector, "first").catch(() => page.clickScript(c.selector, 0));
      }
    } else if (c.ctl === "buttons") {
      const i = rules.pick(c.options, value);
      if (i == null) throw bad();
      await page.click(c.selector, "first", c.options[i]);
    } else if (c.ctl === "group") {
      const wanted = c.multi ? String(value).split(";").map((s) => s.trim()) : [String(value)];
      for (const w of wanted) {
        const i = rules.pick(c.options, w);
        if (i == null) throw bad();
        if (!(await page.call("checked", c.selector, i))) {
          await page.click(c.selector, i).catch(() => page.clickScript(c.selector, i));
        }
      }
    }
  } catch (e) {
    if (e instanceof Stop) throw e;
    throw out("failed", `'${c.label}' could not be filled in.`);
  }
  return {};
}

/** Put a date in a text box with a calendar behind it. The box says what it took: a date it did not
 *  keep is tried in the other common ways of writing it. */
async function typeDate(page, sel, iso) {
  const [y, m, d] = iso.split("-");
  for (const text of [`${m}/${d}/${y}`, iso, Number(d) > 12 ? `${d}/${m}/${y}` : ""]) {
    if (!text) continue;
    await page.type(sel, text);
    await page.press("Enter");
    await page.press("Escape");
    await page.ev(`document.querySelector(${JSON.stringify(sel)}).blur()`);
    await page.sleep(250);
    if (String((await page.call("value", sel)) || "").trim()) return true;
  }
  return false;
}

/** The choices a script-drawn list shows, waited for: some ask a server for them. */
async function listed(page) {
  let texts = [];
  for (let i = 0; i < 10; i++) {
    await page.sleep(250);
    texts = await page.call("optionTexts", OPTIONS);
    if (texts.length && !texts.every((t) => /loading|searching/i.test(t))) return texts;
  }
  return texts;
}

async function chooseInCombo(page, c, value, bad) {
  // a place is looked for by its city; an answer typing does not find is looked for in the whole list
  const place = ["location", "country"].includes(c.name) || /\b(city|location)\b/i.test(c.label);
  const tries = [value.slice(0, 60)];
  if (place && value.includes(",")) tries.push(value.split(",")[0]);
  tries.push("");
  for (const text of tries) {
    await page.click(c.selector, "first");
    await page.type(c.selector, text);
    const texts = await listed(page);
    let i = rules.pick(texts, value);
    if (i == null && place) i = rules.pickPlace(texts, value);
    if (i != null) { await page.click(OPTIONS, i); return; }
  }
  await page.press("Escape");
  throw bad();
}

module.exports = { runJob, CLOSED, LOGIN, SPAM };
