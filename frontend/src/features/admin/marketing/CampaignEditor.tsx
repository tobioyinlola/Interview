import { useEffect, useState } from "react";

import type {
  EmailCampaign,
  EmailCampaignIn,
  EmailCampaigns,
} from "../../../api/types";
import { num } from "../ui";
import {
  useCampaignAction,
  useCampaignPreview,
  useSaveCampaign,
  useSegments,
  useTestCampaign,
} from "./api";

type Stage = EmailCampaigns["stages"][number];
type Draft = {
  [K in keyof Required<EmailCampaignIn>]: NonNullable<EmailCampaignIn[K]>;
};

const EMPTY: Draft = {
  name: "",
  stage: "",
  after_days: 0,
  segment_id: "",
  subject: "",
  preheader: "",
  heading: "",
  body: "Hi {first_name},\n\n",
  cta_label: "",
  cta_url: "",
};
export const blank = () => ({ id: null as string | null, draft: EMPTY });
export const fromStage = (s: Stage) => ({
  id: null as string | null,
  draft: {
    ...EMPTY,
    name: s.label,
    stage: s.key,
    after_days: s.days,
    subject: s.subject,
    preheader: s.preheader,
    heading: s.heading,
    body: s.body,
    cta_label: s.cta_label,
    cta_url: s.cta_url,
  },
});
export const fromCampaign = (c: EmailCampaign) => ({
  id: c.id as string | null,
  draft: Object.fromEntries(
    Object.entries(EMPTY).map(([k, none]) => [k, c[k as keyof Draft] ?? none]),
  ) as Draft,
});

const toIn = (d: Draft): EmailCampaignIn => ({
  ...d,
  stage: d.stage || null,
  after_days: d.stage ? d.after_days : null,
  segment_id: d.segment_id || null,
  cta_label: d.cta_label || null,
  cta_url: d.cta_url || null,
});

