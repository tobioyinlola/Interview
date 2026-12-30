import type { AAApplicationDetail } from "../../api/types";

/** Where an application being finished with its person stands. The phone app reads this too. */
export type Step =
  "opening" | "check" | "code" | "sending" | "sent" | "unsure" | "back";

const SENT = ["submitted", "acknowledged"];

export function stepOf(a: AAApplicationDetail): Step {
  if (a.check_until) return "check";
  if (a.code?.state === "waiting" || a.code?.state === "found") return "code";
  if (a.code?.state === "sending") return "sending";
  if (a.status === "queued" || a.status === "sending") return "opening";
  if (SENT.includes(a.status)) return "sent";
  return a.status === "confirmation_pending" ? "unsure" : "back";
}

export const SAYS: Record<Step, string> = {
  opening: "Filling in the form. Stay on this screen.",
  check: "Tap the picture to pass the check.",
  code: "One code to finish.",
  sending: "Sending your application…",
  sent: "Sent",
  unsure: "We pressed send and are waiting for the employer to confirm.",
  back: "Not sent this time. Nothing reached the employer.",
};

/** Today is full, and they can still finish one now. */
export const TOMORROW =
  "Today's applications are used, so these count as tomorrow's.";

export const checksLine = (n: number) =>
  n === 1 ? "1 quick check" : `${n} quick checks`;

/** Jobs whose site refuses our server: prepared, and sent from the person's own browser. */
export const BY_HAND = {
  title: "Send these yourself",
  line: "These sites only accept it from your own browser. Your CV and note are ready.",
  one: "This employer's site only accepts it from your own browser. Everything is ready to paste. Nothing has been sent.",
  card: (n: number) => `${n} ready to send yourself`,
};

/** The ones to go through, the one they came for first. */
export function inOrder<T extends { id: string }>(
  items: T[],
  first?: string | null,
): T[] {
  return [
    ...items.filter((i) => i.id === first),
    ...items.filter((i) => i.id !== first),
  ];
}
