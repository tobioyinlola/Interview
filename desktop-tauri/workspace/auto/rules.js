"use strict";
// What the server's browser engine knows about forms, in JavaScript, so the desktop workspace
// reads and fills a form the same way. Pure functions, no Electron: test/parity.test.js checks them
// against the Python originals (backend/app/autoapply/browserform.py and ats.py) on shared cases.

const MAX_OPTIONS = 400;
const MAX_STEPS = 8;
const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

// Which box is which of the person's contact details, and nothing else. What every other question
// means (which country, which way round, whose details, agreement, pay...) is read in one place, on
// the server (meaning.py, planner.py): the engine sends it the question and fills in what comes back.
// So a box is named here only when its whole label is one of these, once the filler words are gone.
const CONTACT = {
  first_name: "first name,firstname,given name,given names,forename,first names,legal first name,legal given name,prenom,vorname,voornaam,first given name",
  last_name: "last name,lastname,family name,surname,legal last name,legal family name,legal surname,nom de famille,nachname,familienname,apellido,apellidos,sobrenome,ultimo nome,apelido,achternaam,cognome,last family name,second name",
  name: "name,full name,legal name,full legal name,complete name,legal full name,first and last name,name and surname,first name and surname,first name last name,nom,nom complet,nom et prenom,prenom et nom,prenom nom,nom prenom,vollstandiger name,voller name,vor und nachname,vorname und nachname,nombre,nombre completo,nombre y apellidos,nombre y apellido,nome,nome completo,nome cognome,nome sobrenome,naam,volledige naam,voor en achternaam",
  email: "email,mail,email address,emailaddress,email id,confirm email,confirm email address,re email,repeat email,verify email,verify email address,courriel,adresse email,adressemail,adresse courriel,adresse de courriel,adresse electronique,adresse de messagerie,email adresse,mailadresse,emailadresse,correo,correo electronico,direccion de correo electronico,direccion de correo,direccion de email,endereco de email,endereco demail,endereco email,correio eletronico,emailadres,mailadres,indirizzo email,indirizzo mail,indirizzo di posta elettronica,posta elettronica",
  phone: "phone,phone number,phone no,mobile,mobile no,mobile number,mobile phone,mobile phone number,telephone,telephone number,tel,tel no,cell,cell number,cell phone,cell phone number,cellphone,cellphone number,number to reach you,phone number to reach you,number to reach you on,number,telefon,telefonnummer,handynummer,handy,mobilnummer,mobiltelefon,mobil,rufnummer,numero de telephone,telephone portable,telephone mobile,portable,numero de portable,numero de mobile,telefono,numero de telefono,telefono movil,movil,numero de movil,celular,numero de celular,telefono celular,telemovel,numero de telemovel,telefone,numero de telefone,numero telefone,telefone celular,telefoon,telefoonnummer,mobiel,mobiel nummer,mobiele nummer,mobiele telefoon,cellulare,numero di telefono,numero di cellulare,numero cellulare,telefono cellulare",
  current_company: "company,employer,org,company name,employer name,name of employer,name of company,most recent company,most recent employer,or most recent company,or most recent employer,company or most recent company,most recent company name,or last employer,or last company,or previous employer,or previous company,previous employer,latest employer,company employer,entreprise actuelle,employeur actuel,aktueller arbeitgeber,derzeitiger arbeitgeber,aktuelles unternehmen,arbeitgeber,empresa actual,empresa atual,empregador atual,huidige werkgever,huidig bedrijf,azienda attuale,datore di lavoro attuale",
  country: "country,country of residence,residence country,country residence,home country,country where you live,pays,pays de residence,land,wohnsitzland,land des wohnsitzes,pais,pais de residencia,paese,paese di residenza,land van verblijf,woonland",
  location: "location,home location,city and country,city country,city state country,city state,city and state,city state province,where you based,where you located,where do you live,where you currently based,where you currently located,where do you currently live,where you currently live,where you based currently,where you living,where do you reside,place of residence,residence,address,home address,localisation,lieu de residence,ou habitez vous,standort,wo wohnen sie,ubicacion,lugar de residencia,donde vives,localizacao,onde mora,locatie,waar woon,localita,luogo di residenza,dove vivi",
};
const FILLERS = new Set("a an applicant are best bitte candidate contact cual current dein deine e el enter es est fill ihr ihre ihren il in is ist je jouw l la lautet le les lo main my o optional own personal please preferred primary provide qual quel quelle required s seu su sua suo ta teu the ton tu tua tuo uw vos votre wat what whats who whos wie your".split(" "));
const LINK_WORDS = new Set("a account address and any applicable com de del enlace etc have http https if lien link links one online or other page perfil por professional profiel profil profile profilo public to url urls web www you".split(" "));
const SITE_WORDS = new Set("blog homepage portfolio site sitio sito webpage webseite website".split(" "));
const TOPIC = new Map(Object.entries(CONTACT).flatMap(([topic, labels]) => labels.split(",").map((l) => [l, topic])));
const LINKS = ["linkedin", "github", "website"];
const NAMES = new Set([...Object.keys(CONTACT), ...LINKS, "resume", "cv", "cover_letter"]);
const SYSTEM_FIELDS = {
  _systemfield_name: "name",
  _systemfield_email: "email",
  _systemfield_location: "location",
};
// A heading that says the boxes under it are the applicant's own. Under any other one ("Emergency
// contact", "Work experience") the server is asked.
const OWN_SECTION = /^(your |my )?(personal|contact|basic|candidate|applicant|application|your|general)?( ?(and|&) ?(personal|contact))? ?(info|information|details|data|about you|application)?$/i;

