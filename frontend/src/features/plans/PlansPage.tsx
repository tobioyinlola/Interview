import { ChevronRight, Gift } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { useBilling } from "../../api/hooks";
import type { Billing } from "../../api/types";
import { isIosApp } from "../../app/native";
import { Loading } from "../../ui/Loading";
import { openGoogleStep as openOutside } from "../auth/nativeGoogle";
import { useStartTopUp, useTopUpStatus, useWalletHistory } from "./api";
import {
  type Currency,
  credits,
  each,
  firstCurrency,
  freeLine,
  lineTitle,
  money,
  sign,
} from "./money";

// The website leaves for the payment page and comes back anew: this is the payment to ask about.
const LAST = "topup";
function lastTopUp(): string | null {
  try {
    return sessionStorage.getItem(LAST);
  } catch {
    return null;
  }
}
function remember(reference: string) {
  try {
    sessionStorage.setItem(LAST, reference);
  } catch {
    // no storage: Bachs's own notice still brings the credits
  }
}

function Buy({ b, pay }: { b: Billing; pay: (ref: string) => void }) {
  const [currency, setCurrency] = useState<Currency>(() => firstCurrency(b));
  const [size, setSize] = useState<number | null>(null);
  const start = useStartTopUp();
  const price = b.prices.find((p) => p.currency === currency) ?? b.prices[0];
  const offer = price.offers.find((o) => o.credits === size) ?? price.offers[0];
  const go = () =>
    start.mutate(
      { credits: offer.credits, currency: price.currency },
      {
        onSuccess: (r) => {
          pay(r.reference);
          void openOutside(r.pay_url);
        },
      },
    );
  return (
    <section aria-labelledby="buy-h" className="space-y-3">
      <div className="flex min-h-[48px] items-center justify-between gap-3">
        <h2 id="buy-h" className="text-lg font-semibold">
          Add credits
        </h2>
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
        <legend className="sr-only">How many credits</legend>
        {price.offers.map((o) => (
          <label
            key={o.credits}
            className={`flex min-h-[72px] cursor-pointer items-center gap-3 rounded-2xl border-2 bg-surface px-5 focus-within:ring-2 focus-within:ring-accent ${
              o === offer ? "border-accent" : "border-transparent"
            }`}
          >
            <input
              type="radio"
              name="credits"
              className="h-5 w-5 accent-accent"
              checked={o === offer}
              onChange={() => setSize(o.credits)}
            />
            <span className="flex-1">
              <span className="block font-medium">{credits(o.credits)}</span>
              <span className="block text-sm text-muted">
                {each(o, price.currency)} an application
              </span>
            </span>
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

/** How many credits are left, buying more, and where they went. */
export function PlansPage() {
  const billing = useBilling();
  const history = useWalletHistory();
  // the payment page sends people back here with its own number for the payment
  const [params] = useSearchParams();
  const [started, setStarted] = useState<string | null>(null);
  const [last] = useState(lastTopUp);
  const back = params.get("checkout_id");
  const status = useTopUpStatus(started ?? back ?? last);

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
  // someone who left the payment page without paying is not told that we are waiting for it
  const known = started || back || params.has("paid");
  const said =
    known || status.data?.status === "paid" ? status.data?.status : undefined;

  return (
    <main className="page-narrow">
      <div className="mx-auto grid max-w-md gap-6 lg:mx-0 lg:max-w-6xl lg:grid-cols-[420px_minmax(0,1fr)] lg:items-start lg:gap-10">
        <div className="space-y-6">
          <h1 className="sr-only">Wallet</h1>
          <div className="py-6 text-center lg:py-2 lg:text-left">
            <p className="text-6xl font-semibold tracking-tight">
              {b.credits.toLocaleString("en")}
            </p>
            <p className="mt-1 text-lg">
              {b.credits === 1 ? "credit" : "credits"}
            </p>
            <p className="mt-3 text-muted">
              {freeLine(b)}
              {b.free_daily_applications > 0 && (
                <>
                  <br />
                  After that, 1 credit each.
                </>
              )}
            </p>
          </div>
          {said === "paid" && (
            <p role="status" className="notice-info">
              Paid. Your credits are in.
            </p>
          )}
          {said === "pending" && (
            <p role="status" className="notice-info">
              Waiting for your payment…
            </p>
          )}
          {said === "refunded" && (
            <p role="status" className="notice-info">
              This payment was refunded.
            </p>
          )}
          {said === "failed" && (
            <p role="alert" className="notice-error">
              Payment failed. Nothing was added.
            </p>
          )}
          {/* Apple does not allow paying outside the App Store from an iPhone app */}
          {b.plans_enabled && b.prices.length > 0 && !isIosApp() && (
            <Buy
              b={b}
              pay={(reference) => {
                remember(reference);
                setStarted(reference);
              }}
            />
          )}
          <Link
            to="/referrals"
            className="flex min-h-[64px] items-center gap-3 rounded-2xl bg-surface px-5"
          >
            <Gift aria-hidden="true" size={20} />
            <span className="flex-1">
              Get {credits(b.referral_reward_credits)} free
            </span>
            <ChevronRight aria-hidden="true" size={18} className="text-muted" />
          </Link>
        </div>
        <div className="space-y-6">
          {history.isError && (
            <p role="alert" className="notice-error">
              Couldn&apos;t load your history.
            </p>
          )}
          {history.data?.length === 0 && (
            <p className="hidden rounded-3xl bg-surface p-8 text-center text-muted shadow-card lg:block">
              Your credits show up here as they come and go.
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
                      {lineTitle(l)}
                      <span className="block text-sm text-muted">
                        {new Date(l.at).toLocaleDateString()}
                        {l.kind === "topup" &&
                          ` · ${money(l.amount, l.currency)}`}
                      </span>
                    </span>
                    <span
                      className={l.credits > 0 ? "font-semibold" : "text-muted"}
                    >
                      {l.credits > 0 ? `+${l.credits}` : `−${-l.credits}`}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
