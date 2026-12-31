import { Link } from "react-router-dom";

import { useBilling } from "../../api/hooks";
import type { AADashboard } from "../../api/types";
import { ArrowIcon } from "../../app/icons";
import { useMustShare } from "../referral/shares";
import { DailyChart } from "./DailyChart";

/** What Auto-Apply is doing today, with the last two weeks beside it. */
export function Today({ d }: { d: AADashboard }) {
  const locked = useBilling().data?.share_locked;
  const must = useMustShare(); // the card above already says what to do
  const days = d.daily ?? [];
  const running = d.campaign.state === "active" && !!d.usage;
  const chart = days.some((x) => x.sent > 0) && <DailyChart days={days} />;
  if (!running || must) return chart || null;
  const used = d.usage?.applications_used ?? 0;
  const cap = d.usage?.applications_cap ?? 0;
  const left = Math.max(0, cap - used);
  const on = left > 0;
  const [title, to, cta] = locked
    ? ["Waiting for your shares", "/share", "Unlock"]
    : on
      ? ["Auto-Apply is on", "/auto-apply/run", "Watch live"]
      : cap
        ? ["Done for today", "/auto-apply/run", "See today's run"]
        : ["Nothing left to send with", "/plans", "Open wallet"];
  return (
    <div className={`grid gap-5 ${chart ? "lg:grid-cols-2" : ""}`}>
      <section
        aria-labelledby="today-h"
        className="flex flex-col justify-between gap-6 rounded-3xl bg-ink p-6 text-surface shadow-lift"
      >
        <div>
          <p className="flex items-center gap-2 text-sm text-surface/70">
            {on && (
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full bg-accent motion-safe:animate-pulse"
              />
            )}
            Day {d.campaign.day} of {d.campaign.days_total}
          </p>
          <h2
            id="today-h"
            className="mt-1 text-2xl font-semibold tracking-tight"
          >
            {title}
          </h2>
        </div>
        {cap > 0 && (
          <div>
            <p className="flex items-baseline gap-2">
              <span className="text-5xl font-semibold tracking-tight">
                {used}
              </span>
              <span className="text-surface/70">of {cap} today</span>
            </p>
            {/* the words above say the same */}
            <div
              aria-hidden="true"
              className="mt-3 h-2 overflow-hidden rounded-full bg-surface/15"
            >
              <div
                className="h-full rounded-full bg-accent"
                style={{ width: `${Math.min(100, (used / cap) * 100)}%` }}
              />
            </div>
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          <Link to={to} className="btn-primary">
            {cta}
            <ArrowIcon className="h-4 w-4" />
          </Link>
          <Link
            to="/auto-apply"
            className="btn bg-surface/15 text-surface hover:bg-surface/25"
          >
            Settings
          </Link>
        </div>
      </section>
      {chart}
    </div>
  );
}
