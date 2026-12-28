import { useState } from "react";

import type { AADashboard } from "../../api/types";

type Day = NonNullable<AADashboard["daily"]>[number];

// "2026-12-28" is a day, not a moment: read it where the reader is
const name = (day: string, o: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T12:00:00`).toLocaleDateString("en", o);
const short = (day: string) => name(day, { month: "short", day: "numeric" });

/** The top of the scale: a round number that splits evenly in two. */
export const top = (max: number) => {
  for (const step of [2, 4, 6, 10, 20, 40, 60, 100, 200])
    if (max <= step) return step;
  return Math.ceil(max / 100) * 100;
};

/** Applications sent on each of the last two weeks' days. */
export function DailyChart({ days }: { days: Day[] }) {
  const [at, setAt] = useState<number | null>(null);
  const total = days.reduce((t, d) => t + d.sent, 0);
  const high = top(Math.max(...days.map((d) => d.sent)));
  const shown = at === null ? null : days[at];
  return (
    <section
      aria-labelledby="daily-h"
      className="rounded-3xl bg-surface p-6 shadow-card"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="daily-h" className="font-semibold">
          Sent in the last {days.length} days
        </h2>
        <p className="text-sm text-muted">
          <span className="text-2xl font-semibold text-ink">{total}</span>{" "}
          {total === 1 ? "application" : "applications"}
        </p>
      </div>
      <div aria-hidden="true" className="relative mt-5 h-40 pl-7">
        {[high, high / 2, 0].map((v, i) => (
          <div
            key={v}
            className="absolute inset-x-0 flex items-center gap-2"
            style={{ top: `${i * 50}%`, transform: "translateY(-50%)" }}
          >
            <span className="w-5 text-right text-xs tabular-nums text-muted">
              {v}
            </span>
            <span className="h-px flex-1 bg-line" />
          </div>
        ))}
        <div
          className="relative flex h-full"
          onPointerLeave={() => setAt(null)}
        >
          {days.map((d, i) => (
            <div
              key={d.day}
              // the whole column answers, not only the bar
              onPointerEnter={() => setAt(i)}
              onPointerDown={() => setAt(i)}
              className="flex h-full flex-1 items-end justify-center px-px"
            >
              <div
                className={`w-full max-w-[24px] rounded-t bg-accent transition-opacity ${
                  at !== null && at !== i ? "opacity-40" : ""
                }`}
                style={{ height: `${(d.sent / high) * 100}%` }}
              />
            </div>
          ))}
          {shown && at !== null && (
            <div
              className="pointer-events-none absolute -top-3 z-10 whitespace-nowrap rounded-xl bg-ink px-3 py-1.5 text-xs text-surface shadow-lift"
              style={{
                left: `${((at + 0.5) / days.length) * 100}%`,
                transform: `translateX(${at < 3 ? "0" : at > days.length - 4 ? "-100%" : "-50%"})`,
              }}
            >
              <span className="font-semibold">{shown.sent}</span>{" "}
              {short(shown.day)}
            </div>
          )}
        </div>
      </div>
      <p
        aria-hidden="true"
        className="mt-3 flex justify-between pl-7 text-xs text-muted"
      >
        <span>{short(days[0].day)}</span>
        <span>Today</span>
      </p>
      <table className="sr-only">
        <caption>Applications sent each day</caption>
        <tbody>
          {days.map((d) => (
            <tr key={d.day}>
              <th scope="row">{short(d.day)}</th>
              <td>{d.sent}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
