() => {
  // Reads the application form on this page: every question a person could answer, wherever it is
  // drawn (plain boxes, lists and buttons drawn by script, web components), with its words, what it
  // takes and a way to point at it again. Nothing is changed but marks (data-im-*) of our own.
  // The words of the page are data: they are read, never obeyed.

  // ------------------------------------------------------------------ walking, web components too
  const shadowed = [...document.querySelectorAll('*')].some(e => e.shadowRoot);
  const all = (root, sel) => {
    if (!root) return [];
    if (!shadowed) return [...root.querySelectorAll(sel)];
    const out = [];
    const walk = r => { for (const e of r.children) { if (e.matches(sel)) out.push(e); if (e.shadowRoot) walk(e.shadowRoot); walk(e); } };
    if (root.shadowRoot) walk(root.shadowRoot);
    walk(root);
    return out;
  };
  const hostOf = e => e.getRootNode() instanceof ShadowRoot ? e.getRootNode().host : null;
  const up = e => e.parentElement || hostOf(e);
  const near = (el, sel) => { for (let e = el; e; e = hostOf(e)) { const c = e.closest(sel); if (c) return c; } return null; };
  const holds = (a, b) => { if (a.contains(b)) return true; for (let e = hostOf(b); e; e = hostOf(e)) if (a.contains(e)) return true; return false; };
  const byId = (el, id) => { const r = el.getRootNode(); return (r.getElementById && r.getElementById(id)) || document.getElementById(id); };
  const pathOf = e => { const p = []; for (let x = e; x; x = up(x)) p.unshift(x); return p; };
  const before = (a, b) => {                                  // is a earlier on the page than b?
    if (a.getRootNode() === b.getRootNode()) { const p = a.compareDocumentPosition(b); return !!(p & 4) && !(p & 16); }
    const x = pathOf(a), y = pathOf(b);
    let i = 0;
    while (i < x.length && i < y.length && x[i] === y[i]) i++;
    if (i >= x.length || i >= y.length) return false;
    return !!(x[i].compareDocumentPosition(y[i]) & 4);
  };
  const typeOf = el => (el.getAttribute('type') || el.type || '').toLowerCase();

  // ------------------------------------------------------------------ what a person can see
  const css = getComputedStyle;
  const shown = el => {
    const r = el.getBoundingClientRect(), s = css(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  // A box put where nobody can see or reach it (a trap for robots, or the hidden half of a drawn
  // control): off the page, see-through, squeezed to nothing, or kept from the keyboard and readers.
  // A drawn list makes its own typing box see-through once something is chosen: the choice stands
  // in the box around it, so the question is still there (the month beside a year).
  const chosenIn = el => {
    if (el.getAttribute('role') !== 'combobox' && !/select__input/.test(String(el.className))) return false;
    for (let b = up(el), i = 0; b && i < 3; b = up(b), i++) if (shown(b) && Number(css(b).opacity) !== 0 && clean(b.innerText)) return true;
    return false;
  };
  const hiddenAway = el => {
    if (!shown(el)) return true;
    const r = el.getBoundingClientRect();
    if (r.width < 3 || r.height < 3) return true;
    if (r.right + scrollX <= 0 || r.bottom + scrollY <= 0) return true;
    const away = el.closest('[aria-hidden=true]');
    if (away && (away === el || el.tabIndex < 0)) return true;
    for (let e = el, i = 0; e && i < 12; e = up(e), i++) {
      const s = css(e);
      if (Number(s.opacity) === 0 && !(e === el && (el.tagName === 'SELECT' || chosenIn(el)))) return true;
      if (/inset\((50|100)%|circle\(0/.test(s.clipPath) || s.position === 'absolute' && /rect\([01]px,? [01]px,? [01]px,? [01]px\)/.test(s.clip)) return true;
      const b = e.getBoundingClientRect();
      if (e !== el && s.overflow === 'hidden' && (b.width < 3 || b.height < 3)) return true;
    }
    return false;
  };
  const TRAP = /\b(leave|keep) (this|it)( \w+)? (blank|empty)|do not fill|don'?t fill|if you are (a )?human|laisse[rz] (ce champ )?vide|ne (pas )?rempli|nicht ausf[üu]llen|leer lassen|no (rellen|complet)|deje? (este campo )?(vac[ií]o|en blanco)|deixe? (este campo )?em branco/i;

  // ------------------------------------------------------------------ words
  const STAR = /[*\u2731\u2217\uFF0A]/, STARS = /[*\u2731\u2217\uFF0A]/g;
  const REQ = 'required|mandatory|obligatoire|requis|pflichtfeld|pflichtangabe|erforderlich|obligatorio|obligatoria|requerido|requerida|obrigat[oó]ri[oa]|obbligatorio|richiesto|verplicht|wymagane|obligatorisk|p[aå]kr[æa]vet|pakollinen|zorunlu|povinn[eé]|k[oö]telez[oő]|обязательно|必須|必填';
  const OPT = 'optional|facultatif|facultative|optionnel|freiwillig|opcional|facoltativo|optioneel|opcjonalne|valgfri|valfritt|frivillig|vapaaehtoinen|iste[gğ]e ba[gğ]l[ıi]|nepovinn[eé]|необязательно|任意|选填';
  const IN_BRACKETS = new RegExp(`[(\\[{]\\s*(${REQ}|${OPT}|required question|this field is required)\\s*[)\\]}]`, 'ig');
  const AT_END = new RegExp(`(\\s[-–—|]\\s|\\n)\\s*(${REQ}|${OPT})\\s*$`, 'i');
  const REQ_RX = new RegExp(`(^|[\\s(\\[:*-])(${REQ})\\s*([)\\].:*]|$)`, 'i'), NOT_REQ = new RegExp(`\\b(not|non|nicht|no) (${REQ})`, 'i');
  const OPT_RX = new RegExp(`(^|[\\s(\\[:-])(${OPT})\\s*([)\\].:,]|$)`, 'i');
  const saysReq = t => REQ_RX.test((t || '').trim()) && !NOT_REQ.test(t);
  const saysOpt = t => OPT_RX.test((t || '').trim());
  const mark = t => STAR.test(t || '');
  const clean = t => (t || '').replace(IN_BRACKETS, ' ').replace(AT_END, ' ').replace(STARS, ' ').replace(/\s+/g, ' ').replace(/\s*[:\uFF1A]\s*$/, '').trim();
  // Many systems draw the star with styling only (Ashby: class "_required_f7cvd_91"): the words of
  // the label do not hold it, its class does.
  const reqClass = e => /(^|[\s_-])required([\s_-]|$)/i.test(String(e.className || '').replace(/(not|non|un)[_-]?required/gi, ''));
  const starred = l => !!l && !saysOpt(l.innerText) && (mark(l.innerText) || reqClass(l)
    || [...l.querySelectorAll('[class*=required i]')].some(e => reqClass(e) && !e.matches('input, select, textarea')));
  // The words of a label that is wrapped round its own control: without the list's choices, the
  // buttons and the messages that stand inside it.
  const SKIP = 'select, option, textarea, button, script, style, svg, [role=listbox], [role=option], [role=alert], [class*=dropdown i], [class*=select2], [class*=select__], [class*=error i], [aria-live]';
  const words = (l, el) => {
    if (!el || !holds(l, el)) return l.innerText || '';
    let t = '';
    const walk = n => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) t += c.data;
        else if (c.nodeType === 1 && c !== el && !c.matches(SKIP) && !(c.tagName === 'A' && c.querySelector('input')) && css(c).display !== 'none') {
          const block = css(c).display !== 'inline';
          if (block) t += '\n';
          walk(c);
          if (block) t += '\n';
        }
      }
    };
    walk(l);
    return t.replace(/[ \t\r]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  };
  const CONTROL = 'input:not([type=hidden]), select, textarea, [contenteditable=true], [role=combobox], [role=radio], [role=checkbox], [role=listbox], [role=slider], [role=switch]';

  // ------------------------------------------------------------------ which form is the application
  // Each <form> is scored: a CV upload and the questions an application asks count for it; a password
  // box (sign-in), or a small form about search, a newsletter or a coupon counts against it. The best
  // one is read; when none stands out, the whole page is read, leaving out the forms that are plainly
  // something else.
  const WANT = /resume|\bcv\b|curriculum|cover letter|first.?name|last.?name|full.?name|linkedin|phone|apply|application|authori[sz]|sponsor|portfolio|salary|lebenslauf|bewerb|vorname|nachname|anschreiben|candidature|pr[ée]nom|motivation|solicitud|apellido|curr[ií]culo|candidatura/gi;
  const AVOID = /search|newsletter|subscribe|sign.?in|log.?in|password|coupon|promo|keyword|feedback|unsubscribe/i;
  const fieldsOf = f => all(f, 'input, select, textarea').filter(x => !['hidden', 'submit', 'button', 'image', 'reset'].includes(typeOf(x)));
  const score = f => {
    const fields = fieldsOf(f);
    const hay = ((f.innerText || '').slice(0, 3000) + ' ' +
      fields.map(x => `${x.name || ''} ${x.id || ''} ${x.placeholder || ''} ${x.getAttribute('aria-label') || ''}`).join(' '));
    let n = Math.min(fields.length, 15) + Math.min((hay.match(WANT) || []).length * 2, 20);
    if (fields.some(x => typeOf(x) === 'file')) n += 10;
    if (fields.some(x => typeOf(x) === 'password')) n -= 15;
    if (fields.length <= 3 && AVOID.test(hay)) n -= 10;
    return n;
  };
  const forms = all(document, 'form').map(f => ({ f, n: score(f) })).sort((a, b) => b.n - a.n);
  const best = forms.length && forms[0].n >= 8 ? forms[0] : null;
  const root = best ? best.f : document.body;
  const elsewhere = best ? [] : forms.filter(x => x.n < 0).map(x => x.f); // plainly not the application
  const formScore = best ? best.n : score(document.body);
  const outside = el => elsewhere.some(f => holds(f, el));
  // Marked for the checks that follow (validate_form.js, submit_button.js): they look at this form
  // only, never at a job-alert box or a search elsewhere on the page.
  for (const e of all(document, '[data-im-form], [data-im-other]')) {
    e.removeAttribute('data-im-form'); e.removeAttribute('data-im-other');
  }
  root.setAttribute('data-im-form', '1');
  for (const f of elsewhere) f.setAttribute('data-im-other', '1');
  // boxes of the form that stand outside its tag (form="...")
  const fields = sel => {
    const inside = all(root, sel);
    if (best && best.f.id) for (const e of all(document, `[form="${best.f.id}"]`)) if (e.matches(sel) && !inside.includes(e)) inside.push(e);
    return inside;
  };

  // ------------------------------------------------------------------ marks: a way to point again
  // A mark stays with its element however often the page is read, so an id that changes, or that two
  // boxes share, never sends an answer to the wrong place.
  const html = document.documentElement;
  const markOf = (el, kind) => {
    const had = el.getAttribute('data-im-key');
    if (had && had.startsWith(kind + '-')) return had;
    const n = Number(html.getAttribute('data-im-n') || 0);
    html.setAttribute('data-im-n', String(n + 1));
    el.setAttribute('data-im-key', `${kind}-${n}`);
    return `${kind}-${n}`;
  };
  const cssAttr = v => String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const MADE_UP = /^:r|:r[0-9a-z]+:|«|radix|headlessui|react-aria|^ember\d|^mui-/i; // an id drawn afresh each time
  const only = s => all(document, s).length === 1;
  const sel = (el, tag) => {
    if (el.id && !MADE_UP.test(el.id)) { const s = `[id="${cssAttr(el.id)}"]`; if (only(s)) return s; }
    if (!el.id && el.name) { const s = `${tag}[name="${cssAttr(el.name)}"]`; if (only(s)) return s; }
    return `[data-im-key="${markOf(el, 'box')}"]`;
  };
  const slug = t => clean(t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 50);

  // ------------------------------------------------------------------ the question of a control
  const PICK_WORDS = /^\s*(-+|please )?\s*(select|choose|pick|search|ausw[äa]hlen|bitte|s[ée]lection|choisi|seleccion|elige|elegir|escoger|selecion|escolh|scegli|kies|wybierz|v[äa]lj|v[æa]lg)|^[-–—. ]*$/i;
  const VAGUE = /^(type|enter|write|start typing|your answer|e\.?g|ex[.:]|z\.?b|tapez|saisi|geben sie|escrib)|\.\.\.$|…$|[@\d]/i;
  const named = (el, list) => (list || '').split(/\s+/).filter(Boolean).map(i => byId(el, i)).filter(Boolean);
  const own = (el, hint = true) => {
    let t = '';
    if (el.labels && el.labels.length) t = [...el.labels].map(l => words(l, el)).find(x => x.trim()) || '';
    if (!t) t = named(el, el.getAttribute('aria-labelledby')).filter(e => e !== el).map(e => e.innerText || '').join(' ').trim();
    if (!t) t = el.getAttribute('aria-label') || '';
    const host = hostOf(el);                                  // a web component names its box
    if (!t && host) t = host.getAttribute('label') || host.getAttribute('aria-label') || '';
    if (!t && hint) t = el.placeholder || '';
    return t;
  };
  // Plain words just before a box with no label at all ("<p>Your name <input>", a table's left cell).
  let found = null;                                          // the element the last question came from
  const textBefore = (el, texts = []) => {
    for (let i = 0, e = el; i < 5 && e && e !== root && e !== document.body; i++, e = up(e)) {
      let t = '', said = null;
      for (let s = e.previousSibling; s; s = s.previousSibling) {
        if (s.nodeType === 3) t = s.data + t;
        else if (s.nodeType === 1) {
          if (s.matches('h1, legend, button, script, style, input:not([type=hidden]), select, textarea') || all(s, CONTROL).length) break;
          if (!said && (s.innerText || '').trim()) said = s;
          if (css(s).display !== 'none') t = (s.tagName === 'BR' ? '\n' : css(s).display === 'inline' ? s.innerText || '' : (s.innerText || '') + '\n') + t;
        }
        if (t.length > 400) break;
      }
      found = said && t.trim().endsWith(said.innerText.trim()) ? said : null;
      const last = t.trim().split(/\n\s*\n/).pop().trim();
      if (last && last.length < 400 && /\p{L}/u.test(last) && !texts.includes(clean(last))) return last;
    }
    return '';
  };
  const LABELLED = 'legend, label, h2, h3, h4, h5, [role=heading], [class*=label], [class*=question], [class*=title i]';
  const groupLabel = (el, texts, members = null) => {
    found = null;
    const mine = members || [el];
    const fits = t => !!t && t.length < 500 && !!clean(t) && !texts.includes(clean(t));
    const foreign = node => all(node, CONTROL).filter(x => !mine.includes(x) && !mine.some(m => holds(x, m) || holds(m, x)) && (shown(x) || typeOf(x) === 'file'));
    const BOX = 'fieldset, [role=group], [role=radiogroup], [role=listbox]';
    let fs = near(el, BOX);
    for (let i = 0; fs && i < 2 && !foreign(fs).length; i++) { // the nearest named box round it
      const lg = fs.querySelector('legend');
      if (lg && fits(lg.innerText.trim())) { found = lg; return lg.innerText; }
      const by = named(fs, fs.getAttribute('aria-labelledby')).filter(e => fits((e.innerText || '').trim()));
      if (by.length) { found = by[0]; return by.map(e => e.innerText).join(' '); }
      if (fits(fs.getAttribute('aria-label'))) return fs.getAttribute('aria-label');
      fs = up(fs) && near(up(fs), BOX);
    }
    for (let i = 0, node = up(el); i < 7 && node && node !== document.body; i++, node = up(node)) {
      const others = foreign(node), prior = others.filter(x => before(x, el)).pop();
      const said = all(node, LABELLED).filter(c => fits((c.innerText || '').trim()) && !all(c, 'input, select, textarea').length && !mine.some(m => holds(m, c)));
      const c = said.find(x => before(x, el) && (!prior || before(prior, x))) || (others.length ? null : said[0]);
      if (c) {
        const other = c.htmlFor && byId(c, c.htmlFor);
        if (!other || mine.includes(other) || hiddenAway(other)) { found = c; return c.innerText.trim(); }
      }
      if (others.length || node === root) break;
    }
    return textBefore(el, texts);
  };
  // The question above a box that has no label of its own (a script-drawn list, a date box): the
  // nearest label around it, never one that belongs to another box.
  const nearLabel = el => {
    for (let i = 0, node = up(el); i < 5 && node && node !== root; i++, node = up(node)) {
      if (all(node, 'input, select, textarea').some(x => x !== el && !holds(el, x) && !hiddenAway(x))) return null;
      for (const c of all(node, 'legend, label, [class*=label], [class*=question]')) {
        const t = (c.innerText || '').trim();
        if (!t || t.length >= 500 || holds(c, el) || holds(el, c)) continue;
        const other = c.getAttribute('for') && byId(c, c.getAttribute('for'));
        if (other && other !== el && !hiddenAway(other)) continue;
        return c;
      }
    }
    return null;
  };
  // The question's own words, in order of trust: its label, words near it, its hint, its group.
  const ask = el => {
    let raw = own(el, false), lab = (el.labels && [...el.labels].find(l => (l.innerText || '').trim())) || named(el, el.getAttribute('aria-labelledby'))[0] || null;
    const useless = t => !clean(t) || PICK_WORDS.test(t);
    if (useless(raw)) { lab = nearLabel(el); raw = lab ? words(lab, el) : ''; }
    if (!clean(raw)) {
      const hint = el.placeholder || el.getAttribute('data-placeholder') || '';
      raw = !hint || PICK_WORDS.test(hint) || VAGUE.test(hint) || datePattern(hint) ? textBefore(el) || hint : hint;
      if (useless(raw)) { const g = groupLabel(el, []); if (clean(g)) { raw = g; lab = found; } }
    }
    return { raw, lab };
  };
  const helpOf = (el, label) => {
    const c = clean(label);
    const out = named(el, el.getAttribute('aria-describedby')).filter(e => shown(e) && !/error|invalid/i.test(`${e.id} ${e.className}`)).map(e => e.innerText);
    for (let i = 0, node = up(el); i < 3 && node && node !== root && !out.length; i++, node = up(node)) {
      if (all(node, CONTROL).some(x => x !== el && !hiddenAway(x) && !holds(x, el) && !holds(el, x))) break;
      for (const e of all(node, 'small, [class*=help i], [class*=hint i], [class*=descr i], [class*=note i], [class*=count i]')) if (shown(e) && !holds(e, el) && !e.querySelector('input, select, textarea')) out.push(e.innerText);
    }
    if (el.title) out.push(el.title);
    return [...new Set(out.map(t => (t || '').replace(/\s+/g, ' ').trim()))].filter(t => t && clean(t) !== c && t.length < 400).join(' ').slice(0, 400);
  };
  // The heading a control stands under ("References", "Work experience").
  const HEAD = 'h2, h3, h4, h5, legend, [role=heading]';
  const sectionOf = (el, label) => {
    const mine = clean(label);
    for (let e = el; e && e !== document.body; e = up(e)) {
      for (let s = e.previousElementSibling; s; s = s.previousElementSibling) {
        const h = s.matches(HEAD) ? s : all(s, CONTROL).length ? null : all(s, HEAD).pop();
        const t = h && h.getAttribute('aria-level') !== '1' ? clean(h.innerText) : '';
        if (t && t !== mine && t.length < 120) return t;
      }
      const t = clean(/^(group|region)$/.test(e.getAttribute('role') || '') || /^(SECTION|FIELDSET)$/.test(e.tagName) ? e.getAttribute('aria-label') || '' : '');
      if (t && t !== mine) return t;
    }
    return '';
  };
  // "All fields are required" said once for the whole form.
  const everySaid = ((root.innerText || '').slice(0, 1500).match(/[^.\n]*(all (the )?(fields|questions)|tous les champs|alle (felder|angaben)|todos (los|os) campos)[^.\n]*/i) || [''])[0];
  const allNeeded = /requ(ired|is)|mandatory|obligat|obrigat|pflicht|erforderlich/i.test(everySaid) && !NOT_REQ.test(everySaid) && !/unless|except|marked|with|marqu|markiert|marcados|gekennzeichnet|\*/i.test(everySaid)
    || /unless (it is |they are )?(marked|labelled) (as )?optional/i.test(everySaid) && /required/i.test(everySaid);
  const needed = (el, label, lab, group = null) => {
    if (el.required || el.getAttribute('aria-required') === 'true' || el.getAttribute('data-required') === 'true') return true;
    if (group && group.getAttribute('aria-required') === 'true') return true;
    if (saysOpt(label)) return false;
    return mark(label) || saysReq(label) || starred(lab) || allNeeded;
  };
  const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, deux: 2, trois: 3, zwei: 2, drei: 3, dos: 2, tres: 3 };
  // a count of choices, not an amount in the question ("at least 10-12 hours a week")
  const AMOUNT = '(?!\\s*(?:[-–—]|to\\b)\\s*\\d|\\s*[+%]|\\s*(?:hours?|hrs?|days?|weeks?|months?|years?|yrs?|minutes?|mins?|characters?|words?|percent)\\b)';
  const howMany = (t, box) => {
    const m = r => { const x = t.match(new RegExp(`${r}\\s*(\\d{1,2}|${Object.keys(NUM).join('|')})\\b${AMOUNT}`, 'i')); return x ? Number(x[1]) || NUM[x[1].toLowerCase()] : null; };
    const most = m('(?:up to|at most|max(?:imum)?(?: of)?:?|no more than|jusqu.[àa]|maximal|bis zu|h[öo]chstens|hasta|m[áa]ximo(?: de)?)');
    const least = m('(?:at least|min(?:imum)?(?: of)?:?|au moins|mindestens|al menos|m[íi]nimo(?: de)?)');
    const just = m('(?:choose|select|pick|tick)(?: exactly| your top)?');
    const attr = k => box && Number(box.getAttribute(k)) || null;
    return { pickMin: attr('data-min') || least || (just && !most ? just : null), pickMax: attr('data-max') || most || (just && !least ? just : null) };
  };
  // The most a box takes: the browser's own limit, or the one the page writes beside it.
  const limits = (el, help) => {
    const by = { maxlength: el.maxLength > 0 ? el.maxLength : null, maxwords: null };
    const UNIT = '(char|caract|zeichen|letters|words|mots|w[öo]rter|palabras)', N = '(\\d[\\d,. ]{0,6}\\d)';
    const m = help.match(new RegExp(`(?:max(?:imum)?\\.?|up to|limit(?:ed)?(?: to| of)?|maximal|bis zu|h[öo]chstens|jusqu.[àa]|hasta|m[áa]x(?:imo)?\\.?)[^\\d]{0,12}${N}\\s*${UNIT}`, 'i'))
      || help.match(new RegExp(`${N}\\s*${UNIT}[^.]{0,14}(?:max|limit|or (?:less|fewer)|left|remaining|restant|[üu]brig)`, 'i'))
      || help.match(/\b0\s*\/\s*(\d{2,5})\b()/);
    if (m) {
      const n = Number(m[1].replace(/\D/g, ''));
      if (/words|mots|w[öo]rter|palabras/i.test(m[2])) by.maxwords = n;
      else if (n >= 10) by.maxlength = by.maxlength ? Math.min(by.maxlength, n) : n;
    }
    return by;
  };

  // ------------------------------------------------------------------ dates
  // The order a date is written in, read from the page's own pattern: DD/MM/YYYY, TT.MM.JJJJ,
  // jj/mm/aaaa, mm-dd-yyyy, YYYY-MM-DD, MM/YYYY.
  function datePattern(t) {
    const m = String(t || '').match(/(?:^|[^\p{L}])([dtj]{1,4}|m{1,3}|[yja]{4})\s?([\/.\- ])\s?([dtj]{1,2}|m{1,3}|[yja]{4})(?:\s?[\/.\- ]\s?([yja]{2,4}|[dtj]{1,2}|m{1,3}))?(?:$|[^\p{L}])/iu);
    if (!m) return null;
    const what = x => !x ? '' : x.length >= 4 ? 'y' : /^m+$/i.test(x) ? 'm' : /^(d+|t+|j+)$/i.test(x) ? 'd' : 'y';
    const order = [m[1], m[3], m[4]].map(what).join('');
    return ['dmy', 'mdy', 'ymd', 'my', 'ym'].includes(order) ? { order, sep: m[2] } : null;
  }
  const MONTHS = /^(jan|feb|f[ée]v|m[äa]r|apr|avr|abr|ma[iy]|jun|juin|jul|juil|aug|ao[ûu]|ago|sep|o[ck]t|out|nov|de[cz]|d[ée]c|dic|ene)/i;
  const PART = { m: /^(month|mm|mois|monat|m[eê]s|mese|maand)$/i, d: /^(day|dd?|jour|tag|d[ií]a|giorno|dag|tt|jj)$/i, y: /^(year|yyyy|yy|ann[ée]e|jahr|a[ñn]o|anno|jaar|jjjj|aaaa)$/i };
  const partOf = (el, label, options) => {
    const names = [label, el.getAttribute('aria-label'), el.placeholder, (el.name || '').split(/[[\]_.\-]/).filter(Boolean).pop(), (el.id || '').split(/[_.\-]/).pop()].map(x => clean(x || ''));
    for (const w of names) for (const k of ['m', 'd', 'y']) if (PART[k].test(w)) return { part: k, base: '' };
    const m = clean(label).match(/^(.{2,60}?)[\s:–-]+(month|year|day|monat|jahr|tag|mois|ann[ée]e|jour|mes|a[ñn]o|d[íi]a)$/i);
    if (m) for (const k of ['m', 'd', 'y']) if (PART[k].test(m[2])) return { part: k, base: m[1] };
    if (el.tagName === 'SELECT') {
      const real = options.filter(o => !PICK_WORDS.test(o));
      if (real.length === 12 && real.every(o => MONTHS.test(o))) return { part: 'm', base: '' };
      if (real.length === 31 && real.every((o, i) => Number(o) === i + 1)) return { part: 'd', base: '' };
      if (real.length >= 10 && real.every(o => /^(19|20)\d\d$/.test(o))) return { part: 'y', base: '' };
    }
    return null;
  };

  // ------------------------------------------------------------------ the controls
  const out = [], order = [], seen = new Set(), grouped = new Set(), claimed = [];
  const taken = el => claimed.some(c => holds(c, el));
  const push = (el, c, extra = {}) => {
    order.push(el);
    out.push(Object.assign({ options: [], multi: false, one: '', help: helpOf(el, c.label), section: sectionOf(el, c.label),
      autocomplete: (el.getAttribute('autocomplete') || '').toLowerCase() }, c, extra));
  };
  const text = b => clean(b.innerText || b.value || '') || clean(b.getAttribute('aria-label') || b.title || '');
  // "Yes, I consent." says nothing by itself: what is consented to stands above it
  const BARE = /^\W*(yes\W+)?(i )?(acknowledge|confirm|consent|agree|accept|understand|ich stimme zu|einverstanden|j.accepte|acepto|yes|oui|ja|s[ií])(\W+(and |or |& ?)?(acknowledge|confirm|consent|agree|accept|understand|understood))*\W*$/i;
  const withWhat = (el, words) => { const what = BARE.test(words) ? helpOf(el, words) : ''; return what ? `${what.replace(/[.:\s]+$/, '')}: ${words}` : words; };
  const textAfter = el => {
    let t = '';
    for (let s = el.nextSibling; s && t.length < 120; s = s.nextSibling) {
      if (s.nodeType === 3) t += s.data;
      else if (s.nodeType === 1) { if (s.tagName === 'BR' || s.matches(CONTROL) || all(s, CONTROL).length) break; t += s.innerText || ''; }
    }
    return t;
  };
  const uniqueKey = key => { let k = key; for (let i = 2; seen.has(k); i++) k = `${key}__${i}`; seen.add(k); return k; };
  const keyOf = (el, raw) => uniqueKey((el.id && !MADE_UP.test(el.id) ? el.id : el.name) || 'q_' + (slug(raw) || markOf(el, 'box')));
  const nativeOptions = el => [...el.options].filter(o => o.value !== '' && !o.disabled && !/^(please )?select\b|^-+$|^choose\b/i.test(o.text.trim())).map(o => o.text.replace(/\s+/g, ' ').trim());
  // a native list hidden behind a drawn one (select2, chosen...): it holds every choice and the page
  // listens to it, so it is the one to set; the drawing is left alone
  const DRAWN = /select2|chosen|selectize|nice-?select|ts-wrapper|sumo|bootstrap-select|custom-?select|ui-select/i;
  const drawnOver = el => {
    if (el.tagName !== 'SELECT' || !hiddenAway(el) || nativeOptions(el).length < 2 || !up(el)) return null;
    return [...up(el).children].find(x => x !== el && DRAWN.test(`${x.className} ${x.id}`) && shown(x)) || null;
  };
  const isCombo = el => el.getAttribute('role') === 'combobox' || el.getAttribute('aria-haspopup') === 'listbox'
    || /^(list|both)$/.test(el.getAttribute('aria-autocomplete') || '') || /^react-select/.test(el.id) || /select__input/.test(String(el.className));
  const popup = el => named(el, `${el.getAttribute('aria-controls') || ''} ${el.getAttribute('aria-owns') || ''}`)[0] || (el.getAttribute('role') === 'listbox' ? el : null);
  const many = el => {                                        // a drawn list that keeps several choices
    const box = near(el, '[class*=is-multi i], [class*=multiple i], [class*=multi-select i], [class*=multiselect i]');
    const list = popup(el);
    return !!(box && all(box, 'input, [role=combobox], button').length <= 8) || !!(list && list.getAttribute('aria-multiselectable') === 'true');
  };
  const listed = el => {                                      // choices already on the page for a drawn list
    const list = popup(el);
    return list ? all(list, '[role=option]').filter(o => o.getAttribute('data-value') !== '').map(text).filter(t => t && !PICK_WORDS.test(t)) : [];
  };
  // One tick box by itself: its own words are the question, unless they are only "Yes" and the
  // question stands above it.
  const alone = el => {
    const mine = clean(own(el)) || clean(textAfter(el));
    if (mine.length > 12) return mine;
    const box = near(el, 'fieldset, [role=group]');
    const g = !mine || box && all(box, CONTROL).filter(shown).length <= 1 ? groupLabel(el, [mine]) : '';
    if (clean(g)) return g;
    const l = nearLabel(el);
    return (l && clean(l.innerText)) || mine;
  };

  for (const el of fields('input, select, textarea')) {
    const type = typeOf(el) || (el.tagName === 'INPUT' ? 'text' : ''), tag = el.tagName.toLowerCase();
    if (['hidden', 'submit', 'button', 'image', 'reset', 'search', 'password'].includes(type) || el.disabled) continue;
    if (outside(el) || taken(el)) continue;                   // a search box, a newsletter, a sign-in
    const tick = type === 'radio' || type === 'checkbox', isFile = type === 'file';
    // hidden fields and honeypots are skipped; but a radio or checkbox drawn as a styled circle has its
    // real input hidden, and is shown by its label or its box
    const styled = tick && ((el.labels && el.labels[0] && !hiddenAway(el.labels[0])) || (up(el) && !hiddenAway(up(el))));
    const over = drawnOver(el);
    if (!isFile && !styled && !over && hiddenAway(el)) continue;
    if (over) claimed.push(over);
    if (!tick && TRAP.test(own(el))) continue;
    if (type === 'checkbox') {
      // Yes and No drawn as buttons with a hidden tick box behind them: read below, as the buttons
      if (up(el) && up(el).querySelectorAll(':scope > button').length >= 2) continue;
      // "tick all that apply": one question, though every box has a name of its own
      const box = near(el, 'fieldset, [role=group]');
      const each = box ? all(box, 'input[type=checkbox]') : [];
      if (each.length > 1 && new Set(each.map(x => x.name || x.id)).size > 1 && !box.querySelector('fieldset, [role=group]')
        && !box.querySelector('input:not([type=checkbox]):not([type=hidden]), select, textarea')) {
        if (grouped.has(box)) continue;
        const texts = each.map(g => clean(own(g)) || clean(textAfter(g)));
        const label = groupLabel(el, texts, each);
        if (clean(label)) {
          grouped.add(box);
          const key = markOf(box, 'checks');
          push(el, { ctl: 'group', type, key: uniqueKey('q_' + slug(label)), selector: `[data-im-key="${key}"] input[type="checkbox"]`,
            label: clean(label), required: each.some(g => g.required) || needed(box, label, found, box),
            options: texts, multi: true, ...howMany(`${label} ${helpOf(box, label)}`, box) });
          continue;
        }
      }
    }
    if (tick) {
      const key = el.name || el.id;
      if (!key && !(el.labels && el.labels.length)) continue; // a tick box nobody named says nothing
      if (key && seen.has(type + key)) continue;
      seen.add(type + key);
      const same = `input[type="${type}"][name="${cssAttr(el.name)}"]`;
      const group = el.name ? all(best ? best.f : document, same) : [el];
      const texts = group.map(g => clean(own(g)) || clean(textAfter(g)) || clean(g.value));
      const several = group.length > 1 || type === 'radio';
      const label = several ? groupLabel(el, texts, group) : alone(el), lab = several ? found : (el.labels && el.labels[0]) || null;
      const box = several ? near(el, 'fieldset, [role=group], [role=radiogroup]') : null;
      push(el, { ctl: several ? 'group' : 'single', type, key: key || uniqueKey('q_' + slug(label)), selector: several && el.name ? same : sel(el, 'input'),
        label: clean(label || texts[0]), required: group.some(g => g.required) || needed(el, several ? label : `${label} ${mark(own(el)) ? '*' : ''}`, lab, box),
        options: texts, multi: type === 'checkbox', one: several ? clean(own(el)) || texts[0] : withWhat(el, clean(own(el)) || texts[0]),
        ...(type === 'checkbox' && several ? howMany(`${label} ${helpOf(box || up(el), label)}`, box) : {}) });
      continue;
    }
    if (isFile) {
      let raw = own(el, false), lab = (el.labels && el.labels[0]) || null;
      const box = near(el, '[role=group], fieldset');
      const DOC = /document|\bcv\b|resume|résumé|cover|letter|transcript|certificate|portfolio|photo|lebenslauf|anschreiben|lettre|carta|curr[ií]c/i;
      if (!clean(raw) || !DOC.test(raw)) {                    // "Attach", "Choose file": the question is above it
        const g = groupLabel(el, [clean(raw)]);
        if (clean(g) && (!clean(raw) || DOC.test(g) || /^(attach|upload|browse|choose|select|add|drop|drag|datei|parcourir|choisir|joindre|hochladen|adjuntar|subir|elegir|seleccionar)/i.test(clean(raw)))) { raw = g; lab = found; }
      }
      push(el, { ctl: 'file', type, key: keyOf(el, raw), selector: sel(el, tag), label: clean(raw), required: needed(el, raw, lab, box), multi: el.multiple },
        { accept: (el.getAttribute('accept') || '').toLowerCase() });
      continue;
    }
    const combo = tag === 'input' && isCombo(el);
    const { raw, lab } = ask(el);
    const options = tag === 'select' ? nativeOptions(el) : combo ? listed(el) : [];
    const help = helpOf(el, raw), plain = !combo && tag === 'input' && ['text', 'tel', ''].includes(type);
    // a date asked for in an ordinary text box, with a calendar behind it
    const pat = plain ? [el.placeholder, el.getAttribute('data-date-format'), el.getAttribute('data-format'), raw, help].map(datePattern).find(Boolean) : null;
    const dated = plain && (pat || /(pick|select|choose)( a)? date/i.test(el.placeholder || '') || /hasDatepicker|flatpickr-input|datepicker/i.test(String(el.className)));
    // a plain box whose answers are offered as it is typed in (a place, a school)
    const suggest = plain && !dated && type !== 'tel' && (/pac-target-input|autocomplete|typeahead|location-input/i.test(String(el.className))
      || !!(up(el) && [...up(el).children].some(x => x !== el && x.tagName !== 'LABEL' && /(dropdown|autocomplete|suggest|typeahead|results)/i.test(String(x.className)))));
    push(el, { ctl: tag === 'select' ? 'select' : combo ? 'combo' : 'text',
      type: dated ? 'datetext' : suggest ? 'suggest' : type, key: keyOf(el, raw), selector: sel(el, tag), label: clean(raw),
      required: needed(el, raw, lab), options, multi: tag === 'select' ? el.multiple : combo && many(el) },
      { ...limits(el, help), min: el.min || null, max: el.max || null, step: el.step && el.step !== 'any' ? el.step : null,
        order: pat ? pat.order : '', sep: pat ? pat.sep : '', hidden: !!over, readonly: !!el.readOnly, part: partOf(el, clean(raw), options) });
  }

  // ------------------------------------------------------------------ rich text boxes
  for (const el of fields('[contenteditable=""], [contenteditable=true], [contenteditable=plaintext-only]')) {
    if (outside(el) || taken(el) || hiddenAway(el) || (up(el) && up(el).isContentEditable)) continue;
    const { raw, lab } = ask(el);
    push(el, { ctl: 'rich', type: 'rich', key: keyOf(el, raw), selector: sel(el, el.tagName.toLowerCase()), label: clean(raw), required: needed(el, raw, lab) },
      limits(el, `${helpOf(el, raw)} ${el.getAttribute('data-maxlength') ? `max ${el.getAttribute('data-maxlength')} characters` : ''}`));
  }
  for (const f of fields('iframe')) {                        // an editor that lives in a frame of its own
    let body = null;
    try { body = f.contentDocument && f.contentDocument.body; } catch (e) { continue; }
    if (!body || !(body.isContentEditable || f.contentDocument.designMode === 'on') || hiddenAway(f) || outside(f)) continue;
    const { raw, lab } = ask(f);
    push(f, { ctl: 'rich', type: 'richframe', key: keyOf(f, raw), selector: sel(f, 'iframe'), label: clean(raw), required: needed(f, raw, lab) });
  }

  // ------------------------------------------------------------------ lists opened by a button
  const LISTS = '[role=combobox]:not(input), [role=listbox], [aria-haspopup=listbox]:not(input):not(select), button[aria-expanded][aria-controls]';
  for (const el of fields(LISTS)) {
    if (outside(el) || taken(el) || el.disabled || hiddenAway(el) || el.getAttribute('aria-disabled') === 'true') continue;
    if (order.some(x => holds(el, x) || holds(x, el))) continue;   // read already, by the input inside it
    const isList = el.getAttribute('role') === 'listbox';
    if (isList && el.id && all(document, `[aria-controls="${cssAttr(el.id)}"], [aria-owns="${cssAttr(el.id)}"]`).length) continue; // another control's open list
    if (!isList && el.getAttribute('role') !== 'combobox' && el.getAttribute('aria-haspopup') !== 'listbox') {
      const list = byId(el, el.getAttribute('aria-controls'));
      if (!PICK_WORDS.test(el.innerText || '') || !list || !(list.matches('[role=listbox], ul, ol') || all(list, '[role=option]').length)) continue;
    }
    if (near(el, '[class*=datepicker i], [class*=calendar i], [class*=iti__], .iti, .PhoneInput, nav, header, footer')) continue;
    let { raw, lab } = ask(el);
    const showing = clean(el.innerText);
    if (showing && clean(raw) === showing) { raw = groupLabel(el, [showing]); lab = found; }
    if (!clean(raw) || /cookie/i.test(raw)) continue;
    claimed.push(el);
    push(el, { ctl: 'combo', type: isList ? 'listbox' : 'button', key: keyOf(el, raw), selector: sel(el, el.tagName.toLowerCase()),
      label: clean(raw), required: needed(el, raw, lab), options: listed(el), multi: many(el) });
  }

  // ------------------------------------------------------------------ sliders drawn by script
  for (const el of fields('[role=slider]')) {
    if (outside(el) || taken(el) || el.tagName === 'INPUT' || !shown(el)) continue;
    const { raw, lab } = ask(el);
    push(el, { ctl: 'text', type: 'slider', key: keyOf(el, raw), selector: sel(el, el.tagName.toLowerCase()), label: clean(raw), required: needed(el, raw, lab) },
      { min: el.getAttribute('aria-valuemin'), max: el.getAttribute('aria-valuemax') });
  }

  // ------------------------------------------------------------------ choices with no input behind
  const choice = (box, list, kind, multi) => {
    const texts = list.map(text);
    let label = '', from = null;
    const by = named(box, box.getAttribute('aria-labelledby')).find(e => clean(e.innerText));
    const inside = all(box, 'label, legend, [class*=question], [class*=title]').find(x => !list.some(b => holds(b, x) || holds(x, b)) && clean(x.innerText) && !texts.includes(clean(x.innerText)));
    if (by) { label = by.innerText; from = by; }
    else if (inside) { label = inside.innerText; from = inside; }
    else { label = groupLabel(list[0], texts, list); from = found; }
    if (!clean(label) || /cookie/i.test(label)) return;
    const key = markOf(box, 'buttons');
    list.forEach((b, i) => b.setAttribute('data-im-i', String(i)));
    claimed.push(box);
    push(list[0], { ctl: 'buttons', type: kind, key: uniqueKey('q_' + slug(label)), selector: `[data-im-key="${key}"] [data-im-i]`,
      label: clean(label), required: needed(box, label, from, box), options: texts, multi, ...(multi ? howMany(label, box) : {}) });
  };
  for (const box of fields('[role=radiogroup]')) {
    if (outside(box) || taken(box)) continue;
    const list = all(box, '[role=radio]').filter(r => r.tagName !== 'INPUT' && !r.querySelector('input') && shown(r));
    if (list.length > 1 && !order.some(x => holds(box, x))) choice(box, list, 'radio', false);
  }
  for (const el of fields('[role=checkbox], [role=switch]')) {
    if (outside(el) || taken(el) || el.tagName === 'INPUT' || el.querySelector('input') || !shown(el)) continue;
    let list = [el], box = up(el);
    for (let i = 0; i < 4 && box && box !== root; i++, box = up(box)) {
      if (all(box, 'input:not([type=hidden]), select, textarea').length) break;
      const got = all(box, '[role=checkbox]').filter(shown);
      if (got.length > 1) { list = got; break; }
    }
    if (list.length > 1) { choice(box, list, 'checkbox', true); if (taken(el)) continue; }
    const t = clean(own(el)) || text(el) || clean(textAfter(el)) || clean(groupLabel(el, []));
    if (t) push(el, { ctl: 'single', type: el.getAttribute('role'), key: keyOf(el, t), selector: sel(el, el.tagName.toLowerCase()), label: t, required: needed(el, t, null), options: [t], multi: true, one: t });
  }
  // Yes/No and other choices drawn as a row of buttons (no radio inputs behind them): any box that
  // holds two or more short buttons and no input, with a question above them.
  const NOT_CHOICE = /^(upload|submit|next|continue|back|previous|apply|add|remove|delete|replace|cancel|save|close|autofill|attach|dropbox|google drive|paste|enter manually|browse|clear|edit|accept all|necessary only|weiter|zur[üu]ck|suivant|pr[ée]c[ée]dent|envoyer|siguiente|anterior|enviar|absenden|bold|italic|underline|undo|redo|link|bullet|list)\b|^\+/i;
  const BTN = 'button, [role=button], [role=radio]';
  for (const box of fields('div, fieldset, section, ul, [role=group], [role=radiogroup]')) {
    if (outside(box) || taken(box)) continue;
    if (box.querySelector('input:not([type=hidden]):not([type=checkbox]), select, textarea, [contenteditable=true]')) continue;
    const kids = [...box.children].flatMap(k => k.matches(BTN) ? [k] : [...k.children].filter(x => x.matches(BTN)));
    if (kids.length < 2) continue;
    if ([...box.querySelectorAll('input[type=checkbox]')].some(t => up(t).querySelectorAll(':scope > button').length < 2)) continue;
    if (claimed.some(c => holds(box, c)) || near(box, '[role=toolbar], [class*=toolbar i], [class*=calendar i], [class*=datepicker i], nav')) continue;
    const btns = kids.filter(b => (b.getAttribute('type') || 'button') !== 'submit' && shown(b) && !b.getAttribute('aria-haspopup')
      && text(b).length > 0 && text(b).length <= 60 && !NOT_CHOICE.test(text(b)));
    if (btns.length < 2 || btns.length > 12) continue;
    const several = btns.every(b => b.hasAttribute('aria-pressed')) && !(btns.length === 2 && btns.some(b => /^(yes|oui|ja|s[íi]|sim)$/i.test(text(b))))
      && /all that apply|select all|choose (up|any)|(choose|select|pick|tick) at least|mehrfach|plusieurs|varias/i.test(`${box.innerText} ${groupLabel(btns[0], btns.map(text), btns)}`);
    choice(box, btns, 'buttons', several);
  }

  // ------------------------------------------------------------------ a CV box with no file input
  // (the page makes one only when its button is pressed, or takes only what is dropped on it)
  if (!all(root, 'input[type=file]').length) {
    const DROP = /(upload|attach|add|drop|drag|choose|select|browse|hochladen|joindre|t[ée]l[ée]charger|adjuntar|subir)/i;
    const DOC = /resume|r[ée]sum[ée]|\bcv\b|curriculum|document|file|lebenslauf|datei|fichier|archivo/i;
    const maybe = fields('button, [role=button], [class*=dropzone i], [class*=drop-zone i], [class*=upload i]').filter(b => shown(b) && !outside(b)
      && DROP.test(text(b)) && DOC.test(text(b)) && text(b).length < 160 && !/linkedin|indeed|dropbox|google drive/i.test(text(b)));
    const el = maybe.find(b => !maybe.some(o => o !== b && holds(b, o)));
    if (el) {
      let raw = groupLabel(el, [text(el)]);
      if (!DOC.test(raw)) raw = text(el);
      push(el, { ctl: 'file', type: 'drop', key: uniqueKey('q_' + slug(raw)), selector: `[data-im-key="${markOf(el, 'drop')}"]`, label: clean(raw), required: needed(el, raw, found) }, { accept: '' });
    }
  }

  // ------------------------------------------------------------------ put together
  // In the order the page shows them, whichever pass read them.
  const list = out.map((c, i) => ({ c, el: order[i] })).sort((a, b) => a.el === b.el ? 0 : before(a.el, b.el) ? -1 : 1);
  // Month, day and year in boxes of their own are one date.
  for (let i = 0; i < list.length; i++) {
    const p = list[i].c.part;
    if (!p) continue;
    const run = [list[i]];
    for (let j = i + 1; j < list.length && run.length < 3; j++) {
      const q = list[j].c.part;
      if (!q || q.base !== p.base || run.some(r => r.c.part.part === q.part)) break;
      run.push(list[j]);
    }
    if (run.length < 2 || !run.some(r => r.c.part.part === 'y')) continue;
    let label = p.base;
    found = null;
    if (!label) label = groupLabel(run[0].el, run.map(r => r.c.label).filter(t => Object.values(PART).some(p => p.test(t)) || PICK_WORDS.test(t)), run.map(r => r.el));
    if (!clean(label)) continue;
    const lab = found, first = run[0].c;
    list.splice(i, run.length, { el: run[0].el, c: { ...first, ctl: 'text', type: 'dateparts', key: uniqueKey('q_' + slug(label)), label: clean(label),
      required: run.some(r => r.c.required) || mark(label) || starred(lab), options: [], help: '', section: sectionOf(run[0].el, label), maxlength: null, maxwords: null,
      parts: run.map(r => ({ part: r.c.part.part, selector: r.c.selector, ctl: r.c.ctl, type: r.c.type, options: r.c.options })), order: run.map(r => r.c.part.part).join('') } });
  }
  // A second place for the CV that only fills in the boxes ("Autofill from resume") is not a question.
  // Used, it makes the page draw its form again while it is being filled in, with its own guesses.
  const AUTOFILL = /auto-?\s?(fill|complete)|pre-?fill|fill (in |out )?(the|this|your) (form|application)|parse (my|your|the)? ?(resume|cv)|import (from )?(my |your |a )?(resume|cv)/i;
  const files = list.filter(x => x.c.ctl === 'file'), filler = x => AUTOFILL.test(x.c.label) || !!x.el.closest('[class*="autofill" i]');
  if (files.some(x => !filler(x) && /resume|r[ée]sum[ée]|\bcv\b|curriculum|lebenslauf/i.test(`${x.c.label} ${x.c.key}`)))
    for (const x of files) if (filler(x)) list.splice(list.indexOf(x), 1);
  // A job or a school asked for box by box ("Company name, Title, Start date, End date") under no
  // heading of its own: the dates are the dates of that job, never the day the person can start.
  const plainly = x => clean(x.c.label).replace(/[*:]+/g, '').trim();
  const PART_OF = [['Work experience', /^((current|previous|last|most recent|latest) )?(company|employer|organi[sz]ation)( name)?$/i],
    ['Education', /^(school|university|college|institution)( name)?$|^(school|university) or/i]];
  list.forEach((x, i) => {
    if (!/^(start|end)( date)?( month| year)?$/i.test(plainly(x))) return;
    for (let j = i - 1; j >= 0 && j >= i - 6; j--) {
      const kind = PART_OF.find(([, rx]) => rx.test(plainly(list[j])));
      if (!kind) continue;
      let end = i;
      while (end + 1 < list.length && end < i + 6 && /^((start|end)( date)?( month| year)?|(this is my |my )?current (role|job|position)|(i )?(currently|still) work.*|present)$/i.test(plainly(list[end + 1]))) end++;
      for (let k = j; k <= end; k++) list[k].c.section = kind[0];
      return;
    }
  });
  // The country code beside a telephone box belongs to the number, not to where the person lives.
  list.forEach(({ c, el }, i) => {
    if (!['select', 'combo'].includes(c.ctl)) return;
    const tel = list.slice(i + 1, i + 3).find(x => x.c.type === 'tel' || /phone|mobile|telefon|t[ée]l[ée]phone|tel[ée]fono/i.test(x.c.label));
    if (!tel) return;
    const codes = c.options.filter(o => /\+\s?\d{1,4}\b/.test(o)).length;
    let box = up(el);
    while (box && !holds(box, tel.el)) box = up(box);
    const pair = box && list.filter(x => holds(box, x.el)).length <= 2;
    if (codes > 1 && codes >= c.options.length / 2 || pair && box !== root && /country|code|dial|prefix|\bland\b|pays|pa[ií]s|vorwahl|phone/i.test(`${c.label} ${c.key}`)) c.dial = true;
  });
  const met = {};
  for (const { c } of list) {
    delete c.part;
    // which of several alike this is: the second "Job title" under "Work experience"
    const k = `${c.section}|${c.label}|${c.ctl}`;
    c.entry = met[k] = (met[k] === undefined ? -1 : met[k]) + 1;
    c.locate = { label: c.label, section: c.section, entry: c.entry, ctl: c.ctl, type: c.type };
  }
  const controls = list.map(x => x.c);

  // "Add another" buttons, and the part of the form each belongs to
  const ADD = /^\+?\s*(add|\+|ajouter|a[ñn]adir|agregar|adicionar)\b(?!.*(cart|file|resume|cv|cover|attachment))|hinzuf[üu]gen$/i;
  const adders = fields('button, [role=button], a').filter(b => shown(b) && !outside(b) && text(b).length < 50 && ADD.test(text(b)))
    .slice(0, 12).map(b => ({ text: text(b), selector: `[data-im-key="${markOf(b, 'add')}"]`, section: sectionOf(b, text(b)) }));

  // A human check only counts when a person would have to do something: a visible checkbox or
  // picture puzzle. Invisible reCAPTCHA (Ashby, many others: the small badge in the corner, and a
  // hidden challenge frame) and score-only checks ask nothing of anyone, so the form goes on.
  const CHECK = /recaptcha|hcaptcha|turnstile|challenges\.cloudflare\.com|arkoselabs|funcaptcha/i;
  const onScreen = el => {
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
    }
    const r = el.getBoundingClientRect();
    return r.width >= 30 && r.height >= 30 && r.bottom > -50 && r.top > -2000 && r.left > -2000;
  };
  const silent = el => /[?&#]size=invisible\b/i.test(el.getAttribute('src') || '')
    || el.closest('[data-size=invisible], [data-badge], .grecaptcha-badge') !== null;
  const frames = [...document.querySelectorAll('iframe')]
    .filter(f => CHECK.test(f.getAttribute('src') || '') || CHECK.test(f.getAttribute('title') || ''));
  const widgets = [...document.querySelectorAll('.g-recaptcha, .h-captcha, .cf-turnstile, [data-sitekey]')]
    .filter(w => !silent(w) && !w.querySelector('iframe'));
  // An empty place for one takes no room: it has not drawn yet, or never will (Lever's asks nobody
  // anything unless it doubts them). `checking` says to look again shortly.
  const captcha = frames.some(f => !silent(f) && onScreen(f)) || widgets.some(onScreen);
  const checking = !captcha && widgets.some(w => getComputedStyle(w).display !== 'none');
  // The page's own "Apply" button, for when the form is behind it (a link to the form, or a button
  // that opens it). Marked so it can be pressed; nothing is pressed here.
  const APPLY = /^\s*(apply|apply now|apply here|apply for (this|the) (job|role|position)|apply to this job|apply online|i'?m interested|start (your )?application|easy apply|(jetzt |hier |online )?bewerben|postuler( maintenant)?|je postule|candidater|aplicar( ahora)?|solicitar( empleo)?|inscribirme|postularme|candidatar-se|candidati( ora)?|solliciteer( nu| direct)?)\s*[→>]?\s*$/i;
  let apply = null;
  for (const el of all(document, 'a, button, [role=button], input[type=button], input[type=submit]')) {
    const t = (el.innerText || el.value || el.getAttribute('aria-label') || '').trim();
    if (!t || t.length > 40 || !APPLY.test(t) || !shown(el) || holds(root, el) && controls.length) continue;
    el.setAttribute('data-im-key', 'apply-0');
    apply = { selector: '[data-im-key="apply-0"]', href: el.tagName === 'A' ? el.href || '' : '', text: t };
    break;
  }
  let said = (document.body.innerText || '').slice(0, 4000);
  if (shadowed) for (const h of all(document, '*')) if (h.shadowRoot && said.length < 4000) for (const c of h.shadowRoot.children) said += '\n' + (c.innerText || '');
  return { url: location.href, title: document.title, lang: (html.lang || '').toLowerCase(), text: said.slice(0, 5000),
           controls, adders, captcha, checking, upload: controls.some(c => c.ctl === 'file'), formScore, apply };
}
