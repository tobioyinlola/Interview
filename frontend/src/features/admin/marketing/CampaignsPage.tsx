import { useState } from "react";

import type { EmailCampaign, EmailCampaigns } from "../../../api/types";
import {
  Badge,
  Empty,
  Failed,
  Loading,
  PageHead,
  Table,
  num,
  when,
} from "../ui";
import {
  CampaignEditor,
  blank,
  fromCampaign,
  fromStage,
} from "./CampaignEditor";
import { MarketingNav } from "./MarketingNav";
import { useCampaignAction, useCampaignPeople, useCampaigns } from "./api";

type Tone = "default" | "good" | "warn" | "bad" | "accent";
const STATUS: Record<EmailCampaign["status"], { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "default" },
  scheduled: { label: "Scheduled", tone: "accent" },
  sending: { label: "Sending", tone: "good" },
  done: { label: "Sent", tone: "good" },
  on: { label: "On", tone: "good" },
  paused: { label: "Paused", tone: "warn" },
  cancelled: { label: "Stopped", tone: "default" },
};
const rate = (n: number, of: number) =>
  of > 0 ? ` (${Math.round((n / of) * 100)}%)` : "";

function People({ id }: { id: string }) {
  const q = useCampaignPeople(id);
  if (q.isPending) return <Loading what="who got it" />;
  if (q.isError) return <Failed what="who got it" />;
  if (q.data.length === 0) return <Empty>Nobody yet.</Empty>;
  return (
    <Table label="Who got it" head={["Person", "When", "Result"]}>
      {q.data.map((p) => (
        <tr key={p.email}>
          <td className="px-4 py-3">{p.email}</td>
          <td className="px-4 py-3 text-muted">{when(p.sent_at)}</td>
          <td className="px-4 py-3">
            {p.unsubscribed
              ? "Unsubscribed"
              : p.clicked
                ? "Clicked"
                : p.status === "failed"
                  ? "Failed"
                  : p.status === "sending"
                    ? "Sending"
                    : "Sent"}
          </td>
        </tr>
      ))}
    </Table>
  );
}

function Row({ c, onEdit }: { c: EmailCampaign; onEdit: () => void }) {
  const act = useCampaignAction();
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState<"start" | "stop" | "delete" | null>(null);
  const st = STATUS[c.status];
  const small = "btn-secondary btn-sm";
  const run = (action: "start" | "pause" | "stop" | "copy" | "delete") =>
    act.mutate({ id: c.id, action }, { onSuccess: () => setSure(null) });
  const live = ["scheduled", "sending", "on"].includes(c.status);
  const question = {
    start: c.stage
      ? `Switch it on? ${num(c.audience)} people are at this stage now, and others get it when they reach it.`
      : `Send it to ${num(c.audience)} people now?`,
    stop: "Stop it for good? It can't be started again.",
    delete: "Delete this draft?",
  };
  return (
    <li className="rounded-3xl bg-surface p-5 shadow-card">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-semibold">{c.name}</h3>
        <Badge tone={st.tone} dot>
          {st.label}
        </Badge>
      </div>
      <p className="mt-1 text-sm text-muted">
        {c.audience_label}
        {c.status === "scheduled" && c.send_at
          ? ` · goes out ${when(c.send_at)}`
          : c.finished_at
            ? ` · finished ${when(c.finished_at)}`
            : ""}
      </p>
      {c.problem && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {c.problem}
        </p>
      )}
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        {(
          [
            c.started_at
              ? ["Sent", num(c.sent)]
              : ["Would get it", num(c.audience)],
            ["Clicked", `${num(c.clicked)}${rate(c.clicked, c.sent)}`],
            [
              "Unsubscribed",
              `${num(c.unsubscribed)}${rate(c.unsubscribed, c.sent)}`,
            ],
            ["Failed", num(c.failed)],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {sure ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <p className="mr-2 text-sm font-medium">{question[sure]}</p>
          <button
            type="button"
            className="btn-primary btn-sm"
            disabled={act.isPending}
            onClick={() => run(sure)}
          >
            {sure === "start"
              ? c.stage
                ? "Switch on"
                : "Send now"
              : sure === "stop"
                ? "Stop it"
                : "Delete"}
          </button>
          <button type="button" className={small} onClick={() => setSure(null)}>
            Keep as it is
          </button>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          {["draft", "scheduled", "paused"].includes(c.status) && (
            <button type="button" className={small} onClick={onEdit}>
              Edit and preview
            </button>
          )}
          {["draft", "paused"].includes(c.status) && !c.problem && (
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={() => setSure("start")}
            >
              {c.started_at ? "Carry on" : c.stage ? "Switch on" : "Send now"}
            </button>
          )}
          {live && (
            <button
              type="button"
              className={small}
              disabled={act.isPending}
              onClick={() => run("pause")}
            >
              Pause
            </button>
          )}
          {(live || c.status === "paused") && (
            <button
              type="button"
              className={small}
              onClick={() => setSure("stop")}
            >
              Stop
            </button>
          )}
          <button
            type="button"
            className={small}
            disabled={act.isPending}
            onClick={() => run("copy")}
          >
            Copy
          </button>
          {c.started_at ? (
            <button
              type="button"
              className={small}
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              Who got it
            </button>
          ) : (
            <button
              type="button"
              className={small}
              onClick={() => setSure("delete")}
            >
              Delete
            </button>
          )}
        </div>
      )}
      {act.isError && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {act.error.message}
        </p>
      )}
      {open && (
        <div className="mt-4">
          <People id={c.id} />
        </div>
      )}
    </li>
  );
}

