import type { Ask } from "./ask";
import {
  MONTHS,
  SOON,
  dayFromIso,
  dayOf,
  isoOf,
  monthOf,
  sayDay,
  sayMonth,
} from "./dates";
import { useState } from "react";

const THIS_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: 71 }, (_, i) => THIS_YEAR + 10 - i);

/** A date: quick choices where "in two weeks" is an answer, and always a date of their own. */
export function DateAnswer({
  q,
  id,
  labelledBy,
  value,
  onChange,
}: {
  q: Ask;
  id: string;
  labelledBy: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const month = q.date === "month";
  const got = monthOf(value);
  const [m, setM] = useState(got?.m ?? 0);
  const [y, setY] = useState(got?.y ?? 0);
  const day = dayOf(value);
  const say = (nm: number, ny: number) => {
    setM(nm);
    setY(ny);
    onChange(nm && ny ? sayMonth(ny, nm) : "");
  };
  return (
    <div className="space-y-3">
      {q.soon && (
        <div
          role="group"
          aria-labelledby={labelledBy}
          className="flex flex-wrap gap-2"
        >
          {SOON.map((o) => (
            <button
              key={o}
              type="button"
              aria-pressed={value === o}
              className={`min-h-11 rounded-full px-4 text-sm font-medium ${
                value === o ? "bg-ink text-surface" : "bg-canvas hover:bg-line"
              }`}
              onClick={() => onChange(o)}
            >
              {o}
            </button>
          ))}
        </div>
      )}
      {month ? (
        <div
          role="group"
          aria-labelledby={labelledBy}
          className="grid grid-cols-2 gap-2"
        >
          <select
            id={id}
            aria-label="Month"
            className="input"
            value={m || ""}
            onChange={(e) => say(Number(e.target.value), y)}
          >
            <option value="">Month</option>
            {MONTHS.map((name, i) => (
              <option key={name} value={i + 1}>
                {name}
              </option>
            ))}
          </select>
          <select
            aria-label="Year"
            className="input"
            value={y || ""}
            onChange={(e) => say(m, Number(e.target.value))}
          >
            <option value="">Year</option>
            {YEARS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div>
          <label htmlFor={id} className="text-sm font-medium">
            {q.soon ? "Or pick a date" : "Pick a date"}
          </label>
          <input
            id={id}
            type="date"
            className="input mt-1 w-full"
            value={day ? isoOf(day) : ""}
            onChange={(e) => {
              const d = dayFromIso(e.target.value);
              onChange(d ? sayDay(d) : "");
            }}
          />
        </div>
      )}
    </div>
  );
}
