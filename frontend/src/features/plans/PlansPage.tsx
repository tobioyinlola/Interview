import { ChevronRight, Gift } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { useBilling } from "../../api/hooks";
import type { Billing } from "../../api/types";
import { isIosApp } from "../../app/native";
import { Loading } from "../../ui/Loading";
import { openGoogleStep as openOutside } from "../auth/nativeGoogle";
import { useStartTopUp, useTopUpStatus, useWalletHistory } from "./api";
import { type Currency, firstCurrency, money, sign } from "./money";

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

function Buy({ b, pay }: { b: Billing; pay: (ref: string) => void }) {
  const [currency, setCurrency] = useState<Currency>(() => firstCurrency(b));
  const [length, setLength] = useState<number | null>(null);
  const start = useStartTopUp();
  const price = b.prices.find((p) => p.currency === currency) ?? b.prices[0];
  const offer = price.offers.find((o) => o.days === length) ?? price.offers[0];
  const go = () =>
    start.mutate(
      { days: offer.days, currency: price.currency },
      {
        onSuccess: (r) => {
          pay(r.reference);
          void openOutside(r.pay_url);
        },
      },
    );
  return (
    <section aria-labelledby="pro-h" className="space-y-3">
      <div className="flex min-h-[48px] items-center justify-between gap-3">
        <div>
          <h2 id="pro-h" className="text-lg font-semibold">
            {b.plan === "pro" ? "Add days" : "Go Pro"}
          </h2>
          {b.plan !== "pro" && (
            <p className="text-sm text-muted">
              {b.pro_daily_applications} applications a day
            </p>
          )}
        </div>
        {b.prices.length > 1 && (
          <fieldset className="flex rounded-full bg-line p-1">
            <legend className="sr-only">Currency</legend>
            {b.prices.map((p) => (
              <label
                key={p.currency}
                className={`flex min-h-[40px] min-w-[52px] cursor-pointer items-center justify-center rounded-full font-medium focus-within:ring-2 focus-within:ring-accent ${
                  p === price ? "bg-surface shadow-card" : "text-muted"
                }`}
              >
                <input
                  type="radio"
                  name="currency"
                  className="sr-only"
                  aria-label={p.currency === "NGN" ? "Naira" : "US dollars"}
                  checked={p === price}
                  onChange={() => setCurrency(p.currency)}
                />
                <span aria-hidden="true">{sign(p.currency)}</span>
              </label>
            ))}
          </fieldset>
        )}
      </div>
      <fieldset className="space-y-2.5">
        <legend className="sr-only">How many days</legend>
        {price.offers.map((o) => (
          <label
            key={o.days}
            className={`flex min-h-[64px] cursor-pointer items-center gap-3 rounded-2xl border-2 bg-surface px-5 focus-within:ring-2 focus-within:ring-accent ${
              o === offer ? "border-accent" : "border-transparent"
            }`}
          >
            <input
              type="radio"
              name="days"
              className="h-5 w-5 accent-accent"
              checked={o === offer}
              onChange={() => setLength(o.days)}
            />
            <span className="flex-1">{days(o.days)}</span>
            <span className="text-lg font-semibold">
              {money(o.amount, price.currency)}
            </span>
          </label>
        ))}
      </fieldset>
      <button
        type="button"
        className="btn-primary btn-lg w-full"
        disabled={!b.payments_enabled || start.isPending}
        onClick={go}
      >
        {!b.payments_enabled
          ? "Opening soon"
          : start.isPending
            ? "Opening…"
            : `Pay ${money(offer.amount, price.currency)}`}
      </button>
      {start.isError && (
        <p role="alert" className="notice-error">
          {start.error.message}
        </p>
      )}
    </section>
  );
}

/** How much Pro is left, buying more, and what was added before. */
export function PlansPage() {
  const billing = useBilling();
  const history = useWalletHistory();
  // the payment page sends people back here with the payment's reference
  const [params] = useSearchParams();
  const [started, setStarted] = useState<string | null>(null);
  const status = useTopUpStatus(started ?? params.get("reference"));

  if (billing.isPending) return <Loading />;
  if (billing.isError)
    return (
      <main className="page-narrow">
        <p role="alert" className="notice-error">
          {billing.error.message}
        </p>
      </main>
    );
  const b = billing.data;
  const pro = b.plan === "pro";
  const said = status.data?.status;

  return (
    <main className="page-narrow">
      <div className="mx-auto max-w-md space-y-6">
        <h1 className="sr-only">Wallet</h1>
        <div className="py-6 text-center">
          <p className="text-6xl font-semibold tracking-tight">
            {pro ? (b.days_left ? days(b.days_left) : "Today") : "Free"}
          </p>
          <p className="mt-2 text-muted">
            {pro && "Pro · "}
            {b.daily_applications} applications a day
          </p>
        </div>
        {said === "paid" && (
          <p role="status" className="notice-info">
            Paid. You&apos;re on Pro.
          </p>
        )}
        {said === "pending" && (
          <p role="status" className="notice-info">
            Waiting for your payment…
          </p>
        )}
        {said === "failed" && (
          <p role="alert" className="notice-error">
            Payment failed. Nothing was added.
          </p>
        )}
        {/* Apple does not allow paying outside the App Store from an iPhone app */}
        {b.plans_enabled && b.prices.length > 0 && !isIosApp() && (
          <Buy b={b} pay={setStarted} />
        )}
        <Link
          to="/referrals"
          className="flex min-h-[64px] items-center gap-3 rounded-2xl bg-surface px-5"
        >
          <Gift aria-hidden="true" size={20} />
          <span className="flex-1">
            Get {days(b.referral_reward_days)} free
          </span>
          <ChevronRight aria-hidden="true" size={18} className="text-muted" />
        </Link>
        {history.isError && (
          <p role="alert" className="notice-error">
            Couldn&apos;t load your history.
          </p>
        )}
        {!!history.data?.length && (
          <section aria-labelledby="hist-h" className="space-y-3">
            <h2 id="hist-h" className="text-lg font-semibold">
              History
            </h2>
            <ul className="divide-y divide-line rounded-2xl bg-surface px-5">
              {history.data.map((l, i) => (
                <li
                  key={i}
                  className="flex min-h-[60px] items-center justify-between gap-3 py-2.5"
                >
                  <span>
                    +{days(l.days)}
                    <span className="block text-sm text-muted">
                      {new Date(l.at).toLocaleDateString()}
                    </span>
                  </span>
                  <span className="text-muted">
                    {l.kind === "referral"
                      ? "Free"
                      : money(l.amount, l.currency)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </main>
  );
}
