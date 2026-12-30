import { Link } from "react-router-dom";

import { useChecks } from "./api";
import { checksLine } from "./checks";

/** One quiet card: the applications a person finishes in a moment. Nothing when none wait. */
export function ChecksCard() {
  const n = useChecks().data?.items.length ?? 0;
  if (!n) return null;
  return (
    <section
      aria-label="Quick checks"
      className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-accent-soft p-5"
    >
      <div className="min-w-0 flex-1 basis-60">
        <h2 className="text-lg font-semibold tracking-tight">
          {checksLine(n)} to send {n === 1 ? "it" : "them"}
        </h2>
        <p className="mt-0.5 text-sm text-muted">
          Employers want to see it&apos;s you. We do the rest.
        </p>
      </div>
      <Link to="/checks" className="btn-primary">
        Start
      </Link>
    </section>
  );
}
