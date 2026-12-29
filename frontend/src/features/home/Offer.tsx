import { Lock } from "lucide-react";
import { Link } from "react-router-dom";

import { useBilling } from "../../api/hooks";
import type { AADashboard } from "../../api/types";
import { isIosApp } from "../../app/native";
import { canBuy } from "../plans/money";
import { lockLine, offerOf } from "./queue";

/** Once today's free applications are used: what waits, and the way to send more now. */
export function Offer({ d }: { d?: AADashboard }) {
  const pay = canBuy(useBilling().data, isIosApp());
  const o = offerOf(d, pay);
  if (!o) return null;
  return (
    <section
      aria-label="More applications"
      className="flex items-center justify-between gap-4 rounded-2xl bg-accent-soft py-3 pl-5 pr-3"
    >
      <div className="min-w-0">
        <p className="font-semibold">{o.title}</p>
        <p className="text-sm text-[#55555D]">{o.line}</p>
      </div>
      <Link
        to={pay ? "/plans" : "/referrals"}
        className="btn-primary shrink-0 whitespace-nowrap"
      >
        {o.cta}
      </Link>
    </section>
  );
}

/** In the place of a job's link while it is kept back. */
export function LockedLink({ why }: { why: string }) {
  const pay = canBuy(useBilling().data, isIosApp());
  const share = why === "share";
  return (
    <section
      aria-label="Job link locked"
      className="flex flex-wrap items-center gap-4 rounded-2xl bg-surface p-4 shadow-card"
    >
      <span
        aria-hidden="true"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink text-surface"
      >
        <Lock size={18} />
      </span>
      <div className="min-w-0 flex-1 basis-40">
        <p className="font-semibold">Job link locked</p>
        <p className="text-sm text-muted">{lockLine(why, pay)}</p>
      </div>
      <Link
        to={share ? "/share" : pay ? "/plans" : "/referrals"}
        className="btn-secondary whitespace-nowrap"
      >
        {share ? "Share" : pay ? "Get credits" : "Invite friends"}
      </Link>
    </section>
  );
}
