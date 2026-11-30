import { Link } from "react-router-dom";

import { useAppEmail, useMailbox } from "../api";
import { OptionTile } from "./controls";
import type { Draft } from "./draft";

/** Step 5: which ways of applying are allowed, and the email connection. */
export function StepApply({
  d,
  set,
}: {
  d: Draft;
  set: (p: Partial<Draft>) => void;
}) {
  const box = useMailbox();
  const email = useAppEmail();
  const needsFirstEmail = d.channels.email && email.data?.ready === false;
  const connected = !!box.data?.connected;
  const flip = (k: keyof Draft["channels"]) =>
    set({ channels: { ...d.channels, [k]: !d.channels[k] } });
  const needsMail = (d.channels.email || d.channels.outreach) && !connected;
  return (
    <div className="space-y-4">
      <p className="rounded-2xl bg-accent-soft p-4 text-sm">
        Choose each way separately. You can change this at any time, and one tap
        pauses everything.
      </p>
      <OptionTile
        selected={d.channels.form}
        onClick={() => flip("form")}
        icon="📝"
        title="Employers' application forms"
        hint="We fill in the form with your confirmed details and CV."
      />
      <OptionTile
        selected={d.channels.email}
        onClick={() => flip("email")}
        icon="✉️"
        title="Email applications"
        hint="When a job says to apply by email, we send it from your own email address, saying what you wrote."
      >
        {d.channels.email && email.data?.ready && (
          <p className="text-sm">
            Your email is written.{" "}
            <Link
              to="/auto-apply/email?next=/auto-apply/setup"
              className="underline"
            >
              Change it
            </Link>
          </p>
        )}
      </OptionTile>
      {needsFirstEmail && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900"
        >
          <p className="min-w-0 flex-1">
            <strong>Write your first email before we go on.</strong> Emails to
            employers say exactly what you write, with the job filled in. We
            never write one for you.
          </p>
          <Link
            to="/auto-apply/email?next=/auto-apply/setup"
            className="btn-primary"
          >
            Write it now
          </Link>
        </div>
      )}
      <OptionTile
        selected={d.channels.outreach}
        onClick={() => flip("outreach")}
        icon="🤝"
        title="A short note to the hiring contact"
        hint="One short, plain note per job, only when the listing names a contact."
      >
        {d.channels.outreach && (
          <label className="flex flex-wrap items-center gap-3 text-sm">
            <span>Most notes a day</span>
            <select
              aria-label="Most notes a day"
              className="input"
              value={d.outreachCap}
              onChange={(e) => set({ outreachCap: Number(e.target.value) })}
            >
              {[1, 2, 3, 5, 10].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}
      </OptionTile>

      <div id="email" className="rounded-2xl bg-canvas p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-semibold">Your email</p>
            <p className="text-sm text-muted">
              {connected
                ? `Connected: ${box.data?.address}. Applications go from here and replies are read here. The messages stay in your inbox.`
                : box.data?.status === "reauth_needed"
                  ? "Your email needs to be connected again."
                  : "Needed only to email applications or pitches from your own Gmail (they show in your Sent folder) and to notice replies."}
            </p>
          </div>
          <Link
            to="/settings/email?next=/auto-apply/setup"
            className={connected ? "btn-secondary" : "btn-primary"}
          >
            {connected
              ? "Manage email in Settings"
              : "Connect email in Settings"}
          </Link>
        </div>
        {needsMail && box.data?.can_connect !== false && (
          <p className="mt-2 text-sm text-amber-900">
            You chose an email option, so connect your email to continue.
          </p>
        )}
      </div>
    </div>
  );
}
