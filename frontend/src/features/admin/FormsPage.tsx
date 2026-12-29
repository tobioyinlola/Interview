import { useState } from "react";

import type { AdminFormVersion } from "../../api/types";
import { useAdminForms, useSwitchForm } from "./api";
import {
  Badge,
  Empty,
  Failed,
  Loading,
  PageHead,
  Stat,
  Table,
  num,
} from "./ui";

const HEAD = [
  "Seen",
  "Sent",
  "Refused",
  "Unknown",
  "Human check",
  "Handed over",
];
const ENOUGH = 20; // below this a percentage says more than we know

type Counts = Pick<AdminFormVersion, "confirmed" | "refused" | "unknown">;

/** "18 of 20 (90%)", or only the counts while they are few. */
function rate(c: Counts): string {
  const tried = c.confirmed + c.refused + c.unknown;
  if (tried === 0) return "–";
  const said = `${num(c.confirmed)} of ${num(tried)}`;
  return tried < ENOUGH
    ? said
    : `${said} (${Math.round((100 * c.confirmed) / tried)}%)`;
}

function State({ f }: { f: AdminFormVersion }) {
  if (f.off) return <Badge tone="bad">Switched off</Badge>;
  if (f.status === "suspended") return <Badge tone="bad">Stopped</Badge>;
  return f.status === "trusted" ? (
    <Badge tone="good">Trusted</Badge>
  ) : (
    <Badge>On trial</Badge>
  );
}

/** Which application forms work, which do not, and the switch that stops one of them. */
export function FormsPage() {
  const [system, setSystem] = useState("");
  const [reason, setReason] = useState("");
  const q = useAdminForms(system);
  const flip = useSwitchForm();
  if (q.isPending) return <Loading what="Forms" />;
  if (q.isError) return <Failed what="Forms" />;
  const d = q.data;
  const stopped = d.systems.reduce((n, s) => n + s.stopped, 0);
  const cell = "px-4 py-3";
  const counts = (
    c: Counts & { seen: number; human_check: number; handed_over: number },
  ) => (
    <>
      <td className={cell}>{num(c.seen)}</td>
      <td className={cell}>{rate(c)}</td>
      <td className={cell}>{num(c.refused)}</td>
      <td className={cell}>{num(c.unknown)}</td>
      <td className={cell}>{num(c.human_check)}</td>
      <td className={cell}>{num(c.handed_over)}</td>
    </>
  );
  return (
    <div className="space-y-6">
      <PageHead
        title="Forms"
        intro="How employers' application forms are working. A version stops by itself after repeated refusals. Only the shape of a form is kept, never an answer."
      />
      <dl
        className="grid grid-cols-2 gap-3 md:grid-cols-4"
        aria-label="Forms at a glance"
      >
        <Stat label="Jobs with a known form" value={num(d.read_ahead)} />
        <Stat label="Read in 24 hours" value={num(d.read_today)} />
        <Stat
          label="Form versions"
          value={num(d.systems.reduce((n, s) => n + s.versions, 0))}
        />
        <Stat
          label="Stopped"
          value={num(stopped)}
          tone={stopped > 0 ? "bad" : "default"}
        />
      </dl>
      {d.systems.length === 0 ? (
        <Empty>No forms have been read yet.</Empty>
      ) : (
        <>
          <Table label="By hiring system" head={["System", ...HEAD]}>
            {d.systems.map((s) => (
              <tr key={s.system}>
                <td className={`${cell} font-medium`}>
                  <button
                    type="button"
                    className="underline"
                    aria-pressed={system === s.system}
                    onClick={() =>
                      setSystem(system === s.system ? "" : s.system)
                    }
                  >
                    {s.system}
                  </button>
                </td>
                {counts(s)}
              </tr>
            ))}
          </Table>
          <label className="block text-sm">
            <span className="mr-2 text-muted">Reason (shown to the team)</span>
            <input
              className="input w-72"
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          {flip.isError && (
            <p role="alert" className="notice-error">
              That form could not be changed.
            </p>
          )}
          <Table
            label={system ? `Versions on ${system}` : "Form versions"}
            head={["Form", "State", ...HEAD, "Time", ""]}
          >
            {d.forms.map((f) => {
              const held = f.off || f.status === "suspended";
              const name = `${f.host} version ${f.version}`;
              return (
                <tr key={f.id}>
                  <td className={cell}>
                    <span className="font-medium">{f.host}</span>
                    <span className="block text-xs text-muted">
                      Version {f.version} · {f.questions} questions
                    </span>
                  </td>
                  <td className={cell}>
                    <State f={f} />
                    {f.reason && (
                      <span className="block text-xs text-muted">
                        {f.reason}
                      </span>
                    )}
                    {f.waiting > 0 && (
                      <span className="block text-xs text-muted">
                        {num(f.waiting)} waiting
                      </span>
                    )}
                  </td>
                  {counts(f)}
                  <td className={cell}>
                    {f.median_seconds === null ? "–" : `${f.median_seconds} s`}
                  </td>
                  <td className={cell}>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      aria-label={`${held ? "Allow" : "Stop"} ${name}`}
                      disabled={flip.isPending}
                      onClick={() =>
                        flip.mutate({ id: f.id, off: !held, reason })
                      }
                    >
                      {held ? "Allow again" : "Stop"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </Table>
          {d.total > d.forms.length && (
            <p className="text-sm text-muted">
              Showing {num(d.forms.length)} of {num(d.total)}: stopped ones
              first, then the busiest.
            </p>
          )}
        </>
      )}
    </div>
  );
}
