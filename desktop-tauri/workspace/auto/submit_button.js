([own, generic]) => {
  // Finds the application's own submit button and marks it [data-im-submit]. Nothing is pressed.
  // The system's known button comes first, then the general rule; only one that is on screen, in the
  // application form (marked by scan_form.js) or plainly named as sending an application, and never a
  // cookie notice's, an upload's, a sign-in's or a newsletter's. Returns its words, or null.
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
  const parts = sel => (sel || '').split(/,(?![^(]*\))/).map(s => s.trim()).filter(Boolean);
  const find = sel => {
    const out = [];
    for (const p of parts(sel)) {
      const m = p.match(/^(.*?):has-text\((['"])(.*)\2\)\s*$/);
      try {
        if (m) {
          for (const el of all(document, m[1] || '*')) {
            if ((el.innerText || el.value || '').toLowerCase().includes(m[3].toLowerCase())) out.push(el);
          }
        } else out.push(...all(document, p));
      } catch (e) { /* a selector this page cannot take */ }
    }
    return [...new Set(out)].sort((a, b) => (a === b ? 0 : a.compareDocumentPosition(b) & 4 ? -1 : 1));
  };
  const NOT = /cookie|consent|privacy|accept all|decline|reject|necessary|upload|attach|choose file|import|autofill|resume from|sign (in|up)|log ?in|search|subscribe|alert|save|add\b|\+|remove|cancel|share|refer|(with|via|mit|avec|con) (linkedin|indeed|google|xing|seek|facebook)|^\s*(next|continue|back|previous|weiter|fortfahren|zur[üu]ck|suivant|continuer|pr[ée]c[ée]dent|retour|siguiente|continuar|anterior|atr[áa]s|avan[çc]ar|pr[óo]ximo|voltar|avanti|continua|indietro|volgende|verder|vorige|dalej|wstecz)\b/i;
  const SEND = /submit|send|apply|finish|complete|absenden|abschicken|einreichen|bewerben|envoyer|postuler|soumettre|enviar|solicitar|postular|inscribir|candidatar|submeter|inviare?|invia\b|candidati|verstuur|verzend|sollicite|wy[śs]lij|aplikuj|skicka|ans[öo]k/i;
  const SURE = /(submit|send)( my| your| the)? ?application|^\s*submit\s*$|^\s*apply\s*(now)?\s*$/i;
  const root = all(document, '[data-im-form]')[0] || document.body;
  const words = el => (el.innerText || el.value || el.getAttribute('aria-label') || '').trim();
  const cookie = el => !!el.closest('[id*=cookie i], [class*=cookie i], [data-ui*=cookie i], [id*=consent-banner i], [data-im-other]');
  const inForm = el => holds(root, el) || (el.form && el.form === root);
  const good = el => {
    const t = words(el);
    if (!shown(el) || cookie(el) || (t && !SURE.test(t) && NOT.test(t))) return false;
    return inForm(el) || SURE.test(t);
  };
  for (const e of all(document, '[data-im-submit]')) e.removeAttribute('data-im-submit');
  // last of all, whatever in the form plainly says it sends it, in the page's own language, however
  // the button is made
  const DRAWN = 'button, [role=button], input[type=button], a[class*=btn i], a[class*=button i]';
  for (const sel of [own, generic, DRAWN]) {
    const got = find(sel).filter(good).filter(el => sel !== DRAWN || (SEND.test(words(el)) && words(el).length < 60 && inForm(el)));
    if (!got.length) continue;
    const near = got.filter(inForm), pool = near.length ? near : got;
    const said = pool.filter(e => SEND.test(words(e))), best = said.length ? said : pool;
    const el = best[best.length - 1];
    el.setAttribute('data-im-submit', '1');
    return words(el) || 'submit';
  }
  return null;
}
