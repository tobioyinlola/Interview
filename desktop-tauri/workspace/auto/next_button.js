([own, generic]) => {
  // Finds the button that goes on to the form's next screen and marks it [data-im-next]. Nothing is
  // pressed. Returns its words, or null. Never "Continue with ..." (a sign-in), a picture gallery's or
  // a calendar's arrow, or a cookie notice's button.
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
  const NEXT = /^\s*(save (and|&) (continue|next)|next( step| page| section)?|continue( to .{0,30})?|proceed|go on|weiter|n[äa]chster? (schritt|seite)?|speichern und weiter|fortfahren|suivant|continuer|[ée]tape suivante|siguiente|continuar|avan[çc]ar|pr[óo]ximo|seguinte|avanti|continua|prosegui|volgende|verder|doorgaan|dalej|n[äa]sta|neste|n[æa]ste|forts[äa]tt|seuraava|ileri)\s*[→>»›]*\s*$/i;
  const words = el => (el.innerText || el.value || el.getAttribute('aria-label') || '').trim();
  const root = all(document, '[data-im-form]')[0] || document.body;
  for (const e of all(document, '[data-im-next]')) e.removeAttribute('data-im-next');
  let known = [];                                             // the system's own button, when it is known
  for (const p of (own || '').split(/,(?![^(]*\))/).map(s => s.trim()).filter(Boolean)) {
    const m = p.match(/^(.*?):has-text\((['"])(.*)\2\)\s*$/);
    try { known.push(...all(document, m ? m[1] || '*' : p).filter(e => !m || words(e).toLowerCase().includes(m[3].toLowerCase()))); } catch (e) { /* not a selector here */ }
  }
  const drawn = all(document, 'button, [role=button], input[type=button], input[type=submit], a[class*=btn i], a[class*=button i]').filter(e => NEXT.test(words(e)));
  const good = [...new Set([...known.filter(e => !/with (linkedin|google|indeed|apple|facebook)/i.test(words(e))), ...drawn])].filter(e => shown(e)
    && !e.closest('[class*=calendar i], [class*=datepicker i], [class*=carousel i], [class*=slider i], [class*=gallery i], [class*=pagination i], [id*=cookie i], [class*=cookie i], [data-im-other]'));
  const inside = good.filter(e => holds(root, e));
  const el = (inside.length ? inside : good).pop();
  if (!el) return null;
  el.setAttribute('data-im-next', '1');
  return words(el) || 'next';
}
