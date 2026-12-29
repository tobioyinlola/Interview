/** How an application's state is said to the person. */
export const STATUS: Record<string, { label: string; tone: string }> = {
  discovered: { label: "Found", tone: "muted" },
  eligible: { label: "Matches", tone: "muted" },
  queued: { label: "Ready to send", tone: "info" },
  sending: { label: "Sending", tone: "info" },
  submitted: { label: "Submitted", tone: "good" },
  sent_email: { label: "Sent by email", tone: "good" },
  confirmation_pending: { label: "Confirming", tone: "warn" },
  needs_input: { label: "Needs your input", tone: "warn" },
  needs_answer: { label: "Needs an answer", tone: "muted" },
  apply_yourself: { label: "Ready for you to apply", tone: "info" },
  applied_by_you: { label: "Applied by you", tone: "good" },
  skipped: { label: "Skipped", tone: "muted" },
  expired: { label: "Expired", tone: "muted" },
  failed: { label: "Failed", tone: "bad" },
};

export const STAGE: Record<string, string> = {
  acknowledged: "They received it",
  assessment: "Assessment",
  shortlisted: "Shortlisted",
  invited: "Invited to interview",
  interview_scheduled: "Interview booked",
  interview_cancelled: "Interview cancelled",
  rejected: "Not moving forward",
};
