() => {
  // The cookie notice that sits over an employer's page: where its "accept" button is, so it can be
  // pressed with the mouse like a person would, before anything else. Returns {selector, text, how}
  // or null when no notice is on screen. Read-only except for one marker attribute on the button.
  // Shared (byte for byte) by the server's browser, the desktop app and the tests.
  document.querySelectorAll("[data-im-banner]").forEach((e) => e.removeAttribute("data-im-banner"));
  const seen = (el) => {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 6 || r.height < 6) return false;
    const s = getComputedStyle(el);
    return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) !== 0;
  };
  const mark = (el, how) => {
    el.setAttribute("data-im-banner", "1");
    const text = String(el.innerText || el.value || el.getAttribute("aria-label") || "").trim();
    return { selector: '[data-im-banner="1"]', text: text.slice(0, 40), how };
  };
  // the well-known consent tools: their own accept buttons
  const KNOWN = [
    "#onetrust-accept-btn-handler",
    "#accept-recommended-btn-handler",
    "#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll",
    "#CybotCookiebotDialogBodyButtonAccept",
    "#didomi-notice-agree-button",
    "#truste-consent-button",
    ".osano-cm-accept-all",
    ".cc-allow",
    ".cc-accept",
    ".cc-btn.cc-dismiss",
    ".fc-cta-consent",
    ".qc-cmp2-summary-buttons button[mode=primary]",
    "button[data-cookiefirst-action=accept]",
    "button[data-testid=cookie-accept]",
    "button[data-testid=accept-all]",
    "[data-cookie-accept]",
    "#cookie-accept",
    "#accept-cookies",
    "#acceptCookies",
    ".cookie-accept",
    ".js-accept-cookies",
    "#cmpwrapper #cmpbntyestxt",
    "#usercentrics-root button[data-testid=uc-accept-all-button]",
  ];
  for (const sel of KNOWN) {
    let el = null;
    try { el = document.querySelector(sel); } catch { /* not a selector this page can use */ }
    if (el && seen(el)) return mark(el, "known");
  }
  // any other notice: a button that says accept/allow/agree, inside something that is a cookie
  // notice (named for it, or a dialog or fixed strip that talks about cookies)
  const ACCEPT = /^(accept|allow|agree|ok|okay|got it|i agree|i accept|yes,? i agree|continue)( all| all cookies| cookies| and close| & close| and continue| and proceed)?[\s.!]*$/i;
  const NOT = /reject|decline|deny|refuse|necessary only|essential only|manage|settings|preferences|customi[sz]e|more options|learn more|do not|opt out/i;
  const NAMED = /cookie|consent|gdpr|ccpa|cmp|trustarc|truste|osano|didomi|onetrust|cookiebot|termly|usercentrics|quantcast|sourcepoint|privacy[-_ ]?(notice|banner|settings|policy)/i;
  const TALKS = /\bcookies?\b|we use cookies|cookie (policy|settings|preferences)|consent to the use|your privacy choices/i;
  // "named": something up the tree is called a cookie/consent notice; "talks": a dialog or fixed strip
  // whose own words are about cookies; false: neither
  const inNotice = (el) => {
    for (let n = el, i = 0; n && n !== document.body && i < 10; n = n.parentElement, i++) {
      const pos = getComputedStyle(n).position;
      const role = n.getAttribute("role") || "";
      const over = pos === "fixed" || pos === "sticky" || /dialog|alert/.test(role) || n.getAttribute("aria-modal") === "true";
      const name = `${n.id} ${typeof n.className === "string" ? n.className : ""} ${n.getAttribute("aria-label") || ""}`;
      if (NAMED.test(name) && (over || pos === "absolute")) return "named";
      if (over && TALKS.test(String(n.innerText || "").slice(0, 800))) return "talks";
    }
    return false;
  };
  for (const el of document.querySelectorAll("button, a, [role=button], input[type=button], input[type=submit]")) {
    if (!seen(el)) continue;
    const label = String(el.innerText || el.value || el.getAttribute("aria-label") || "").trim();
    if (!label || label.length > 40 || NOT.test(label) || !ACCEPT.test(label)) continue;
    const where = inNotice(el);
    if (!where) continue;
    // an "OK" that only sits in a dialog talking about cookies must not be the application's own
    // button: inside the application form, only a notice that is named as one counts
    const form = el.closest("form");
    if (where === "talks" && form && form.querySelector("input[type=file], textarea")) continue;
    return mark(el, "generic");
  }
  return null;
}
