import { useState, type ReactNode } from "react";

import { API_BASE_URL } from "../../api/client";
import type { AdminEngagement } from "../../api/types";
import { useEngagement } from "./api";
import { areas, featureName, pageName, sourceName } from "./names";
import {
  Badge,
  Bar,
  DaysSelect,
  Dynamics,
  Empty,
  Failed,
  Loading,
  PageHead,
  Panel,
  Stat,
  Table,
  Tabs,
  Trend,
  duration,
  num,
  pct,
  when,
} from "./ui";

const PLATFORM: Record<string, string> = {
  web: "Website",
  windows: "Windows app",
  macos: "Mac app",
  linux: "Linux app",
  android: "Android app",
  ios: "iPhone app",
};
const FORM: Record<string, string> = {
  phone: "Phone",
  tablet: "Tablet",
  desktop: "Computer",
};

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "website", label: "Website" },
  { id: "places", label: "Places" },
  { id: "pages", label: "Pages" },
  { id: "features", label: "Features" },
  { id: "devices", label: "Devices" },
  { id: "health", label: "Health" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const DOWNLOADS: [string, string][] = [
  ["daily", "Every day"],
  ["website", "Website visits"],
  ["countries", "Countries"],
  ["cities", "Cities"],
  ["pages", "Pages"],
  ["features", "Features"],
  ["platforms", "Apps and devices"],
  ["visits", "Every visit"],
  ["users", "Signed-in people"],
];

/** Each table as a spreadsheet, for the window and country being looked at. */
function Downloads({ days, country }: { days: number; country: string }) {
  return (
    <details className="group relative">
      <summary className="btn-secondary cursor-pointer list-none">
        Download
      </summary>
      <div className="absolute right-0 z-20 mt-2 w-60 rounded-3xl bg-surface p-2 shadow-lift">
        <ul aria-label="Downloads">
          {DOWNLOADS.map(([what, label]) => (
            <li key={what}>
              <a
                className="flex min-h-[44px] items-center justify-between rounded-2xl px-3 text-sm hover:bg-panel"
                href={`${API_BASE_URL}/api/admin/engagement/export?${new URLSearchParams({ what, days: String(days), country })}`}
                download
              >
                {label}
                <span className="text-xs text-muted">CSV</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

/** A ranked list with a bar for each: the quickest way to see what is most. */
function Ranked({
  rows,
  empty,
}: {
  rows: { name: string; value: number; note?: string }[];
  empty: string;
}) {
  if (!rows.length) return <p className="text-sm text-muted">{empty}</p>;
  const top = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-4">
      {rows.map((r) => (
        <li key={r.name}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-medium">{r.name}</span>
            <span className="shrink-0 text-xs tabular-nums text-muted">
              {num(r.value)}
              {r.note ? ` · ${r.note}` : ""}
            </span>
          </div>
          <div className="mt-1.5">
            <Bar
              value={(100 * r.value) / top}
              label={`${r.name}: ${r.value}`}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Overview({ d }: { d: AdminEngagement }) {
  const used = areas(d.screens);
  return (
    <>
      <dl
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
        aria-label="Engagement numbers"
      >
        <Stat feature label="Visitors" value={num(d.devices)}>
          <Trend now={d.devices} before={d.devices_prev} onDark />
        </Stat>
        <Stat label="Visits" value={num(d.sessions)}>
          <Trend now={d.sessions} before={d.sessions_prev} />
        </Stat>
        <Stat label="Signed-in people" value={num(d.people)}>
          <Trend now={d.people} before={d.people_prev} />
        </Stat>
        <Stat
          label="A typical visit"
          value={duration(d.median_session_seconds)}
          hint={
            d.screens_per_session !== null
              ? `${d.screens_per_session} pages each`
              : undefined
          }
        />
        <Stat
          label="Most used feature"
          value={used[0]?.name ?? "–"}
          hint={used[0] ? `${num(used[0].views)} views` : undefined}
        />
        <Stat
          label="Top country"
          value={
            d.countries.find((c) => c.country !== "Unknown")?.country ?? "–"
          }
        />
        <Stat
          label="Active today"
          value={num(d.dau)}
          hint={`${num(d.wau)} this week`}
        />
        <Stat
          label="Time per person"
          value={
            d.engaged_minutes_per_person === null
              ? "–"
              : `${d.engaged_minutes_per_person} min`
          }
        />
      </dl>
      <Panel
        id="dyn-h"
        title="Day by day"
        note="Pick a measure. Hover or touch a day to compare it with the average."
      >
        <Dynamics
          label="People, visits, devices and time per day"
          days={d.series.map((p) => p.day)}
          series={[
            {
              name: "Visitors",
              values: d.series.map((p) => p.devices),
              color: "#FF4D1F",
            },
            {
              name: "Signed in",
              values: d.series.map((p) => p.users),
              color: "#16A34A",
            },
            {
              name: "Visits",
              values: d.series.map((p) => p.sessions),
              color: "#1A1A1C",
            },
            {
              name: "Minutes",
              values: d.series.map((p) => p.engaged_minutes),
              color: "#F59E0B",
            },
          ]}
        />
      </Panel>

      <section aria-labelledby="ret-h" className="space-y-3">
        <h2 id="ret-h" className="text-lg font-semibold tracking-tight">
          Do people come back?
        </h2>
        <p className="text-sm text-muted">
          Of the people who signed up at least that long ago, how many were
          active on that day after signing up.
        </p>
        <dl className="grid grid-cols-3 gap-3">
          {d.retention.map((r) => (
            <Stat
              key={r.day}
              label={`Day ${r.day}`}
              value={r.pct === null ? "–" : `${r.pct}%`}
              hint={
                r.cohort
                  ? `${num(r.returned)} of ${num(r.cohort)} people`
                  : "too early to say"
              }
            />
          ))}
        </dl>
      </section>
    </>
  );
}

function Website({ d }: { d: AdminEngagement }) {
  const w = d.website;
  return (
    <>
      <dl
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
        aria-label="Website numbers"
      >
        <Stat feature label="Website visits" value={num(w.visits)} />
        <Stat label="Pages opened" value={num(w.views)} />
      </dl>
      <p className="text-sm text-muted">
        Totals of everyone who opened the website, with or without cookies. The
        other tabs cover people who accepted cookies, and the apps.
      </p>
      {w.days.length > 0 && (
        <Panel id="wd-h" title="Day by day">
          <Dynamics
            label="Website visits and pages per day"
            days={w.days.map((x) => x.key)}
            series={[
              {
                name: "Visits",
                values: w.days.map((x) => x.visits),
                color: "#FF4D1F",
              },
              {
                name: "Pages",
                values: w.days.map((x) => x.views),
                color: "#1A1A1C",
              },
            ]}
          />
        </Panel>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <Panel id="ws-h" title="Where they came from">
          <Ranked
            empty="No visits yet."
            rows={w.sources.map((x) => ({
              name: sourceName(x.key),
              value: x.visits,
            }))}
          />
        </Panel>
        <Panel id="wc-h" title="Countries">
          <Ranked
            empty="No visits yet."
            rows={w.countries.map((x) => ({ name: x.key, value: x.visits }))}
          />
        </Panel>
        <Panel id="wp-h" title="Pages">
          <Ranked
            empty="No visits yet."
            rows={w.pages.map((x) => ({
              name: pageName(x.key),
              value: x.views,
            }))}
          />
        </Panel>
      </div>
    </>
  );
}

function Places({ d }: { d: AdminEngagement }) {
  return (
    <>
      <Table
        label="Countries"
        head={[
          "Country",
          "Visitors",
          "Signed in",
          "Visits",
          "Minutes",
          "Share",
        ]}
      >
        {d.countries.map((c) => (
          <tr key={c.country}>
            <td className="px-4 py-3 font-medium">{c.country}</td>
            <td className="px-4 py-3 tabular-nums">{num(c.visitors)}</td>
            <td className="px-4 py-3 tabular-nums">{num(c.users)}</td>
            <td className="px-4 py-3 tabular-nums">{num(c.visits)}</td>
            <td className="px-4 py-3 tabular-nums">{num(c.engaged_minutes)}</td>
            <td className="px-4 py-3 tabular-nums">{pct(c.share_pct)}</td>
          </tr>
        ))}
      </Table>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel id="city-h" title="Cities" note="Known on the website only.">
          <Ranked
            empty="No cities yet."
            rows={d.cities.map((c) => ({
              name: `${c.city}, ${c.country}`,
              value: c.visits,
            }))}
          />
        </Panel>
        <Panel id="su-h" title="New accounts by country">
          <Ranked
            empty="Nobody signed up in this window."
            rows={d.signups.map((c) => ({ name: c.country, value: c.people }))}
          />
        </Panel>
      </div>
    </>
  );
}

function Pages({ d }: { d: AdminEngagement }) {
  return (
    <Table label="Pages" head={["Page", "Views", "People", "Time there"]}>
      {d.screens.map((s) => (
        <tr key={s.route}>
          <td className="px-4 py-3">
            <span className="font-medium">{pageName(s.route)}</span>
            <span className="block font-mono text-xs text-muted">
              {s.route}
            </span>
          </td>
          <td className="px-4 py-3 tabular-nums">{num(s.views)}</td>
          <td className="px-4 py-3 tabular-nums">{num(s.people)}</td>
          <td className="px-4 py-3 text-muted">{duration(s.avg_seconds)}</td>
        </tr>
      ))}
    </Table>
  );
}

function Features({ d }: { d: AdminEngagement }) {
  return (
    <>
      <Panel id="area-h" title="Most used" note="By pages opened.">
        <Ranked
          empty="Nothing used yet in this window."
          rows={areas(d.screens).map((a) => ({
            name: a.name,
            value: a.views,
            note: `${num(Math.round(a.minutes))} min`,
          }))}
        />
      </Panel>
      {d.features.length === 0 ? (
        <Empty>No buttons or features used yet in this window.</Empty>
      ) : (
        <Table label="Features" head={["What", "Kind", "Uses", "People"]}>
          {d.features.map((f) => (
            <tr key={`${f.kind}:${f.key}`}>
              <td className="px-4 py-3 font-medium">{featureName(f.key)}</td>
              <td className="px-4 py-3">
                <Badge tone={f.kind === "feature" ? "accent" : "default"}>
                  {f.kind === "feature" ? "Feature" : "Button"}
                </Badge>
              </td>
              <td className="px-4 py-3 tabular-nums">{num(f.uses)}</td>
              <td className="px-4 py-3 tabular-nums">{num(f.people)}</td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}

function Devices({ d }: { d: AdminEngagement }) {
  return (
    <>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          id="plat-h"
          title="Where people use it"
          note="Share of visits by app."
        >
          <ul className="space-y-4">
            {d.platforms.map((p) => (
              <li key={p.key}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium">
                    {PLATFORM[p.key] ?? p.key}
                  </span>
                  <span className="text-xs text-muted">
                    {num(p.devices)} devices · {num(p.sessions)} visits ·{" "}
                    {num(p.engaged_minutes)} min
                  </span>
                </div>
                <div className="mt-1.5">
                  <Bar
                    value={p.share_pct}
                    label={`${PLATFORM[p.key] ?? p.key}: ${p.share_pct}% of visits`}
                  />
                </div>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel
          id="form-h"
          title="Phone, tablet or computer"
          note="By the screen the app was drawn on."
        >
          <ul className="space-y-4">
            {d.form_factors.map((p) => (
              <li key={p.key}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium">{FORM[p.key] ?? p.key}</span>
                  <span className="text-xs text-muted">
                    {num(p.devices)} devices · {num(p.sessions)} visits ·{" "}
                    {num(p.engaged_minutes)} min
                  </span>
                </div>
                <div className="mt-1.5">
                  <Bar
                    value={p.share_pct}
                    label={`${FORM[p.key] ?? p.key}: ${p.share_pct}% of visits`}
                  />
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      {d.versions.length > 0 && (
        <section aria-labelledby="ver-h" className="space-y-3">
          <h2 id="ver-h" className="text-lg font-semibold tracking-tight">
            App versions
          </h2>
          <Table label="App versions" head={["App", "Version", "Devices"]}>
            {d.versions.map((v) => (
              <tr key={`${v.platform}:${v.app_version}`}>
                <td className="px-4 py-3">
                  {PLATFORM[v.platform] ?? v.platform}
                </td>
                <td className="px-4 py-3 font-mono text-[13px]">
                  {v.app_version}
                </td>
                <td className="px-4 py-3 tabular-nums">{num(v.devices)}</td>
              </tr>
            ))}
          </Table>
        </section>
      )}
    </>
  );
}

function Health({ d }: { d: AdminEngagement }) {
  return (
    <section aria-labelledby="health-h" className="space-y-3">
      <h2 id="health-h" className="text-lg font-semibold tracking-tight">
        What goes wrong
      </h2>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Visits with an error"
          value={pct(d.error_session_pct)}
          tone={(d.error_session_pct ?? 0) >= 2 ? "bad" : "default"}
        />
        <Stat
          label="Visits that went offline"
          value={pct(d.offline_session_pct)}
        />
        {d.load.map((l) => (
          <Stat
            key={l.platform}
            label={`Opens in · ${PLATFORM[l.platform] ?? l.platform}`}
            value={`${(l.p50_ms / 1000).toFixed(1)} s`}
            hint={`slowest 1 in 20: ${(l.p95_ms / 1000).toFixed(1)} s · ${num(l.samples)} opens`}
          />
        ))}
      </dl>
      {d.errors.length > 0 && (
        <Table
          label="Interface errors"
          head={["Error", "Screen", "Times", "Devices", "Last seen"]}
        >
          {d.errors.map((e) => (
            <tr key={`${e.kind}:${e.route}`}>
              <td className="px-4 py-3 font-mono text-[13px]">{e.kind}</td>
              <td className="px-4 py-3 font-mono text-[13px] text-muted">
                {e.route ?? "–"}
              </td>
              <td className="px-4 py-3 tabular-nums">{num(e.count)}</td>
              <td className="px-4 py-3 tabular-nums">{num(e.devices)}</td>
              <td className="px-4 py-3 text-muted">{when(e.last_seen)}</td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}

const VIEW: Record<Tab, (p: { d: AdminEngagement }) => ReactNode> = {
  overview: Overview,
  website: Website,
  places: Places,
  pages: Pages,
  features: Features,
  devices: Devices,
  health: Health,
};

/** Who comes, from where, for how long, what they use and what breaks. It reads the app's own usage
 *  statistics, which hold counts and times, never words. Every table can be downloaded. */
export function EngagementPage() {
  const [days, setDays] = useState(30);
  const [country, setCountry] = useState("");
  const [tab, setTab] = useState<Tab>("overview");
  const q = useEngagement(days, country);
  if (q.isPending) return <Loading what="engagement" />;
  if (q.isError) return <Failed what="engagement" />;
  const d = q.data;
  const View = VIEW[tab];
  return (
    <div className="space-y-6">
      <PageHead
        title="Engagement"
        right={
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 rounded-full bg-surface px-4 text-sm shadow-card">
              <span className="text-muted">Country</span>
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="min-h-[40px] max-w-[9rem] cursor-pointer bg-transparent py-1.5 pr-1 font-medium focus:outline-none"
              >
                <option value="">All</option>
                {[
                  ...new Set([
                    ...d.known_countries,
                    ...(country ? [country] : []),
                  ]),
                ].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <DaysSelect days={days} onChange={setDays} />
            <Downloads days={days} country={country} />
          </div>
        }
      />
      {!d.has_data ? (
        <Empty>Nothing recorded yet. It starts as soon as people visit.</Empty>
      ) : (
        <>
          <Tabs
            label="What to show"
            value={tab}
            onChange={setTab}
            items={[...TABS]}
          />
          <View d={d} />
        </>
      )}
    </div>
  );
}
