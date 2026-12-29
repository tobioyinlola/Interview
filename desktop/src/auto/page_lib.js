// Runs inside the employer's page, in an isolated JavaScript world (see driver.js).
// It only reads the form and finds controls; typing, clicking and uploading come from outside.
(() => {
  if (globalThis.__im) return;
  const shown = (el) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  // a selector list that may use :has-text('...') (Playwright's, as the server engine's rules do)
  const parts = (sel) => sel.split(/,(?![^(]*\))/).map((s) => s.trim()).filter(Boolean);
  // web components too: what stands in an open shadow root is part of the page
  const all = (sel) => {
    const out = [];
    const walk = (r) => {
      out.push(...r.querySelectorAll(sel));
      for (const e of r.querySelectorAll('*')) if (e.shadowRoot) walk(e.shadowRoot);
    };
    walk(document);
    return out;
  };
  const pathOf = (e) => { const p = []; for (let x = e; x; x = x.parentElement || (x.getRootNode() instanceof ShadowRoot ? x.getRootNode().host : null)) p.unshift(x); return p; };
  const order = (a, b) => {
    if (a === b) return 0;
    if (a.getRootNode() === b.getRootNode()) return a.compareDocumentPosition(b) & 4 ? -1 : 1;
    const x = pathOf(a), y = pathOf(b);
    let i = 0;
    while (i < x.length && i < y.length && x[i] === y[i]) i++;
    if (i >= x.length) return -1;
    if (i >= y.length) return 1;
    return x[i].compareDocumentPosition(y[i]) & 4 ? -1 : 1;
  };
  const find = (sel) => {
    const out = [];
    for (const p of parts(sel)) {
      const m = p.match(/^(.*?):has-text\((['"])(.*)\2\)\s*$/);
      try {
        if (m) {
          const base = m[1] || '*', want = m[3].toLowerCase();
          for (const el of all(base)) {
            if ((el.innerText || el.value || '').toLowerCase().includes(want)) out.push(el);
          }
        } else out.push(...all(p));
      } catch (e) { /* a selector this page cannot take */ }
    }
    // in the order they appear on the page, as Playwright gives them on the server
    return [...new Set(out)].sort(order);
  };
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
      for (const o of all('[data-im-on]')) { o.style.outline = o.getAttribute('data-im-on'); o.removeAttribute('data-im-on'); }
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
    first: (sel) => find(sel)[0] || null,
    blur: (sel) => { const el = find(sel)[0]; if (el) el.blur(); return !!el; },
    attr: (sel, name) => { const el = find(sel)[0]; return el ? el.getAttribute(name) : null; },
    editable: (sel) => { const el = find(sel)[0]; return !!el && !el.disabled && !el.readOnly; },
    // is this box or drawn choice ticked?
    on: (sel, i) => { const el = find(sel)[i || 0]; return !!el && (el.tagName === 'INPUT' ? el.checked : el.getAttribute('aria-checked') === 'true'); },
    // where to type to search a list: the control itself, or the box its list opened with
    typable: (sel) => { const el = find(sel)[0]; const at = (r) => { const a = r.activeElement; return a && a.shadowRoot ? at(a.shadowRoot) || a : a; };
      const box = el && el.tagName === 'INPUT' ? el : at(document);
      if (!box || box.tagName !== 'INPUT' || box.readOnly) return '';
      for (const e of all('[data-im-typed]')) e.removeAttribute('data-im-typed');
      box.setAttribute('data-im-typed', '1'); return '[data-im-typed]'; },
    setRich: (sel, v) => { const f = find(sel)[0]; let d = null; try { d = f && f.contentDocument; } catch (e) { return false; } if (!d || !d.body) return false;
      d.body.focus(); d.body.textContent = v; d.body.dispatchEvent(new Event('input', { bubbles: true })); d.body.dispatchEvent(new Event('blur', { bubbles: true })); return true; },
    // a file dropped on the page's own box, for a form that has no file input
    drop: (sel, name, type, b64) => { const el = find(sel)[0]; if (!el) return false;
      const t = new DataTransfer(); t.items.add(new File([Uint8Array.from(atob(b64), (x) => x.charCodeAt(0))], name, { type }));
      for (const k of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(k, { bubbles: true, cancelable: true, composed: true, dataTransfer: t }));
      return true; },
    clear: (sel) => { const el = find(sel)[0]; if (!el) return false; el.focus(); if (el.select) el.select();
      if (el.isContentEditable) { const s = getSelection(); s.selectAllChildren(el); return true; }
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
      const want = [].concat(label), tidy = (t) => t.replace(/\s+/g, ' ').trim();
      const got = [...el.options].filter((x) => want.includes(tidy(x.text))); if (!got.length) return false;
      if (el.multiple) for (const x of el.options) x.selected = got.includes(x); else el.selectedIndex = got[0].index;
      el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; },
    checked: (sel, i) => { const a = find(sel); const el = a[i || 0]; return el ? !!el.checked : null; },
    optionTexts: (sel) => find(sel).map((e) => (e.innerText || '').trim()).filter(Boolean),
    html: () => document.documentElement.outerHTML.slice(0, 200000),
  };
})()
