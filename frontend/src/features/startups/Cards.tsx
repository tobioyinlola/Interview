import { useState } from "react";

import { Linkify } from "../../ui/Linkify";
import { useAddJob } from "../autoapply/api";
import { Tile } from "../home/JobCard";
import { useHuntDelivery, useTargetActions, type HuntTarget } from "./api";
import { STATUS, followLine, stamp } from "./outreach";

/** The status of a note. An approved note is "Sending soon" only while nothing is in the way; when
 *  something is (see the notice at the top), it says "Held back" instead of promising it. */
export function StatusPill({
  t,
  className = "",
}: {
  t: HuntTarget;
  className?: string;
}) {
  const d = useHuntDelivery();
  const held = t.status === "approved" && (d.data?.blockers.length ?? 0) > 0;
  return (
    <span
      className={`${className} ${
        held ? "bg-amber-100 text-amber-900" : "bg-line text-ink"
      }`}
      title={held ? d.data?.blockers[0]?.text : undefined}
    >
      {held ? "Held back" : (STATUS[t.status] ?? t.status)}
    </span>
  );
}

/** Their open roles that fit, each a press away from Auto-Apply. */
function Careers({ t }: { t: HuntTarget }) {
  const add = useAddJob();
  const [added, setAdded] = useState<string | null>(null);
  if (!t.openings.length)
    return t.careers_url ? (
      <a
        href={t.careers_url}
        target="_blank"
        rel="noreferrer"
        className="inline-flex min-h-[44px] items-center text-sm"
      >
        Careers page
      </a>
    ) : null;
  return (
    <>
      <ul className="space-y-2">
        {t.openings.map((o) => (
          <li
            key={o.url + o.title}
            className="flex items-center justify-between gap-3"
          >
            <span className="min-w-0">
              <a
                href={o.url}
                target="_blank"
                rel="noreferrer"
                className="line-clamp-2 font-medium"
              >
                {o.title}
              </a>
              <span className="text-sm text-muted">Open role</span>
            </span>
            <button
              type="button"
              aria-label={`Add ${o.title} to Auto-Apply`}
              className="btn-secondary btn-sm shrink-0"
              disabled={add.isPending || added === o.url}
              onClick={() =>
                add.mutate(o.url, { onSuccess: () => setAdded(o.url) })
              }
            >
              {added === o.url ? "Added" : "Auto-Apply"}
            </button>
          </li>
        ))}
      </ul>
      {add.isError && (
        <p role="alert" className="text-sm text-red-700">
          {add.error instanceof Error
            ? add.error.message
            : "Could not add that role."}
        </p>
      )}
    </>
  );
}

