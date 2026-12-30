import { Link } from "react-router-dom";

import { useChecks } from "./api";
import { BY_HAND, checksLine } from "./checks";

/** One quiet card: the applications a person finishes in a moment. Nothing when none wait. */
export function ChecksCard() {
  const { data } = useChecks();
  const n = data?.items.length ?? 0;
  const own = data?.by_hand?.length ?? 0;
  if (!n && !own) return null;
  return (
    <section
      aria-label="Quick checks"
      className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-accent-soft p-5"
    >
      <div className="min-w-0 flex-1 basis-60">
        <h2 className="text-lg font-semibold tracking-tight">
          {n
            ? `${checksLine(n)} to send ${n === 1 ? "it" : "them"}`
            : BY_HAND.card(own)}
        </h2>
        <p className="mt-0.5 text-sm text-muted">
          {n ? "Employers want to see it's you. We do the rest." : BY_HAND.line}
        </p>
      </div>
      <Link to="/checks" className="btn-primary">
        {n ? "Start" : "Open"}
      </Link>
    </section>
  );
}
