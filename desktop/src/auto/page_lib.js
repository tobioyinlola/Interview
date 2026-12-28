// Runs inside the employer's page, in an isolated JavaScript world (see driver.js).
// It only reads the form and finds controls; typing, clicking and uploading come from outside.
(() => {
  if (globalThis.__im) return;
  const shown = (el) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  // a selector list that may use :has-text('...') (Playwright's, as the server engine's rules do)
  const parts = (sel) => sel.split(/,(?![^(]*\))/).map((s) => s.trim()).filter(Boolean);
  const find = (sel) => {
    const out = [];
    for (const p of parts(sel)) {
      const m = p.match(/^(.*?):has-text\((['"])(.*)\2\)\s*$/);
      try {
        if (m) {
          const base = m[1] || '*', want = m[3].toLowerCase();
          for (const el of document.querySelectorAll(base)) {
            if ((el.innerText || el.value || '').toLowerCase().includes(want)) out.push(el);
          }
        } else out.push(...document.querySelectorAll(p));
      } catch (e) { /* a selector this page cannot take */ }
    }
    // in the order they appear on the page, as Playwright gives them on the server
    return [...new Set(out)].sort((a, b) => (a === b ? 0 : a.compareDocumentPosition(b) & 4 ? -1 : 1));
  };
  // a human check someone has to do (the same rule as scan_form.js; invisible reCAPTCHA is not one)
  const CHECK = /recaptcha|hcaptcha|turnstile|challenges\.cloudflare\.com|arkoselabs|funcaptcha/i;
  const challenge = () => [...document.querySelectorAll('iframe')].some((f) => {
    const src = f.getAttribute('src') || '';
    if (!CHECK.test(src) && !CHECK.test(f.getAttribute('title') || '')) return false;
    if (/[?&#]size=invisible\b/i.test(src) || f.closest('[data-size=invisible], [data-badge], .grecaptcha-badge')) return false;
    for (let e = f; e && e !== document.documentElement; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
    }
    const r = f.getBoundingClientRect();
    return r.width >= 30 && r.height >= 30 && r.bottom > -50 && r.top > -2000 && r.left > -2000;
  });
  globalThis.__im = {
    count: (sel) => find(sel).length,
    visible: (sel) => { const a = find(sel); return a.length > 0 && shown(a[a.length - 1]); },
    // scroll a control into view and say where its centre is (for a real click)
    // a visible cursor and an outline on the control being worked on, so the person can follow along
    mark: (x, y) => {
      let c = document.getElementById('__im_cursor');
      if (!c) {
        c = document.createElement('div'); c.id = '__im_cursor';
        c.style.cssText = 'position:fixed;left:0;top:0;width:22px;height:22px;z-index:2147483647;pointer-events:none;transition:transform .35s ease;will-change:transform';
        c.innerHTML = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M2 2l6 17 2.5-7L18 9.5z" fill="#5b3fd6" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>';
        document.documentElement.appendChild(c);
      }
      c.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
    },
    outline: (sel, which) => {
      for (const o of document.querySelectorAll('[data-im-on]')) { o.style.outline = o.getAttribute('data-im-on'); o.removeAttribute('data-im-on'); }
      const a = find(sel); const el = which === 'last' ? a[a.length - 1] : a[which == null || which === 'first' ? 0 : which];
      if (!el) return;
      el.setAttribute('data-im-on', el.style.outline || '');
      el.style.outline = '2px solid #5b3fd6';
    },
    locate: (sel, which, text, smooth) => {
      let a = find(sel);
      if (text) { const re = new RegExp('^\\s*' + text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$'); a = a.filter((e) => re.test(e.innerText || '')); }
      const el = which === 'last' ? a[a.length - 1] : a[which === 'first' || which == null ? 0 : which];
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: smooth ? 'smooth' : 'auto' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, tag: el.tagName.toLowerCase(), type: (el.type || '') };
    },
    jsClick: (sel, which) => { const a = find(sel); const el = a[which || 0]; if (!el) return false; el.click(); return true; },
    focus: (sel) => { const el = find(sel)[0]; if (!el) return false; el.focus(); if (el.select) el.select(); return true; },
    clear: (sel) => { const el = find(sel)[0]; if (!el) return false; el.focus(); if (el.select) el.select();
      if ('value' in el && el.value) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } return true; },
    value: (sel) => { const el = find(sel)[0]; return el ? String(el.value || '') : null; },
    // put a value in the way a framework notices it (the native setter, then input and change)
    setValue: (sel, v) => { const el = find(sel)[0]; if (!el) return false; el.focus();
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new Event('blur', { bubbles: true })); return true; },
    setDate: (sel, v) => { const el = find(sel)[0]; if (!el) return false; el.focus();
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; },
    select: (sel, label) => { const el = find(sel)[0]; if (!el || el.tagName !== 'SELECT') return false;
      const o = [...el.options].find((x) => x.text.trim() === label); if (!o) return false;
      el.value = o.value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; },
    checked: (sel, i) => { const a = find(sel); const el = a[i || 0]; return el ? !!el.checked : null; },
    state: () => {
      // messages the page shows about a field or the form being wrong (a validation error), as text
      const errors = [...document.querySelectorAll('[role=alert], [class*=error i], [class*=invalid i], [class*=Error]')]
        .filter((e) => shown(e) && (e.innerText || '').trim() && (e.innerText || '').trim().length < 220)
        .map((e) => (e.innerText || '').trim().replace(/\s+/g, ' '));
      return { url: location.href, text: (document.body.innerText || '').slice(0, 60000),
        bad: document.querySelectorAll('[aria-invalid=true]').length, errors: [...new Set(errors)].slice(0, 4),
        len: (document.body.innerText || '').length, challenge: challenge() };
    },
    optionTexts: (sel) => find(sel).map((e) => (e.innerText || '').trim()).filter(Boolean),
    html: () => document.documentElement.outerHTML.slice(0, 200000),
  };
})()