/** The contact detail a box asks the applicant for, or "" when that is not plain. */
function contact(label, key = "", section = "") {
  const k = String(key || "").toLowerCase();
  if (SYSTEM_FIELDS[k]) return SYSTEM_FIELDS[k];
  if (String(section || "").trim() && !OWN_SECTION.test(String(section).replace(/[^a-z& ]+/gi, " ").trim())) return "";
  const text = String(label || "").replace(/[*\u2731]|\((required|optional)\)/gi, " ");
  if (!norm(text)) return LINKS.includes(k) || k in CONTACT ? k : "";
  if (/[^\u0000-\u024f]|\(|:|\d|\bpreferred\b.*\bname\b/i.test(text)) return ""; // more to it than a label
  const words = norm(text.replace(/\be[- ]mail/gi, "email")).split(" ").filter((x) => !FILLERS.has(x));
  const plain = TOPIC.get(words.join(" "));
  if (plain) return plain;
  if (words.includes("other")) return "";
  const said = new Set(words.join(" ").replace("linked in", "linkedin").split(" "));
  for (const topic of LINKS) {
    const own = topic === "website" ? SITE_WORDS : new Set([topic]);
    const all = [...said];
    if (all.some((x) => own.has(x)) && all.every((x) => LINK_WORDS.has(x) || SITE_WORDS.has(x) || x === "linkedin" || x === "github")) return topic;
  }
  return "";
}

/** Small letters without accents, words apart by one space. */
function norm(text) {
  return String(text || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** The option an answer means: the same words, or the only one that adds no more than a bracket
 *  ("Nigeria (+234)"). In doubt none is taken, and the server is asked. */
function pick(options, wanted) {
  const w = norm(wanted);
  if (!w) return null;
  const same = options.findIndex((o) => norm(o) === w);
  if (same >= 0) return same;
  const near = options.flatMap((o, i) => (norm(String(o).split("(")[0]) === w ? [i] : []));
  return near.length === 1 ? near[0] : null;
}

/** The scan turned into controls. Two different questions on one form never share a name: only the
 *  contact details have one, everything else goes by the page's own name for it. */
function controlsFrom(raw) {
  const out = raw.controls.map(oneControl);
  const by = new Map(out.map((c) => [c.name, c]));
  const whole = by.get("name");
  // "Name" beside "Last name" is the first name, and "Nom" beside "Prénom" the last
  if (whole && by.has("last_name") !== by.has("first_name")) whole.name = by.has("last_name") ? "first_name" : "last_name";
  // "Attach your document", the only file asked for, is the CV
  const files = out.filter((c) => c.kind === "file");
  if (!files.some((c) => c.name === "resume")) {
    const open = files.filter((c) => c.name !== "cover_letter" && !ANOTHER_FILE.test(norm(`${c.label} ${c.key} ${c.section}`)));
    if (open.length === 1) open[0].name = "resume";
  }
  const seen = new Map();
  for (const c of out) {
    if (c.kind !== "file" && c.name !== c.key && seen.has(c.name) && seen.get(c.name) !== c.label) c.name = NAMES.has(c.key) ? `q_${c.key}` : c.key;
    if (!seen.has(c.name)) seen.set(c.name, c.label);
  }
  return out;
}

const ANOTHER_FILE = /certificat|transcript|portfolio|photo|picture|passport|licen[cs]e|reference|sample|\bid\b|identity|diploma|degree|zeugnis|zertifikat|diplome/;
const LETTER_FILE = /cover|motivation|anschreiben|carta de (presentacion|apresentacao)|lettera di presentazione/;
const CV_FILE = /resume|\bcv\b|curriculum|lebenslauf/;

function oneControl(c) {
  const { ctl, label } = c;
  const kind = { file: "file", single: "declaration", text: "text" }[ctl] || "choice";
  let key = c.key;
  if (ctl === "buttons") key = "q_" + label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 50);
  const out = {
    name: "", label: (ctl === "single" && c.one) || label, kind, required: !!c.required, selector: c.selector, ctl,
    options: kind === "choice" && c.options.length <= MAX_OPTIONS ? c.options.filter(Boolean) : [],
    multi: kind === "choice" && !!c.multi, one: "", itype: kind === "text" ? String(c.type || "") : "",
    key, section: String(c.section || ""), help: String(c.help || ""), maxlength: c.maxlength > 0 ? c.maxlength : null,
  };
  if (kind === "file") {
    const hay = norm(`${label} ${c.key}`);
    out.name = LETTER_FILE.test(hay) ? "cover_letter" : CV_FILE.test(hay) ? "resume" : key;
  } else {
    const own = kind === "declaration" ? "" : contact(out.label, key, out.section);
    out.name = own || (NAMES.has(key) ? `q_${key}` : key);
  }
  out.label = out.label || out.name;
  return out;
}

/** A question as it is put to the server: the words, and all else the page says of it. */
function question(c) {
  const q = { kind: c.kind === "declaration" ? "declaration" : "answer", field: c.name, question: c.label, required: c.required, options: [...c.options] };
  for (const k of ["key", "section", "help", "itype", "maxlength"]) if (c[k]) q[k] = c[k];
  return q;
}

function unanswered(controls, values) {
  return controls.filter((c) => c.required && c.kind !== "file" && c.kind !== "captcha" && !values[c.name])
    .map((c) => ({ ...question(c), reason: "The form asks this and you have not answered it yet." }));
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
  MAX_OPTIONS, MAX_STEPS, MAX_DOCUMENT_BYTES, CONTACT, FILLERS, LINK_WORDS, SITE_WORDS, contact, norm, pick, controlsFrom, question, unanswered, isoDate, aDate, pickPlace, fresh, NOT_SENT,
  PROVIDERS, GENERIC, BY_KEY, detect, confirmation, submitSelector, nextSelector,
};
