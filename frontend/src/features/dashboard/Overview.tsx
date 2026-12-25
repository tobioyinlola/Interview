import {
  Briefcase,
  CalendarCheck,
  ChevronRight,
  Handshake,
  MailOpen,
  MessageCircleQuestion,
  Mic,
} from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { useBilling, useMe } from "../../api/hooks";
import type { AADashboard } from "../../api/types";
import { ArrowIcon } from "../../app/icons";
import { Pill, STAGE, when } from "../autoapply/ui";

/** Today's applications, and the one button that matters now. */
export function Today({ d, cv }: { d: AADashboard; cv: boolean }) {
  const { state } = d.campaign;
  const used = d.usage?.applications_used ?? 0;
  const cap = d.usage?.applications_cap ?? 0;
  const p = d.primary;
  const go =
    state === "none"
      ? cv
        ? { to: "/auto-apply/setup", label: "Set up Auto-Apply" }
        : { to: "/settings/cv", label: "Add your CV" }
      : p.kind === "answer" && p.href
        ? { to: p.href, label: p.label }
        : { to: "/auto-apply", label: "Open Auto-Apply" };
  const said =
    state === "none"
      ? "We find the jobs and apply for you."
      : state === "ended"
        ? "Your 30 days are done."
        : `${used} ${used === 1 ? "application" : "applications"} sent today`;
  return (
    <section
      aria-label="Today"
      className="flex flex-wrap items-center justify-between gap-6 rounded-3xl bg-ink p-6 text-surface shadow-lift sm:p-8"
    >
      <div className="min-w-0 flex-1 basis-80">
        <p className="text-sm text-surface/70">
          {state === "none"
            ? "Next step"
            : state === "paused"
              ? "Paused"
              : state === "ended"
                ? "Finished"
                : `Day ${d.campaign.day} of ${d.campaign.days_total}`}
        </p>
        <p className="mt-1 text-2xl font-semibold tracking-tight">{said}</p>
        {cap > 0 && (state === "active" || state === "paused") && (
          <div className="mt-4 flex max-w-lg items-center gap-3">
            <div
              role="progressbar"
              aria-label="Applications sent today"
              aria-valuemin={0}
              aria-valuemax={cap}
              aria-valuenow={Math.min(used, cap)}
              className="h-2 flex-1 overflow-hidden rounded-full bg-surface/15"
            >
              <div
                className="h-full rounded-full bg-glow"
                style={{ width: `${Math.min(100, (used / cap) * 100)}%` }}
              />
            </div>
            <span className="text-sm text-surface/70">up to {cap}</span>
          </div>
        )}
      </div>
      <Link
        to={go.to}
        className="btn btn-lg bg-surface text-ink hover:bg-canvas"
      >
        {go.label}
        <ArrowIcon className="h-4 w-4" />
      </Link>
    </section>
  );
}

function Number({
  to,
  label,
  value,
}: {
  to: string;
  label: string;
  value: number;
}) {
  return (
    <Link
      to={to}
      className="rounded-2xl bg-surface p-4 shadow-card transition-shadow hover:shadow-lift sm:p-5"
    >
      <span className="block text-sm text-muted">{label}</span>
      <span className="mt-1 block text-3xl font-semibold tabular-nums tracking-tight">
        {value.toLocaleString("en")}
      </span>
    </Link>
  );
}

export function Numbers({ d }: { d: AADashboard }) {
  const credits = useBilling().data?.credits;
  const n = (...s: string[]) => s.reduce((t, k) => t + (d.counts[k] ?? 0), 0);
  return (
    <nav
      aria-label="Your numbers"
      className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4"
    >
      <Number
        to="/auto-apply/applications?show=sent"
        label="Sent"
        value={n("submitted", "sent_email", "confirmation_pending")}
      />
      <Number
        to="/auto-apply/applications?show=ready"
        label="Going out next"
        value={n("queued", "sending")}
      />
      <Number
        to="/auto-apply/applications?show=apply"
        label="For you to submit"
        value={n("apply_yourself")}
      />
      {credits !== undefined && (
        <Number to="/plans" label="Credits" value={credits} />
      )}
    </nav>
  );
}

function Line({
  to,
  icon,
  title,
  line,
  right,
}: {
  to: string;
  icon: ReactNode;
  title: string;
  line: string;
  right?: ReactNode;
}) {
  return (
    <li>
      <Link
        to={to}
        className="flex min-h-[64px] items-center gap-3 px-5 py-2.5 hover:bg-canvas"
      >
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft"
        >
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{title}</span>
          <span className="block truncate text-sm text-muted">{line}</span>
        </span>
        {right}
        <ChevronRight
          aria-hidden="true"
          size={18}
          className="shrink-0 text-muted"
        />
      </Link>
    </li>
  );
}

