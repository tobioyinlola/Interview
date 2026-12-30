import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import type { AAApplication } from "../../api/types";
import { Loading } from "../../ui/Loading";
import { CodeCard } from "./CodeCard";
import { tapCheck, useApplication, useChecks, useStartCheck } from "./api";
import { SAYS, TOMORROW, checksLine, inOrder, stepOf } from "./checks";
import { LiveView } from "./run/LiveView";
import { Fail } from "./ui";

/** Applications that wait for a check or an emailed code, finished one after another. */
export function ChecksPage() {
  const [query] = useSearchParams();
  const { data, error } = useChecks();
  const start = useStartCheck();
  // the ones it opened with, while the list behind changes
  const [list, setList] = useState<AAApplication[] | null>(null);
  const [at, setAt] = useState(-1); // which one is going
  if (!list && data) setList(inOrder(data.items, query.get("job")));
  if (error && !list) return <Fail error={error} />;
  if (!list) return <Loading label="Loading your quick checks" />;

  const go = (i: number) => {
    const one = list[i];
    if (one) start.mutate(one.id, { onSuccess: () => setAt(i) });
  };
  const now = list[at];
  return (
    <main className="page-reading">
      <h1 className="text-3xl font-semibold tracking-tight">Quick checks</h1>
      {now ? (
        <Going
          key={`${now.id}-${start.submittedAt}`}
          job={now}
          place={list.length > 1 ? `${at + 1} of ${list.length}` : ""}
          busy={start.isPending}
          again={() => go(at)}
          next={at + 1 < list.length ? () => go(at + 1) : undefined}
        />
      ) : list.length ? (
        <div className="card space-y-5">
          <p>
            {checksLine(list.length)}. We fill in each form, you pass the check,
            and it goes.
          </p>
          {data?.uses_tomorrow && (
            <p className="text-sm text-muted">{TOMORROW}</p>
          )}
          <ul className="divide-y divide-line">
            {list.map((a) => (
              <li key={a.id} className="py-3">
                <p className="font-medium">{a.posting.title}</p>
                <p className="text-sm text-muted">{a.posting.company}</p>
              </li>
            ))}
          </ul>
          {data?.blocked ? (
            <p role="status" className="notice-info">
              {data.blocked}
            </p>
          ) : (
            <button
              type="button"
              className="btn-primary"
              disabled={start.isPending}
              onClick={() => go(0)}
            >
              Start
            </button>
          )}
        </div>
      ) : (
        <div className="card space-y-4">
          <p>Nothing is waiting for a check.</p>
          <Link to="/dashboard" className="btn-primary w-fit">
            Go to your jobs
          </Link>
        </div>
      )}
      <Fail error={start.error} />
    </main>
  );
}

const NEXT_MS = 2500;

function Going({
  job,
  place,
  busy,
  again,
  next,
}: {
  job: AAApplication;
  place: string;
  busy: boolean;
  again: () => void;
  next?: () => void;
}) {
  const { data: a, isFetching, error } = useApplication(job.id);
  const [missed, setMissed] = useState<unknown>(null);
  const said = a ? stepOf(a) : "opening";
  // what was read before it was started says nothing yet
  const step = said === "back" && isFetching ? "opening" : said;
  const [moved, setMoved] = useState(false);
  const onward = step === "sent" && !!next && !moved;
  useEffect(() => {
    if (!onward) return;
    const t = setTimeout(() => {
      setMoved(true);
      next?.();
    }, NEXT_MS);
    return () => clearTimeout(t);
  }, [onward, next]);
  const over = step === "sent" || step === "unsure" || step === "back";
  return (
    <div className="space-y-4">
      <div className="card space-y-1">
        {place && <p className="text-sm text-muted">{place}</p>}
        <h2 className="text-lg font-semibold tracking-tight">
          {job.posting.title}
        </h2>
        <p className="text-sm text-muted">{job.posting.company}</p>
        <p role="status" className="pt-2 font-medium">
          {SAYS[step]}
        </p>
      </div>
      {step === "code" && a ? (
        <CodeCard a={a} />
      ) : (
        !over && (
          <LiveView
            company={job.posting.company}
            onTap={
              step === "check"
                ? (t) => {
                    setMissed(null);
                    tapCheck(job.id, t).catch(setMissed);
                  }
                : undefined
            }
          />
        )
      )}
      {over && (
        <div className="flex flex-wrap gap-2">
          {step === "back" && a?.quick_check && (
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={again}
            >
              Try again
            </button>
          )}
          {step === "back" && (
            <Link
              to={`/auto-apply/applications/${job.id}`}
              className="btn-secondary"
            >
              Other ways to finish
            </Link>
          )}
          {next ? (
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => {
                setMoved(true);
                next();
              }}
            >
              Next one
            </button>
          ) : (
            <Link to="/dashboard" className="btn-secondary">
              Done
            </Link>
          )}
        </div>
      )}
      <Fail error={error ?? missed} />
    </div>
  );
}
