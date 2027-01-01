"use strict";
// Puts answers on an employer's form and reads them back: the same work as the server's formfill.py,
// on the page in front of the person. What was put in a box is remembered as a "want"; just before
// the application is sent the page is read again (verify_form.js) and compared with it.
const fs = require("node:fs");
const path = require("node:path");
const rules = require("./rules");

const read = (f) => fs.readFileSync(path.join(__dirname, f), "utf8");
const VERIFY = read("verify_form.js");
const CHOICES = read("choices.js");
const SETTLE = read("settle_form.js");
const NEXT = read("next_button.js");
const NEXT_AT = "[data-im-next]";
const READY_MS = 15_000;
const UPLOAD_MS = 40_000;
const AWAKE_MS = 12_000; // the longest wait for a file box to be able to take a file
const js = JSON.stringify;

// Agreeing to be contacted about other things is the person's own choice: left unticked.
const MARKETING = /(future|other|similar) (\w+ )?(job|role|opportunit|position|opening|vacanc|career)|newsletter|marketing|talent (pool|community|network)|job alerts?|promotion|(keep|retain|store|hold) (my|your) (\w+ )?(data|details|information|application|cv|resume)[^.]{0,60}(month|year|future|longer)/i;

/** The scan turned into controls (rules.js), with what else the scan said about each. */
function controlsFrom(scan) {
  const list = rules.controlsFrom(scan);
  list.forEach((c, i) => {
    const r = scan.controls[i];
    Object.assign(c, { key: r.key, itype: r.type || "", every: r.options.filter(Boolean), accept: r.accept || "", section: r.section || "",
      entry: r.entry || 0, maxlength: r.maxlength || null, maxwords: r.maxwords || null, pickMin: r.pickMin || null, pickMax: r.pickMax || null,
      order: r.order || "", sep: r.sep || "", parts: r.parts || [], dial: !!r.dial });
    if (c.ctl === "group" || c.ctl === "buttons") c.multi = !!r.multi;
    if (c.kind === "choice" && ["phone", "email", "first_name", "last_name", "name"].includes(c.name)) c.name = ["phone", "email", "name"].includes(c.key) ? `q_${c.key}` : c.key;
    if (c.dial) c.name = "phone_country";
    c.place = js([c.label, c.section, c.entry, c.ctl]);
  });
  return list;
}

// ------------------------------------------------------------------ waiting for real things

/** Until the page has stopped changing. Never throws. */
async function quiet(page, ms = 120, most = 1500) {
  try { return await page.ev(`(${SETTLE})(${js({ quiet: ms, max: most })})`); }
  catch { await page.sleep(100); return null; }
}

/** Until the page has drawn its form, or has settled without one. */
async function ready(page) {
  const began = Date.now();
  let first = 0, still = 0;
  while (Date.now() - began < READY_MS) {
    const s = await quiet(page, 200, 1200);
    const t = Date.now();
    const calm = !!s && !s.loading && s.ready !== "loading" && !(await page.busy(4000));
    if (s && s.controls) {
      first = first || t;
      if (calm || t - first > 2500) return;
    } else if (calm && s.ready === "complete" && (s.said > 40 || s.frames)) {
      still = still || t;
      if (t - still > 1200) return;
    } else still = 0;
  }
}

async function findNext(page, sys) {
  try { return await page.ev(`(${NEXT})(${js([sys.next || "", rules.nextSelector(rules.GENERIC)])})`); } catch { return null; }
}

/** Press the form's "next" and wait until the next screen is drawn. False when it cannot be pressed. */
async function goNext(page, sys) {
  const sign = (s) => s && [s.url, s.controls, s.said].join("|");
  const before = sign(await quiet(page, 60, 400));
  try {
    if (!(await findNext(page, sys))) return false;
    await page.click(NEXT_AT, "first");
  } catch { return false; }
  const end = Date.now() + 6000;
  while (Date.now() < end) {
    const s = await quiet(page, 80, 600);
    if (s && sign(s) !== before) break;
  }
  await ready(page);
  return true;
}