type Open = ReturnType<typeof blank> | null;

function Body({ d }: { d: EmailCampaigns }) {
  const [editing, setEditing] = useState<Open>(null);
  if (editing)
    return (
      <CampaignEditor
        key={editing.id ?? "new"}
        start={editing}
        stages={d.stages}
        onDone={() => setEditing(null)}
      />
    );
  const stageRows = d.items.filter((c) => c.stage);
  const once = d.items.filter((c) => !c.stage);
  return (
    <div className="space-y-8">
      {!d.ready && (
        <p role="alert" className="notice-error">
          Resend is not connected, so nothing can be sent yet.
        </p>
      )}
      <p className="text-sm text-muted">
        {d.daily_cap
          ? `${num(d.sent_today)} of ${num(d.daily_cap)} marketing emails used today. The rest wait for tomorrow.`
          : `${num(d.sent_today)} marketing emails sent today.`}{" "}
        {num(d.subscribed)} {d.subscribed === 1 ? "person has" : "people have"}{" "}
        said yes to them.
      </p>

      <section aria-labelledby="once-h" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="once-h" className="text-lg font-semibold tracking-tight">
            One-time emails
          </h2>
          <button
            type="button"
            className="btn-primary"
            onClick={() => setEditing(blank())}
          >
            New email
          </button>
        </div>
        {once.length === 0 ? (
          <Empty>
            News, an offer, a new feature: write it once, send it once.
          </Empty>
        ) : (
          <ul className="space-y-3">
            {once.map((c) => (
              <Row
                key={c.id}
                c={c}
                onEdit={() => setEditing(fromCampaign(c))}
              />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="stage-h" className="space-y-3">
        <div>
          <h2 id="stage-h" className="text-lg font-semibold tracking-tight">
            Automatic, by stage
          </h2>
          <p className="text-sm text-muted">
            Each person gets it once, when they reach the stage. Never two
            within two days.
          </p>
        </div>
        <ul className="space-y-3">
          {d.stages.map((s) => {
            const mine = stageRows.filter((c) => c.stage === s.key);
            return mine.length > 0 ? (
              mine.map((c) => (
                <Row
                  key={c.id}
                  c={c}
                  onEdit={() => setEditing(fromCampaign(c))}
                />
              ))
            ) : (
              <li
                key={s.key}
                className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-surface p-5 shadow-card"
              >
                <div>
                  <h3 className="font-semibold">{s.label}</h3>
                  <p className="text-sm text-muted">
                    {s.days} {s.when} · “{s.subject}”
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  aria-label={`Set up ${s.label}`}
                  onClick={() => setEditing(fromStage(s))}
                >
                  Set up
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

/** Marketing emails from first draft to results. */
export function CampaignsPage() {
  const q = useCampaigns();
  return (
    <div className="space-y-6">
      <PageHead
        title="Email campaigns"
        intro="Write it, see it, test it, send it, and follow what it did."
      />
      <MarketingNav />
      {q.isPending && <Loading what="campaigns" />}
      {q.isError && <Failed what="campaigns" />}
      {q.data && <Body d={q.data} />}
    </div>
  );
}
