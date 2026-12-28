() => {
  // Which form is the application? Each <form> is scored: a CV upload and the questions an
  // application asks count for it; a password box (sign-in), or a small form about search, a
  // newsletter or a coupon counts against it. The best one is read; when none stands out, the whole
  // page is read, leaving out the forms that are plainly something else.
  const WANT = /resume|\bcv\b|curriculum|cover letter|first.?name|last.?name|full.?name|linkedin|phone|apply|application|authori[sz]|sponsor|portfolio|salary/gi;
  const AVOID = /search|newsletter|subscribe|sign.?in|log.?in|password|coupon|promo|keyword|feedback|unsubscribe/i;
  const fieldsOf = f => [...f.querySelectorAll('input, select, textarea')].filter(x =>
    !['hidden', 'submit', 'button', 'image', 'reset'].includes((x.type || '').toLowerCase()));
  const score = f => {
    const fields = fieldsOf(f);
    const hay = ((f.innerText || '').slice(0, 3000) + ' ' +
      fields.map(x => `${x.name || ''} ${x.id || ''} ${x.placeholder || ''} ${x.getAttribute('aria-label') || ''}`).join(' '));
    let n = Math.min(fields.length, 15) + Math.min((hay.match(WANT) || []).length * 2, 20);
    if (f.querySelector('input[type=file]')) n += 10;
    if (f.querySelector('input[type=password]')) n -= 15;
    if (fields.length <= 3 && AVOID.test(hay)) n -= 10;
    return n;
  };
  const forms = [...document.querySelectorAll('form')].map(f => ({ f, n: score(f) })).sort((a, b) => b.n - a.n);
  const best = forms.length && forms[0].n >= 8 ? forms[0] : null;
  const root = best ? best.f : document.body;
  const elsewhere = best ? [] : forms.filter(x => x.n < 0).map(x => x.f); // plainly not the application
  const formScore = best ? best.n : score(document.body);
  const outside = el => elsewhere.some(f => f.contains(el));
  // Marked for the checks that follow (validate_form.js, submit_button.js): they look at this form
  // only, never at a job-alert box or a search elsewhere on the page.
  for (const e of document.querySelectorAll('[data-im-form], [data-im-other]')) {
    e.removeAttribute('data-im-form'); e.removeAttribute('data-im-other');
  }
  root.setAttribute('data-im-form', '1');
  for (const f of elsewhere) f.setAttribute('data-im-other', '1');
  const shown = el => {
    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const mark = t => /[*\u2731]/.test(t || '');
  // Many systems draw the star with styling only (Ashby: class "_required_f7cvd_91"): the words of
  // the label do not hold it, its class does.
  const starred = l => !!l && (mark(l.innerText)
    || /(^|[\s_-])required([\s_-]|$)/i.test(String(l.className || '').replace(/(not|non|un)[_-]?required/gi, '')));
  const clean = t => (t || '').replace(/[*\u2731]/g, ' ').replace(/\s+/g, ' ').trim();
  const own = (el, hint = true) => {
    let t = '';
    if (el.labels && el.labels.length) t = el.labels[0].innerText;
    const by = el.getAttribute('aria-labelledby');
    if (!t && by) t = by.split(' ').map(i => (document.getElementById(i) || {}).innerText || '').join(' ');
    if (!t) t = el.getAttribute('aria-label') || '';
    if (!t && hint) t = el.placeholder || '';
    return t;
  };
  let found = null;                                          // the element the last group label came from
  const named = ids => (ids || '').split(/\s+/).map(i => document.getElementById(i)).filter(Boolean);
  const groupLabel = (el, texts) => {
    found = null;
    const fs = el.closest('fieldset, [role=group], [role=radiogroup]');
    const lg = fs && fs.querySelector('legend');
    if (lg && lg.innerText.trim()) { found = lg; return lg.innerText; }
    if (fs && fs.getAttribute('aria-label')) return fs.getAttribute('aria-label');
    const by = fs ? named(fs.getAttribute('aria-labelledby')).filter(e => (e.innerText || '').trim()) : [];
    if (by.length) { found = by[0]; return by.map(e => e.innerText).join(' '); }
    let node = el.parentElement;
    for (let i = 0; i < 6 && node; i++, node = node.parentElement) {
      for (const c of node.querySelectorAll('legend, label, h3, h4, [class*=label], [class*=question]')) {
        const t = (c.innerText || '').trim();
        if (t && t.length < 300 && !texts.includes(clean(t)) && !c.querySelector('input')) { found = c; return t; }
      }
    }
    return '';
  };
  // The question above a box that has no label of its own (a script-drawn list, a date box): the
  // nearest label around it, never one that belongs to another box.
  const nearLabel = el => {
    let node = el.parentElement;
    for (let i = 0; i < 5 && node && node !== root; i++, node = node.parentElement) {
      if ([...node.querySelectorAll('input, select, textarea')].filter(x => x !== el && shown(x)).length) return null;
      for (const c of node.querySelectorAll('legend, label, [class*=label], [class*=question]')) {
        const t = (c.innerText || '').trim();
        if (!t || t.length >= 300 || c.contains(el)) continue;
        const other = c.getAttribute('for') && document.getElementById(c.getAttribute('for'));
        if (other && other !== el) continue;
        return c;
      }
    }
    return null;
  };
  const cssAttr = v => String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const sel = (el, k) => el.id ? `[id="${cssAttr(el.id)}"]` : `${k}[name="${cssAttr(el.name)}"]`;
  const slug = t => clean(t).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50);
  const out = [], seen = new Set(), grouped = new Set();
  let nn = 0;
  for (const el of root.querySelectorAll('input, select, textarea')) {
    const type = (el.type || '').toLowerCase();
    if (['hidden', 'submit', 'button', 'image', 'reset', 'search'].includes(type) || el.disabled) continue;
    if (outside(el)) continue;                               // a search box, a newsletter, a sign-in
    const isFile = type === 'file';
    // hidden fields and honeypots are skipped; but a radio or checkbox drawn as a styled circle has its
    // real input hidden, and is shown by its label or its box
    const styled = (type === 'radio' || type === 'checkbox') &&
      ((el.labels && el.labels[0] && shown(el.labels[0])) || (el.parentElement && shown(el.parentElement)));
    if (!isFile && !styled && !shown(el)) continue;
    const tag = el.tagName.toLowerCase();
    if (type === 'checkbox') {
      // Yes and No drawn as buttons with a hidden tick box behind them: read below, as the buttons
      if (el.parentElement && el.parentElement.querySelectorAll(':scope > button').length >= 2) continue;
      // "tick all that apply": one question, though every box has a name of its own
      const box = el.closest('fieldset, [role=group]');
      const all = box ? [...box.querySelectorAll('input[type=checkbox]')] : [];
      if (all.length > 1 && new Set(all.map(x => x.name)).size > 1 && !box.querySelector('fieldset, [role=group]')
        && !box.querySelector('input:not([type=checkbox]):not([type=hidden]), select, textarea')) {
        if (grouped.has(box)) continue;
        const texts = all.map(g => clean(own(g)));
        const label = groupLabel(el, texts);
        if (clean(label)) {
          grouped.add(box);
          const key = 'checks-' + grouped.size;
          box.setAttribute('data-im-key', key);
          out.push({ ctl: 'group', type, key: 'q_' + slug(label), selector: `[data-im-key="${key}"] input[type="checkbox"]`,
            label: clean(label), required: all.some(g => g.required) || starred(found) || mark(label),
            options: texts, multi: true, one: '' });
          continue;
        }
      }
    }
    // no name and no id (Ashby's lists): marked, so it can be pointed at again
    let mine = '';
    if (!el.id && !el.name) {
      mine = 'box-' + (nn++);
      el.setAttribute('data-im-key', mine);
    }
    if (type === 'radio' || type === 'checkbox') {
      if (mine) continue;                                    // a tick box nobody named says nothing
      const key = el.name || el.id;
      if (seen.has(type + key)) continue;
      seen.add(type + key);
      const group = el.name ? [...document.querySelectorAll(`input[type=${type}][name="${cssAttr(el.name)}"]`)] : [el];
      const texts = group.map(g => clean(own(g)));
      const label = groupLabel(el, texts);
      const many = group.length > 1 || type === 'radio';
      const gsel = many && el.name ? `input[type="${type}"][name="${cssAttr(el.name)}"]` : sel(el, 'input');
      out.push({ ctl: many ? 'group' : 'single', type, key, selector: gsel,
        label: clean(label || texts[0]), required: group.some(g => g.required) || starred(found) || mark(label),
        options: texts, multi: type === 'checkbox', one: clean(own(el)) });
      continue;
    }
    let raw = own(el, false), lab = (el.labels && el.labels[0]) || null;
    if (!raw) { lab = nearLabel(el); raw = lab ? lab.innerText : ''; }
    if (!raw) raw = el.placeholder || groupLabel(el, []);
    const key = el.id || el.name || 'q_' + (slug(raw) || mine);
    if (seen.has(key)) continue;
    seen.add(key);
    const combo = el.getAttribute('role') === 'combobox' || el.getAttribute('aria-haspopup') === 'listbox';
    const options = tag === 'select'
      ? [...el.options].filter(o => o.value !== '' && !/^select/i.test(o.text.trim())).map(o => o.text.trim())
      : [];
    // a date asked for in an ordinary text box, with a calendar behind it
    const dated = !combo && tag === 'input' && type !== 'date'
      && /(pick|select|choose)( a)? date|^(mm|dd|yyyy)\s*[\/.-]\s*(mm|dd)/i.test(el.placeholder || '');
    out.push({ ctl: isFile ? 'file' : tag === 'select' ? 'select' : combo ? 'combo' : 'text',
      type: dated ? 'datetext' : type, key,
      selector: mine ? `[data-im-key="${mine}"]` : sel(el, tag), label: clean(raw),
      required: el.required || el.getAttribute('aria-required') === 'true' || mark(raw) || starred(lab),
      options, multi: false, one: '' });
  }
  // Yes/No and other choices drawn as a row of buttons (no radio inputs behind them): any box that
  // holds two or more short buttons and no input, with a question above them.
  const NOT_CHOICE = /^(upload|submit|next|continue|back|apply|add|remove|delete|replace|cancel|save|close|autofill|accept all|necessary only)/i;
  let bi = 0;
  const claimed = [];
  for (const box of root.querySelectorAll('div, fieldset, section, ul, [role=group], [role=radiogroup]')) {
    if (outside(box)) continue;
    if (box.querySelector('input:not([type=hidden]):not([type=checkbox]), select, textarea')) continue;
    const ticks = [...box.querySelectorAll('input[type=checkbox]')];
    if (ticks.some(t => t.parentElement.querySelectorAll(':scope > button').length < 2)) continue;
    if (claimed.some(c => c.contains(box) || box.contains(c))) continue;
    const btns = [...box.querySelectorAll(':scope > button, :scope > * > button')].filter(b => (b.getAttribute('type') || 'button') !== 'submit'
      && shown(b) && (b.innerText || '').trim().length > 0 && (b.innerText || '').trim().length <= 40 && !NOT_CHOICE.test((b.innerText || '').trim()));
    if (btns.length < 2 || btns.length > 12) continue;
    const texts = btns.map(b => clean(b.innerText));
    const inside = box.querySelector('label, legend, [class*=question], [class*=title]');
    let label = '', from = null;
    if (inside && !texts.includes(clean(inside.innerText)) && inside.innerText) { label = inside.innerText; from = inside; }
    else { label = groupLabel(btns[0], texts); from = found; }
    if (!clean(label) || /cookie/i.test(label)) continue;
    const key = 'buttons-' + (bi++);
    box.setAttribute('data-im-key', key);
    claimed.push(box);
    out.push({ ctl: 'buttons', type: 'buttons', key, selector: `[data-im-key="${key}"] button`,
      label: clean(label), required: mark(label) || starred(from), options: texts, multi: false, one: '' });
  }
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
  const captcha = frames.some(f => !silent(f) && onScreen(f)) || widgets.some(w => {
    const s = getComputedStyle(w);
    return s.display !== 'none' && s.visibility !== 'hidden';
  });
  // The page's own "Apply" button, for when the form is behind it (a link to the form, or a button
  // that opens it). Marked so it can be pressed; nothing is pressed here.
  const APPLY = /^\s*(apply|apply now|apply here|apply for (this|the) (job|role|position)|apply to this job|apply online|i'?m interested|start (your )?application|easy apply)\s*[→>]?\s*$/i;
  let apply = null;
  for (const el of document.querySelectorAll('a, button, [role=button], input[type=button], input[type=submit]')) {
    const t = (el.innerText || el.value || el.getAttribute('aria-label') || '').trim();
    if (!t || t.length > 40 || !APPLY.test(t) || !shown(el) || root.contains(el) && out.length) continue;
    el.setAttribute('data-im-key', 'apply-0');
    apply = { selector: '[data-im-key="apply-0"]', href: el.tagName === 'A' ? el.href || '' : '', text: t };
    break;
  }
  return { url: location.href, title: document.title, text: (document.body.innerText || '').slice(0, 4000),
           controls: out, captcha, upload: !!root.querySelector('input[type=file]'), formScore, apply };
}
