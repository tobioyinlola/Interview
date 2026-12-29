({ quiet, max }) => new Promise(done => {
  // Waits until the page has stopped drawing: nothing added or changed for `quiet` milliseconds, or
  // `max` in all. Says what is there: how many boxes can be seen, and whether it is still loading.
  const began = performance.now();
  let last = began, fetched = performance.getEntriesByType('resource').length;
  const watch = new MutationObserver(() => { last = performance.now(); });
  const roots = [document];
  for (const e of document.querySelectorAll('*')) if (e.shadowRoot) roots.push(e.shadowRoot);
  for (const r of roots) watch.observe(r, { childList: true, subtree: true, characterData: true });
  const shown = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    return r.width > 2 && r.height > 2 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const deep = r => [...r.querySelectorAll('*')].flatMap(e => [e, ...(e.shadowRoot ? deep(e.shadowRoot) : [])]);
  const look = () => {
    const all = deep(document);
    return {
      controls: all.filter(e => e.matches('input:not([type=hidden]), select, textarea, [contenteditable=true], [role=textbox], [role=radio], [role=combobox]') && (shown(e) || e.type === 'file')).length,
      loading: all.some(e => e.matches('[aria-busy=true], [class*=spinner i], [class*=skeleton i], [class*=loader i]') && shown(e) && Number(getComputedStyle(e).opacity) > 0),
      ready: document.readyState, frames: document.querySelectorAll('iframe').length, said: roots.reduce((n, r) => n + (r === document ? (document.body && document.body.innerText || '').length : [...r.children].reduce((m, c) => m + (c.innerText || '').length, 0)), 0),
      url: location.href,
    };
  };
  const tick = () => {
    const now = performance.now(), n = performance.getEntriesByType('resource').length;
    if (n !== fetched) { fetched = n; last = Math.max(last, now - quiet / 2); }
    if (now - last >= quiet || now - began >= max) { watch.disconnect(); done(look()); } else setTimeout(tick, 25);
  };
  setTimeout(tick, Math.min(quiet, 25));
})
