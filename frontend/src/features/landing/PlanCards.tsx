import { Link } from "react-router-dom";

import type { components } from "../../api/schema";
import { credits, each, firstCurrency, money } from "../plans/money";
import { BIG } from "./motion";

export type Plans = components["schemas"]["PlansOut"];

/** Free and credits, at the server's own prices: naira in Nigeria, dollars elsewhere. */
export function PlanCards({ plans }: { plans: Plans }) {
  const currency = firstCurrency(plans);
  const offers = plans.prices.find((p) => p.currency === currency)!.offers;
  const [first, ...longer] = offers;
  return (
    <section
      id="plans"
      aria-labelledby="plans-h"
      className="mx-auto max-w-6xl scroll-mt-16 px-4 py-10 sm:py-14 sm:px-6"
    >
      <h2 id="plans-h" className={BIG}>
        Free to start.
      </h2>
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <article className="card flex flex-col sm:p-8">
          <h3 className="font-semibold">Free</h3>
          <p className="mt-3 text-4xl font-semibold tracking-tight">
            {money(0, currency)}
          </p>
          <p className="mt-4 text-muted">
            Up to {plans.free_daily_applications} applications a day
            {plans.free_application_days
              ? ` for ${plans.free_application_days} days`
              : ""}
            {plans.sessions_free ? "" : ", and 1 interview with live answers"}.
            No card.
          </p>
          <Link
            to="/signup"
            className="btn-secondary btn-lg mt-8 w-full md:mt-auto"
          >
            Get started for free
          </Link>
        </article>
        <article className="flex flex-col rounded-3xl bg-ink p-5 text-surface sm:p-8">
          <h3 className="font-semibold">Credits</h3>
          <p className="mt-3 text-4xl font-semibold tracking-tight">
            {money(first.amount, currency)}{" "}
            <span className="text-base font-normal tracking-normal text-surface/70">
              for {credits(first.credits)}
            </span>
          </p>
          <p className="mt-4 text-surface/75">
            1 credit sends 1 application, up to {plans.max_daily_applications} a
            day. Nothing sent, nothing used. Credits don&apos;t expire.
          </p>
          {longer.length > 0 && (
            <ul className="mt-5 divide-y divide-surface/15 border-t border-surface/15 text-sm">
              {longer.map((o) => (
                <li key={o.credits} className="flex justify-between py-3">
                  <span>{credits(o.credits)}</span>
                  <span>
                    {money(o.amount, currency)}
                    <span className="text-surface/70">
                      {" "}
                      · {each(o, currency)} each
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {plans.payments_enabled ? (
            <Link to="/signup" className="btn-primary btn-lg mt-8 w-full">
              Get credits
            </Link>
          ) : (
            <p className="mt-8 flex min-h-[52px] items-center justify-center rounded-full bg-surface/15 font-semibold">
              Opening soon
            </p>
          )}
        </article>
      </div>
      <p className="mt-5 text-center text-muted">
        Invite {plans.referrals_per_reward} friends who start applying, get{" "}
        {credits(plans.referral_reward_credits)} free.
      </p>
    </section>
  );
}
