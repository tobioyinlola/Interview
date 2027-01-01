"use strict";
// Carries one application out in the visible workspace: reads the form, fills it screen by screen
// from the candidate's answers, hands anything it cannot honestly answer back, checks the form,
// asks the server for the final go-ahead, presses submit and waits for the employer's own proof.
//
// It never invents an answer, never gets round a CAPTCHA or a sign-in, and never reports success
// without the confirmation text or address of the employer (the server checks that again).
const crypto = require("node:crypto");
const rules = require("./rules");
const { judge, writes, compact } = require("./judge");
const hands = require("./hands");
const fs = require("node:fs");
const path = require("node:path");

const read = (f) => fs.readFileSync(path.join(__dirname, f), "utf8");
const SCAN = read("scan_form.js");
const VALIDATE = read("validate_form.js");
const BANNER = read("banner.js");
const SUBMIT = read("submit_button.js"); // which button sends the application (the server's own)
const SUBMIT_AT = "[data-im-submit]";

const CLOSED = /no longer (accepting|available|open)|position (has been |is )?(filled|closed)|job (is |has been )?(closed|removed)|this (job|position|role) (is|has been) (closed|filled)|page (you are looking for )?(was )?not found|404|\b(job|position|role|posting|vacancy)( you (requested|are looking for))? (was |is |could )?not (be )?found|no longer exists/i;
const BLOCK_TITLE = /just a moment|access denied|attention required|are you a robot/i;
const LOGIN = /\b(sign in|log in|create an account) to (apply|continue)\b/i;
const NOT_FORMS = /recaptcha|hcaptcha|turnstile|challenges\.cloudflare|arkoselabs|funcaptcha|google\.com\/maps|youtube|doubleclick|googletagmanager/i;
const SUBMIT_MS = 40_000;
const MAX_REVEALS = 4; // how often answering may open further questions on one screen
const MAX_BACK = 2; // times a form may send the reader back to an earlier screen
const QUIET_MS = 15_000; // no request for this long after the press: the form is not sending anything

class Stop extends Error {
  constructor(outcome) { super(outcome.message || outcome.status); this.outcome = outcome; }
}
const out = (status, message, extra = {}) => new Stop({ status, message, ...extra });

