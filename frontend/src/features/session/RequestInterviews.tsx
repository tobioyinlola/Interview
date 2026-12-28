import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link } from "react-router-dom";

import { useInterviewAccess, useRequestInterviews } from "../../api/hooks";

/** Interviews are not switched on for this person yet: say so in a line and let them ask. */
export function RequestInterviews() {
  const qc = useQueryClient();
  const ask = useRequestInterviews();
  const waiting = useInterviewAccess() === "requested" || ask.isSuccess;
  // the page opens by itself once we switch it on
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(
      () => void qc.invalidateQueries({ queryKey: ["me"] }),
      30_000,
    );
    return () => clearInterval(t);
  }, [waiting, qc]);
  return (
    <main className="page-narrow">
      <section
        aria-labelledby="ask-h"
        className="rounded-3xl bg-ink px-6 py-10 text-canvas sm:px-10"
      >
        <h1
          id="ask-h"
          className="text-3xl font-semibold tracking-tight text-canvas"
        >
          {waiting ? "Your request is in." : "Interviews, on request."}
        </h1>
        <p
          className="mt-2 text-canvas/70"
          role={waiting ? "status" : undefined}
        >
          {waiting
            ? "We'll email you when it is on."
            : "Answers from your CV, up to 45 minutes. Got one coming up? Ask."}
        </p>
        {waiting ? (
          <Link to="/dashboard" className="btn-primary mt-6 w-fit">
            Back to jobs
          </Link>
        ) : (
          <button
            type="button"
            className="btn-primary mt-6"
            disabled={ask.isPending}
            onClick={() => ask.mutate()}
          >
            {ask.isPending ? "Sending…" : "Request an interview"}
          </button>
        )}
      </section>
      {ask.isError && (
        <p role="alert" className="notice-error">
          Could not send your request. Try again in a moment.
        </p>
      )}
    </main>
  );
}
