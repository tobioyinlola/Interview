import { Link } from "react-router-dom";

import { useAAProfile, useAppEmail } from "./api";

/** Shown while email applications are switched on but the person has not written their first
 *  email: those applications wait for it, so say so, and take them straight there. */
export function FirstEmailPrompt() {
  const profile = useAAProfile();
  const email = useAppEmail();
  if (!profile.data?.channels?.email || email.data?.ready !== false)
    return null;
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900"
    >
      <p className="min-w-0 flex-1">
        <strong>Write your first email.</strong> Email applications are waiting
        for it: they say exactly what you write, with the job filled in. We
        never write one for you.
      </p>
      <Link to="/auto-apply/email" className="btn-primary">
        Write it now
      </Link>
    </div>
  );
}
