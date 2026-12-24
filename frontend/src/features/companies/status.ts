import { isActive } from "../../api/polling";

export function daysSince(
  iso: string | null | undefined,
  now = Date.now(),
): number | null {
  if (!iso) return null;
  return Math.floor((now - new Date(iso).getTime()) / 86_400_000);
}

export function statusText(status: string | null, last: string | null): string {
  if (isActive(status)) return "Researching…";
  if (status === "failed") return "Research failed";
  const age = daysSince(last);
  if (age === null) return "Not researched";
  return age === 0
    ? "Researched today"
    : `Researched ${age} day${age === 1 ? "" : "s"} ago`;
}

export const STEPS = [
  ["queued", "Queued"],
  ["reading_pages", "Reading pages"],
  ["searching", "Searching the web"],
  ["writing", "Writing the brief"],
] as const;

/** What a source is, and how reading it went. */
export const KIND: Record<string, string> = {
  website: "Website",
  job_posting: "Job posting",
  extra_link: "Link",
  search_result: "Web search",
  pasted: "Pasted by you",
  known: "From you",
};

export const STATUS_TEXT: Record<string, string> = {
  ok: "Read",
  blocked: "Could not read",
  login_required: "Needs sign-in",
  too_large: "Too large",
  timeout: "Timed out",
  disallowed: "Not allowed by the site",
};

export const LABELS: Record<string, string> = {
  from_you: "From you",
  pasted_by_you: "Pasted by you",
  suggestion: "Suggestion",
};

/** Only real web links become clickable. The server already enforces this; checking again keeps
 *  a stored `javascript:` URL from ever becoming a link. */
export const isWebUrl = (url: string | null | undefined): url is string =>
  !!url && /^https?:\/\//i.test(url);
