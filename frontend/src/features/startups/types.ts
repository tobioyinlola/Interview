/** What the server says about startup outreach. Shared with the phone app in native/. */
export type HuntSettings = {
  enabled: boolean;
  regions: string[];
  roles: string[];
  pitch: string;
  daily_cap: number;
  auto_send: boolean;
  sender_name: string;
  postal_address: string;
  reach?: "best" | "most" | "everyone";
  mailbox: string | null;
  ready: string[];
  prefilled: boolean;
  paused: boolean;
};

export type Opening = { title: string; url: string };

export type HuntTarget = {
  id: string;
  startup: string;
  website: string;
  one_liner: string;
  region: string;
  contact: string;
  contact_kind: string;
  contact_source: string;
  careers_url: string | null;
  openings: Opening[];
  fit: number;
  fit_reasons: string[];
  step: number;
  subject: string;
  body: string;
  status: string;
  reason: string | null;
  sent_at: string | null;
  replied_at?: string | null;
  reply_kind?: "positive" | "neutral" | "negative" | "optout" | "bounce" | null;
};

export type HuntDelivery = {
  approved: number;
  blockers: { code: string; text: string; where: string }[];
};

export type HuntTemplate = {
  use_template: boolean;
  first_subject: string;
  first_body: string;
  follow_subject: string;
  follow_body: string;
  variables: Record<string, string>;
  follow_up_enabled: boolean;
  follow_up_days: number;
  send_not_before: string | null;
  window_start: number;
  window_end: number;
  builtin: Record<string, string>;
  job_builtin?: Record<string, string>; // extra names for Auto-Apply emails
  starter: Record<string, string>;
  unknown: string[];
  redrafted?: number;
};

export type TemplatePreview = {
  subject: string;
  body: string;
  company: string;
  missing: string[];
};

export type Funnel = {
  with_contact: number;
  written: number;
  waiting_review: number;
  approved: number;
  sent: number;
  follow_ups_sent: number;
  replied: number;
  positive: number;
  negative: number;
  asked_to_stop: number;
  bounced: number;
  by_fit: { band: string; sent: number; replied: number; positive: number }[];
  by_version: {
    version: string;
    sent: number;
    replied: number;
    positive: number;
  }[];
  sent_today: number;
  daily_limit: number;
  health_sent: number;
  bounce_rate: number;
  stop_rate: number;
  paused_reason: string | null;
};
