import type { HuntTarget } from "./types";

/** The words and rules of startup outreach. Shared with the phone app in native/. */
export const STATUS: Record<string, string> = {
  drafted: "Waiting for you",
  approved: "Sending soon",
  sending: "Sending",
  sent: "Sent",
  replied: "They replied",
  declined: "They said no",
  skipped: "Skipped",
  failed: "Did not send",
};

export const stamp = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** When the second email is expected, said plainly, for the first one that went. */
export function followLine(
  first: HuntTarget,
  follow: HuntTarget | undefined,
  days: number,
  on: boolean,
): string {
  if (follow) {
    if (follow.sent_at) return `Sent ${stamp(follow.sent_at)}`;
    if (follow.status === "drafted") return "Written, waiting for your review";
    if (follow.status === "approved")
      return "Approved, goes out in the next sending window";
    if (follow.status === "skipped") return "Skipped";
    return "Not sent";
  }
  if (first.status === "replied") return "Not needed: they replied";
  if (first.status === "declined") return "Not sent: they asked you to stop";
  if (!first.sent_at) return "After the first email goes";
  if (!on) return "Follow-ups are switched off";
  const due = new Date(first.sent_at);
  due.setDate(due.getDate() + days);
  return `Due about ${stamp(due.toISOString())}, if they have not replied`;
}

/** The notes that are no longer waiting for review, grouped so each startup contact is one row: its
 *  first email and, when there is one, the follow-up. Newest first. */
export function outreaches(list: HuntTarget[]) {
  const by = new Map<string, { first?: HuntTarget; follow?: HuntTarget }>();
  for (const t of list) {
    const k = `${t.startup}|${t.contact}`;
    const g = by.get(k) ?? {};
    if (t.step === 2) g.follow = t;
    else g.first = t;
    by.set(k, g);
  }
  const rows: { first: HuntTarget; follow?: HuntTarget }[] = [];
  for (const g of by.values()) {
    // a follow-up with no first email left in this list is shown on its own
    const first = g.first ?? g.follow;
    if (first) rows.push({ first, follow: g.first ? g.follow : undefined });
  }
  const at = (r: { first: HuntTarget; follow?: HuntTarget }) =>
    Date.parse((r.follow ?? r.first).sent_at ?? "") || 0;
  return rows.sort((a, b) => at(b) - at(a));
}

export const REGIONS = [
  { id: "us", label: "United States" },
  { id: "eu", label: "Europe" },
  { id: "uk", label: "United Kingdom" },
  { id: "africa", label: "Africa (Nigeria, Kenya, Ghana, South Africa…)" },
];