async function runJob({ page, job, say, command, authorize, intervene, draft = null, now = Date.now, limits = {} }) {
  const system = rules.BY_KEY[job.ats] || rules.GENERIC;
  const submitMs = limits.submitMs || SUBMIT_MS;
  const stateMs = limits.stateMs || 10_000; // how long the page has to say how it looks
  const values = job.values || {};
  const documents = [];
  let given = 0; // when the last document went in
  const filled = new Set(); // what was actually put on the form, by name
  const placed = new Map(); // where -> { c, want }: what each box should hold
  const own = new Map(); // an answer put into one list's own words
  const held = new Map(); // what the page held when each screen was left
  let lang = "";
  let steps = 1;
  let provider = system.key;
  let pressed = false; // may the employer have it? From then on nothing is ever a plain failure
  let judged = null; // what the judge went by, for the server to judge again

  // after each checkpoint the candidate's skip or stop is looked for; never after the submit press
  const checkpoint = async (kind, data = {}) => {
    const c = await say(kind, data);
    if (kind !== "submission_started" && (c === "skip" || c === "stop")) {
      throw out("interrupted", "Interrupted", { command: c });
    }
  };

  try {
    if (page.watch) await page.watch(); // what the page is still waiting for
    await hands.ready(page);
    let scan = await page.fnValue(SCAN);
    lang = scan.lang || "";
    if (await dismissBanner(page, say)) scan = await page.fnValue(SCAN);
    // a "verify you are human" page: the person passes it, and the real form loads in its place
    if (BLOCK_TITLE.test(scan.title || "")) {
      await person("The employer's site asked for a human check.", async () => {
        const at = await page.fnValue(SCAN);
        return !BLOCK_TITLE.test(at.title || "") && at.controls.length > 0;
      });
      scan = await afterCheck(page);
    }
    scan = await intoFrame(page, scan);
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
      try { scan = await intoFrame(page, await afterCheck(page)); } catch { break; }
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

    const screens = []; // the questions of each screen gone through, to know when it did not move on
    let slow = false, corrected = false, back = 0;
    for (;;) {
      // a notice that came up late (or on this step) hides things too
      if (steps > 1 || screens.length) { if (await dismissBanner(page, say)) scan = await page.fnValue(SCAN); }
      if (scan.captcha) {
        await person("The form asks for a human check (CAPTCHA).");
        scan = await afterCheck(page);
      }
      let controls = hands.controlsFrom(scan);
      const screen = JSON.stringify(controls.map((c) => c.place).sort());
      if (screens.length && screen === screens[screens.length - 1]) {
        if (!slow) { // a slow page: give it longer and read it again once
          slow = true;
          await hands.quiet(page, 1000, 4000);
          scan = await page.fnValue(SCAN);
          continue;
        }
        // still here: put in what the screen says is missing, once
        if (corrected || !(await missingAnswered(controls))) throw out("failed", "The form did not move on to its next step.", { provider });
        corrected = true;
      } else {
        // sent back to an earlier screen: gone through again, but not for ever
        if (screens.includes(screen) && (back += 1) > MAX_BACK) throw out("failed", "The form did not move on to its next step.", { provider });
        slow = corrected = false;
        screens.push(screen);
        if (steps === 1) await checkpoint("form_discovered", { fields: controls.length, steps: 1, provider });
        controls = await answer(controls);
        // a notice that came up while the form was being filled may have swallowed some of it: accept
        // it, then put every answer in again (typing replaces, ticked boxes stay ticked)
        if (await dismissBanner(page, say)) {
          for (const c of controls) {
            if (c.kind === "file") continue;
            try { await place(c); } catch (e) { if (e instanceof Stop && e.outcome.status !== "failed") throw e; }
          }
        }
      }
      await readBack();
      let missing = await page.fnValue(VALIDATE).catch(() => []);
      if (missing.length) {
        // something came up late, or the page still wants something: answer it now, once
        await answer((await onPage()).filter((c) => !planned(c) && c.kind !== "file"));
        missing = await page.fnValue(VALIDATE).catch(() => []);
        if (missing.length && (await missingAnswered(controls, missing))) missing = await page.fnValue(VALIDATE).catch(() => []);
      }
      if (missing.length) throw out("failed", `The form still needs '${missing[0]}', which cannot be filled.`, { provider });
      if (screens.length < rules.MAX_STEPS + MAX_BACK && !(await findSubmit(page, sys)) && (await hands.findNext(page, sys))) {
        await checkpoint("step_completed", { step: steps });
        if (!(await hands.goNext(page, sys))) throw out("failed", "The form's next step could not be opened.");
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
    // a question that came up after the rest was done; then what is really on the page, last of all
    const late = (await onPage()).filter((c) => !planned(c) && c.kind !== "file");
    if (late.some((c) => c.required && !filled.has(c.name))) await answer(late);
    // many pages read the CV and write over the boxes about a second later
    if (documents.length) await page.sleep(Math.max(0, given + 2500 - Date.now()));
    await readBack();
    for (let retried = false; ; retried = true) {
      const { got, st } = await pressAndWait(sys);
      if (got.outcome === "confirmed") {
        return { status: "confirmed", provider, evidence: around(st.text, got.evidence), url: st.url, before_url: judged.before.url,
          steps, documents, sent: record(), message: got.evidence, pressed, seen: judged };
      }
      // the form is gone with it: there is nothing to correct
      if (got.why === "declined") throw out("failed", `The employer's site did not take it: ${got.evidence}`);
      // refused, and it is certain that nothing arrived: it can be put right and pressed again
      if (!retried && (await lostFiles(got.evidence))) { await readBack(); continue; }
      let left = await missingNow(page, filled);
      if (left.length && !retried) {
        // the page names questions it did not mark as required: answer them once and press again
        left = await written(left);
        if (!left.length) {
          for (const c of await onPage()) {
            if (filled.has(c.name) || c.kind === "file" || !values[c.name]) continue;
            if (await place(c)) filled.add(c.name);
          }
          await readBack();
          continue;
        }
      }
      if (left.length) {
        throw out("needs_input", "The form still asks for something that has not been answered.", { need: left.slice(0, 20) });
      }
      throw out("failed", got.evidence ? `The form did not accept it: ${got.evidence.slice(0, 160)}` : "The form refused the application as filled in.");
    }
  } catch (e) {
    const rest = { provider, steps, documents, sent: pressed ? record() : [], pressed, ...(judged ? { seen: judged } : {}) };
    if (e instanceof Stop) return { ...rest, ...e.outcome };
    if (pressed) return { ...rest, status: "ambiguous", message: "The page stopped answering after the button was pressed." };
    return { ...rest, status: "failed", message: "The form could not be carried out here." };
  }

  async function onPage() { return hands.controlsFrom(await page.fnValue(SCAN)); }

  /** What was put in this control, found again by its place or its address. */
  function planned(c) {
    if (placed.has(c.place)) return placed.get(c.place).want;
    for (const p of placed.values()) if (p.c.selector === c.selector && p.c.ctl === c.ctl) return p.want;
    return null;
  }
  function record() { return [...held.values()].slice(0, 300); }

  /** Put the answer for one control on the form, and remember what it should now hold. A box that
   *  need not be filled and will not take its answer never stops the application. */
  async function place(c, again = false) {
    // a page that drew its form again (after reading the CV) has another box in its place
    const found = async () => {
      if (c.kind === "file" || await page.call("count", c.selector).catch(() => 1)) return;
      const same = (await onPage().catch(() => [])).find((x) => x.place === c.place);
      if (same) Object.assign(c, { selector: same.selector, parts: same.parts, itype: same.itype });
    };
    const go = async () => (await found(), fill(page, c, job, own.has(c.place) ? { ...values, [c.name]: own.get(c.place) } : values,
      { lang, again, dialled: [...placed.values()].some((p) => p.c.dial) }));
    let done;
    try {
      try { done = await go(); }
      catch (e) {
        // a cookie notice that came up while the form was being filled covers the box: accept it
        // (with the mouse) and try this one again
        if (!(e instanceof Stop) || e.outcome.status !== "failed" || !(await dismissBanner(page, say))) throw e;
        done = await go();
      }
    } catch (e) {
      if (!(e instanceof Stop) || e.outcome.status !== "failed") throw e;
      if (e.outcome.choices && !own.has(c.place)) {
        // the list says it in its own words: choose the one that means the same
        const options = hands.shortlist(c.every && c.every.length ? c.every : await hands.openChoices(page, c), String(values[c.name] || ""));
        const q = { ...rules.question(c), options, reason: "None of its choices matches your answer" };
        const mine = {};
        const left = options.length ? await written([q], mine) : [q];
        if (!left.length) { own.set(c.place, mine[c.name]); return place(c, again); }
        if (c.required && options.length) throw out("needs_input", "The form asks something that has not been answered.", { need: [q], provider });
      }
      if (c.required || c.kind === "file") throw e;
      return null;
    }
    if (done) placed.set(c.place, { c, want: done.want });
    return done;
  }

  /** Answer what is on this screen, and what answering it opens ("If yes, ..."). Documents go first:
   *  many sites read the CV and write over the boxes with what they made of it. */
  async function answer(controls) {
    const met = new Set();
    let now = controls;
    for (let i = 0; i <= MAX_REVEALS && now.length; i++) {
      await decide(now);
      for (const c of [...now].sort((a, b) => (a.kind !== "file") - (b.kind !== "file"))) {
        const done = await place(c);
        if (!done) continue;
        filled.add(c.name);
        if (done.document) {
          documents.push(done.document);
          given = Date.now();
          await checkpoint("document_uploaded", { name: done.document.name, role: c.name });
        } else await checkpoint("field_completed", { field: c.name, label: c.label, field_kind: c.kind });
      }
      for (const c of now) { met.add(c.place); met.add(`${c.selector} ${c.ctl}`); }
      if (i) controls = controls.concat(now);
      await hands.quiet(page, 60, 600);
      now = (await onPage()).filter((c) => !met.has(c.place) && !met.has(`${c.selector} ${c.ctl}`));
    }
    return controls;
  }

  /** Find an answer for each of these questions, before any of them is typed. */
  async function decide(controls) {
    for (const c of controls) {
      const have = ["resume", "cv"].includes(c.name) || (c.name === "cover_letter" && job.documents && job.documents.cover_letter);
      if (c.kind === "file" && c.required && !have) throw out("handed_over", `The form asks for a file only you can add: '${c.label}'.`, { provider });
      // what a list offers has to be seen before it can be answered
      if (c.ctl === "combo" && !c.options.length && !values[c.name] && !c.dial) await hands.openChoices(page, c);
    }
    const ask = controls.filter((c) => !c.dial && c.kind !== "captcha");
    // "Current role" is ticked: the end date of that job is not asked for any more
    const now = ask.filter((c) => /^(this is my |my )?current (role|job|position)$|^(i )?(currently|still) work/i.test(c.label));
    const ends = ask.filter((c) => c.required && /^end( date)?( month| year)?$/i.test(c.label));
    // it need not be ticked, so it is asked first: what follows depends on it
    if (ends.length) await written(now.filter((c) => !values[c.name]).map(question));
    if (now.some((c) => /^(yes|true)$/i.test(String(values[c.name] || "")))) for (const c of ends) c.required = false;
    // a detail on file that is not plainly one of the form's choices: the server says which it is
    for (const c of ask) {
      if (c.kind === "choice" && c.every.length && values[c.name]
        && (c.multi ? String(values[c.name]).split(";") : [String(values[c.name])]).some((v) => rules.pick(c.every, v) == null)) delete values[c.name];
    }
    let need = ask.filter((c) => c.required && c.kind !== "file" && !values[c.name]).map(question);
    if (need.length) need = await written(need);
    if (need.length) {
      throw out("needs_input", "The form asks something that has not been answered.",
        { need: need.slice(0, 20).map((q) => ({ ...q, reason: "The form asks this and you have not answered it yet." })), provider });
    }
    // every field the candidate's CV and answers can honestly fill, the optional ones too; what
    // nothing can answer stays empty
    const open = ask.filter((c) => !c.required && !values[c.name] && c.name !== "cover_letter" && c.kind !== "file");
    if (open.length) await written(open.map(question));
  }

  /** A question for the server, with the choices worth showing of a very long list. */
  function question(c) { return { ...rules.question(c), options: c.kind === "choice" ? hands.shortlist(c.every.length ? c.every : c.options, "", rules.MAX_OPTIONS) : [] }; }

  /** The page still wants something: ask again for those questions and fill them. False when nothing
   *  changed. */
  async function missingAnswered(controls, names = null) {
    const n = rules.norm;
    const missing = names || (await page.fnValue(VALIDATE).catch(() => []));
    const want = controls.filter((c) => c.kind !== "file" && missing.some((m) => n(c.label).includes(n(m)) || n(m).includes(n(c.label))));
    if (!want.length) return false;
    for (const c of want) delete values[c.name];
    const left = await written(want.map(question));
    if (left.length) return false;
    for (const c of want) if (values[c.name] && (await place(c))) filled.add(c.name);
    return true;
  }

  /** Read the page and compare it with what was put in: anything else is put in once more, and if the
   *  page still holds something else, the application is not sent. */
  async function readBack() {
    for (const again of [false, true]) {
      await hands.quiet(page, 150, 1200);
      const now = await onPage();
      const got = await hands.look(page, now, documents.map((x) => x.name));
      let wrong = now.filter((c, i) => planned(c) && hands.agrees(c, planned(c), got[i]) === false);
      // an empty box that need not be filled stops nothing
      if (again) wrong = wrong.filter((c) => c.required || c.kind === "file" || hands.held(c, got[now.indexOf(c)]));
      // one that will not hold the answer, and need not be filled, is left empty
      if (again) for (const c of [...wrong]) {
        if (c.required || c.kind === "file" || !(await hands.clear(page, c))) continue;
        wrong = wrong.filter((x) => x !== c);
        Object.assign(got[now.indexOf(c)], { value: "", chosen: [] });
        for (const [k, p] of placed) if (p.c === c || k === c.place) placed.set(k, { c, want: {} });
      }
      if (!wrong.length) {
        now.forEach((c, i) => {
          const text = hands.held(c, got[i]);
          if (text) held.set(`${steps} ${c.place}`, { field: c.name, label: c.label.slice(0, 300), value: text.slice(0, 4000), step: steps });
        });
        return;
      }
      if (again) throw out("failed", `The page would not keep the right answer in '${wrong[0].label}', so nothing was sent.`, { provider });
      for (const c of wrong) await place(c, c.kind !== "file"); // a lost document is given once more
    }
  }

  /** A document the page dropped along the way, or says it has not got although its box looks
   *  filled, is given again. True when one was. */
  async function lostFiles(said) {
    const files = (await onPage()).filter((c) => c.kind === "file");
    const got = files.length ? await hands.look(page, files, documents.map((x) => x.name)) : [];
    const gone = files.filter((c, i) => planned(c) && (hands.agrees(c, planned(c), got[i]) === false || hands.wantsFile(said, c.label)));
    for (const c of gone) await place(c);
    return gone.length > 0;
  }

  /** A frozen page never answers: do not wait for it for ever. */
  function soon(answer) {
    let timer;
    const limit = new Promise((_r, no) => { timer = setTimeout(() => no(new Error("no answer")), stateMs); });
    return Promise.race([answer, limit]).finally(() => clearTimeout(timer));
  }

  /** Press the application's own button, once, and find out what became of it (judge.js). Comes back
   *  with "confirmed" or "refused"; anything else ends the application here. */
  async function pressAndWait(sys) {
    let first = null;
    for (let i = 0; i < 5 && !first; i++) {
      try { first = await soon(page.state()); } catch { await page.sleep(500); }
    }
    if (!first) throw out("failed", "The form could not be carried out here."); // nothing to compare with
    if (page.watch) await page.watch();
    // the application's own button, in its form: never a cookie notice's or a newsletter's
    try {
      if (!(await findSubmit(page, sys))) throw new Error("no button");
      await page.click(SUBMIT_AT, "first");
      pressed = true;
    } catch (e) {
      // when in doubt the press happened
      pressed = Boolean(e && e.pressed) || writes((page.sent && (await page.sent())) || []).length > 0;
      if (!pressed) throw out("failed", "The form's submit button could not be pressed.");
    }
    let before = first;
    let last = null;
    let t0 = now();
    for (;;) {
      await page.sleep(500);
      const late = now() - t0 >= submitMs;
      let st = null;
      try { st = await soon(page.state()); } catch { /* the page is moving: look again */ }
      if (st) {
        const sent = page.sent ? await page.sent() : null;
        judged = { ...compact(first, st), requests: sent && writes(sent).slice(-40) };
        const quiet = Boolean(sent) && !writes(sent).length && now() - t0 >= QUIET_MS;
        const got = judge(before, st, sent, { final: late || quiet });
        if (got.outcome === "confirmed") return { got, st };
        // a page still changing can look like a refusal for a moment: it has to say it twice
        const sure = late || (last && last.outcome === got.outcome && now() - t0 >= 1500);
        last = got;
        if (sure && got.outcome === "refused") { pressed = false; return { got, st }; }
        if (sure && got.outcome === "human_check") {
          pressed = !got.clear;
          if (got.why === "flagged") {
            throw out(pressed ? "ambiguous" : "handed_over", "The employer's site took this for an automated application.");
          }
          await person(got.why === "code" ? "The employer's site asks for a code it sent you." : "The form asks for a human check (CAPTCHA) before it sends.",
            async () => judge(before, await page.state(), page.sent ? await page.sent() : null).outcome === "confirmed");
          pressed = true; // the person passed it, or pressed the button themselves
          before = { ...before, text: `${before.text}\n${got.evidence}`, challenge: true };
          last = null;
          t0 = now();
          continue;
        }
      }
      if (late) {
        throw out("ambiguous", last && last.why === "already" ? `The employer's page says: ${last.evidence.slice(0, 160)}`
          : "The form did not show a confirmation in time.");
      }
    }
  }

  /** Ask the server for the answers to these questions: the person's own, or written from the CV.
   *  Returns the questions still without an answer. */
  async function written(need, into = values) {
    if (!draft) return need;
    const got = {};
    for (let i = 0; i < need.length; i += 20) { // what one call takes
      const some = need.slice(i, i + 20).map(({ reason, ...q }) => ({
        ...q, question: q.question.slice(0, 400), options: q.options || [],
        ...(q.key ? { key: q.key.slice(0, 200) } : {}),
        ...(q.section ? { section: q.section.slice(0, 300) } : {}), ...(q.help ? { help: q.help.slice(0, 600) } : {}),
      }));
      try { Object.assign(got, await draft(some)); } catch { /* these stay unanswered */ }
    }
    for (const n of need) {
      const v = got[n.field];
      if (typeof v === "string" && v.trim()) into[n.field] = v;
    }
    const left = need.filter((n) => !into[n.field]);
    if (left.length < need.length) await checkpoint("answers_written", { count: need.length - left.length });
    return left;
  }

  /** A check only a person can pass: they are looking at the window, so ask them to do it. `passed`
   *  says when the page shows it is done, so they need not say so themselves. */
  async function person(reason, passed) {
    let over = false;
    const until = passed && new Promise((resolve) => {
      (async () => {
        while (!over) {
          await page.sleep(1000);
          if (!over && (await passed().catch(() => false))) return resolve();
        }
      })();
    });
    let answer;
    try { answer = await intervene(reason, until); } finally { over = true; }
    if (answer === "continue") return;
    // the page may have it already: then only the employer can say
    if (pressed) throw out("ambiguous", reason);
    throw out(answer === "stop" ? "interrupted" : "handed_over", reason, answer === "stop" ? { command: "stop" } : answer === "away" ? { away: true } : {});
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
    await hands.quiet(page, 250, 900); // it slides away, or a second one comes up
  }
  return pressed;
}
async function afterCheck(page) {
  let scan = null;
  for (let i = 0; i < 40; i++) {
    await hands.ready(page);
    try {
      scan = await page.fnValue(SCAN);
      if (!BLOCK_TITLE.test(scan.title || "") && scan.controls.length) break;
    } catch { /* the page is reloading: look again */ }
    await page.sleep(500);
  }
  if (!scan) throw out("failed", "The page did not come back after the check.");
  return scan;
}

/** A career page that shows its hiring system's form in a frame: the frame's own address is opened
 *  when it has one; a frame that is nothing by itself is worked in where it stands. */
async function intoFrame(page, scan) {
  if (!page.frames || scan.upload || scan.controls.length >= 4) return scan;
  const good = (s) => s.upload || s.controls.length >= 3;
  let shown = [];
  try {
    shown = await page.ev(`[...document.querySelectorAll('iframe')].filter(f => f.getBoundingClientRect().height > 80).map(f => f.src)`);
    for (const f of (await page.frames()).filter((x) => !NOT_FORMS.test(x.url)).slice(0, 7)) {
      page.enter(f.id);
      const got = await page.fnValue(SCAN).catch(() => null);
      if (got && good(got)) return got;
      page.enter(null);
    }
    const here = await page.url();
    for (const src of shown.filter((x) => /^https:/i.test(x) && !NOT_FORMS.test(x)).slice(0, 3)) {
      await page.ev(`location.assign(${JSON.stringify(src)})`);
      const got = await afterCheck(page).catch(() => null);
      if (got && good(got)) return got;
      await page.ev(`location.assign(${JSON.stringify(here)})`);
      await afterCheck(page).catch(() => null);
    }
  } catch { page.enter(null); }
  return scan;
}

/** After the page complained: read the form again and name what is required and was never filled in. */
async function missingNow(page, filled) {
  let scan;
  try { scan = await page.fnValue(SCAN); } catch { return []; }
  const controls = rules.controlsFrom(scan);
  return controls
    .filter((c) => c.required && c.kind !== "captcha" && !filled.has(c.name) && c.kind !== "file")
    .map((c) => ({ ...rules.question(c), reason: "The form asked for this and it could not be filled in." }));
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

/** Put the answer for one control on the form. null when there is none to give. */
async function fill(page, c, job, values, how) {
  const no = (message, extra) => out("failed", message, extra);
  if (c.kind === "file") {
    const have = job.documents || {};
    const pdfOnly = /\.pdf|application\/pdf/.test(c.accept) && !/doc|word|\*\/\*/.test(c.accept);
    const cv = pdfOnly && have.resume_pdf ? have.resume_pdf : have.resume;
    const doc = c.name === "resume" || c.name === "cv" ? cv
      : c.name === "cover_letter" ? job.documents && job.documents.cover_letter : null;
    if (!doc) return null;
    const bytes = Buffer.from(doc.b64, "base64");
    if (bytes.length > rules.MAX_DOCUMENT_BYTES) throw no(`'${doc.name}' is too large to upload.`);
    const sha = crypto.createHash("sha256").update(bytes).digest("hex");
    if (doc.sha256 && doc.sha256 !== sha) throw no("A document did not match what the server prepared.");
    let want;
    try { want = await hands.attach(page, c, doc.name, bytes, doc.b64); }
    catch (e) {
      if (!c.required && c.name === "cover_letter") return null; // the application goes without it
      throw no(e instanceof hands.Wrong ? e.message : `'${c.label}' could not be filled in.`);
    }
    return { want, document: { name: doc.name, bytes: bytes.length, sha256: sha } };
  }
  const value = c.dial ? values.phone || values.country : values[c.name];
  if (value == null || value === "") return null;
  // to be contacted about other things is the person's own choice
  if (c.ctl === "single" && !c.required && hands.MARKETING.test(c.label)) return null;
  try { return { want: await hands.put(page, c, String(value), values, how) }; }
  catch (e) {
    if (e instanceof hands.NoChoice) throw no(`'${c.label}' has no choice matching your answer.`, { choices: true });
    throw no(e instanceof hands.Wrong ? e.message : `'${c.label}' could not be filled in.`);
  }
}

module.exports = { runJob, CLOSED, LOGIN };
