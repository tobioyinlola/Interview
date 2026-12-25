import { Link } from "react-router-dom";

import { useBilling, useMe, useNotes, useSessions } from "../../api/hooks";
import { ArrowIcon, MicIcon } from "../../app/icons";
import { ProfileMenu } from "../../app/ProfileMenu";
import { FOCUS, PLAN } from "../onboarding/content";
export { firstName } from "../account/names";
import { ConnectGmail } from "../autoapply/ConnectGmail";
import { useDashboard } from "../autoapply/api";
import {
  FounderCard,
  InterviewCard,
  NeedsYou,
  Numbers,
  RecentApplications,
  Replies,
  Today,
} from "./Overview";
import { DashboardHeader, RecentActivity } from "./shared";

/** The free sessions left, and how far along the invite reward is. */
function SessionsCard() {
  const billing = useBilling();
  const b = billing.data;
  if (!b || b.sessions_free) return null; // free while testing: nothing to count, no invite prompt
  const done = b.referrals_qualified % b.referrals_per_reward;
  return (
    <section
      aria-labelledby="sessions-left-h"
      className="space-y-3 rounded-2xl bg-surface p-5 shadow-card"
    >
      <div className="flex items-baseline justify-between">
        <h2 id="sessions-left-h" className="text-lg font-semibold">
          Your sessions
        </h2>
        <Link to="/referrals" className="text-sm text-accent-dark underline">
          Invite friends
        </Link>
      </div>
      <p>
        <span className="text-3xl font-semibold">{b.sessions_available}</span>{" "}
        <span className="text-muted">
          {b.sessions_available === 1 ? "session" : "sessions"} available
        </span>
      </p>
      {b.sessions_available === 0 && (
        <p className="text-sm text-muted">
          More sessions will be pay per session. Payments are coming soon.
        </p>
      )}
      {b.rewards_redeemable > 0 ? (
        <Link to="/referrals" className="btn-primary w-full">
          Claim your free Pro days
        </Link>
      ) : (
        <p className="text-sm text-muted">
          {done} of {b.referrals_per_reward} friends invited toward free Pro
          days.
        </p>
      )}
    </section>
  );
}

/** Their chosen focus areas, and a line of advice that matches how soon the interview is. */
function FocusCard() {
  const { data: me } = useMe();
  const o = me?.onboarding;
  if (!o || !(o.focus?.length || o.timeline)) return null;
  return (
    <section
      aria-labelledby="focus-h"
      className="rounded-2xl bg-surface p-5 shadow-card"
    >
      <div className="flex items-baseline justify-between">
        <h2 id="focus-h" className="text-lg font-semibold">
          Your focus
        </h2>
        <Link to="/onboarding" className="text-sm text-accent-dark underline">
          Update
        </Link>
      </div>
      {o.focus && o.focus.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2">
          {o.focus.map((f) => (
            <li
              key={f}
              className="rounded-full bg-accent-soft px-3 py-1.5 text-sm font-medium text-accent-dark"
            >
              <span aria-hidden="true">{FOCUS[f].emoji}</span> {FOCUS[f].label}
            </li>
          ))}
        </ul>
      )}
      {o.timeline && (
        <p className="mt-3 text-sm text-muted">{PLAN[o.timeline]}</p>
      )}
    </section>
  );
}

/** The one thing to do next, as a big friendly card at the top. */
function Hero({ cv, sessions }: { cv: boolean; sessions: number }) {
  const next = !cv
    ? {
        to: "/settings/cv",
        cta: "Add your CV",
        line: "Start with your CV so every answer sounds like you.",
      }
    : {
        to: "/session/new",
        cta: "New interview",
        line:
          sessions === 0
            ? "You are all set. Start your first interview when you are ready."
            : "Pick a company and share your Meet tab to get live help.",
      };
  return (
    <section
      aria-label="What to do next"
      className="overflow-hidden rounded-3xl bg-gradient-to-br from-ink via-ink to-accent-dark p-6 text-surface shadow-lift sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-6">
        <div className="min-w-0 flex-1 basis-72">
          <p className="text-sm text-surface/70">Next step</p>
          <p className="mt-1 max-w-md text-xl font-semibold">{next.line}</p>
          <Link
            to={next.to}
            className="btn btn-lg mt-5 bg-surface text-ink hover:bg-canvas"
          >
            {next.cta}
            <ArrowIcon className="h-4 w-4" />
          </Link>
        </div>
        <div
          aria-hidden="true"
          className="hidden h-28 w-28 shrink-0 items-center justify-center rounded-3xl bg-surface/10 sm:flex"
        >
          <MicIcon className="h-12 w-12" />
        </div>
      </div>
    </section>
  );
}

/** The website's first page: job applications first, then everything else in a side column. */
export function DashboardPage() {
  const { data: me } = useMe();
  const sessions = useSessions();
  const notes = useNotes();
  const d = useDashboard(!!me?.autoapply).data;
  const cv = notes.data ? notes.data.content.trim().length > 0 : true;

  return (
    <main className="page-wide">
      <h1 className="sr-only">Dashboard</h1>
      <DashboardHeader right={<ProfileMenu />} />

      {d ? (
        <>
          <Today d={d} cv={cv} />
          <Numbers d={d} />
        </>
      ) : (
        <Hero
          cv={cv}
          sessions={sessions.data?.pages.flatMap((p) => p.items).length ?? 0}
        />
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          {d ? (
            <>
              <NeedsYou d={d} />
              <Replies d={d} />
              <RecentApplications d={d} />
            </>
          ) : (
            <RecentActivity />
          )}
        </div>

        <div className="space-y-5">
          {notes.data && cv && <ConnectGmail />}
          <InterviewCard d={d} />
          <FounderCard />
          <SessionsCard />
          <FocusCard />
        </div>
      </div>
    </main>
  );
}