function Pitch({ t }: { t: HuntTarget }) {
  const { approve, skip, edit } = useTargetActions();
  const [editing, setEditing] = useState(false);
  // what is typed while editing; otherwise the note as it is now (it can be written again when
  // the emails are saved, so it is never copied once and left)
  const [subject, setSubject] = useState(t.subject);
  const [body, setBody] = useState(t.body);
  const waiting = t.status === "drafted";
  return (
    <div className="space-y-3">
      {editing && waiting ? (
        <div className="space-y-2">
          <input
            className="input w-full"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            aria-label="Subject"
          />
          <textarea
            className="input w-full"
            rows={10}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            aria-label="Email"
          />
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-primary btn-sm"
              disabled={edit.isPending}
              onClick={() =>
                edit.mutate(
                  { id: t.id, subject, body },
                  { onSuccess: () => setEditing(false) },
                )
              }
            >
              Save
            </button>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setEditing(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-1 rounded-2xl bg-canvas p-4 text-sm">
          <p className="font-medium">{t.subject}</p>
          <p className="whitespace-pre-line text-muted">
            <Linkify text={t.body.trim()} />
          </p>
        </div>
      )}
      <p className="text-sm text-muted">
        To <span className="break-all text-ink">{t.contact}</span>, with your
        CV.{" "}
        <a
          href={t.contact_source}
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          Where we found it
        </a>
      </p>
      {waiting && !editing && (
        <div className="flex flex-wrap gap-2">
          <button
            className="btn-primary flex-1 sm:flex-none"
            disabled={approve.isPending}
            onClick={() => approve.mutate(t.id)}
          >
            Send
          </button>
          <button
            className="btn-secondary"
            type="button"
            onClick={() => {
              setSubject(t.subject);
              setBody(t.body);
              setEditing(true);
            }}
          >
            Edit
          </button>
          <button
            className="btn-secondary"
            disabled={approve.isPending}
            onClick={() => skip.mutate(t.id)}
          >
            Skip
          </button>
        </div>
      )}
    </div>
  );
}

/** One startup waiting for a yes: who they are, their open roles, and the email that would go. */
export function StartupCard({ t }: { t: HuntTarget }) {
  return (
    <li className="card space-y-4">
      <div className="flex items-center gap-3">
        <Tile company={t.startup} />
        <div className="min-w-0">
          <a
            href={t.website}
            target="_blank"
            rel="noreferrer"
            className="text-lg font-semibold"
          >
            {t.startup}
          </a>
          <p className="line-clamp-2 text-sm text-muted">{t.one_liner}</p>
        </div>
      </div>
      {t.reason && <p className="text-sm text-muted">{t.reason}</p>}
      <Careers t={t} />
      <Pitch t={t} />
      {t.fit_reasons.length > 0 && (
        <details>
          <summary className="flex min-h-[44px] cursor-pointer items-center justify-between after:text-lg after:content-['+'] text-sm text-muted">
            Why it fits
          </summary>
          <ul className="list-disc pl-5 text-sm text-muted">
            {t.fit_reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

/** One outreach: who it went to, when the first email was sent and when the second was, side by
 *  side, with the notes themselves a tap away. */
export function OutreachRow({
  first,
  follow,
  days,
  followOn,
}: {
  first: HuntTarget;
  follow?: HuntTarget;
  days: number;
  followOn: boolean;
}) {
  const [open, setOpen] = useState(false);
  const latest = follow ?? first;
  return (
    <li className="list-card">
      <button
        type="button"
        className="flex min-h-[56px] w-full items-start justify-between gap-3 px-4 py-3 text-left"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        <span className="min-w-0 space-y-1">
          <span className="block truncate font-medium">{first.startup}</span>
          <span className="block truncate text-sm text-muted">
            {first.contact}
          </span>
          <dl className="space-y-0.5 text-sm">
            <div className="flex flex-wrap gap-x-2">
              <dt className="text-muted">First email</dt>
              <dd>
                {first.sent_at
                  ? `Sent ${stamp(first.sent_at)}`
                  : "Not sent yet"}
              </dd>
            </div>
            <div className="flex flex-wrap gap-x-2">
              <dt className="text-muted">Second email</dt>
              <dd>{followLine(first, follow, days, followOn)}</dd>
            </div>
          </dl>
          {(follow ?? first).reply_kind && (
            <ReplyBadge t={follow?.reply_kind ? follow : first} />
          )}
        </span>
        <StatusPill
          t={latest}
          className="shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium"
        />
      </button>
      {open && (
        <div className="space-y-3 px-4 pb-4">
          {first.reason && <p className="text-sm text-muted">{first.reason}</p>}
          <Careers t={first} />
          <Pitch t={first} />
          {follow && <Pitch t={follow} />}
        </div>
      )}
    </li>
  );
}

const REPLY: Record<string, { text: string; tone: string }> = {
  positive: { text: "Interested", tone: "bg-emerald-100 text-emerald-900" },
  neutral: { text: "Replied", tone: "bg-line text-ink" },
  negative: { text: "Not hiring", tone: "bg-slate-100 text-slate-700" },
  optout: { text: "Asked you to stop", tone: "bg-red-100 text-red-900" },
  bounce: { text: "Bounced", tone: "bg-red-100 text-red-900" },
};

/** What a reply said, in a word, and when it came. */
function ReplyBadge({ t }: { t: HuntTarget }) {
  const r = t.reply_kind ? REPLY[t.reply_kind] : null;
  if (!r) return null;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-2 text-xs">
      <span className={`rounded-full px-2 py-0.5 font-medium ${r.tone}`}>
        {r.text}
      </span>
      {t.replied_at && (
        <span className="text-muted">{stamp(t.replied_at)}</span>
      )}
    </span>
  );
}
