import type { AADashboard } from "../../api/types";

/** The queue in numbers and words, for the website and the phone app. */
export function queueOf(d?: AADashboard) {
  const queue = d?.queue ?? 0;
  const cap = d?.usage?.applications_cap ?? 0;
  const left = d?.used_up
    ? 0
    : Math.max(0, cap - (d?.usage?.applications_used ?? 0));
  const today = Math.min(left, queue);
  return { queue, cap, today, waiting: queue - today };
}

/** "3 go out today, 41 waiting": what happens to the jobs they said yes to. */
export function queueLine(d?: AADashboard): string {
  const { queue, today, waiting } = queueOf(d);
  if (!queue) return "";
  const go = `${today} ${today === 1 ? "goes" : "go"} out today`;
  if (today) return waiting ? `${go}, ${waiting} waiting.` : `${go}.`;
  if (d?.used_up === "share") return `${waiting} waiting for your shares.`;
  if (d?.used_up === "credits") return `${waiting} waiting for credits.`;
  return `${waiting} waiting. More go out tomorrow.`;
}

/** The small offer once today's free applications are used. Null while more can go. */
export function offerOf(
  d: AADashboard | undefined,
  canPay: boolean,
): { title: string; line: string; cta: string } | null {
  if (d?.campaign.state !== "active") return null;
  const cta = canPay ? "Get credits" : "Invite friends";
  const more = canPay ? "with credits" : "when friends join";
  const { waiting } = queueOf(d);
  const held = waiting ? `${waiting} waiting. ` : "";
  if (d.used_up === "tomorrow")
    return {
      title: `Today's ${d.usage?.applications_used || "free"} are done`,
      line: `${held}More tomorrow, or now ${more}.`,
      cta,
    };
  if (d.used_up === "credits")
    return {
      title: "No free applications left",
      line: `${held}Carry on ${more}.`,
      cta,
    };
  return null;
}

/** What to say where a job's link would be. */
export function lockLine(
  why: string | null | undefined,
  canPay: boolean,
): string {
  const more = canPay ? "get credits" : "invite friends";
  if (why === "share") return "Share RoleQuiver to unlock it.";
  if (why === "tomorrow") return `Opens tomorrow, or ${more} to open it now.`;
  const start = more[0].toUpperCase() + more.slice(1);
  return `${start} to open it.`;
}
