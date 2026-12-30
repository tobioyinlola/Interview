() => {
  // Where the page wants a code it has emailed: one box, or a row of boxes with a letter each. They
  // are marked [data-im-code="n"]. Only reads and marks.
  const deep = r => [...r.querySelectorAll('*')].flatMap(e => [e, ...(e.shadowRoot ? deep(e.shadowRoot) : [])]);
  const shown = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    return r.width > 2 && r.height > 2 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const tidy = t => (t || '').replace(/\s+/g, ' ').trim();
  const all = deep(document);
  for (const e of all) if (e.hasAttribute('data-im-code')) e.removeAttribute('data-im-code');
  const boxes = all.filter(e => e.matches('input') && /^(text|tel|number|password|)$/.test(e.getAttribute('type') || '') && shown(e) && !e.disabled && !e.readOnly);
  const label = e => tidy([e.getAttribute('aria-label'), e.getAttribute('placeholder'), e.name, e.id, e.autocomplete,
    ...[...(e.labels || [])].map(l => l.innerText),
    ...(e.getAttribute('aria-labelledby') || '').split(/\s+/).map(i => { const x = i && document.getElementById(i); return x ? x.innerText : ''; })].join(' '));
  const NOT = /zip|post(al|code)|country|promo|refer|discount|dial|area code|source code/i;
  const CODE = /one-time-code|\botp\b|(verif\w*|security|confirm\w*|access|one[- ]?time|pass|auth\w*)[ _-]*(code|pin)|(security|verification)[-_]input|^code\b|\bcode$|c[oó]digo|sicherheitscode|best[aä]tigungscode/i;
  const text = document.body ? document.body.innerText || '' : '';
  const sentences = text.split(/(?<=[.!?])\s+|\n+/).map(tidy).filter(Boolean);
  const words = sentences.filter(s => /\bcodes?\b|c[oó]digo|human|robot/i.test(s) && s.length < 400).slice(0, 4).join(' ');
  let got = [];
  const single = boxes.filter(e => e.maxLength === 1);
  for (const e of single) {                                   // a row of them, in one container
    let n = e.parentElement;
    for (let i = 0; n && i < 4; n = n.parentElement, i++) {
      const row = single.filter(x => n.contains(x));
      if (row.length >= 4 && row.length <= 10) { if (/\bcode\b|c[oó]digo|otp/i.test(words + ' ' + row.map(label).join(' '))) got = row; break; }
    }
    if (got.length) break;
  }
  if (!got.length) got = boxes.filter(e => CODE.test(label(e)) && !NOT.test(label(e))).slice(0, 1);
  if (!got.length) return null;
  got.forEach((e, i) => e.setAttribute('data-im-code', String(i)));
  const said = /\b(\d{1,2}|four|five|six|seven|eight)[- ](characters?|digits?|letters?)/i.exec(words);
  const n = said ? ({ four: 4, five: 5, six: 6, seven: 7, eight: 8 })[said[1].toLowerCase()] || Number(said[1]) : 0;
  const length = got.length > 1 ? got.length : n || (got[0].maxLength > 3 && got[0].maxLength < 13 ? got[0].maxLength : 0);
  return { boxes: got.length, length: length || null, words: words.slice(0, 300),
    // it wants to know that a person is there: then only the person sends it on
    person: /(confirm|verify|prove|sure|check)[^.]{0,40}\b(human|person|robot|bot)\b/i.test(words) };
}
