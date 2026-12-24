import type { ReactNode } from "react";

import { STATUS } from "./status";

export { STAGE, STATUS } from "./status";

const TONES: Record<string, string> = {
  good: "bg-emerald-100 text-emerald-900",
  warn: "bg-amber-100 text-amber-900",
  bad: "bg-red-100 text-red-900",
  info: "bg-accent-soft text-accent-dark",
  muted: "bg-line text-muted",
};

export function Pill({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, tone: "muted" };
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${TONES[s.tone]}`}
    >
      {s.label}
    </span>
  );
}

export const when = (iso: string | null | undefined, zone?: string) =>
  iso
    ? new Date(iso).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: zone,
      })
    : "";

export const day = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" })
    : "";

export function Section({
  id,
  title,
  hint,
  children,
}: {
  id: string;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="card space-y-3">
      <div>
        <h2 id={id} className="text-lg font-semibold">
          {title}
        </h2>
        {hint && <p className="text-sm text-muted">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

export function Fail({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="notice-error">
      {error instanceof Error ? error.message : "Something went wrong."}
    </p>
  );
}

/** Shown while the server offers sample jobs and simulated sending only. */
export function DemoNotice() {
  return (
    <p role="note" className="notice-warn">
      <span className="font-medium">Demo mode.</span> These are sample jobs and
      sending is simulated. Nothing is sent to a real employer.
    </p>
  );
}
