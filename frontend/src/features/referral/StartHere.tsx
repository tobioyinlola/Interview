import { Check, Lock } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { Loading } from "../../ui/Loading";
import { useDashboard } from "../autoapply/api";
import { Fail } from "../autoapply/ui";
import { PlaceRow, SharedBar } from "./places";
import { useMustShare, useShares } from "./shares";

function Step({
  n,
  state,
  title,
  line,
  children,
}: {
  n: number;
  state: "now" | "done" | "locked";
  title: string;
  line: string;
  children?: ReactNode;
}) {
  return (
    <li
      className="flex gap-4"
      aria-current={state === "now" ? "step" : undefined}
    >
      <span
        aria-hidden="true"
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-semibold ${
          state === "done"
            ? "bg-emerald-500 text-surface"
            : state === "now"
              ? "bg-accent text-ink"
              : "bg-line text-muted"
        }`}
      >
        {state === "done" ? (
          <Check size={18} strokeWidth={3} />
        ) : state === "locked" ? (
          <Lock size={16} />
        ) : (
          n
        )}
      </span>
      <div className="min-w-0 flex-1 space-y-4">
        <div>
          <h2 className="text-lg font-semibold">
            {title}
            {state === "done" && <span className="sr-only"> (done)</span>}
          </h2>
          <p className="text-sm text-muted">{line}</p>
        </div>
        {children}
      </div>
    </li>
  );
}

/** What a new person does first, in full: share, then set up Auto-Apply. It leaves once a search
 *  is set up. */
export function StartHere() {
  const must = useMustShare();
  const state = useDashboard().data?.campaign.state;
  const [pressed, setPressed] = useState(false);
  // having just shared, they see it ticked and what comes next instead of the card vanishing
  const [was, setWas] = useState(false);
  useEffect(() => {
    if (must) setWas(true);
  }, [must]);
  const fresh = !state || state === "none";
  const show = must || (was && fresh);
  const q = useShares(pressed, show);
  if (!show) return null;
  const d = q.data;
  const left = d ? Math.max(0, d.needed - d.done) : 0;
  return (
    <section
      aria-label="Start here"
      className="rounded-3xl bg-surface p-5 shadow-card sm:p-8"
    >
      <p className="mb-5 text-sm font-medium text-muted">
        {must
          ? fresh
            ? "Start here: two steps to your first application"
            : "One step left before we can apply"
          : "Step 1 done. One to go."}
      </p>
      <ol className="space-y-8">
        <Step
          n={1}
          state={must ? "now" : "done"}
          title={
            d
              ? `Share RoleQuiver in ${d.needed} ${d.needed === 1 ? "place" : "places"}`
              : "Share RoleQuiver"
          }
          line={
            !must
              ? "Thank you. Your free applications are open."
              : d && d.done > 0
                ? `${d.done} done, ${left} to go. Leave your posts up.`
                : "Press Share, then post it. The tick shows here a few seconds later."
          }
        >
          {must && !d && !q.isError && <Loading label="Loading" />}
          {must && q.isError && <Fail error={q.error} />}
          {must && d && (
            <>
              <SharedBar d={d} />
              <ul className="grid gap-3 md:grid-cols-3">
                {d.places.map((p) => (
                  <PlaceRow
                    key={p.key}
                    p={p}
                    short
                    onShare={() => setPressed(true)}
                  />
                ))}
              </ul>
              <p className="text-sm text-muted">
                Shared but no tick?{" "}
                <Link to="/support" className="text-ink underline">
                  Tell us
                </Link>
                .
              </p>
            </>
          )}
        </Step>
        {fresh && (
          <Step
            n={2}
            state={must ? "locked" : "now"}
            title="Set up Auto-Apply"
            line={
              must
                ? "Opens as soon as step 1 is done."
                : "Tell us the job you want. We find roles and apply for you."
            }
          >
            {!must && (
              <Link to="/auto-apply/setup" className="btn-primary btn-lg">
                Set up Auto-Apply
              </Link>
            )}
          </Step>
        )}
      </ol>
    </section>
  );
}
