() => {
  // The questions of the application form that must be answered and are still empty, by name. Only
  // that form (marked by scan_form.js): an empty job-alert box elsewhere on the page is not something
  // the application needs.
  const shadowed = [...document.querySelectorAll('*')].some(e => e.shadowRoot);
  const all = (root, sel) => {                                // web components too
    if (!shadowed) return [...root.querySelectorAll(sel)];
    const out = [];
    const walk = r => { for (const e of r.children) { if (e.matches(sel)) out.push(e); if (e.shadowRoot) walk(e.shadowRoot); walk(e); } };
    if (root.shadowRoot) walk(root.shadowRoot);
    walk(root);
    return out;
  };
  const up = e => e.parentElement || (e.getRootNode() instanceof ShadowRoot ? e.getRootNode().host : null);
  const holds = (a, b) => { for (let e = b; e; e = up(e)) if (e === a) return true; return false; };
  const byId = (el, id) => { const r = el.getRootNode(); return (r.getElementById && r.getElementById(id)) || document.getElementById(id); };
  const root = all(document, '[data-im-form]')[0] || document.body;
  const shown = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const unseen = el => {                                      // hidden, or the hidden half of a drawn control
    const s = getComputedStyle(el);
    return !shown(el) || Number(s.opacity) === 0 || el.getAttribute('aria-hidden') === 'true';
  };
  const HOLDER = /^\s*(-+|please )?\s*(select|choose|pick|search|ausw[äa]hlen|bitte|s[ée]lection|choisi|seleccion|elige|elegir|escoger|selecion|escolh|scegli|kies|wybierz|v[äa]lj|v[æa]lg)|^[-–—. ]*$|\.\.\.$|…$/i;
  // What a list drawn by script shows as chosen: the words in its box, not its input (which most of
  // them empty again once something is chosen).
  const drawn = el => {
    const tidy = t => (t || '').replace(/\s+/g, ' ').trim();
    if (el.getAttribute('role') === 'listbox') return all(el, '[role=option][aria-selected=true]').filter(o => o.getAttribute('data-value') !== '').map(o => tidy(o.innerText)).filter(t => t && !HOLDER.test(t));
    if (el.tagName !== 'INPUT') { const t = tidy(el.innerText || el.value); return t && !HOLDER.test(t) && !el.hasAttribute('data-placeholder') ? [t] : []; }
    const CHOSEN = '[class*=single-value i], [class*=singlevalue i], [class*=multi-value__label i], [class*=multivalue i], [class*=chip i], [class*=token i], [class*=tag i], [class*=selection-item i], [class*=selected i]';
    for (let i = 0, n = up(el); n && i < 5; i++, n = up(n)) {
      if (all(n, 'input:not([type=hidden]), select, textarea').some(x => x !== el && !unseen(x))) break;
      const got = all(n, CHOSEN).filter(x => shown(x) && !holds(x, el) && !x.closest('[role=option], [role=listbox], label') && tidy(x.innerText) && !HOLDER.test(tidy(x.innerText)));
      const inner = got.filter(x => !got.some(y => y !== x && holds(x, y)));
      if (inner.length) return inner.map(x => tidy(x.innerText).replace(/\s*[×✕✖]$/, ''));
    }
    return el.value.trim() ? [el.value.trim()] : [];
  };
  const host = el => (el.getRootNode() instanceof ShadowRoot ? el.getRootNode().host : null);
  const label = el => ((el.labels && el.labels[0] && el.labels[0].innerText) || el.getAttribute('aria-label')
    || (el.getAttribute('aria-labelledby') || '').split(/\s+/).map(i => i && byId(el, i)).filter(Boolean).map(e => e.innerText).join(' ')
    || (host(el) && host(el).getAttribute('label')) || el.placeholder || el.name || el.id || '').replace(/[*\u2731]/g, '').replace(/\s+/g, ' ').trim();
  const out = [], met = new Set();
  for (const el of all(root, 'input, select, textarea')) {
    if (el.closest('[data-im-other]')) continue;
    const t = (el.type || '').toLowerCase();
    if (['hidden', 'submit', 'button', 'image', 'reset', 'search', 'password'].includes(t) || el.disabled) continue;
    const need = el.required || el.getAttribute('aria-required') === 'true';
    if (!need) continue;
    if (t === 'file') {
      // a site may take the file and empty the box again: then it shows the file's name
      const box = el.closest('[role=group], fieldset, li, [class*=field i]') || up(el);
      if (!el.files.length && !/\.(pdf|docx?|rtf|txt|odt)\b(?!,)/i.test((box && box.innerText || '').replace(/[^\n]*(accept|format|types?|allowed|only)[^\n]*/gi, ''))) out.push(label(el));
      continue;
    }
    if (t === 'checkbox' || t === 'radio') {
      // boxes that share a name are one question: one tick answers it
      if (!shown(el) && !(el.labels && el.labels[0] && shown(el.labels[0]))) continue;
      const key = t + (el.name || el.id);
      if (met.has(key)) continue;
      met.add(key);
      const same = el.name ? all(root, `input[type=${t}]`).filter(x => x.name === el.name) : [el];
      if (!same.some(x => x.checked)) out.push(label(el));
      continue;
    }
    if (unseen(el) || el.closest('[aria-hidden=true]')) continue;
    if (!(el.value || '').trim() && !drawn(el).length) out.push(label(el));
  }
  return [...new Set(out)].filter(Boolean);
}