// ------------------------------------------------------------------ words, dates, lengths

function cut(text, most, words) {
  const ends = (t) => [...t.matchAll(/[.!?](?=\s|$)/g)].map((m) => m.index + 1).pop() || 0;
  if (words && text.trim().split(/\s+/).length > words) {
    text = text.trim().split(/\s+/).slice(0, words).join(" ");
    if (ends(text) > text.length * 0.6) text = text.slice(0, ends(text));
  }
  if (most && text.length > most) {
    text = text.slice(0, most);
    if (ends(text) > most * 0.6) return text.slice(0, ends(text));
    text = text.includes(" ") ? text.replace(/\s+\S*$/, "").replace(/[ ,;:-]+$/, "") : text;
  }
  return text;
}
const MONTHS = [["jan", "ene", "gen", "sty"], ["feb", "fév", "fev", "lut"], ["mar", "mär", "maa", "mrz"], ["apr", "avr", "abr", "kwi"],
  ["may", "mai", "mag", "mei", "maj"], ["jun", "juin", "giu", "cze"], ["jul", "juil", "lug", "lip"], ["aug", "aoû", "aou", "ago", "sie"],
  ["sep", "set", "wrz"], ["oct", "okt", "out", "ott", "paź"], ["nov", "lis"], ["dec", "déc", "dez", "dic", "gru"]];
const monthOf = (w) => 1 + MONTHS.findIndex((m) => m.some((x) => String(w).toLowerCase().startsWith(x)));
const pad = (n, k = 2) => String(n).padStart(k, "0");

function monthYear(value) {
  const v = String(value).trim();
  let m, y, mo;
  if ((m = v.match(/^(\d{4})[-/.](\d{1,2})$/))) [y, mo] = [+m[1], +m[2]];
  else if ((m = v.match(/^(\d{1,2})[-/. ](\d{4})$/))) [y, mo] = [+m[2], +m[1]];
  else if ((m = v.match(/^([^\W\d]{3,}|\p{L}{3,})\.?,?\s+(\d{4})$/u))) [y, mo] = [+m[2], monthOf(m[1])];
  else return "";
  return mo >= 1 && mo <= 12 ? `${pad(y, 4)}-${pad(mo)}-01` : "";
}

