// Widgets shared by the benchmark's form pages. Written for these tests: they behave like the
// custom controls hiring systems draw (a menu that opens on mouse down, a value kept outside any
// input, a hidden box that is "required"), and hold no code from any of them.
window.Kit = (() => {
  const name = location.pathname.split("/").pop();
  const values = {}; // what the page "knows", as a script-drawn form keeps it
  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) k in e && k !== "list" && typeof v !== "string" ? (e[k] = v) : e.setAttribute(k, v);
    e.append(...kids);
    return e;
  };
  async function post(data, { url = "/submit/" + name, done, thanks = "Thank you for applying!", say } = {}) {
    let body = data;
    if (!(data instanceof FormData)) {
      body = new FormData();
      for (const [k, v] of Object.entries(data)) for (const one of [].concat(v)) body.append(k, one == null ? "" : one);
    }
    const r = await fetch(url, { method: "POST", body, headers: { "x-kit": "1" } });
    if (done) return done(r);
    if (r.ok) document.body.innerHTML = `<h2>${thanks}</h2>`;
    else (say || document.body).append(el("p", { role: "alert" }, "Something went wrong."));
  }
  /** A react-select style dropdown: a one-letter-wide input inside a drawn box; the choice is shown
   *  as text beside it, never as the input's value. */
  function select(host, { id, options = [], multi = false, required = false, remote = "", labelledby = "", page = 0 }) {
    host = typeof host === "string" ? document.getElementById(host) : host;
    const chosen = [];
    const input = el("input", { id, role: "combobox", type: "text", "aria-autocomplete": "list", "aria-expanded": "false",
      "aria-haspopup": "true", autocomplete: "off", class: "select__input", style: "border:0;outline:0;width:40px" });
    if (labelledby) input.setAttribute("aria-labelledby", labelledby);
    if (required) input.setAttribute("aria-required", "true");
    const shown = el("div", { class: "select__value-container" + (multi ? " select__value-container--is-multi" : ""), style: "display:flex;gap:4px;min-width:220px" });
    const control = el("div", { class: "select__control", style: "border:1px solid #999;padding:6px;display:flex" }, shown);
    const box = el("div", { style: "position:relative;width:320px" }, control);
    host.append(box);
    let menu = null, timer = 0;
    const draw = () => {
      shown.replaceChildren();
      if (!chosen.length) shown.append(el("div", { class: "select__placeholder" }, "Select..."));
      for (const c of chosen) {
        if (!multi) shown.append(el("div", { class: "select__single-value" }, c));
        else shown.append(el("div", { class: "select__multi-value" }, el("div", { class: "select__multi-value__label" }, c)));
      }
      shown.append(input);
      box.querySelectorAll("[data-guard]").forEach((g) => g.remove());
      if (required && !chosen.length) box.append(el("input", { required: true, tabindex: "-1", "aria-hidden": "true", "data-guard": "1",
        style: "opacity:0;pointer-events:none;position:absolute;bottom:0;left:0;right:0;width:100%" }));
      values[id] = multi ? [...chosen] : chosen[0] || "";
      input.style.opacity = !multi && chosen.length ? "0" : "1"; // react-select does this once one is chosen
    };
    const close = () => { if (menu) menu.remove(); menu = null; input.setAttribute("aria-expanded", "false"); };
    const list = (items) => {
      if (!menu) return;
      menu.replaceChildren();
      if (!items.length) menu.append(el("div", { class: "select__menu-notice" }, "No options"));
      items.slice(0, page || items.length).forEach((o, i) => {
        const row = el("div", { class: "select__option", role: "option", id: `react-select-${id}-option-${i}`, style: "padding:4px" }, o);
        row.addEventListener("click", () => {
          if (multi) { if (!chosen.includes(o)) chosen.push(o); } else chosen.splice(0, 1, o);
          input.value = ""; close(); draw(); host.dispatchEvent(new CustomEvent("chosen", { detail: o }));
        });
        menu.append(row);
      });
    };
    const find = async () => {
      const q = input.value.toLowerCase();
      if (remote) {
        menu.replaceChildren(el("div", { class: "select__menu-notice" }, "Loading..."));
        clearTimeout(timer);
        timer = setTimeout(async () => list(q ? await (await fetch(remote + encodeURIComponent(q))).json() : []), 120);
      } else list(options.filter((o) => o.toLowerCase().includes(q) && !(multi && chosen.includes(o))));
    };
    const open = () => { if (menu) return; menu = el("div", { class: "select__menu", role: "listbox", style: "position:absolute;z-index:9;background:#fff;border:1px solid #999;max-height:180px;overflow:auto;width:100%" }); box.append(menu); input.setAttribute("aria-expanded", "true"); find(); };
    control.addEventListener("mousedown", (e) => { if (e.target !== input) e.preventDefault(); input.focus(); menu && e.target !== input ? close() : open(); });
    input.addEventListener("input", () => { open(); find(); });
    input.addEventListener("blur", () => setTimeout(close, 60));
    input.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
    draw();
    return { set: (v) => { chosen.splice(0, chosen.length, ...[].concat(v)); draw(); } };
  }
  /** A button that opens a list of choices (no input at all). */
  function pickButton(host, { id, options, labelledby = "", placeholder = "Select", rows = 0 }) {
    host = typeof host === "string" ? document.getElementById(host) : host;
    const b = el("button", { type: "button", id, "aria-haspopup": "listbox", "aria-expanded": "false", style: "min-width:200px" }, placeholder);
    if (labelledby) b.setAttribute("aria-labelledby", labelledby);
    const ul = el("ul", { role: "listbox", id: id + "-list", hidden: true, style: "max-height:160px;overflow:auto;list-style:none;padding:0;margin:0" });
    b.setAttribute("aria-controls", ul.id);
    values[id] = "";
    let first = 0;
    const draw = () => {
      ul.replaceChildren();
      const some = rows ? options.slice(first, first + rows) : options;
      if (rows) ul.append(el("li", { "aria-hidden": "true", style: `height:${first * 24}px` }));
      for (const o of some) {
        const li = el("li", { role: "option", "aria-selected": String(values[id] === o), style: "height:24px" }, o);
        li.onclick = () => { values[id] = o; b.textContent = o; ul.hidden = true; b.setAttribute("aria-expanded", "false"); host.dispatchEvent(new CustomEvent("chosen", { detail: o })); };
        ul.append(li);
      }
      if (rows) ul.append(el("li", { "aria-hidden": "true", style: `height:${Math.max(0, options.length - first - rows) * 24}px` }));
    };
    if (rows) ul.addEventListener("scroll", () => { const at = Math.max(0, Math.floor(ul.scrollTop / 24) - 2); if (at !== first) { first = at; draw(); } });
    b.onclick = () => { ul.hidden = !ul.hidden; b.setAttribute("aria-expanded", String(!ul.hidden)); if (!ul.hidden) draw(); };
    host.append(b, ul);
  }
  return { name, values, el, post, select, pickButton };
})();
