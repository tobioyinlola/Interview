import { Link } from "react-router-dom";

import { useNotes } from "../../api/hooks";
import type { SessionSummary } from "../../api/types";
import { currentEnv, isSupported } from "../../app/browserSupport";
import { isDesktopApp } from "../../app/desktop";
import { ClockIcon, MicIcon, NoteIcon } from "../../app/icons";
import { PracticeChart } from "../dashboard/PracticeChart";

function Item({
  ok,
  warn,
  children,
}: {
  ok: boolean;
  warn?: boolean;
  children: React.ReactNode;
}) {
  return (
    <li className="flex items-start gap-3">
      <span
        aria-hidden="true"
        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
          ok
            ? warn
              ? "bg-amber-100 text-amber-700"
              : "bg-emerald-100 text-emerald-700"
            : "bg-canvas text-muted"
        }`}
      >
        {ok ? (warn ? "!" : "✓") : ""}
      </span>
      <span className="pt-0.5">
        <span className="sr-only">
          {ok ? (warn ? "Needs attention: " : "Done: ") : "Not done: "}
        </span>
        {children}
      </span>
    </li>
  );
}

/** What to do next: CV uploaded, a fresh brief, a browser that can share tab audio. */
export function ReadinessCard() {
  const notes = useNotes();
  const cvUploaded = (notes.data?.content ?? "").trim().length > 0;
  const canCapture = isSupported(currentEnv());
  const done = [cvUploaded, canCapture].filter(Boolean).length;

  return (
    <section
      aria-labelledby="ready-h"
      className="space-y-3 rounded-2xl bg-surface p-5 shadow-card"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="ready-h" className="text-lg font-semibold">
          Readiness
        </h2>
        <span className="text-sm text-muted">{done} of 2 ready</span>
      </div>
      <div
        role="progressbar"
        aria-label="Interview readiness"
        aria-valuemin={0}
        aria-valuemax={2}
        aria-valuenow={done}
        className="h-2 overflow-hidden rounded-full bg-canvas"
      >
        <div
          className="h-full rounded-full bg-accent transition-all"
          style={{ width: `${(done / 2) * 100}%` }}
        />
      </div>
      <ul className="space-y-3 text-sm">
        <Item ok={cvUploaded}>
          CV uploaded{" "}
          {!cvUploaded && (
            <Link to="/settings/cv" className="text-accent-dark underline">
              Upload your CV
            </Link>
          )}
        </Item>
        <Item ok={canCapture}>
          {isDesktopApp()
            ? "App can listen to your computer's audio"
            : "Browser can share tab audio"}
        </Item>
      </ul>
      <Link
        to="/session/new"
        className={`inline-block rounded-full px-5 py-2.5 font-medium ${cvUploaded && canCapture ? "bg-accent text-surface hover:bg-accent-dark" : "bg-accent-soft text-accent-dark"}`}
      >
        Start interview
      </Link>
    </section>
  );
}

const TONES = {
  violet: "bg-accent-soft text-accent-dark",
  sky: "bg-sky-100 text-sky-700",
  amber: "bg-amber-100 text-amber-700",
  emerald: "bg-emerald-100 text-emerald-700",
};

function Stat({
  label,
  value,
  hint,
  icon,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  icon: React.ReactNode;
  tone: keyof typeof TONES;
}) {
  return (
    <div className="rounded-2xl bg-surface p-4 shadow-card transition-transform hover:-translate-y-0.5 sm:p-5">
      <span
        className={`flex h-9 w-9 items-center justify-center rounded-xl ${TONES[tone]}`}
      >
        {icon}
      </span>
      <p className="mt-4 text-3xl font-semibold tabular-nums tracking-tight">
        {value}
      </p>
      <p className="mt-0.5 text-sm font-medium">{label}</p>
      <p className="text-xs text-muted">{hint}</p>
    </div>
  );
}

const minutes = (s: number) =>
  s >= 3600 ? `${(s / 3600).toFixed(1)} h` : `${Math.round(s / 60)} min`;

/** How many interviews, questions and hours, and the questions per session over time. */
export function InterviewSummary({
  sessions: all,
  more,
}: {
  sessions: SessionSummary[];
  more: boolean;
}) {
  const plus = more ? "+" : "";
  const questions = all.reduce((n, s) => n + s.question_count, 0);
  const seconds = all.reduce((n, s) => n + (s.duration_seconds ?? 0), 0);
  return (
    <>
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <Stat
          label="Sessions"
          value={`${all.length}${plus}`}
          hint="In total"
          tone="violet"
          icon={<MicIcon className="h-4 w-4" />}
        />
        <Stat
          label="Questions"
          value={`${questions}${plus}`}
          hint="Questions answered"
          tone="sky"
          icon={<NoteIcon className="h-4 w-4" />}
        />
        <Stat
          label="Time"
          value={minutes(seconds)}
          hint="Across your sessions"
          tone="amber"
          icon={<ClockIcon className="h-4 w-4" />}
        />
      </div>
      <section aria-labelledby="chart-h" className="card">
        <h2 id="chart-h" className="text-lg font-semibold">
          Interview summary
        </h2>
        <p className="text-sm text-muted">
          Questions per session, most recent sessions.
        </p>
        <div className="mt-4">
          <PracticeChart sessions={all} />
        </div>
      </section>
    </>
  );
}
