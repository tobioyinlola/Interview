import { Link } from "react-router-dom";

import {
  useBilling,
  useInterviewAccess,
  useMe,
  useNotes,
  useSessions,
} from "../../api/hooks";
import { ArrowIcon, MicIcon } from "../../app/icons";
import { ProfileMenu } from "../../app/ProfileMenu";
import { FOCUS, PLAN } from "../onboarding/content";
export { firstName } from "../account/names";
import { ConnectGmail } from "../autoapply/ConnectGmail";
import { ChecksCard } from "../autoapply/ChecksCard";
import { GapsCard } from "../autoapply/GapsCard";
import { useDashboard } from "../autoapply/api";
import { HomeFeed, HomeHeader } from "../home/HomeFeed";
import {
  FounderCard,
  InterviewCard,
  Latest,
  Numbers,
  Replies,
} from "./Overview";
import { StartHere } from "../referral/StartHere";
import { Today } from "./Today";
import { RecentActivity } from "./shared";

/** How many interviews are left. */
function SessionsCard() {
  const b = useBilling().data;
  const open = useInterviewAccess() === "active";
  if (!b || b.sessions_free || !open) return null; // free while testing: nothing to count
  const n = b.sessions_available;
  return (
    <section
      aria-labelledby="sessions-left-h"
      className="rounded-2xl bg-surface p-5 shadow-card"
    >
      <h2 id="sessions-left-h" className="text-lg font-semibold">
        {n === 0
          ? "Free interview used"
          : `${n} ${n === 1 ? "interview" : "interviews"} left`}
      </h2>
      {n > 0 && <p className="mt-1 text-sm text-muted">Live answers, on us.</p>}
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
        <Link to="/onboarding" className="text-sm text-ink underline">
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

/** The one thing to do next for someone without Auto-Apply, as a big friendly card at the top. */
function Hero({ sessions }: { sessions: number }) {
  const next = {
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
      className="overflow-hidden rounded-3xl bg-gradient-to-br from-ink via-ink to-graphite p-6 text-surface shadow-lift sm:p-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-6">
        <div className="min-w-0 flex-1 basis-72">
          <p className="text-sm text-surface/70">Next step</p>
          <p className="mt-1 max-w-md text-xl font-semibold">{next.line}</p>
          <Link to={next.to} className="btn-primary btn-lg mt-5">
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

/** The website's first page: how today and the last two weeks went, the numbers, then the same jobs
 *  as in the phone app with everything else beside them. */
export function DashboardPage() {
  const { data: me } = useMe();
  const sessions = useSessions();
  const notes = useNotes();
  const d = useDashboard(!!me?.autoapply).data;
  const cv = notes.data ? notes.data.content.trim().length > 0 : true;

  return (
    <main className="page-wide overflow-x-clip">
      <div className="mb-6 space-y-5">
        <HomeHeader profile={<ProfileMenu start />} />
        {me?.autoapply && <StartHere />}
        {d && <Today d={d} />}
        {d && <ChecksCard />}
        {d && <GapsCard />}
        {d && <Numbers d={d} />}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <HomeFeed bare />
          {me && !me.autoapply && (
            <>
              {cv && (
                <Hero
                  sessions={
                    sessions.data?.pages.flatMap((p) => p.items).length ?? 0
                  }
                />
              )}
              <RecentActivity />
            </>
          )}
        </div>

        <div className="space-y-5">
          {d && <Replies d={d} />}
          {d && <Latest d={d} />}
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
