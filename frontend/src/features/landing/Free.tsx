import { Check } from "lucide-react";
import * as m from "motion/react-m";
import { Link } from "react-router-dom";

import type { Plans } from "../site/plans";
import { BIG, EASE, Rise, useStill } from "./motion";

/** What someone gets for nothing, in the server's own numbers. */
export function Free({ plans }: { plans?: Plans }) {
  const still = useStill();
  const daily = plans?.free_daily_applications;
  const days = plans?.free_application_days;
  const all = [
    daily
      ? `Up to ${daily} applications a day${days ? `, for ${days} days` : ""}`
      : "Applications sent for you",
    "A new search every day",
    "Proof of every application",
    "Interview practice, on request",
  ];
  return (
    <section
      id="free"
      aria-labelledby="free-h"
      className="mx-auto max-w-6xl scroll-mt-16 px-4 py-10 sm:px-6 sm:py-16"
    >
      <div className="grid items-center gap-10 rounded-[2rem] bg-accent p-7 text-ink sm:rounded-[2.75rem] sm:p-14 lg:grid-cols-2">
        <div>
          <h2 id="free-h" className={BIG}>
            <Rise>Start free.</Rise>
            <Rise delay={0.1}>Start today.</Rise>
          </h2>
          <p className="mt-4 max-w-sm text-lg">
            Sign up, add your CV and we get to work. No card needed.
          </p>
          <Link
            to="/signup"
            className="btn btn-lg mt-7 bg-ink !px-8 text-surface hover:bg-graphite"
          >
            Get started for free
          </Link>
        </div>
        <ul className="space-y-3">
          {all.map((x, i) => (
            <m.li
              key={x}
              className="flex items-center gap-4 rounded-2xl bg-surface px-5 py-4 text-lg font-medium"
              initial={still ? false : { opacity: 0, x: 40 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true, amount: 0.6 }}
              transition={{ duration: 0.6, delay: i * 0.09, ease: EASE }}
            >
              <span
                aria-hidden="true"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink text-surface"
              >
                <Check className="h-4 w-4" strokeWidth={3} />
              </span>
              {x}
            </m.li>
          ))}
        </ul>
      </div>
    </section>
  );
}
