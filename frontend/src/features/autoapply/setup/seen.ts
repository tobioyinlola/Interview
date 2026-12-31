import type { AAProfile } from "../../../api/types";
import { STEPS } from "./draft";

const key = (who: string) => `aa-setup-seen:${who}`;

/** The steps this person has opened before, on this browser. */
export function seenBefore(who: string): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key(who)) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return []; // storage is off or unreadable: the ticks still follow what is saved
  }
}

export function remember(who: string, steps: Iterable<string>) {
  try {
    const all = new Set([...seenBefore(who), ...steps]);
    localStorage.setItem(key(who), JSON.stringify([...all]));
  } catch {
    /* nothing to do: see above */
  }
}

/** The steps they must have been through to have saved what they have, on any device. */
export function passed(
  profile: AAProfile | undefined,
  answers: number,
  campaign: string | undefined,
): string[] {
  const upTo = (id: string) =>
    STEPS.slice(0, STEPS.findIndex((s) => s.id === id) + 1).map((s) => s.id);
  if (campaign && campaign !== "none") return upTo("review");
  if (answers > 0) return upTo("answers");
  const c = profile?.channels;
  if (c?.form || c?.email || c?.outreach) return upTo("apply");
  const like = (profile?.criteria ?? {}) as Record<string, unknown>;
  const some = ["industries", "seniority", "contract"].some(
    (k) => Array.isArray(like[k]) && (like[k] as unknown[]).length > 0,
  );
  return some || like.salary || like.sponsorship ? upTo("preferences") : [];
}
