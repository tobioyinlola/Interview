import {
  ArrowRight,
  Bell,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { useMe, useNotes } from "../../api/hooks";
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
import { Deck } from "./Deck";
import { FilterSheet } from "./Filters";
import { JobList } from "./JobList";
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
  const waiting = waitingOf(d);
  if (notes.isSuccess && !(notes.data.content ?? "").trim())
    return {
      to: "/settings/cv",
      title: "Add your CV",
      line: "Everything starts from it.",
    };
  if (waiting)
    return {
      to: "/needs-you",
      title: `${waiting} waiting for you`,
      line: "A quick answer unlocks them.",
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

/** `quiet` is for under the cards, where a black card would run into the black tab bar. */
function NextStep({ d, quiet }: { d?: AADashboard; quiet?: boolean }) {
  const next = useNext(d);
  if (!next) return null;
  return (
    <Link
      to={next.to}
      aria-label={next.title}
      className={`flex items-center gap-4 rounded-[1.75rem] p-5 transition-opacity hover:opacity-90 ${quiet ? "bg-surface text-ink" : "bg-ink text-surface"}`}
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

/** Home, the same screen as in the phone app: the day's count, search, what needs the person, then
 *  the jobs. `profile` is the person's circle, which does something different on a phone. */
export function HomeFeed({ profile }: { profile: ReactNode }) {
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

  const first = firstName(me?.full_name);
  const used = d?.usage?.applications_used ?? 0;
  const left = Math.max(0, (d?.usage?.applications_cap ?? 0) - used);
  const running = d?.campaign.state === "active" && !!d.usage;
  const waiting = waitingOf(d);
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
      <header className="flex items-center gap-3">
        {profile}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-medium leading-tight">
            {first ? `Hi, ${first}` : "Hi"}
          </h1>
          <p className="truncate text-sm text-muted">
            {running
              ? `${used} sent today. ${left ? `${left} left` : "Done for today"}`
              : "Discover your next opportunity"}
          </p>
        </div>
        {on && (
          <Link
            to="/needs-you"
            aria-label={waiting ? `Needs you, ${waiting} waiting` : "Needs you"}
            className={`${round} bg-surface hover:bg-line`}
          >
            <Bell aria-hidden="true" size={21} strokeWidth={1.7} />
            {waiting > 0 && dot}
          </Link>
        )}
      </header>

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
            <div
              role="group"
              aria-label="Which jobs"
              className="flex rounded-full bg-[#E8E8EB] p-1"
            >
              {(
                [
                  ["new", matches ? `For you · ${matches}` : "For you"],
                  ["all", "All jobs"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={view === k}
                  onClick={() =>
                    set({ view: k, ...(k === "new" && { status: "" }) })
                  }
                  className={`min-h-[44px] flex-1 rounded-full text-sm font-medium transition-colors ${
                    view === k ? "bg-surface shadow-card" : "text-muted"
                  }`}
                >
                  {label}
                </button>
              ))}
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

      {!q && !swiping && <NextStep d={d} />}

      {on &&
        (q || view === "all" ? (
          <JobList
            status={filters.status}
            look={{ ...narrow, q }}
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
