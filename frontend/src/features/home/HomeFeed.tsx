import {
  ArrowRight,
  Bookmark,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { useBilling, useMe, useNotes } from "../../api/hooks";
import type { AADashboard } from "../../api/types";
import { Loading } from "../../ui/Loading";
import { firstName } from "../account/names";
import {
  type Narrow,
  useAAProfile,
  useDashboard,
  useDeck,
  usePickFirst,
} from "../autoapply/api";
import { STATES, words } from "../autoapply/jobs";
import { Fail } from "../autoapply/ui";
import { useSlash } from "../search/useSlash";
import { StartHere } from "../referral/StartHere";
import { useMustShare } from "../referral/shares";
import { Deck } from "./Deck";
import { FilterSheet } from "./Filters";
import { JobList } from "./JobList";
import { NotificationBell } from "./Notifications";
import { Offer } from "./Offer";
import { type Filters, NO_FILTERS, chip, useLook } from "./look";

const QUICK = [
  ["", "All"],
  ["remote", "Remote"],
  ["onsite", "On-site"],
  ["hybrid", "Hybrid"],
] as const;

/** Everything that is held up until the person does something. */
export const waitingOf = (d?: AADashboard) =>
  d ? d.needs_input.length + d.open_invites.length + d.review_count : 0;

/** What is narrowing the jobs now, each with a way to take it off. */
function applied(v: Filters): { label: string; off: Partial<Filters> }[] {
  const several = (key: "arrangement" | "contract" | "seniority") =>
    v[key]
      .split(",")
      .filter(Boolean)
      .map((o, _, all) => ({
        label: words(o),
        off: { [key]: all.filter((x) => x !== o).join(",") },
      }));
  return [
    ...several("arrangement"),
    ...several("contract"),
    ...several("seniority"),
    ...(v.paid ? [{ label: "Shows pay", off: { paid: false } }] : []),
    ...(v.status
      ? [
          {
            label: STATES.find(([k]) => k === v.status)?.[1] ?? "Status",
            off: { status: "" },
          },
        ]
      : []),
  ];
}

/** The one most useful thing to do now, when there is one. */
function useNext(d?: AADashboard) {
  const notes = useNotes();
  const locked = useBilling().data?.share_locked;
  const must = useMustShare();
  const wants = useMe().data?.onboarding?.help?.includes("auto_apply");
  const waiting = waitingOf(d);
  if (must) return null; // Start here, at the top, says it in full
  if (notes.isSuccess && !(notes.data.content ?? "").trim())
    return {
      // the first step of setting up takes the CV too
      to:
        d?.campaign.state === "none" && wants
          ? "/auto-apply/setup"
          : "/settings/cv",
      title: "Add your CV",
      line: "Everything starts from it.",
    };
  if (locked)
    return {
      to: "/share",
      title: "Unlock your free applications",
      line: "Share RoleQuiver in 3 places. It takes a minute.",
    };
  if (waiting)
    return {
      to: "/notifications",
      title: `${waiting} waiting for you`,
      line: "A quick answer unlocks them.",
    };
  if (d?.campaign.state === "none")
    return {
      to: "/auto-apply/setup",
      title: "Set up my search",
      line: "We look for jobs that fit, every day, and apply.",
    };
  if (d?.campaign.state === "ended")
    return {
      to: "/auto-apply/setup",
      title: "Start another 30 days",
      line: "Your last search has finished.",
    };
  if (d?.campaign.state === "paused")
    return {
      to: "/auto-apply",
      title: "Auto-Apply is paused",
      line: "Resume it to keep applying.",
    };
  return null;
}

/** `quiet` is for under the cards: white, and on a phone far enough down to clear the tab bar. */
function NextStep({ d, quiet }: { d?: AADashboard; quiet?: boolean }) {
  const next = useNext(d);
  if (!next) return null;
  return (
    <Link
      to={next.to}
      aria-label={next.title}
      className={`flex items-center gap-4 rounded-[1.75rem] p-5 transition-opacity hover:opacity-90 ${quiet ? "bg-surface text-ink max-lg:!mt-24" : "bg-ink text-surface"}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{next.title}</span>
        <span
          className={`block text-sm ${quiet ? "text-muted" : "text-[#C4C4CA]"}`}
        >
          {next.line}
        </span>
      </span>
      <span
        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${quiet ? "bg-canvas" : "bg-surface"} text-ink`}
      >
        <ArrowRight aria-hidden="true" size={20} />
      </span>
    </Link>
  );
}

/** The new matches, or why there are none to swipe. */
function ForYou({
  d,
  failed,
  narrow,
  narrowed,
  clear,
}: {
  d?: AADashboard;
  failed: unknown;
  narrow: Narrow;
  narrowed: boolean;
  clear: () => void;
}) {
  const profile = useAAProfile();
  const choosing = !!profile.data?.pick_first;
  const deck = useDeck(narrow, choosing);
  const turnOn = usePickFirst();
  const error =
    (d ? null : failed) ?? profile.error ?? (choosing ? deck.error : null);
  if (error) return <Fail error={error} />;
  if (!d || !profile.data || (choosing && !deck.data))
    return <Loading label="Finding your matches" />;
  const live = d.campaign.state === "active" || d.campaign.state === "paused";
  const items = choosing ? (deck.data?.items ?? []) : [];
  const [title, line] = !live
    ? [
        "Your matches start here",
        "Set up your search and we look for jobs that fit, every day.",
      ]
    : !choosing
      ? [
          "Choose your jobs by swiping",
          "Right now we apply to every job that fits. Turn this on and we only apply to the ones you swipe right on.",
        ]
      : narrowed
        ? [
            "No matches with these filters",
            "Clear the filters to see everything that is waiting.",
          ]
        : !d.last_run
          ? [
              "Looking for your first matches",
              "This takes a few minutes. They show up here to swipe.",
            ]
          : [
              "You're all caught up",
              "We look for new jobs every day and put the ones that fit here.",
            ];
  return (
    <div className="space-y-4">
      {choosing && <Deck items={items} />}
      {items.length === 0 && (
        <section
          aria-labelledby="foryou-h"
          className="flex flex-col items-center rounded-[1.75rem] bg-surface p-5 pt-8 text-center shadow-card sm:p-8"
        >
          <span
            aria-hidden="true"
            className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-canvas"
          >
            <Sparkles size={21} strokeWidth={1.7} />
          </span>
          <h2 id="foryou-h" className="text-lg font-semibold">
            {title}
          </h2>
          <p className="mt-2 max-w-md text-sm text-muted">{line}</p>
          <div className="mt-5 w-full max-w-md space-y-3">
            <Fail error={turnOn.error} />
            {!live ? (
              <Link
                to="/auto-apply/setup"
                className="btn-primary btn-lg w-full"
              >
                Set up my search
              </Link>
            ) : !choosing ? (
              <button
                type="button"
                className="btn-primary btn-lg w-full"
                disabled={turnOn.isPending}
                onClick={() => turnOn.mutate(true)}
              >
                {turnOn.isPending ? "Turning on…" : "Turn on swiping"}
              </button>
            ) : narrowed ? (
              <button
                type="button"
                className="btn-secondary btn-lg w-full"
                onClick={clear}
              >
                Clear filters
              </button>
            ) : (
              <Link to="/auto-apply" className="btn-secondary btn-lg w-full">
                See what Auto-Apply is doing
              </Link>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

/** How much of today is used, as a line around the person's circle. The words beside it say the same. */
const DayRing = ({ part }: { part: number }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 100 100"
    className="pointer-events-none absolute -inset-[5px] -rotate-90"
    fill="none"
    strokeWidth="5"
    strokeLinecap="round"
  >
    <circle cx="50" cy="50" r="47" className="stroke-[#DDDDE2]" />
    {part > 0 && (
      <circle
        cx="50"
        cy="50"
        r="47"
        pathLength={100}
        strokeDasharray={`${Math.min(1, part) * 100} 200`}
        className="stroke-accent"
      />
    )}
  </svg>
);

/** Who it is, and how today is going. */
export function HomeHeader({ profile }: { profile: ReactNode }) {
  const { data: me } = useMe();
  const d = useDashboard(!!me?.autoapply).data;
  const first = firstName(me?.full_name);
  const used = d?.usage?.applications_used ?? 0;
  // known to have arrived; one still being checked uses up a place but is not said to be sent
  const sent = d?.daily?.at(-1)?.sent ?? 0;
  const left = Math.max(0, (d?.usage?.applications_cap ?? 0) - used);
  const running = d?.campaign.state === "active" && !!d.usage;
  return (
    <header className="flex items-center gap-3">
      <span className="relative flex shrink-0">
        {profile}
        {running && (
          <DayRing part={used / Math.max(1, d?.usage?.applications_cap ?? 1)} />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-xl font-medium leading-tight">
          {first ? `Hi, ${first}` : "Hi"}
        </h1>
        <p className="truncate text-sm text-muted">
          {running
            ? `${sent} sent today.${left ? ` ${left} left` : d?.usage?.applications_cap ? " Done for today" : ""}`
            : "Discover your next opportunity"}
        </p>
      </div>
      <NotificationBell />
    </header>
  );
}

/** Home, the same screen as in the phone app: the day's count, search, what needs the person, then
 *  the jobs. `profile` is the person's circle, which does something different on a phone. `bare` leaves
 *  the first line out: the website shows it above the whole page. */
export function HomeFeed({
  profile,
  bare,
}: {
  profile?: ReactNode;
  bare?: boolean;
}) {
  const { data: me } = useMe();
  const on = !!me?.autoapply;
  const dash = useDashboard(on);
  const d = dash.data;
  const { filters, narrow, q, view, set } = useLook();
  const [text, setText] = useState(q);
  const [sheet, setSheet] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  useSlash(box);
  const narrowing = applied(filters);
  const choosing = !!useAAProfile(on).data?.pick_first;
  const matches = useDeck(narrow, on && choosing).data?.total ?? 0;
  // with cards to swipe, the next step goes under them: the buttons must fit above the tab bar
  const swiping = view === "new" && choosing && matches > 0;

  useEffect(() => {
    if (text.trim() === q) return;
    const t = setTimeout(() => set({ q: text.trim() }), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `set` is new on every render
  }, [text, q]);

  const round =
    "relative flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full transition-colors";
  const dot = (
    <span
      aria-hidden="true"
      className="absolute right-3 top-3 h-2.5 w-2.5 rounded-full border-2 border-surface bg-accent box-content"
    />
  );

  return (
    <div className="space-y-4">
      {!bare && <HomeHeader profile={profile} />}

      {!bare && on && <StartHere />}

      <Offer d={d} />

      {on && (
        <>
          <div className="flex items-center gap-3">
            <label data-tour="search" className="relative min-w-0 flex-1">
              <span className="sr-only">Search jobs, companies, or skills</span>
              <Search
                aria-hidden="true"
                size={20}
                strokeWidth={1.7}
                className="absolute left-4 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                ref={box}
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                maxLength={100}
                placeholder="Search jobs, companies, or skills"
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="input w-full text-ellipsis !rounded-full !pl-11 !pr-3 placeholder:text-sm"
              />
            </label>
            <button
              type="button"
              aria-haspopup="dialog"
              aria-label={
                narrowing.length ? `Filters, ${narrowing.length} on` : "Filters"
              }
              onClick={() => setSheet(true)}
              className={`${round} bg-ink text-surface hover:bg-graphite`}
            >
              <SlidersHorizontal
                aria-hidden="true"
                size={20}
                strokeWidth={1.7}
              />
              {narrowing.length > 0 && dot}
            </button>
          </div>

          {!q && (
            <div className="flex items-center gap-5">
              <div
                role="group"
                aria-label="Which jobs"
                className="flex flex-1 gap-5"
              >
                {(
                  [
                    ["all", "All jobs", 0],
                    ["new", "For you", matches],
                  ] as const
                ).map(([k, label, n]) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={view === k}
                    aria-label={n ? `${label} · ${n}` : label}
                    onClick={() =>
                      set({ view: k, ...(k === "new" && { status: "" }) })
                    }
                    className={`flex min-h-[44px] items-center gap-2 text-[1.4rem] font-semibold tracking-tight transition-colors ${
                      view === k ? "text-ink" : "text-[#74747C] hover:text-ink"
                    }`}
                  >
                    {label}
                    {n > 0 && (
                      <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-accent px-1.5 text-xs font-bold tracking-normal text-ink">
                        {n > 99 ? "99+" : n}
                      </span>
                    )}
                  </button>
                ))}
              </div>
              <Link
                to="/saved"
                aria-label="Saved jobs"
                className="flex h-11 w-11 items-center justify-center rounded-full text-ink hover:bg-line lg:hidden"
              >
                <Bookmark aria-hidden="true" size={21} strokeWidth={1.7} />
              </Link>
            </div>
          )}

          {(narrowing.length > 0 || q || view === "all") && (
            <div className="-mx-5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none]">
              {narrowing.length
                ? narrowing.map((x) => (
                    <button
                      key={x.label}
                      type="button"
                      aria-label={`Remove ${x.label}`}
                      className={chip(true)}
                      onClick={() => set(x.off)}
                    >
                      {x.label}
                      <X aria-hidden="true" size={15} />
                    </button>
                  ))
                : QUICK.map(([k, label]) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={!k}
                      className={chip(!k)}
                      onClick={() => set({ arrangement: k })}
                    >
                      {label}
                    </button>
                  ))}
            </div>
          )}
        </>
      )}

      {/* For you says itself how to start */}
      {!q && !swiping && !(view === "new" && d?.campaign.state === "none") && (
        <NextStep d={d} />
      )}

      {on &&
        (q || view === "all" ? (
          <JobList
            status={filters.status}
            look={{ ...narrow, q, limit: 10 }}
            empty={
              q
                ? `Nothing we found mentions “${q}”.`
                : narrowing.length
                  ? "No jobs match that."
                  : d?.campaign.state === "active"
                    ? "We are looking. Jobs show up here as we find them."
                    : "The jobs we find for you show up here."
            }
          />
        ) : (
          <ForYou
            d={d}
            failed={dash.error}
            narrow={narrow}
            narrowed={narrowing.length > 0}
            clear={() => set(NO_FILTERS)}
          />
        ))}

      {!q && swiping && <NextStep d={d} quiet />}

      {sheet && (
        <FilterSheet
          value={filters}
          choosing={choosing}
          onClose={() => setSheet(false)}
          onShow={(f) => {
            setSheet(false);
            set(f);
          }}
        />
      )}
    </div>
  );
}