function List({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="mb-3 text-base font-semibold">{title}</h2>
      <ul className="list-card divide-y divide-line">{children}</ul>
    </section>
  );
}

/** Everything waiting for the person, or nothing at all. */
export function NeedsYou({ d }: { d: AADashboard }) {
  if (!d.needs_input.length && !d.open_invites.length && !d.review_count)
    return null;
  return (
    <List title="Needs you">
      {d.open_invites.map((i) => (
        <Line
          key={i.id}
          to="/auto-apply"
          icon={<CalendarCheck size={20} />}
          title={`Book your interview with ${i.company}`}
          line={i.title}
        />
      ))}
      {d.needs_input.map((a) => (
        <Line
          key={a.id}
          to={`/auto-apply/applications/${a.id}`}
          icon={<MessageCircleQuestion size={20} />}
          title={String(a.needs_input[0]?.question ?? "A question for you")}
          line={`${a.posting.title} at ${a.posting.company}`}
        />
      ))}
      {d.review_count > 0 && (
        <Line
          to="/auto-apply"
          icon={<MailOpen size={20} />}
          title="Employer messages to check"
          line={`${d.review_count} could be about more than one job`}
        />
      )}
    </List>
  );
}

export function Replies({ d }: { d: AADashboard }) {
  if (!d.replies?.length) return null;
  return (
    <List title="Replies">
      {d.replies.map((a) => (
        <Line
          key={a.id}
          to={`/auto-apply/applications/${a.id}`}
          icon={<Briefcase size={20} />}
          title={a.posting.company}
          line={a.posting.title}
          right={
            <span className="shrink-0 text-sm font-medium">
              {STAGE[a.recruiting_stage ?? ""] ?? a.recruiting_stage}
            </span>
          }
        />
      ))}
    </List>
  );
}

/** The latest applications, with room for their full titles. */
export function RecentApplications({ d }: { d: AADashboard }) {
  return (
    <section aria-label="Recent applications">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-semibold">Recent applications</h2>
        <Link
          to="/auto-apply/applications"
          className="flex min-h-[44px] items-center text-sm font-medium"
        >
          See all
        </Link>
      </div>
      <ul className="list-card divide-y divide-line">
        {d.recent.slice(0, 6).map((a) => (
          <Line
            key={a.id}
            to={`/auto-apply/applications/${a.id}`}
            icon={
              <span className="font-semibold">
                {(a.posting.company.trim()[0] ?? "?").toUpperCase()}
              </span>
            }
            title={a.posting.title}
            line={`${a.posting.company}${a.posting.region ? ` · ${a.posting.region}` : ""}`}
            right={<Pill status={a.status} />}
          />
        ))}
        {d.recent.length === 0 && (
          <li className="p-6 text-center text-sm text-muted">
            Nothing has gone out yet.
          </li>
        )}
      </ul>
    </section>
  );
}

/** The next real interview when there is one, and always the way into practising. */
export function InterviewCard({ d }: { d?: AADashboard }) {
  const next = d?.next_interview;
  return (
    <section aria-labelledby="iv-h" className="card space-y-4">
      <div className="flex items-center gap-3">
        <Mic aria-hidden="true" size={20} />
        <h2 id="iv-h" className="text-lg font-semibold">
          {next ? "Next interview" : "Interview practice"}
        </h2>
      </div>
      {next && (
        <p>
          <span className="font-medium">
            {next.title} at {next.company}
          </span>
          <span className="block text-sm text-muted">
            {when(next.scheduled_at)}
          </span>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Link
          to={next ? "/auto-apply" : "/session/new"}
          className="btn-secondary"
        >
          {next ? "Prepare" : "Start interview"}
        </Link>
        <Link to="/sessions" className="text-sm text-muted underline">
          Past interviews
        </Link>
      </div>
    </section>
  );
}

export function FounderCard() {
  const { data: me } = useMe();
  if (!me?.founder_intro) return null;
  return (
    <Link
      to="/founder"
      className="card flex items-center gap-3 transition-shadow hover:shadow-lift"
    >
      <Handshake aria-hidden="true" size={20} />
      <span className="flex-1">
        <span className="block font-semibold">Reach a founder</span>
        <span className="block text-sm text-muted">
          One free introduction a week
        </span>
      </span>
      <ChevronRight aria-hidden="true" size={18} className="text-muted" />
    </Link>
  );
}