/** The date a box shows, as yyyy-mm-dd: its own pattern first, then words. "" when unsure. */
function readDate(text, order) {
  const t = String(text).trim();
  const nums = (t.match(/\d+/g) || []).map(Number);
  const word = (t.match(/\p{L}{3,}/gu) || []).map(monthOf).find(Boolean) || 0;
  let y = nums.find((n) => n > 31) || 0;
  const rest = nums.filter((n) => n !== y);
  if (word) return y ? `${pad(y, 4)}-${pad(word)}-${pad(rest[0] || 1)}` : "";
  if (nums.length === 2 && y) return `${pad(y, 4)}-${pad(rest[0])}-01`;
  if (nums.length !== 3) return "";
  let m, d;
  if (nums[0] > 31) [y, m, d] = nums;
  else { y = nums[2] < 100 ? nums[2] + 2000 : nums[2]; [m, d] = order === "dmy" ? [nums[1], nums[0]] : [nums[0], nums[1]]; }
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

/** The ways to write a date into this box, likeliest first: the page's own pattern, else how the
 *  page's language writes dates, else the month first. */
function dateOrders(c, lang) {
  if (c.order) return [[c.order, c.sep || "/"]];
  const low = String(lang || "").toLowerCase();
  if ((low && !low.startsWith("en")) || ["en-gb", "en-au", "en-ie", "en-nz", "en-za"].includes(low)) {
    return [["dmy", ["de", "pl", "cs", "da", "fi", "nb", "no"].includes(low.slice(0, 2)) ? "." : "/"], ["ymd", "-"]];
  }
  return [["mdy", "/"], ["ymd", "-"], ["dmy", "/"]];
}
const writtenDate = (iso, order, sep) => { const [y, m, d] = iso.split("-"); return [...order].map((x) => ({ y, m, d })[x]).join(sep); };

/** The choices worth showing to a person or a model: of a long list, those nearest to the answer. */
function shortlist(options, wanted, most = 80) {
  if (options.length <= most) return [...options];
  const w = new Set(rules.norm(wanted).split(" ").filter(Boolean));
  const heads = new Set([...w].filter((x) => x.length > 3).map((x) => x.slice(0, 4)));
  const near = (o) => rules.norm(o).split(" ").reduce((n, x) => n + (w.has(x) ? 3 : 0) + (heads.has(x.slice(0, 4)) ? 1 : 0), 0);
  return options.map((o, i) => [near(o), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, most).map((x) => x[1]).sort((a, b) => a - b).map((i) => options[i]);
}

const CODES = { 234: "Nigeria", 233: "Ghana", 254: "Kenya", 256: "Uganda", 255: "Tanzania", 250: "Rwanda", 251: "Ethiopia", 27: "South Africa",
  20: "Egypt", 212: "Morocco", 237: "Cameroon", 221: "Senegal", 260: "Zambia", 263: "Zimbabwe", 44: "United Kingdom", 353: "Ireland",
  351: "Portugal", 49: "Germany", 33: "France", 31: "Netherlands", 34: "Spain", 39: "Italy", 46: "Sweden", 47: "Norway", 45: "Denmark",
  43: "Austria", 32: "Belgium", 41: "Switzerland", 48: "Poland", 61: "Australia", 91: "India", 971: "United Arab Emirates", 55: "Brazil",
  1: "United States" };
const digitsOf = (t) => String(t || "").replace(/\D/g, "");
function dialCode(number) {
  if (!String(number || "").replace(/[^0-9+]/g, "").startsWith("+")) return "";
  const d = digitsOf(number);
  return [3, 2, 1].map((n) => d.slice(0, n)).find((x) => CODES[x]) || "";
}
function dialChoice(options, number, country) {
  const code = dialCode(number);
  const name = code && code !== "1" ? CODES[code] : country || CODES[code] || "";
  if (code) {
    const same = options.map((o, i) => (new RegExp(`\\+\\s?${code}(?!\\d)`).test(o) ? i : -1)).filter((i) => i >= 0);
    const named = same.filter((i) => name && rules.norm(options[i]).includes(rules.norm(name)));
    if (same.length) return named.length ? named[0] : same[0];
  }
  return name ? rules.pick(options, name) : null;
}

// ------------------------------------------------------------------ lists drawn by script

class NoChoice extends Error {}

async function peek(page, c, scroll = "") {
  try { return await page.ev(`(${CHOICES})(${js({ selector: c.selector, scroll })})`); }
  catch { return { options: [], busy: true, more: false, open: false, scrolls: false }; }
}

async function waitList(page, c, most, match = null) {
  const end = Date.now() + most;
  let last = null, since = Date.now();
  for (;;) {
    const got = await peek(page, c);
    if (match && match(got.options)) return got.options;
    const t = Date.now();
    if (!last || js(got.options) !== js(last)) { last = got.options; since = t; }
    const waiting = got.busy || (await page.busy(4000));
    if (got.none && !waiting && t - since > 600) return got.options;
    if (got.options.length && !waiting && t - since > (match ? 350 : 120)) return got.options;
    if (t > end || (!got.options.length && !waiting && t - since > most * 0.6)) return got.options;
    await page.sleep(50);
  }
}

/** Every choice of a list that draws only a part of itself, looking further down it. */
async function wholeList(page, c, match = null) {
  if (!(await peek(page, c, "top")).scrolls) {
    const { options } = await peek(page, c);
    return { options, i: match ? match(options) : null };
  }
  const seen = new Set();
  const end = Date.now() + 15_000;
  while (Date.now() < end) {
    await page.sleep(20);
    const { options } = await peek(page, c);
    const i = match ? match(options) : null;
    if (i != null) return { options, i };
    const had = seen.size;
    options.forEach((o) => seen.add(o));
    const moved = await peek(page, c, "on");
    if (seen.size === had && !moved.more) break;
  }
  return { options: [...seen], i: null };
}

/** A box that shows its list only when typed in, or when the small arrow beside it is pressed: press
 *  the arrow. [] when it has none. */
async function byArrow(page, c, most, match = null) {
  if (c.itype === "listbox" || !(await peek(page, c, "arrow")).arrow) return [];
  await page.click("[data-im-arrow]", "first");
  return waitList(page, c, most, match);
}

/** Open a list drawn by script, read all it offers, close it. */
async function openChoices(page, c) {
  try {
    if (c.itype !== "listbox") await page.click(c.selector, "first");
    let options = await waitList(page, c, 1500);
    if (!options.length) options = await byArrow(page, c, 1000);
    if (options.length) { const more = (await wholeList(page, c)).options; if (more.length > options.length) options = more; }
    if (c.itype !== "listbox") { await page.press("Escape"); await page.call("blur", c.selector); }
    c.every = options;
    c.options = options.length <= rules.MAX_OPTIONS ? options : [];
    return options;
  } catch { return []; }
}

async function choose(page, c, value, country = "", dial = "") {
  for (let i = 0; i < 2; i++) {
    try { return await chooseOnce(page, c, value, country, dial); }
    catch (e) { if (e instanceof NoChoice && !e.empty) throw e; } // it moved away, or showed nothing: once more
  }
  return chooseOnce(page, c, value, country, dial);
}

async function chooseOnce(page, c, value, country, dial) {
  const place = ["location", "country"].includes(c.name) || /\b(city|location|ort|ville|ciudad)\b/i.test(c.label);
  const w = rules.norm(value);
  const exact = (o) => { const i = o.findIndex((x) => w && rules.norm(x) === w); return i < 0 ? null : i; };
  const match = (o) => {
    if (dial) return dialChoice(o, dial, country);
    let i = exact(o);
    if (i == null && place) {
      if (!value.includes(",") && country && c.name !== "country") i = rules.pickPlace(o, `${value}, ${country}`);
      if (i == null) i = rules.pickPlace(o, value);
    }
    return i == null ? rules.pick(o, value) : i;
  };
  const take = async (options, i) => { await page.click(`[data-im-opt="${i}"]`, "first"); return options[i]; };
  if (c.itype === "listbox") {
    const { options, i } = await wholeList(page, c, match);
    if (i == null) throw new NoChoice();
    return take(options, i);
  }
  await page.click(c.selector, "first");
  let options = await waitList(page, c, 500, (o) => exact(o) != null);
  if (!options.length && !place && !dial) {
    options = await byArrow(page, c, 800, (o) => exact(o) != null);
    if (options.length) { // all it has: nothing is typed to narrow it down
      const all = await wholeList(page, c, match);
      if (all.i != null) return take(all.options, all.i);
    }
  }
  let i = dial ? dialChoice(options, dial, country) : exact(options);
  if (i != null) return take(options, i);
  const tries = dial ? ["", CODES[dialCode(dial)] || country] : [value, ...(place && value.includes(",") ? [value.split(",")[0]] : []), ""];
  for (const text of tries) {
    if (!(await peek(page, c)).open) await page.click(c.selector, "first");
    const typed = await page.call("typable", c.selector); // the box itself, or the search box its list opened with
    if (text && !typed) continue;
    if (typed) await page.typeHere(typed, text.slice(0, 60));
    options = await waitList(page, c, text ? 5000 : 2500, (o) => exact(o) != null);
    if (!options.length && !text) options = await byArrow(page, c, 1000);
    i = match(options);
    if (i == null && !text) ({ options, i } = await wholeList(page, c, match));
    if (i != null) return take(options, i);
  }
  await page.press("Escape");
  throw Object.assign(new NoChoice(), { empty: !options.length });
}

// ------------------------------------------------------------------ one box at a time

class Wrong extends Error {} // said to the person as it is

async function tick(page, c, i, off = false) {
  if ((await page.call("on", c.selector, i)) !== off) return;
  await page.click(c.selector, i).catch(() => {});
  if ((await page.call("on", c.selector, i)) === off) await page.clickScript(c.selector, i);
}

async function putDate(page, c, value, lang) {
  const monthly = ["my", "ym"].includes(c.order) || c.itype === "month";
  const iso = (monthly && monthYear(value)) || rules.aDate(value, new Date().toISOString().slice(0, 10)) || monthYear(value);
  if (!iso) throw new Wrong(`'${c.label}' needs a date.`);
  const want = { kind: "date", iso, monthly, order: c.order };
  if (c.itype === "date" || c.itype === "month") { await page.setDate(c.selector, c.itype === "date" ? iso : iso.slice(0, 7)); return want; }
  if (c.itype === "dateparts") {
    const v = { y: iso.slice(0, 4), m: iso.slice(5, 7), d: iso.slice(8, 10) };
    for (const p of c.parts) {
      if (p.ctl === "text") { await page.type(p.selector, v[p.part]); continue; }
      const one = { name: c.name, label: c.label, selector: p.selector, ctl: p.ctl, itype: p.type || "", options: p.options };
      const options = p.options.length ? p.options : await openChoices(page, one);
      const hit = options.find((o) => { const n = o.match(/\d+/); return (n && +n[0] === +v[p.part]) || (p.part === "m" && monthOf(o) === +v.m); });
      if (hit == null) throw new NoChoice();
      if (p.ctl === "select") await page.select(p.selector, hit); else await choose(page, one, hit);
    }
    want.monthly = !c.parts.some((p) => p.part === "d");
    return want;
  }
  for (const [order, sep] of dateOrders(c, lang)) {
    const text = writtenDate(iso, order, sep);
    await page.type(c.selector, text);
    // moving on is what makes a calendar take the date. Never Enter: it can send the form
    await page.press("Tab");
    await page.press("Escape");
    await page.call("blur", c.selector);
    await quiet(page, 80, 400);
    const kept = String((await page.call("value", c.selector)) || "").trim();
    if (kept && (kept === text || readDate(kept, order) === iso)) { want.order = order; return want; }
  }
  throw new Wrong(`'${c.label}' needs a date.`);
}

async function putSuggested(page, c, value, country) {
  for (const text of [value, ...(value.includes(",") ? [value.split(",")[0]] : [])]) {
    await page.type(c.selector, text.slice(0, 60));
    const options = await waitList(page, c, 2000);
    let i = !value.includes(",") && country ? rules.pickPlace(options, `${value}, ${country}`) : null;
    if (i == null) i = rules.pickPlace(options, value);
    if (i == null) i = rules.pick(options, value);
    if (i != null) {
      await page.click(`[data-im-opt="${i}"]`, "first");
      await quiet(page, 80, 500);
      return { kind: "place", text: options[i], said: value };
    }
  }
  await page.type(c.selector, value);
  await page.call("blur", c.selector);
  return { kind: "place", text: value, said: value };
}

async function typeInto(page, c, v) {
  if (!(await page.call("editable", c.selector))) throw new Error("read only");
  try { await page.type(c.selector, v); }
  catch { if (!(await page.call("setValue", c.selector, v))) throw new Error("not filled"); } // another way
}

/** Put one answer on the form with real input events. Gives what the page should now hold. */
async function put(page, c, value, values, { lang = "", again = false, dialled = false } = {}) {
  const country = String(values.country || "");
  if (["date", "datetext", "dateparts", "month"].includes(c.itype)) return putDate(page, c, value, lang);
  if (c.ctl === "rich") {
    const v = cut(value, c.maxlength, c.maxwords);
    if (c.itype === "richframe") { if (!(await page.call("setRich", c.selector, v))) throw new Error("not filled"); }
    else await page.type(c.selector, v);
    return { kind: "text", text: v };
  }
  if (c.ctl === "text") {
    if (c.itype === "slider") {
      const n = Number((value.match(/-?\d+(\.\d+)?/) || [])[0]);
      if (Number.isNaN(n)) throw new Error("not a number");
      await page.call("focus", c.selector);
      await page.press("Home");
      for (let i = 0; i < 200 && Number(await page.call("attr", c.selector, "aria-valuenow")) < n; i++) await page.press("ArrowRight");
      return { kind: "number", text: value };
    }
    if (c.itype === "suggest") return putSuggested(page, c, value, country);
    if (c.itype === "number" || c.itype === "range") {
      const v = value.replace(/[^0-9.-]/g, "");
      if (c.itype === "range") await page.call("setValue", c.selector, v); else await typeInto(page, c, v);
      return { kind: "number", text: v };
    }
    if (c.itype === "tel" || c.name === "phone") {
      let v = value;
      const code = dialCode(v);
      if (code && (dialled || (c.maxlength && v.length > c.maxlength))) v = (dialled || code === "1" ? "" : "0") + digitsOf(v).slice(code.length).replace(/^0+/, "");
      await typeInto(page, c, v);
      return { kind: "digits", text: v };
    }
    let v = cut(value, c.maxlength, c.maxwords);
    if (v !== value && c.maxlength && c.maxlength < 60) throw new Wrong(`'${c.label}' takes only ${c.maxlength} letters: your answer is longer.`);
    // a link box wants a full address
    if ((c.itype === "url" || /linkedin|github|website|portfolio/i.test(c.name)) && /^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(v)) v = `https://${v}`;
    await typeInto(page, c, v);
    if (again) await page.call("blur", c.selector);
    return { kind: "text", text: v };
  }
  if (c.ctl === "single") {
    if (!["yes", "true", "agree", "i agree", "accept", "i accept", "1"].includes(rules.norm(value))) return {};
    await tick(page, c, 0);
    return { kind: "tick" };
  }
  const options = c.every && c.every.length ? c.every : c.options;
  const dial = c.dial ? String(values.phone || "") : "";
  let several = c.multi ? value.split(";").map((s) => s.trim()).filter(Boolean) : [value];
  if (c.pickMax) several = several.slice(0, c.pickMax);
  if (c.ctl === "combo") {
    const texts = [];
    for (const v of several) texts.push(await choose(page, c, v, country, dial));
    return { kind: "choices", texts, dial: dialCode(dial) };
  }
  const picked = [];
  for (const v of several) {
    const i = dial ? dialChoice(options, dial, country) : rules.pick(options, v);
    if (i == null) throw new NoChoice();
    if (!picked.includes(i)) picked.push(i);
  }
  if (c.pickMin && picked.length < c.pickMin) throw new Wrong(`'${c.label}' needs ${c.pickMin} choices.`);
  const texts = picked.map((i) => options[i]);
  if (c.ctl === "select") { await page.select(c.selector, c.multi ? texts : texts[0]); return { kind: "choices", texts }; }
  if (c.ctl === "group") {
    for (const i of picked) await tick(page, c, i);
    if (again && c.multi) for (let i = 0; i < options.length; i++) if (!picked.includes(i)) await tick(page, c, i, true);
  } else {
    const on = (await look(page, [c]))[0].chosen || [];
    // the page took no notice of the mouse: the second time its own script presses it
    for (const i of picked) if (!on.includes(i)) await (again ? page.clickScript(c.selector, i) : page.click(c.selector, i));
  }
  return { kind: "index", on: picked.sort((a, b) => a - b), texts };
}

// ------------------------------------------------------------------ documents

/** Give the form a document and wait until it has it. Tried once more when the site refuses it. */
/** Some pages draw their file box before it works: a file given too early is lost. Wait until the page
 *  has what it needs to send one. */
async function awake(page, c) {
  for (const end = Date.now() + AWAKE_MS; Date.now() < end; await page.sleep(200)) {
    if (!(await look(page, [c]))[0].asleep) return;
  }
}

async function attach(page, c, name, bytes, b64) {
  let trouble = "";
  for (let k = 0; k < 3; k++) {
    await awake(page, c);
    const began = Date.now();
    const clock = (await page.ev("performance.now()")) || 0;
    if (c.itype === "drop") await page.dropFile(c.selector, name, b64); else await page.setFile(c.selector, name, bytes);
    await quiet(page, 120, 1500);
    let got, failed = [];
    for (;;) {
      ({ controls: [got], failed } = await verify(page, [c], [name]));
      if ((!got.busy && !(await page.busy(UPLOAD_MS))) || Date.now() - began > UPLOAD_MS) break;
      await page.sleep(100);
    }
    if (got.wrong || failed.some((f) => f.at >= clock) || (await page.uploadRefused(began))) { trouble = String(got.error || "").slice(0, 120); continue; }
    if (!got.found || fileKept(got)) return { kind: "file", name };
  }
  throw new Wrong(`The site would not take the file for '${c.label}'${trouble ? `: ${trouble}` : "."}`);
}
const fileKept = (g) => !!((g.files && g.files.length) || g.shows || g.kept);

// ------------------------------------------------------------------ reading it back

const verify = (page, controls, names = []) => page.ev(`(${VERIFY})(${js(controls.map((c) => ({ selector: c.selector, ctl: c.ctl, type: c.itype, parts: c.parts, names })))})`);
const look = async (page, controls, names) => (await verify(page, controls, names)).controls;

const plain = (t) => String(t || "").replace(/\s+/g, " ").trim().toLowerCase();
function sameWords(a, b) {
  const x = rules.norm(a) || plain(a), y = rules.norm(b) || plain(b);
  return !!x && !!y && (x === y || ` ${y} `.includes(` ${x} `) || ` ${x} `.includes(` ${y} `));
}

/** The one number in it ("1500 usd monthly"), or "" when there is none or more than one. */
function onlyNumber(text) {
  const found = String(text).match(/\d[\d,. ]*/g) || [];
  return found.length === 1 ? found[0].replace(/^[ .,]+|[ .,]+$/g, "") : "";
}

/** The same number written another way: "1500", "1,500", "$1 500.00". */
function sameNumber(a, b) {
  const bare = (x) => {
    const t = String(x).trim().replace(/^[$€£₦]\s*/, "");
    if (!/^(\d{1,3}([ ,.]\d{3})+([.,]\d{1,2})?|\d+([.,]\d{1,2})?)$/.test(t)) return "";
    const part = (t.match(/[.,](\d{1,2})$/) || [])[1] || "";
    const whole = (part ? t.slice(0, -part.length - 1) : t).replace(/\D/g, "");
    return whole + (/[1-9]/.test(part) ? `.${part}` : "");
  };
  return bare(a) !== "" && bare(a) === bare(b);
}

const FILE_WORDS = "(resume|cv|curriculum|lebenslauf|curriculo|hoja de vida|file|document|attachment)";
const MISSING = "(required|missing|must|need|upload|attach|provide|obligatoire|requis|erforderlich|pflicht|obligatori|requerid|verplicht)";
const WANTS_FILE = new RegExp(`\\b${FILE_WORDS}\\b.{0,60}${MISSING}|${MISSING}.{0,60}\\b${FILE_WORDS}\\b`, "i");

/** Does what the form says is wrong mean this document ("Resume/CV is required")? */
function wantsFile(said, label) {
  const text = String(said || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const cover = /\b(cover|letter|motivation)\b/i.test(label);
  return cover === /cover|letter|motivation/i.test(text) && WANTS_FILE.test(text);
}

/** Empty a box that need not be filled. False when it will not go. */
async function clear(page, c) {
  if (!["text", "select"].includes(c.ctl)) return false;
  try {
    if (c.ctl === "select") await page.call("setValue", c.selector, ""); // back to its own "please choose"
    else await page.type(c.selector, "");
    await quiet(page, 80, 600);
    return !held(c, (await look(page, [c]))[0]);
  } catch { return false; }
}

/** Whether the box holds what was meant for it. null: the page does not say. */
function agrees(c, want, got) {
  if (!got.found || !want || !want.kind) return null;
  const value = got.value;
  if (want.kind === "file") return fileKept(got) && !got.wrong;
  if (want.kind === "tick") return value === "yes";
  if (want.kind === "index") return got.chosen == null ? null : js(got.chosen) === js(want.on);
  if (want.kind === "choices") {
    if (got.chosen == null) return null;
    if (want.dial) return got.chosen.length ? true : null;
    const joined = got.chosen.join(" ");
    return (got.chosen.length === want.texts.length && want.texts.every((w) => got.chosen.some((h) => sameWords(w, h))))
      || (want.texts.length > 1 && want.texts.every((w) => joined.includes(w)));
  }
  if (value == null) return null;
  if (want.kind === "date") {
    if (Array.isArray(value)) {
      const s = Object.fromEntries(c.parts.map((p, i) => [p.part, String(value[i])]));
      const [y, m, d] = want.iso.split("-");
      return (monthOf(s.m || "") || +digitsOf(s.m)) === +m && s.y === y && (!("d" in s) || +digitsOf(s.d) === +d);
    }
    const at = readDate(value, want.order);
    return want.monthly ? at.slice(0, 7) === want.iso.slice(0, 7) : at === want.iso;
  }
  const text = String(value);
  if (want.kind === "digits") {
    const a = digitsOf(want.text).replace(/^0+/, ""), b = digitsOf(text).replace(/^0+/, "");
    const home = a.slice(dialCode(want.text).length);
    return !!b && ((a.endsWith(b) && b.length >= home.length) || b.endsWith(home));
  }
  if (want.kind === "number") return text !== "" && Number(text) === Number(want.text.replace(/[^0-9.-]/g, ""));
  if (want.kind === "place") { const city = rules.norm(want.said.split(",")[0]); return (!!city && rules.norm(text).includes(city)) || plain(text) === plain(want.text); }
  const bare = (t) => plain(t).replace(/^https?:\/\/(www\.)?|\/$/g, "");
  if (sameNumber(want.text, text)) return true;
  // a box that keeps numbers only: the number is all it can be told
  if (c.required && sameNumber(onlyNumber(want.text), text)) return true;
  return plain(text) === plain(want.text) || bare(text) === bare(want.text);
}

/** What a box holds, in words, for the record of what was sent. */
function held(c, got) {
  if (c.ctl === "file") return (got.files || []).join(", ");
  if (c.ctl === "single") return got.value === "yes" ? "Yes" : "";
  const options = c.every && c.every.length ? c.every : c.options;
  if (c.ctl === "group" || c.ctl === "buttons") return (got.chosen || []).map((i) => options[i]).filter(Boolean).join("; ");
  if (c.ctl === "select" || c.ctl === "combo") return (got.chosen || []).join("; ");
  return Array.isArray(got.value) ? got.value.filter(Boolean).join(" ") : String(got.value || "");
}

module.exports = { controlsFrom, quiet, ready, findNext, goNext, cut, monthYear, readDate, dateOrders, shortlist, dialCode, dialChoice, openChoices, put, attach, clear, wantsFile, look, agrees, held,
  MARKETING, NoChoice, Wrong };
