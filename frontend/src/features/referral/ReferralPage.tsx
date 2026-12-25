import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { trackFeature } from "../../analytics";
import { useBilling, useRedeemReward } from "../../api/hooks";
import { Loading } from "../../ui/Loading";
import { credits } from "../plans/money";

/** Invite friends: your code, how many have started, and the credits it earns. */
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
  const all = b.referrals_per_reward;
  const reward = credits(b.referral_reward_credits);
  // A full set that is still waiting to be claimed shows as full, not as one that started over.
  const part = b.referrals_qualified % all;
  const done = b.rewards_redeemable > 0 && part === 0 ? all : part;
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
      <div className="mx-auto grid max-w-md gap-6 text-center lg:mx-0 lg:max-w-6xl lg:grid-cols-2 lg:items-center lg:gap-10">
        <div className="space-y-6 lg:text-left">
          <h1 className="pt-6 text-4xl lg:pt-0 lg:text-5xl font-semibold leading-tight tracking-tight">
            Invite {all} friends,
            <br />
            get {reward} free
          </h1>
          <div
            role="progressbar"
            aria-label="Friends who started"
            aria-valuemin={0}
            aria-valuemax={all}
            aria-valuenow={done}
            className="flex justify-center gap-2.5 py-2 lg:justify-start"
          >
            {Array.from({ length: all }, (_, i) => (
              <span
                key={i}
                className={`flex h-12 w-12 items-center justify-center rounded-full font-medium ${
                  i < done ? "bg-accent text-surface" : "bg-line text-muted"
                }`}
              >
                {i < done ? <Check aria-hidden="true" size={20} /> : i + 1}
              </span>
            ))}
          </div>
        </div>
        <div className="space-y-6 lg:rounded-3xl lg:bg-surface lg:p-8 lg:shadow-card">
          <p
            aria-label={`Referral code ${code.split("").join(" ")}`}
            className="select-all rounded-3xl bg-surface py-7 text-3xl lg:bg-canvas font-bold tracking-[0.18em]"
          >
            {code}
          </p>
          {b.rewards_redeemable > 0 && (
            <button
              type="button"
              className="btn-primary btn-lg w-full"
              disabled={redeem.isPending}
              onClick={() => redeem.mutate()}
            >
              {redeem.isPending ? "Adding…" : `Claim ${reward} free`}
            </button>
          )}
          <button
            type="button"
            className={`btn-lg w-full ${b.rewards_redeemable > 0 ? "btn-secondary" : "btn-primary"}`}
            onClick={copy}
          >
            {copied === "yes" ? (
              <Check aria-hidden="true" size={18} />
            ) : (
              <Copy aria-hidden="true" size={18} />
            )}
            {copied === "yes" ? "Copied" : "Copy code"}
          </button>
          {copied === "no" && (
            <p role="status" className="text-sm">
              Couldn&apos;t copy. Press and hold the code.
            </p>
          )}
          {redeem.isSuccess && (
            <p role="status" className="notice-info">
              {reward} added.
            </p>
          )}
          {redeem.isError && (
            <p role="alert" className="notice-error">
              {redeem.error.message}
            </p>
          )}
          <p className="text-sm text-muted">
            A friend counts once they turn on Auto-Apply.
            {b.referrals_pending > 0 && (
              <span className="block">{b.referrals_pending} yet to start</span>
            )}
            {b.referrals_held > 0 && (
              <span role="note" className="block">
                {b.referrals_held} didn&apos;t count.{" "}
                <Link to="/support" className="underline">
                  Ask why
                </Link>
              </span>
            )}
          </p>
        </div>
      </div>
    </main>
  );
}
