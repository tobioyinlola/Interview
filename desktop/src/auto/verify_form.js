(items) => {
  // What the page really holds, read just before it is sent. For each control that was filled in
  // (items: {selector, ctl, type, parts, names}) the value as the page has it, the choice it shows, the
  // files in it, and what the page itself says is wrong with it. Nothing is changed.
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
  const tidy = t => (t || '').replace(/\s+/g, ' ').trim();
  const find = sel => { try { return all(document, sel); } catch (e) { return []; } };
  const ON = /(^|[\s_-])(selected|active|checked|chosen|on|pressed)([\s_-]|$)/i;
  // is this drawn choice (a button, a box with a role) the one that is on? null: it does not say
  const on = b => {
    for (const a of ['aria-checked', 'aria-pressed', 'aria-selected']) if (b.hasAttribute(a)) return b.getAttribute(a) === 'true';
    const st = b.getAttribute('data-state') || '';
    if (/^(on|checked|active|selected)$/.test(st)) return true;
    if (/^(off|unchecked|inactive)$/.test(st)) return false;
    return ON.test(String(b.className)) ? true : null;
  };
  // words about this control only: the messages in the smallest box round it that holds no other
  const aside = (el, sel, most = 4) => {
    for (let n = up(el), i = 0; n && i < most; n = up(n), i++) {
      if (all(n, 'input:not([type=hidden]), select, textarea').some(x => x !== el && !(x.name && x.name === el.name) && !unseen(x))) return null;
      const e = all(n, sel).find(x => !holds(x, el) && shown(x) && tidy(x.innerText) && x.innerText.length < 220);
      if (e) return e;
    }
    return null;
  };
  const complaint = el => {
    const by = (el.getAttribute('aria-errormessage') || '').split(/\s+/).map(i => i && byId(el, i)).find(e => e && shown(e) && tidy(e.innerText));
    const e = by || aside(el, '[role=alert], [class*=error i], [class*=invalid i]');
    return e ? tidy(e.innerText).slice(0, 200) : '';
  };
  const FAILED = /(upload|file|attach\w*|document|resume|cv)[^.\n]{0,50}(fail|error|could ?n.?t|unable|too (large|big)|not (supported|allowed|accepted)|invalid|try again)|(fail|error|could ?n.?t|unable)[^.\n]{0,40}(upload|attach|process your (file|cv|resume))/i;
  const WORKING = /uploading|analy[sz]ing|processing|parsing|reading your|scanning|please wait|\b\d{1,2}\s?%/i;
  const one = it => {
    const els = find(it.selector), el = els[0];
    const r = { found: els.length > 0, value: '', chosen: null, files: [], wrong: false, error: '', busy: false };
    if (!el) return r;
    r.disabled = !!el.disabled;
    if (it.ctl === 'file') {
      r.files = [...(el.files || [])].map(f => f.name);
      // Greenhouse: a file given before the page is awake stays in the hidden box and is never sent.
      // Its own widget is what counts, and it can take one once it has the addresses to send it to.
      const own = el.closest('.file-upload[aria-labelledby^="upload-label-"][data-allow-s3]');
      if (own) {
        r.files = all(own, '.file-upload__filename').filter(shown).map(x => tidy(x.innerText)).filter(Boolean);
        r.asleep = !performance.getEntriesByType('resource').some(e => /\/presigned_fields\b/.test(e.name) && e.responseEnd > 0);
      }
      let box = up(el);
      for (let i = 0; i < 4 && up(box) && box !== document.body; i++) { if (all(up(box), 'input:not([type=hidden]):not([type=file]), select, textarea').some(x => !unseen(x)) || all(up(box), 'input[type=file]').length > 1) break; box = up(box); }
      const t = tidy(box.innerText);
      r.shows = (it.names || []).some(n => t.includes(n) || n.length > 12 && t.includes(n.slice(0, 10)));
      r.kept = /\b(uploaded|attached|file added|remove|replace|delete|entfernen|supprimer|eliminar|hochgeladen)\b/i.test(t);
      r.busy = WORKING.test(t) || all(box, 'progress, [role=progressbar], [aria-busy=true]').some(shown);
      if (own) { r.shows = r.files.length > 0; r.kept = false; }
      const m = t.match(FAILED);
      r.error = m ? t.slice(Math.max(0, m.index - 20), m.index + 140) : '';
      r.wrong = !!m;
      return r;
    }
    if (it.type === 'dateparts') {
      r.value = it.parts.map(p => { const e = find(p.selector)[0]; if (!e) return ''; return p.ctl === 'select' ? tidy((e.selectedOptions[0] || {}).text) : p.ctl === 'combo' ? drawn(e)[0] || '' : e.value; });
    } else if (it.ctl === 'select') {
      r.chosen = [...el.selectedOptions].filter(o => o.value !== '').map(o => tidy(o.text));
    } else if (it.ctl === 'combo') r.chosen = drawn(el);
    else if (it.ctl === 'group') {
      r.chosen = els.map((x, i) => (x.checked ? i : -1)).filter(i => i >= 0);
    } else if (it.ctl === 'buttons') {
      const is = els.map(on);
      r.chosen = is.some(x => x !== null) ? is.map((x, i) => (x ? i : -1)).filter(i => i >= 0) : null;
      if (it.type === 'buttons' && r.chosen && !r.chosen.length && !els.some(b => b.hasAttribute('aria-pressed') || b.hasAttribute('aria-checked') || b.hasAttribute('data-state'))) r.chosen = null;
    } else if (it.ctl === 'single') r.value = (el.tagName === 'INPUT' ? el.checked : el.getAttribute('aria-checked') === 'true') ? 'yes' : '';
    else if (it.type === 'richframe') { try { r.value = (el.contentDocument.body.innerText || '').trim(); } catch (e) { r.value = null; } }
    else if (it.ctl === 'rich') r.value = (el.innerText || '').trim();
    else if (it.type === 'slider') r.value = el.getAttribute('aria-valuenow') || '';
    else r.value = String(el.value == null ? '' : el.value);
    // what the browser or the page says is wrong with it
    const at = it.ctl === 'group' ? els.find(x => x.getAttribute('aria-invalid') === 'true') || el : el;
    r.wrong = at.getAttribute('aria-invalid') === 'true';
    r.blocks = !!(at.willValidate && !at.checkValidity() && !(at.form && at.form.noValidate));
    if (r.wrong || r.blocks) r.error = complaint(at) || (r.blocks ? at.validationMessage : '');
    return r;
  };
  const failed = performance.getEntriesByType('resource').filter(e => e.responseStatus >= 400 && /^(fetch|xmlhttprequest)$/.test(e.initiatorType)
    && /upload|file|attach|resume|\bcv\b|document|s3[.-]/i.test(e.name)).map(e => ({ at: e.startTime, status: e.responseStatus }));
  return { url: location.href, now: performance.now(), controls: items.map(one), failed };
}
