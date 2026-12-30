({ selector, scroll }) => {
  // The choices a list drawn by script shows for one control, each marked [data-im-opt="n"] so it can
  // be pressed. With `scroll` the list is first moved on by a screen (long lists draw only a part).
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
  const tidy = t => (t || '').replace(/\s+/g, ' ').trim();
  let el = null;
  try { el = all(document, selector)[0] || null; } catch (e) { /* not on this page */ }
  if (!el) return { options: [], busy: false, more: false, open: false, scrolls: false };
  if (scroll === 'arrow') {                                   // the small button beside it that opens the list
    const at = el.getBoundingClientRect();
    for (let n = up(el), i = 0; n && i < 3; n = up(n), i++) {
      if (all(n, 'input:not([type=hidden]), select, textarea').length > 1) break;
      const b = all(n, 'button, [role=button], [class*=indicator i], [class*=arrow i]').find(x => { const r = x.getBoundingClientRect();
        return x !== el && shown(x) && !holds(x, el) && !x.disabled && r.width <= 60 && r.top < at.bottom && r.bottom > at.top && r.left >= at.left
          && !/clear|remove|delete|effacer|l[öo]schen|quitar/i.test(`${x.getAttribute('aria-label') || ''} ${x.className.baseVal ?? x.className}`)
          && (!tidy(x.innerText) || /open|show|toggle|▼|▾|⌄/i.test(`${x.innerText} ${x.getAttribute('aria-label') || ''}`)); });
      if (b) { b.setAttribute('data-im-arrow', ''); return { options: [], open: false, more: false, busy: false, scrolls: false, arrow: true }; }
    }
    return { options: [], open: false, more: false, busy: false, scrolls: false, arrow: false };
  }
  const OPTION = "[role=option], [class*=select__option], [id*='-option-'], .pac-item, .select2-results__option, .select2-result-selectable, .chosen-results li, .ui-menu-item";
  for (const o of all(document, '[data-im-arrow]')) o.removeAttribute('data-im-arrow');
  let list = null;                                            // the list this control says it opens
  for (let e = el, i = 0; e && i < 4 && !list; e = up(e), i++) {
    for (const id of `${e.getAttribute('aria-controls') || ''} ${e.getAttribute('aria-owns') || ''}`.split(/\s+/)) { const x = id && byId(e, id); if (x && x !== e && !holds(x, el) && (x.matches('[role=listbox], ul, ol, [role=menu], [role=dialog]') || all(x, OPTION).length)) list = x; }
    if (e !== el && all(e, 'input:not([type=hidden]), select, textarea, button').length > 3) break;
  }
  if (el.getAttribute('role') === 'listbox') list = el;
  let got = [];
  if (list) got = all(list, OPTION).filter(shown);
  if (list && !got.length) got = all(list, 'li, button, [tabindex]').filter(x => shown(x) && tidy(x.innerText));
  if (!got.length) got = all(document, OPTION).filter(o => shown(o) && !(o.closest('[role=listbox]') && o.closest('[role=listbox]') !== list && all(document, `[aria-controls="${o.closest('[role=listbox]').id || '-'}"]`).some(c => c !== el)) && !holds(o, el)
    && !(o.closest('[role=listbox][tabindex]') && o.closest('[role=listbox]') !== el));
  if (!got.length) {                                          // plain boxes under it, in something named as a list
    const at = el.getBoundingClientRect();
    for (let n = up(el), i = 0; n && i < 4 && !got.length; n = up(n), i++) {
      const boxes = all(n, '[class*=dropdown i], [class*=results i], [class*=suggest i], [class*=autocomplete i], [class*=typeahead i], [class*=menu i], [class*=options i]').filter(b => shown(b) && !holds(b, el) && !b.querySelector('input'));
      const inside = boxes.flatMap(b => all(b, '*')).filter(x => shown(x) && !x.children.length && tidy(x.innerText) && x.getBoundingClientRect().top > at.top - 400)
        .map(x => { let y = x; while (up(y) && up(y).children.length === 1 && !boxes.includes(up(y))) y = up(y); return y; });
      got = [...new Set(inside)];
    }
  }
  got = got.filter(o => !got.some(p => p !== o && holds(o, p)));
  if (scroll) {
    let s = got[0] || list;
    while (s && !(s.scrollHeight > s.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = up(s);
    if (!s || s === document.documentElement || s === document.body) return { options: [], more: false, busy: false, open: got.length > 0, scrolls: false };
    if (scroll === 'top') s.scrollTop = 0; else s.scrollTop += Math.max(40, s.clientHeight - 30);
    s.dispatchEvent(new Event('scroll'));
    return { options: [], open: true, scrolls: true, busy: false, more: s.scrollTop + s.clientHeight < s.scrollHeight - 2 };
  }
  for (const o of all(document, '[data-im-opt]')) o.removeAttribute('data-im-opt');
  const WAIT = /^(loading|searching|please wait|l[äa]dt|chargement|cargando|carregando)/i, NONE = /^no (options|results|matches|location)|keine (ergebnisse|treffer)|aucun|sin resultados/i;
  const texts = got.map(o => tidy(o.innerText) || tidy(o.getAttribute('aria-label')));
  const options = [];
  got.forEach((o, i) => {
    if (!texts[i] || WAIT.test(texts[i]) || NONE.test(texts[i]) || o.getAttribute('aria-disabled') === 'true' || o.getAttribute('data-value') === '') return;
    o.setAttribute('data-im-opt', String(options.length));
    options.push(texts[i]);
  });
  const around = list || up(up(el) || el) || el;
  return { options, open: got.length > 0 || el.getAttribute('aria-expanded') === 'true', more: false, scrolls: false,
    none: !options.length && (texts.some(t => NONE.test(t)) || all(around, '*').some(e => !e.children.length && NONE.test(tidy(e.innerText)) && shown(e))),
    busy: texts.some(t => WAIT.test(t)) || /(^|\n)\s*(loading|searching)\b/i.test(around.innerText || '') };
}
