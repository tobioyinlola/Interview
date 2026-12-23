import { trackFeature } from "../../analytics";
import { useState } from "react";
import { Link } from "react-router-dom";

import { useBilling, useRedeemReward } from "../../api/hooks";
import { Loading } from "../../ui/Loading";

const people = (n: number) => `${n} ${n === 1 ? "friend" : "friends"}`;

/** Invite friends: your code, how many have started, and the free Pro days it earns. */
export function ReferralPage() {
  const billing = useBilling();
  const redeem = useRedeemReward();
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);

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
  const code = b.referral_code.toUpperCase();
  const reward = `${b.referral_reward_days} days of Pro`;
  // A full set that is still waiting to be claimed shows as full, not as a bar that started over.
  const set = b.referrals_qualified % b.referrals_per_reward;
  const waiting = b.rewards_redeemable > 0 && set === 0;
  const done = waiting ? b.referrals_per_reward : set;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied("yes");
      trackFeature("referral_copy");
    } catch {
      setCopied("no"); // the code is on the screen: they can copy it by hand
    }
  };

  return (
    <main className="page-narrow">
      <h1 className="text-3xl font-semibold tracking-tight">Invite friends</h1>
      <p className="text-sm text-muted">
        Invite {b.referrals_per_reward} friends and get {reward} free: up to{" "}
        {b.pro_daily_applications} applications a day instead of{" "}
        {b.free_daily_applications}.
      </p>

      <div className="grid gap-5 xl:grid-cols-2 xl:items-start">
        <section aria-labelledby="code-h" className="card space-y-3">
          <h2 id="code-h" className="text-lg font-semibold">
            Your referral code
          </h2>
          <p
            aria-label={`Referral code ${code.split("").join(" ")}`}
            className="select-all rounded-xl bg-accent-soft py-4 text-center font-mono text-3xl font-semibold tracking-[0.2em] text-accent-dark"
          >
            {code}
          </p>
          <button
            type="button"
            className="btn-primary btn-lg w-full"
            onClick={copy}
          >
            Copy code
          </button>
          <p role="status" className="min-h-[1.25rem] text-sm text-muted">
            {copied === "yes" && "Code copied."}
            {copied === "no" &&
              "Couldn't copy. Press and hold the code to copy it."}
          </p>
          <p className="text-sm text-muted">
            Your friend types it in when they create their account.
          </p>
        </section>

        <section aria-labelledby="prog-h" className="card space-y-3">
          <h2 id="prog-h" className="text-lg font-semibold">
            Your progress
          </h2>
          <div
            role="progressbar"
            aria-label="Friends toward your next free days"
            aria-valuemin={0}
            aria-valuemax={b.referrals_per_reward}
            aria-valuenow={done}
            className="h-3 w-full overflow-hidden rounded-full bg-line"
          >
            <div
              className="h-full rounded-full bg-accent transition-[width]"
              style={{ width: `${(done / b.referrals_per_reward) * 100}%` }}
            />
          </div>
          <p>
            {done} of {b.referrals_per_reward} friends
            {waiting ? `: you earned ${reward}.` : ""}
          </p>
          {b.referrals_pending > 0 && (
            <p className="text-sm text-muted">
              {people(b.referrals_pending)} signed up but{" "}
              {b.referrals_pending === 1 ? "hasn't" : "haven't"} switched on
              Auto-Apply yet. They count when they do.
            </p>
          )}
          {b.referrals_held > 0 && (
            <p
              role="note"
              className="rounded-xl bg-canvas p-3 text-sm text-muted"
            >
              {b.referrals_held === 1
                ? "1 sign-up didn't count"
                : `${b.referrals_held} sign-ups didn't count`}{" "}
              because {b.referrals_held === 1 ? "it looked" : "they looked"}{" "}
              like you or someone who already has an account. If that&apos;s a
              mistake,{" "}
              <Link to="/support" className="underline">
                contact support
              </Link>
              .
            </p>
          )}
          {b.rewards_redeemable > 0 && (
            <button
              type="button"
              className="btn-primary btn-lg w-full"
              disabled={redeem.isPending}
              onClick={() => redeem.mutate()}
            >
              {redeem.isPending ? "Adding…" : `Claim ${reward}`}
            </button>
          )}
          {redeem.isSuccess && (
            <p role="status" className="text-sm">
              Added to your wallet.{" "}
              <Link to="/plans" className="underline">
                See your plan
              </Link>
            </p>
          )}
          {redeem.isError && (
            <p role="alert" className="notice-error">
              {redeem.error.message}
            </p>
          )}
        </section>

        <p className="text-xs text-muted">
          A friend counts once they sign up with your code, confirm their email
          and switch on Auto-Apply with their own CV. A second account of your
          own does not count. See the{" "}
          <Link to="/terms" className="underline">
            terms
          </Link>
          .
        </p>
      </div>
    </main>
  );
}
