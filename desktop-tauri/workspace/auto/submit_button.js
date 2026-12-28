([own, generic]) => {
  // Finds the application's own submit button and marks it [data-im-submit]. Nothing is pressed.
  // The system's known button comes first, then the general rule; only one that is on screen, in the
  // application form (marked by scan_form.js) or plainly named as sending an application, and never a
  // cookie notice's, an upload's, a sign-in's or a newsletter's. Returns its words, or null.
  const shown = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const parts = sel => (sel || '').split(/,(?![^(]*\))/).map(s => s.trim()).filter(Boolean);
  const find = sel => {
    const out = [];
    for (const p of parts(sel)) {
      const m = p.match(/^(.*?):has-text\((['"])(.*)\2\)\s*$/);
      try {
        if (m) {
          for (const el of document.querySelectorAll(m[1] || '*')) {
            if ((el.innerText || el.value || '').toLowerCase().includes(m[3].toLowerCase())) out.push(el);
          }
        } else out.push(...document.querySelectorAll(p));
      } catch (e) { /* a selector this page cannot take */ }
    }
    return [...new Set(out)].sort((a, b) => (a === b ? 0 : a.compareDocumentPosition(b) & 4 ? -1 : 1));
  };
  const NOT = /cookie|consent|privacy|accept all|decline|reject|necessary|upload|attach|choose file|import|autofill|resume from|sign (in|up)|log ?in|search|subscribe|alert|save|add\b|\+|remove|cancel|share|refer|^\s*(next|continue)\b/i;
  const SEND = /submit|send|apply|finish|complete/i;
  const SURE = /(submit|send)( my| your| the)? ?application|^\s*submit\s*$|^\s*apply\s*(now)?\s*$/i;
  const root = document.querySelector('[data-im-form]') || document.body;
  const words = el => (el.innerText || el.value || el.getAttribute('aria-label') || '').trim();
  const cookie = el => !!el.closest('[id*=cookie i], [class*=cookie i], [data-ui*=cookie i], [id*=consent-banner i], [data-im-other]');
  const inForm = el => root.contains(el) || (el.form && el.form === root);
  const good = el => {
    const t = words(el);
    if (!shown(el) || cookie(el) || (t && !SURE.test(t) && NOT.test(t))) return false;
    return inForm(el) || SURE.test(t);
  };
  for (const e of document.querySelectorAll('[data-im-submit]')) e.removeAttribute('data-im-submit');
  for (const sel of [own, generic]) {
    const all = find(sel).filter(good);
    if (!all.length) continue;
    const near = all.filter(inForm), pool = near.length ? near : all;
    const said = pool.filter(e => SEND.test(words(e))), best = said.length ? said : pool;
    const el = best[best.length - 1];
    el.setAttribute('data-im-submit', '1');
    return words(el) || 'submit';
  }
  return null;
}
