import { useState } from "react";
import { useLocation } from "react-router-dom";

import { NoticeBanner } from "../../../app/NoticeBanner";
import type {
  AnnouncementDraft,
  AnnouncementOut,
  SegmentOut,
} from "../../../api/types";
import {
  Badge,
  Empty,
  Failed,
  Loading,
  PageHead,
  Panel,
  num,
  when,
} from "../ui";
import {
  useAnnouncementAction,
  useAnnouncements,
  useBuilder,
  useSaveAnnouncement,
  useSegments,
} from "./api";
import { MarketingNav } from "./MarketingNav";

const KINDS: [string, string][] = [
  ["info", "Information"],
  ["success", "Good news"],
  ["warning", "Heads up"],
  ["promo", "Offer"],
];

const STATUS: Record<
  string,
  { tone: "good" | "accent" | "warn" | "default"; label: string }
> = {
  live: { tone: "good", label: "On now" },
  scheduled: { tone: "accent", label: "Scheduled" },
  paused: { tone: "warn", label: "Paused" },
  ended: { tone: "default", label: "Ended" },
};

/** A value for a datetime-local box, in the person's own time. */
const toLocal = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

interface Form {
  title: string;
  body: string;
  kind: string;
  buttonLabel: string;
  buttonUrl: string;
  segmentId: string;
  allDevices: boolean;
  platforms: string[];
  startNow: boolean;
  startsAt: string;
  endsNever: boolean;
  endsAt: string;
  limitDays: boolean;
  days: number;
  dismissible: boolean;
}

const blank = (segmentId = ""): Form => ({
  title: "",
  body: "",
  kind: "info",
  buttonLabel: "",
  buttonUrl: "",
  segmentId,
  allDevices: true,
  platforms: [],
  startNow: true,
  startsAt: "",
  endsNever: true,
  endsAt: "",
  limitDays: false,
  days: 7,
  dismissible: true,
});

const fromAnnouncement = (a: AnnouncementOut): Form => ({
  title: a.title,
  body: a.body,
  kind: a.kind,
  buttonLabel: a.cta_label ?? "",
  buttonUrl: a.cta_url ?? "",
  segmentId: a.segment_id ?? "",
  allDevices: a.platforms.length === 0,
  platforms: a.platforms,
  startNow: false,
  startsAt: toLocal(a.starts_at),
  endsNever: a.ends_at === null,
  endsAt: toLocal(a.ends_at),
  limitDays: a.show_days !== null,
  days: a.show_days ?? 7,
  dismissible: a.dismissible,
});

const toDraft = (f: Form): AnnouncementDraft => ({
  title: f.title.trim(),
  body: f.body.trim(),
  kind: f.kind,
  cta_label: f.buttonLabel.trim() || null,
  cta_url: f.buttonUrl.trim() || null,
  segment_id: f.segmentId || null,
  platforms: f.allDevices ? [] : f.platforms,
  starts_at: f.startNow ? null : fromLocal(f.startsAt),
  ends_at: f.endsNever ? null : fromLocal(f.endsAt),
  show_days: f.limitDays ? f.days : null,
  dismissible: f.dismissible,
});

/** The schedule in a sentence, so the whole setting can be checked at a glance. */
function sentence(f: Form, seg: SegmentOut | undefined, devices: string) {
  const who = seg ? `${seg.name} (${num(seg.people)} people)` : "Everyone";
  const from = f.startNow
    ? "starting now"
    : f.startsAt
      ? `starting ${new Date(f.startsAt).toLocaleString()}`
      : "starting at a time you still need to pick";
  const to = f.endsNever
    ? "until you stop it"
    : f.endsAt
      ? `until ${new Date(f.endsAt).toLocaleString()}`
      : "until a date you still need to pick";
  const each = f.limitDays
    ? `Each person sees it for ${f.days} ${f.days === 1 ? "day" : "days"} after they first see it.`
    : "";
  return `${who}, on ${devices}, ${from}, ${to}. ${each}`.trim();
}

