/** Plain names for the codes the usage statistics use. Anything new shows its code, tidied up. */

const AREAS: [RegExp, string][] = [
  [/^\/auto-apply\/setup/, "Auto-Apply setup"],
  [/^\/auto-apply\/applications/, "Applications"],
  [/^\/auto-apply/, "Auto-Apply"],
  [/^\/(startups|founders?)/, "Reach a founder"],
  [/^\/(sessions?|companies|interview|practice)/, "Interviews"],
  [/^\/(dashboard|home)/, "Overview"],
  [/^\/(plans|wallet|billing)/, "Wallet"],
  [/^\/referrals/, "Invite friends"],
  [/^\/(settings|profile)/, "Settings"],
  [/^\/(support|help|contact)/, "Help and support"],
  [/^\/(login|signup|forgot-password|reset-password)/, "Sign in and sign up"],
  [/^\/onboarding/, "Welcome questions"],
  [/^\/(terms|privacy|cookies)/, "Legal pages"],
  [/^\/$/, "Home page"],
];

export const areaOf = (route: string): string =>
  AREAS.find(([r]) => r.test(route))?.[1] ?? "Other pages";

/** The parts of the product people see, for "most used": not signing in, not the public pages. */
const NOT_A_FEATURE = new Set([
  "Sign in and sign up",
  "Welcome questions",
  "Legal pages",
  "Home page",
  "Other pages",
  "Overview",
]);

const PAGES: Record<string, string> = {
  "/": "Home page",
  "/dashboard": "Overview",
  "/auto-apply": "Auto-Apply",
  "/auto-apply/setup": "Auto-Apply setup",
  "/auto-apply/applications": "Applications",
  "/auto-apply/applications/:id": "One application",
  "/startups": "Startups",
  "/sessions": "Interviews",
  "/session/:id": "Live interview",
  "/plans": "Wallet",
  "/login": "Sign in",
  "/signup": "Sign up",
};

const tidy = (code: string): string => {
  const words = code.replace(/[_./:-]+/g, " ").trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : code;
};

export const pageName = (route: string): string =>
  PAGES[route] ?? tidy(route.replace(/:id/g, "(one)"));

const FEATURES: Record<string, string> = {
  signup_submit: "Signed up",
  login_submit: "Signed in",
  cv_upload: "Uploaded a CV",
  autoapply_enable: "Switched Auto-Apply on",
  autoapply_pause: "Paused Auto-Apply",
  autoapply_applied_by_you: "Marked as applied",
  founder_send: "Wrote to a founder",
  interview_start: "Started an interview",
  referral_copy: "Copied the invite link",
};

export const featureName = (key: string): string =>
  FEATURES[key] ??
  (key.startsWith("nav:") ? `Menu: ${tidy(key.slice(4))}` : tidy(key));

export interface Area {
  name: string;
  views: number;
  minutes: number;
}

/** Views and time added up by part of the product, the most used first. */
export function areas(
  screens: { route: string; views: number; avg_seconds?: number | null }[],
): Area[] {
  const by = new Map<string, Area>();
  for (const s of screens) {
    const name = areaOf(s.route);
    if (NOT_A_FEATURE.has(name)) continue;
    const a = by.get(name) ?? { name, views: 0, minutes: 0 };
    a.views += s.views;
    a.minutes += (s.views * (s.avg_seconds ?? 0)) / 60;
    by.set(name, a);
  }
  return [...by.values()].sort((a, b) => b.views - a.views);
}

export const SOURCE: Record<string, string> = {
  direct: "Typed the address, or not known",
  x: "X (Twitter)",
  whatsapp: "WhatsApp",
  linkedin: "LinkedIn",
  tiktok: "TikTok",
  youtube: "YouTube",
  chatgpt: "ChatGPT",
};
export const sourceName = (s: string) => SOURCE[s] ?? tidy(s);