function useSettled<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function Preview({ draft }: { draft: Draft }) {
  const settled = useSettled(draft, 400);
  const [phone, setPhone] = useState(false);
  const ready = Boolean(
    settled.subject.trim() && settled.heading.trim() && settled.body.trim(),
  );
  const p = useCampaignPreview(toIn(settled), ready);
  return (
    <section aria-label="Preview" className="space-y-3 lg:sticky lg:top-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Preview</h2>
        <div className="flex gap-1 rounded-full bg-panel p-1" role="group">
          {["Computer", "Phone"].map((label) => {
            const on = (label === "Phone") === phone;
            return (
              <button
                key={label}
                type="button"
                aria-pressed={on}
                onClick={() => setPhone(label === "Phone")}
                className={`min-h-[36px] rounded-full px-4 text-sm ${on ? "bg-surface font-medium shadow-card" : "text-muted"}`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
      {!ready ? (
        <p className="rounded-2xl bg-panel p-8 text-center text-sm text-muted">
          Add a subject, a headline and a message to see it.
        </p>
      ) : p.isError ? (
        <p role="alert" className="notice-error">
          {p.error.message}
        </p>
      ) : (
        p.data && (
          <>
            <div className="rounded-2xl bg-panel px-4 py-3 text-sm">
              <p className="font-semibold">{p.data.subject}</p>
              <p className="truncate text-muted">{settled.preheader}</p>
            </div>
            {/* sandboxed: the email cannot run anything or reach this page */}
            <iframe
              title="How the email looks"
              sandbox=""
              srcDoc={p.data.html}
              style={{ maxWidth: phone ? 390 : undefined }}
              className="mx-auto block h-[640px] w-full rounded-2xl bg-white shadow-card"
            />
            <p className="text-sm text-muted">
              {num(p.data.audience)}{" "}
              {p.data.audience === 1 ? "person" : "people"} would get it today.
            </p>
          </>
        )
      )}
    </section>
  );
}

/** Write a marketing email beside a true preview of it, test it on yourself, then send it. */
export function CampaignEditor({
  start,
  stages,
  onDone,
}: {
  start: ReturnType<typeof blank>;
  stages: Stage[];
  onDone: () => void;
}) {
  const [id, setId] = useState(start.id);
  const [d, setD] = useState<Draft>(start.draft);
  const [saved, setSaved] = useState(start.id ? start.draft : null);
  const [timing, setTiming] = useState<"now" | "later">("now");
  const [at, setAt] = useState("");
  const [sure, setSure] = useState(false);
  const segments = useSegments();
  const save = useSaveCampaign();
  const test = useTestCampaign();
  const act = useCampaignAction();
  const set = (p: Partial<Draft>) => {
    setSure(false);
    setD((x) => ({ ...x, ...p }));
  };
  const stage = stages.find((s) => s.key === d.stage);
  const busy = save.isPending || test.isPending || act.isPending;
  const error = save.error ?? test.error ?? act.error;

  /** Saves what is on the screen (when it changed) and gives its id. */
  const keep = async () => {
    if (id && saved === d) return id;
    const c = await save.mutateAsync({ id, draft: toIn(d) });
    setId(c.id);
    setSaved(d);
    return c.id;
  };
  const quietly = (work: () => Promise<unknown>) => () => {
    test.reset();
    act.reset();
    // what went wrong is shown from the request itself
    work().catch(() => undefined);
  };
  const go = quietly(async () => {
    const it = await keep();
    await act.mutateAsync({
      id: it,
      action: "start",
      at:
        !stage && timing === "later" && at ? new Date(at).toISOString() : null,
    });
    onDone();
  });
  const later = !stage && timing === "later";

  const field = (
    key: "name" | "subject" | "preheader" | "heading" | "cta_label" | "cta_url",
    label: string,
    max: number,
    placeholder = "",
  ) => (
    <label className="block text-sm font-medium">
      {label}
      <input
        className="input mt-1 w-full"
        value={d[key]}
        maxLength={max}
        placeholder={placeholder}
        onChange={(e) => set({ [key]: e.target.value })}
      />
    </label>
  );

  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <form
        aria-label={start.id ? "Edit email" : "New email"}
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          setSure(true);
        }}
      >
        <fieldset className="card space-y-4">
          <legend className="sr-only">Who gets it</legend>
          <h2 className="!mt-0 text-base font-semibold" aria-hidden="true">
            Who gets it
          </h2>
          {stage && (
            <label className="block text-sm font-medium">
              {stage.label}
              <span className="mt-1 flex items-center gap-2 font-normal">
                <input
                  type="number"
                  min={0}
                  max={365}
                  aria-label={`Number of ${stage.when}`}
                  className="input w-24"
                  value={d.after_days}
                  onChange={(e) => set({ after_days: Number(e.target.value) })}
                />
                {stage.when}
              </span>
            </label>
          )}
          <label className="block text-sm font-medium">
            {stage ? "Only people in" : "Send to"}
            <select
              className="input mt-1 w-full"
              value={d.segment_id}
              onChange={(e) => set({ segment_id: e.target.value })}
            >
              <option value="">Everyone</option>
              {segments.data?.segments.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({num(s.people)})
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs text-muted">
            Only people who said yes to tips and news get it.
          </p>
        </fieldset>

        <fieldset className="card space-y-4">
          <legend className="sr-only">What it says</legend>
          <h2 className="!mt-0 text-base font-semibold" aria-hidden="true">
            What it says
          </h2>
          {field("subject", "Subject", 150)}
          {field(
            "preheader",
            "Line after the subject",
            150,
            "Shown in the inbox",
          )}
          {field("heading", "Headline", 120)}
          <label className="block text-sm font-medium">
            Message
            <textarea
              className="input mt-1 w-full"
              rows={10}
              maxLength={6000}
              value={d.body}
              onChange={(e) => set({ body: e.target.value })}
            />
          </label>
          <p className="text-xs text-muted">
            {"{first_name}"} becomes their name. Leave an empty line for a new
            paragraph. Start a line with “- ” for a list.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            {field("cta_label", "Button", 40, "See my jobs")}
            {field("cta_url", "Button goes to", 300, "/jobs or https://…")}
          </div>
          {field("name", "Name, for you only", 80, "Uses the subject")}
        </fieldset>

        {!stage && (
          <fieldset className="card space-y-3">
            <legend className="sr-only">When</legend>
            <h2 className="!mt-0 text-base font-semibold" aria-hidden="true">
              When
            </h2>
            {(
              [
                ["now", "Right away"],
                ["later", "At a time I choose"],
              ] as const
            ).map(([v, label]) => (
              <label key={v} className="check text-sm">
                <input
                  type="radio"
                  name="timing"
                  checked={timing === v}
                  onChange={() => setTiming(v)}
                />
                {label}
              </label>
            ))}
            {later && (
              <input
                type="datetime-local"
                aria-label="Date and time"
                className="input"
                value={at}
                onChange={(e) => setAt(e.target.value)}
              />
            )}
          </fieldset>
        )}

        {error && (
          <p role="alert" className="notice-error">
            {error.message}
          </p>
        )}
        {test.data && (
          <p role="status" className="text-sm text-emerald-800">
            Test sent to {test.data.to}.
          </p>
        )}
        {sure ? (
          <div className="card space-y-3">
            <p className="text-sm font-medium">
              {stage
                ? "Switch it on? People get it as they reach this stage."
                : later
                  ? "Schedule it for that time?"
                  : "Send it now? This can't be undone."}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-primary"
                disabled={busy}
                onClick={go}
              >
                {stage
                  ? "Yes, switch on"
                  : later
                    ? "Yes, schedule"
                    : "Yes, send"}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setSure(false)}
              >
                Not yet
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              className="btn-primary"
              disabled={busy || (later && !at)}
            >
              {stage ? "Switch on" : later ? "Schedule" : "Send"}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={quietly(async () => test.mutateAsync(await keep()))}
            >
              Send me a test
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={quietly(async () => {
                await keep();
                onDone();
              })}
            >
              Save draft
            </button>
            <button type="button" className="btn-secondary" onClick={onDone}>
              Close
            </button>
          </div>
        )}
      </form>
      <Preview draft={d} />
    </div>
  );
}
