/** How an application's state is said to the person. */
export const STATUS: Record<string, { label: string; tone: string }> = {
  discovered: { label: "Found", tone: "muted" },
  eligible: { label: "Available", tone: "muted" },
  queued: { label: "In queue", tone: "info" },
  sending: { label: "Sending", tone: "info" },
  submitted: { label: "Submitted", tone: "good" },
  sent_email: { label: "Sent by email", tone: "good" },
  confirmation_pending: { label: "Checking it arrived", tone: "warn" },
  check: { label: "Needs you for a moment", tone: "warn" },
  needs_input: { label: "Needs your input", tone: "warn" },
  needs_answer: { label: "Needs an answer", tone: "muted" },
  apply_yourself: { label: "Ready for you to apply", tone: "info" },
  applied_by_you: { label: "Applied by you", tone: "good" },
  skipped: { label: "Skipped", tone: "muted" },
  expired: { label: "Expired", tone: "muted" },
  failed: { label: "Failed", tone: "bad" },
};

/** The state to show: one waiting for its person at a human check is not in the queue, and one they
 *  said yes to is, even before it is prepared. */
export const statusOf = (a: {
  status: string;
  waits_for_check?: boolean;
  in_queue?: boolean;
}) =>
  a.waits_for_check
    ? "check"
    : a.in_queue && a.status === "eligible"
      ? "queued"
      : a.status;

export const STAGE: Record<string, string> = {
  acknowledged: "They received it",
  assessment: "Assessment",
  shortlisted: "Shortlisted",
  invited: "Invited to interview",
  interview_scheduled: "Interview booked",
  interview_cancelled: "Interview cancelled",
  rejected: "Not moving forward",
};
