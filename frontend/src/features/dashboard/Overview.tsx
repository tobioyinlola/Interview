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
import { STAGE, when } from "../autoapply/ui";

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
    <nav aria-label="Your numbers" className="grid grid-cols-2 gap-3">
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
