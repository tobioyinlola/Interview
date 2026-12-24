/** What Home's jobs can be narrowed by, besides what the search itself uses. */
export const PLACES = ["remote", "hybrid", "onsite"];
export const STATES = [
  ["submitted,sent_email,confirmation_pending", "Sent"],
  ["queued,sending", "Next up"],
  ["needs_input", "Needs you"],
  ["apply_yourself,applied_by_you", "Apply yourself"],
  ["skipped", "Skipped"],
  ["failed", "Failed"],
] as const;
