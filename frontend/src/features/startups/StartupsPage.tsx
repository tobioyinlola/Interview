import { Pause, Play } from "lucide-react";
import { useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";

import { useMe } from "../../api/hooks";
import { Loading } from "../../ui/Loading";
import { useMailbox } from "../autoapply/api";
import { Segmented } from "../autoapply/setup/controls";
import {
  useHuntDelivery,
  useHuntSettings,
  useHuntTemplate,
  type HuntSettings,
  useHuntTargets,
  useOutreachPause,
  useReopenSkipped,
  useRequestOutreachAccess,
} from "./api";
import { OutreachRow, StartupCard } from "./Cards";
import { Results } from "./Results";
import { outreaches } from "./outreach";
import { StartupHero } from "./Connect";
import { Setup } from "./Setup";
import { Emails } from "./Emails";

const Stat = ({ label, value }: { label: string; value: number }) => (
  <div>
    <dt className="text-xs text-[#C4C4CA]">{label}</dt>
    <dd className="mt-0.5 text-2xl font-semibold tracking-tight">{value}</dd>
  </div>
);

type Tab = "review" | "sent" | "emails" | "setup";

/** Approved notes that are not going out, and why, with where to fix it. Never shown when nothing
 *  is waiting or nothing is in the way. */
function WhyWaiting({ onSetup }: { onSetup: () => void }) {
  const d = useHuntDelivery();
  if (!d.data || d.data.approved === 0 || d.data.blockers.length === 0)
    return null;
  const n = d.data.approved;
  return (
    <section
      role="status"
      aria-label="Why your notes are waiting"
      className="space-y-2 rounded-2xl bg-amber-50 p-4 text-amber-950"
    >
      <p className="font-semibold">{n} approved, not sent yet</p>
      <ul className="space-y-2 text-sm">
        {d.data.blockers.map((b) => (
          <li key={b.code}>
            {b.text}{" "}
            {b.where === "email" && (
              <Link
                to="/settings/email?next=/startups"
                className="font-medium underline"
              >
                Open Settings
              </Link>
            )}
            {b.where === "setup" && (
              <button
                type="button"
                className="font-medium underline"
                onClick={onSetup}
              >
                Open Set up
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function StartupsBoard() {
  const settings = useHuntSettings();
  const pause = useOutreachPause();
  const reopen = useReopenSkipped();
  const template = useHuntTemplate();
  const targets = useHuntTargets();
  const [params] = useSearchParams();
  const asked = params.get("tab");
  const [picked, setPicked] = useState<Tab | null>(
    asked === "emails" ? "emails" : null,
  );
  if (settings.isPending) return <Loading label="Loading startups" />;
  if (settings.isError || !settings.data)
    return (
      <main className="page-narrow">
        <p role="alert" className="notice-error">
          Startups could not be loaded. Try again in a moment.
        </p>
      </main>
    );
  const s = settings.data;
  const list = targets.data ?? [];
  const waiting = list.filter((t) => t.status === "drafted");
  const skipped = list.filter((t) => t.status === "skipped");
  const done = list.filter((t) => t.status !== "drafted");
  const sent = list.filter((t) =>
    ["sent", "replied", "declined"].includes(t.status),
  );
  const setupNeeded = !s.enabled || s.ready.length > 0;
  const tab: Tab = picked ?? (setupNeeded ? "setup" : "review");

  return (
    <main className="page-narrow space-y-5">
      <StartupHero
        line={
          s.mailbox ? (
            <>
              From <span className="break-all">{s.mailbox}</span>{" "}
              <Link
                to="/settings/email"
                aria-label="Change email"
                className="whitespace-nowrap text-surface underline"
              >
                Change
              </Link>
            </>
          ) : (
            "From your own email. You approve each one."
          )
        }
        right={
          !s.enabled ? undefined : (
            <button
              type="button"
              aria-label={
                s.paused ? "Carry on with outreach" : "Pause outreach"
              }
              disabled={pause.isPending}
              onClick={() => pause.mutate(!s.paused)}
              className="btn min-h-[44px] shrink-0 bg-surface px-4 text-ink hover:bg-line"
            >
              {s.paused ? (
                <Play aria-hidden="true" size={16} />
              ) : (
                <Pause aria-hidden="true" size={16} />
              )}
              {s.paused ? "Carry on" : "Pause"}
            </button>
          )
        }
      >
        <dl className="grid grid-cols-3 gap-3" aria-label="At a glance">
          <Stat label="To review" value={waiting.length} />
          <Stat label="Sent" value={sent.length} />
          <Stat
            label="Replies"
            value={list.filter((t) => t.status === "replied").length}
          />
        </dl>
        {s.paused && s.enabled && (
          <p role="status" className="text-sm font-medium text-[#FF8A66]">
            Paused. Job applications carry on.
          </p>
        )}
      </StartupHero>
      {(pause.isError || reopen.isError) && (
        <p role="alert" className="notice-error">
          {(pause.error ?? reopen.error)?.message}
        </p>
      )}

      <WhyWaiting onSetup={() => setPicked("setup")} />

      <Segmented<Tab>
        label="Startups"
        value={tab}
        onChange={setPicked}
        className="w-full sm:w-auto [&>button]:flex-1 sm:[&>button]:flex-none"
        options={[
          {
            value: "review",
            label: "Review",
          },
          { value: "sent", label: "Sent" },
          { value: "emails", label: "Emails" },
          { value: "setup", label: "Set up" },
        ]}
      />

      {tab === "setup" && (
        <Setup
          s={s}
          key={settings.dataUpdatedAt}
          onDone={() => setPicked("review")}
        />
      )}

      {tab === "emails" && <EmailsTab q={template} s={s} />}

      {tab === "review" &&
        (waiting.length === 0 ? (
          <section className="card space-y-4 py-10 text-center">
            <p className="font-medium">
              {setupNeeded
                ? "Set up once. Startups that fit appear here."
                : "All caught up. New startups appear here."}
            </p>
            {setupNeeded && (
              <button
                className="btn-primary mx-auto"
                onClick={() => setPicked("setup")}
              >
                Set up
              </button>
            )}
          </section>
        ) : (
          <ul className="space-y-4">
            {waiting.map((t) => (
              <StartupCard key={t.id} t={t} />
            ))}
          </ul>
        ))}

      {tab === "review" && skipped.length > 0 && (
        <button
          type="button"
          className="btn-secondary w-full sm:w-auto"
          disabled={reopen.isPending}
          onClick={() => reopen.mutate()}
        >
          Bring back {skipped.length} skipped
        </button>
      )}

      {tab === "sent" && <Results />}

      {tab === "sent" &&
        (done.length === 0 ? (
          <section className="card text-center text-muted">
            Emails you send are kept here.
          </section>
        ) : (
          <ul className="space-y-3">
            {outreaches(done).map((o) => (
              <OutreachRow
                key={o.first.id}
                first={o.first}
                follow={o.follow}
                days={template.data?.follow_up_days ?? 5}
                followOn={template.data?.follow_up_enabled ?? true}
              />
            ))}
          </ul>
        ))}
    </main>
  );
}

/** Not invited yet: say what this is and let them ask. */
function RequestAccess({ requested }: { requested: boolean }) {
  const ask = useRequestOutreachAccess();
  const waiting = requested || ask.isSuccess;
  return (
    <main className="page-narrow space-y-5">
      <StartupHero
        line={
          waiting
            ? "Your request is in. We'll switch it on soon."
            : "By invitation for now. Ask, and we'll switch it on."
        }
      >
        {!waiting && (
          <button
            type="button"
            className="btn-primary w-full sm:w-auto"
            disabled={ask.isPending}
            onClick={() => ask.mutate()}
          >
            {ask.isPending ? "Sending…" : "Request access"}
          </button>
        )}
      </StartupHero>
      {ask.isError && (
        <p role="alert" className="notice-error">
          Could not send your request. Try again in a moment.
        </p>
      )}
    </main>
  );
}

export function StartupsPage() {
  const { data: me, isPending } = useMe();
  const box = useMailbox();
  if (isPending) return <Loading label="Loading startups" />;
  if (me?.outreach_access !== "active")
    return <RequestAccess requested={me?.outreach_access === "requested"} />;
  if (box.isPending) return <Loading label="Loading startups" />;
  // Nothing is sent from a stranger's address, and the email connection lives in Settings: send
  // them there, and bring them back here once it is connected.
  if (box.data && !box.data.connected)
    return <Navigate to="/settings/email?next=/startups" replace />;
  return <StartupsBoard />;
}

function EmailsTab({
  q,
  s,
}: {
  q: ReturnType<typeof useHuntTemplate>;
  s: HuntSettings;
}) {
  if (q.isPending) return <Loading label="Loading your emails" />;
  if (q.isError || !q.data)
    return (
      <p role="alert" className="notice-error">
        Your emails could not be loaded. Try again in a moment.
      </p>
    );
  return <Emails t={q.data} s={s} />;
}
