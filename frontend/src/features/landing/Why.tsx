import { Check, X } from "lucide-react";
import { Link } from "react-router-dom";

import { BIG, Rise } from "./motion";

const ALONE = [
  "Scrolling job boards every evening",
  "Typing the same details into every form",
  "Forgetting where you applied",
  "Digging through your inbox for replies",
];
const WITH_US = [
  "We search every day, even while you sleep",
  "We fill in the forms and send your CV",
  "Every application saved, with proof",
  "Replies sorted, invitations on top",
];

/** What the job hunt costs a person now, next to what it is with us. */
export function Why() {
  return (
    <section
      aria-labelledby="why-h"
      className="mx-auto max-w-6xl px-4 pb-20 sm:px-6 sm:pb-32"
    >
      <h2 id="why-h" className={BIG}>
        <Rise>Job hunting is a job.</Rise>
        <Rise delay={0.1} className="text-muted">
          Give it to us.
        </Rise>
      </h2>
      <div className="mt-10 grid gap-4 md:grid-cols-2">
        <article className="rounded-[2rem] border border-line-strong p-6 sm:p-9">
          <h3 className="text-xl font-semibold text-muted">On your own</h3>
          <ul className="mt-6 space-y-4 text-lg text-muted">
            {ALONE.map((x) => (
              <li key={x} className="flex gap-3">
                <X
                  aria-hidden="true"
                  className="mt-1 h-5 w-5 shrink-0"
                  strokeWidth={2.2}
                />
                {x}
              </li>
            ))}
          </ul>
        </article>
        <article className="flex flex-col rounded-[2rem] bg-surface p-6 sm:p-9">
          <h3 className="text-xl font-semibold">With RoleQuiver</h3>
          <ul className="mb-8 mt-6 space-y-4 text-lg font-medium">
            {WITH_US.map((x) => (
              <li key={x} className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent"
                >
                  <Check className="h-3.5 w-3.5" strokeWidth={3.2} />
                </span>
                {x}
              </li>
            ))}
          </ul>
          <Link
            to="/signup"
            className="btn-primary btn-lg mt-auto sm:self-start sm:!px-8"
          >
            Get started for free
          </Link>
        </article>
      </div>
    </section>
  );
}
