import { API_BASE_URL } from "../api/client";
import { isNativeApp } from "../app/native";
import { browserSaysNo } from "./client";
import { zone } from "./context";
import { cleanRoute } from "./engagement";

/** The website's plain totals: one more visit, one more page. No id is made, stored or sent, so it
 *  says nothing about who it was and needs no cookie. The server ignores browsers that ask not to be
 *  tracked; this does not ask it to look. */

const SITES: [RegExp, string][] = [
  [/(^|\.)google\./, "google"],
  [/(^|\.)bing\.com$/, "bing"],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, "linkedin"],
  [/(^|\.)(t\.co|x\.com|twitter\.com)$/, "x"],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, "whatsapp"],
  [/(^|\.)(facebook\.com|fb\.com)$/, "facebook"],
  [/(^|\.)instagram\.com$/, "instagram"],
  [/(^|\.)tiktok\.com$/, "tiktok"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "youtube"],
  [/(^|\.)reddit\.com$/, "reddit"],
  [/(^|\.)(t\.me|telegram\.org)$/, "telegram"],
  [/(^|\.)(chatgpt|openai)\.com$/, "chatgpt"],
];

/** Which site sent them, from the link's tag or the page before. */
export function cameFrom(search: string, referrer: string): string {
  const tag = (
    new URLSearchParams(search).get("utm_source") ?? ""
  ).toLowerCase();
  if (tag === "twitter") return "x";
  if (tag)
    return SITES.some(([, n]) => n === tag) || tag === "email" ? tag : "other";
  let host: string;
  try {
    host = new URL(referrer).hostname;
  } catch {
    return "direct";
  }
  if (host === window.location.hostname) return "direct";
  return SITES.find(([r]) => r.test(host))?.[1] ?? "other";
}

let source: string | null = null; // decided once, when they arrive

export function countPage(pathname: string): void {
  if (isNativeApp() || browserSaysNo()) return;
  const first = source === null;
  source ??= cameFrom(window.location.search, document.referrer);
  void fetch(`${API_BASE_URL}/api/analytics/visit`, {
    method: "POST",
    credentials: "omit", // who is signed in is not part of it
    headers: {
      "content-type": "application/json",
      "x-requested-with": "meet-practice",
    },
    body: JSON.stringify({
      route: cleanRoute(pathname),
      first,
      source,
      zone: zone(),
    }),
    keepalive: true,
  }).catch(() => {}); // a missed count is not worth a retry
}

/** For tests. */
export const resetVisit = () => {
  source = null;
};