function Composer({
  initial,
  id,
  segments,
  platforms,
  onDone,
}: {
  initial: Form;
  id: string | null;
  segments: SegmentOut[];
  platforms: { value: string; label: string }[];
  onDone: () => void;
}) {
  const [f, setF] = useState<Form>(initial);
  const save = useSaveAnnouncement(id);
  const set = <K extends keyof Form>(k: K, v: Form[K]) =>
    setF((x) => ({ ...x, [k]: v }));
  const seg = segments.find((s) => s.id === f.segmentId);
  const devices = f.allDevices
    ? "every device"
    : f.platforms.length === 0
      ? "no device yet"
      : platforms
          .filter((p) => f.platforms.includes(p.value))
          .map((p) => p.label)
          .join(", ");
  const hasButton = f.buttonLabel.trim() || f.buttonUrl.trim();
  const ready =
    f.title.trim() &&
    (f.allDevices || f.platforms.length > 0) &&
    (f.startNow || f.startsAt) &&
    (f.endsNever || f.endsAt) &&
    (!hasButton || (f.buttonLabel.trim() && f.buttonUrl.trim()));

  return (
    <form
      aria-label={id ? "Edit notification" : "New notification"}
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(toDraft(f), { onSuccess: onDone });
      }}
    >
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">1. What it says</legend>
        <div>
          <label htmlFor="n-title" className="block text-sm font-medium">
            Headline
          </label>
          <input
            id="n-title"
            value={f.title}
            maxLength={100}
            required
            onChange={(e) => set("title", e.target.value)}
            placeholder="e.g. Auto-Apply now works in Africa"
            className="input mt-1 w-full"
          />
        </div>
        <div>
          <label htmlFor="n-body" className="block text-sm font-medium">
            Message <span className="font-normal text-muted">(optional)</span>
          </label>
          <textarea
            id="n-body"
            value={f.body}
            maxLength={500}
            rows={2}
            onChange={(e) => set("body", e.target.value)}
            className="input mt-1 w-full"
          />
        </div>
        <div role="group" aria-label="Style" className="flex flex-wrap gap-2">
          {KINDS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={f.kind === k}
              onClick={() => set("kind", k)}
              className={`min-h-[40px] rounded-full px-4 text-sm ${
                f.kind === k
                  ? "bg-accent font-medium text-surface"
                  : "bg-panel text-muted hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="n-btn" className="block text-sm font-medium">
              Button words{" "}
              <span className="font-normal text-muted">(optional)</span>
            </label>
            <input
              id="n-btn"
              value={f.buttonLabel}
              maxLength={30}
              onChange={(e) => set("buttonLabel", e.target.value)}
              placeholder="e.g. Try it"
              className="input mt-1 w-full"
            />
          </div>
          <div>
            <label htmlFor="n-url" className="block text-sm font-medium">
              Where the button goes
            </label>
            <input
              id="n-url"
              value={f.buttonUrl}
              maxLength={300}
              onChange={(e) => set("buttonUrl", e.target.value)}
              placeholder="/autoapply or https://…"
              className="input mt-1 w-full"
            />
          </div>
        </div>
        <label className="check text-sm">
          <input
            type="checkbox"
            checked={f.dismissible}
            onChange={(e) => set("dismissible", e.target.checked)}
          />
          Let people close it
        </label>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">2. Who sees it</legend>
        <div>
          <label htmlFor="n-aud" className="block text-sm font-medium">
            Audience
          </label>
          <select
            id="n-aud"
            value={f.segmentId}
            onChange={(e) => set("segmentId", e.target.value)}
            className="input mt-1 w-full sm:w-80"
          >
            <option value="">Everyone</option>
            {segments.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({num(s.people)})
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-muted">
            Make groups in the Segments tab.
          </p>
        </div>
        <div>
          <label className="check text-sm">
            <input
              type="checkbox"
              checked={f.allDevices}
              onChange={(e) => set("allDevices", e.target.checked)}
            />
            Every device (website, desktop and phone apps)
          </label>
          {!f.allDevices && (
            <div
              role="group"
              aria-label="Devices"
              className="ml-6 grid gap-x-4 sm:grid-cols-2"
            >
              {platforms.map((p) => (
                <label key={p.value} className="check text-sm">
                  <input
                    type="checkbox"
                    checked={f.platforms.includes(p.value)}
                    onChange={(e) =>
                      set(
                        "platforms",
                        e.target.checked
                          ? [...f.platforms, p.value]
                          : f.platforms.filter((x) => x !== p.value),
                      )
                    }
                  />
                  {p.label}
                </label>
              ))}
            </div>
          )}
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">
          3. When and for how long
        </legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <p className="text-sm font-medium">Starts</p>
            <label className="check text-sm">
              <input
                type="radio"
                name="start"
                checked={f.startNow}
                onChange={() => set("startNow", true)}
              />
              Right away
            </label>
            <label className="check text-sm">
              <input
                type="radio"
                name="start"
                checked={!f.startNow}
                onChange={() => set("startNow", false)}
              />
              On a date
            </label>
            {!f.startNow && (
              <input
                type="datetime-local"
                aria-label="Start date and time"
                value={f.startsAt}
                onChange={(e) => set("startsAt", e.target.value)}
                className="input w-full"
              />
            )}
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium">Ends</p>
            <label className="check text-sm">
              <input
                type="radio"
                name="end"
                checked={f.endsNever}
                onChange={() => set("endsNever", true)}
              />
              When I stop it
            </label>
            <label className="check text-sm">
              <input
                type="radio"
                name="end"
                checked={!f.endsNever}
                onChange={() => set("endsNever", false)}
              />
              On a date
            </label>
            {!f.endsNever && (
              <input
                type="datetime-local"
                aria-label="End date and time"
                value={f.endsAt}
                onChange={(e) => set("endsAt", e.target.value)}
                className="input w-full"
              />
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="check text-sm">
            <input
              type="checkbox"
              checked={f.limitDays}
              onChange={(e) => set("limitDays", e.target.checked)}
            />
            Stop showing it to each person after
          </label>
          {f.limitDays && (
            <span className="inline-flex items-center gap-2 text-sm">
              <input
                type="number"
                min={1}
                max={365}
                aria-label="Number of days"
                value={f.days}
                onChange={(e) => set("days", Number(e.target.value))}
                className="input w-24"
              />
              days from the first time they see it
            </span>
          )}
        </div>
      </fieldset>

      <div className="space-y-2">
        <p className="text-sm font-semibold">Preview</p>
        <div className="overflow-hidden rounded-2xl shadow-card">
          <NoticeBanner
            title={f.title.trim() || "Your headline appears here"}
            body={f.body.trim()}
            kind={f.kind}
            action={
              f.buttonLabel.trim() ? (
                <span className="btn-primary !min-h-[36px]">
                  {f.buttonLabel.trim()}
                </span>
              ) : undefined
            }
            onClose={f.dismissible ? () => undefined : undefined}
          />
        </div>
        <p className="text-sm text-muted">{sentence(f, seg, devices)}</p>
      </div>

      {save.isError && (
        <p role="alert" className="text-sm text-red-700">
          {save.error instanceof Error
            ? save.error.message
            : "Could not save the notification."}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          className="btn-primary"
          disabled={save.isPending || !ready}
        >
          {save.isPending
            ? "Saving…"
            : id
              ? "Save changes"
              : f.startNow
                ? "Publish now"
                : "Schedule it"}
        </button>
        <button type="button" className="btn-secondary" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function Card({
  a,
  platforms,
  onEdit,
}: {
  a: AnnouncementOut;
  platforms: { value: string; label: string }[];
  onEdit: () => void;
}) {
  const act = useAnnouncementAction();
  const st = STATUS[a.status] ?? STATUS.ended;
  const s = a.stats;
  const pct = (n: number, of: number) =>
    of > 0 ? `${Math.round((n / of) * 100)}%` : "–";
  const label = (p: string) => platforms.find((x) => x.value === p)?.label ?? p;
  return (
    <li className="rounded-3xl bg-surface p-5 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold">{a.title}</h3>
            <Badge tone={st.tone} dot>
              {st.label}
            </Badge>
          </div>
          {a.body && <p className="text-sm text-muted">{a.body}</p>}
          <p className="mt-1 text-xs text-muted">
            {a.segment_name ?? "Everyone"} ·{" "}
            {a.platforms.length
              ? a.platforms.map(label).join(", ")
              : "every device"}{" "}
            · {when(a.starts_at)}{" "}
            {a.ends_at ? `to ${when(a.ends_at)}` : "until stopped"}
            {a.show_days ? ` · ${a.show_days} days each` : ""}
          </p>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-muted">Meant for</dt>
          <dd className="font-semibold tabular-nums">{num(s.audience)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Saw it</dt>
          <dd className="font-semibold tabular-nums">
            {num(s.reached)}{" "}
            <span className="font-normal text-muted">
              {pct(s.reached, s.audience)}
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Used the button</dt>
          <dd className="font-semibold tabular-nums">
            {num(s.clicked)}{" "}
            <span className="font-normal text-muted">
              {pct(s.clicked, s.reached)}
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Closed it</dt>
          <dd className="font-semibold tabular-nums">
            {num(s.dismissed)}{" "}
            <span className="font-normal text-muted">
              {pct(s.dismissed, s.reached)}
            </span>
          </dd>
        </div>
      </dl>
      {Object.keys(s.by_platform).length > 0 && (
        <p className="mt-2 text-xs text-muted">
          Seen on:{" "}
          {Object.entries(s.by_platform)
            .map(([p, n]) => `${label(p)} ${n}`)
            .join(" · ")}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn-secondary btn-sm" onClick={onEdit}>
          Edit
        </button>
        {a.status !== "ended" && (
          <button
            type="button"
            className="btn-secondary btn-sm"
            disabled={act.isPending}
            onClick={() =>
              act.mutate({
                id: a.id,
                action: a.status === "paused" ? "resume" : "pause",
              })
            }
          >
            {a.status === "paused" ? "Resume" : "Pause"}
          </button>
        )}
        <button
          type="button"
          className="btn-danger-outline btn-sm"
          disabled={act.isPending}
          onClick={() => {
            if (window.confirm(`Delete “${a.title}”? Its numbers go too.`))
              act.mutate({ id: a.id, action: "delete" });
          }}
        >
          Delete
        </button>
      </div>
    </li>
  );
}

/** Messages shown inside the app on every device, with a start, an end and how long each person
 *  keeps seeing it. */
export function NotificationsPage() {
  const list = useAnnouncements();
  const segs = useSegments();
  const builder = useBuilder();
  const preset = (useLocation().state as { segmentId?: string } | null)
    ?.segmentId;
  const [editing, setEditing] = useState<{
    id: string | null;
    form: Form;
  } | null>(preset ? { id: null, form: blank(preset) } : null);

  if (list.isPending || segs.isPending || builder.isPending)
    return <Loading what="notifications" />;
  if (
    list.isError ||
    segs.isError ||
    builder.isError ||
    !list.data ||
    !segs.data ||
    !builder.data
  )
    return <Failed what="notifications" />;
  const items = list.data.items;
  const platforms = builder.data.platforms;

  return (
    <div className="space-y-6">
      <PageHead
        title="In-app notifications"
        intro="A message people see at the top of the app whenever they open it, on the website, the desktop apps and the phone apps. Choose who, which devices, when it starts and ends, and how long each person keeps seeing it."
        right={
          !editing && (
            <button
              type="button"
              className="btn-primary"
              onClick={() => setEditing({ id: null, form: blank() })}
            >
              + New notification
            </button>
          )
        }
      />
      <MarketingNav />

      {editing && (
        <Panel
          id="notif-composer"
          title={editing.id ? "Edit notification" : "New notification"}
          note="Fill in the three parts. The preview shows exactly what people will see."
        >
          <Composer
            key={editing.id ?? "new"}
            initial={editing.form}
            id={editing.id}
            segments={segs.data.segments}
            platforms={platforms}
            onDone={() => setEditing(null)}
          />
        </Panel>
      )}

      {items.length === 0 && !editing ? (
        <Empty>
          Nothing here yet. Create a notification to tell people about a new
          feature, an offer, or something they should do next.
        </Empty>
      ) : (
        <ul className="space-y-3" aria-label="Notifications">
          {items.map((a) => (
            <Card
              key={a.id}
              a={a}
              platforms={platforms}
              onEdit={() => setEditing({ id: a.id, form: fromAnnouncement(a) })}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
