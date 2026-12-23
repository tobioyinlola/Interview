import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { useBilling } from "../../api/hooks";
import type { Billing } from "../../api/types";
import { isIosApp } from "../../app/native";
import { Loading } from "../../ui/Loading";
import { openGoogleStep as openOutside } from "../auth/nativeGoogle";
import {
  naira,
  useStartTopUp,
  useTopUpStatus,
  useWalletHistory,
  type WalletLine,
} from "./api";

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

const WHAT: Record<string, string> = {
  topup: "Top-up",
  referral: "Free days for inviting friends",
  day: "One day of Pro",
  free_day: "One free day of Pro",
  start: "First day, on us",
};

function change(l: WalletLine) {
  if (l.amount_kobo)
    return `${l.amount_kobo > 0 ? "+" : "−"}${naira(Math.abs(l.amount_kobo))}`;
  if (l.days) return `${l.days > 0 ? "+" : "−"}${days(Math.abs(l.days))}`;
  return naira(0);
}

function Balance({ b }: { b: Billing }) {
  const pro = b.plan === "pro";
  return (
    <section aria-labelledby="plan-h" className="card space-y-3">
      <h2 id="plan-h" className="text-lg font-semibold">
        You&apos;re on {pro ? "Pro" : "Free"}
      </h2>
      <p className="text-sm text-muted">
        We apply to up to {b.daily_applications} matching jobs for you each day.
      </p>
      <dl className="grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-canvas p-4">
          <dt className="text-sm text-muted">Wallet</dt>
          <dd className="text-2xl font-semibold">{naira(b.wallet_kobo)}</dd>
        </div>
        <div className="rounded-xl bg-canvas p-4">
          <dt className="text-sm text-muted">Pro left</dt>
          <dd className="text-2xl font-semibold">{days(b.days_left)}</dd>
          {b.free_days > 0 && (
            <dd className="text-xs text-muted">{days(b.free_days)} free</dd>
          )}
        </div>
      </dl>
    </section>
  );
}

function TopUp({ b, pay }: { b: Billing; pay: (ref: string) => void }) {
  const [choice, setChoice] = useState(b.offers[0].days);
  const start = useStartTopUp();
  const go = () =>
    start.mutate(choice, {
      onSuccess: (r) => {
        pay(r.reference);
        void openOutside(r.pay_url);
      },
    });
  return (
    <section aria-labelledby="pro-h" className="card space-y-4">
      <div>
        <h2 id="pro-h" className="text-lg font-semibold">
          Pro: up to {b.pro_daily_applications} applications a day
        </h2>
        <p className="mt-1 text-sm text-muted">
          Free sends up to {b.free_daily_applications}. About{" "}
          {naira(b.day_price_kobo)} is taken for each day Auto-Apply is on.
          Paused days cost nothing, and nothing renews by itself.
        </p>
      </div>
      <fieldset className="grid grid-cols-3 gap-2">
        <legend className="sr-only">How many days</legend>
        {b.offers.map((o) => (
          <label
            key={o.days}
            className={`flex min-h-[72px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 p-2 text-center focus-within:ring-2 focus-within:ring-accent ${
              choice === o.days
                ? "border-accent bg-accent-soft"
                : "border-line bg-surface"
            }`}
          >
            <input
              type="radio"
              name="days"
              className="sr-only"
              checked={choice === o.days}
              onChange={() => setChoice(o.days)}
            />
            <span className="text-sm">{days(o.days)}</span>
            <span className="font-semibold">{naira(o.amount_kobo)}</span>
          </label>
        ))}
      </fieldset>
      {b.payments_enabled ? (
        <button
          type="button"
          className="btn-primary btn-lg w-full"
          disabled={start.isPending}
          onClick={go}
        >
          {start.isPending ? "Opening…" : `Top up ${days(choice)}`}
        </button>
      ) : (
        <p role="note" className="rounded-xl bg-canvas p-3 text-sm">
          Payments open soon. Until then you can earn Pro by{" "}
          <Link to="/referrals" className="underline">
            inviting friends
          </Link>
          .
        </p>
      )}
      {start.isError && (
        <p role="alert" className="notice-error">
          {start.error.message}
        </p>
      )}
    </section>
  );
}

/** The person's plan, what is in their wallet, topping it up, and where it went. */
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
  const said = status.data?.status;

  return (
    <main className="page-narrow">
      <h1 className="text-3xl font-semibold tracking-tight">Plan and wallet</h1>
      {said === "paid" && (
        <p role="status" className="notice-info">
          Payment received. You&apos;re on Pro.
        </p>
      )}
      {said === "pending" && (
        <p role="status" className="notice-info">
          Waiting for your payment. This page updates by itself once it goes
          through.
        </p>
      )}
      {said === "failed" && (
        <p role="alert" className="notice-error">
          That payment did not go through and nothing was added. If money left
          your account, contact support.
        </p>
      )}
      <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
        <Balance b={b} />
        {/* Apple does not allow paying outside the App Store from an iPhone app */}
        {b.plans_enabled && !isIosApp() && <TopUp b={b} pay={setStarted} />}
        <section aria-labelledby="earn-h" className="card space-y-2">
          <h2 id="earn-h" className="text-lg font-semibold">
            Get {b.referral_reward_days} days free
          </h2>
          <p className="text-sm text-muted">
            Invite {b.referrals_per_reward} friends who start using Auto-Apply.
          </p>
          <Link to="/referrals" className="btn-secondary w-fit">
            Invite friends
          </Link>
        </section>
        <section aria-labelledby="hist-h" className="card space-y-2">
          <h2 id="hist-h" className="text-lg font-semibold">
            Wallet history
          </h2>
          {!history.data?.length ? (
            <p className="text-sm text-muted">
              {history.isError
                ? "Couldn't load your history."
                : "Nothing here yet."}
            </p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {history.data.map((l, i) => (
                <li key={i} className="flex justify-between gap-3 py-2.5">
                  <span>
                    {WHAT[l.kind] ?? l.kind}
                    <span className="block text-xs text-muted">
                      {new Date(l.at).toLocaleDateString()}
                    </span>
                  </span>
                  <span className="shrink-0 font-medium">{change(l)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
