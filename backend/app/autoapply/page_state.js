() => {
  // The page as it is now, for judging what became of an application (judge.py, judge.js). It only
  // reads. Used by the server's browser and the desktop app alike.
  const shown = (el) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const words = (e) => (e.innerText || '').trim().replace(/\s+/g, ' ');
  // a human check someone has to do (the same rule as scan_form.js; invisible reCAPTCHA is not one)
  const CHECK = /recaptcha|hcaptcha|turnstile|challenges\.cloudflare\.com|arkoselabs|funcaptcha/i;
  const puzzle = (f) => {
    const src = f.getAttribute('src') || '';
    if (!CHECK.test(src) && !CHECK.test(f.getAttribute('title') || '')) return false;
    if (/[?&#]size=invisible\b/i.test(src)
        || f.closest('[data-size=invisible], [data-badge], .grecaptcha-badge')) return false;
    for (let e = f; e && e !== document.documentElement; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
    }
    const r = f.getBoundingClientRect();
    return r.width >= 30 && r.height >= 30 && r.bottom > -50 && r.top > -2000 && r.left > -2000;
  };
  // is the application form still on the page? Its own button, or enough boxes to fill in: a search
  // box or a newsletter under a thank-you is not the form
  const marked = document.querySelector('[data-im-submit]');
  const boxes = [...document.querySelectorAll('input:not([type=hidden]):not([type=search])'
    + ':not([type=submit]):not([type=button]), select, textarea')];
  const seen = boxes.filter((e) => e.type !== 'file' && shown(e));
  const form = Boolean((marked && marked.isConnected && shown(marked)) || seen.length >= 3
    || (seen.length && boxes.some((e) => e.type === 'file')));
  const text = document.body ? document.body.innerText || '' : '';
  const errors = [...document.querySelectorAll('[role=alert], [class*=error i], [class*=invalid i]')]
    .filter(shown).map(words).filter((t) => t && t.length < 220);
  return {
    url: location.href,
    text: text.slice(0, 60000),
    len: text.length,
    bad: document.querySelectorAll('[aria-invalid=true]').length,
    errors: [...new Set(errors)].slice(0, 12),
    form,
    challenge: [...document.querySelectorAll('iframe')].some(puzzle),
    // the page can run a human check of its own (some are kept where a page cannot be read)
    checker: [...document.scripts].some((s) => CHECK.test(s.src))
      || Boolean(document.querySelector('[name=cf-turnstile-response], [name=h-captcha-response], [name=g-recaptcha-response]')),
  };
}
