import { Check, MapPin, X } from "lucide-react";
import { AnimatePresence, animate, useInView } from "motion/react";
import * as m from "motion/react-m";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useProviders } from "../../api/hooks";
import { CountrySelect, RoleInput } from "../../ui/Pickers";
import { useSettled } from "../../ui/useSettled";
import { saveHunt, savedHunt } from "../site/hunt";
import { useStill } from "./motion";
import {
  type OpenJob,
  type OpenJobs,
  postedOf,
  styleOf,
  useOpenJobs,
} from "./openJobs";

/** How far a card is dragged, or how fast it is thrown, before it counts as an answer. */
const FAR = 90;
const FAST = 500;
const GOAL = 3; // what one day's applications are, near enough to feel what a day is like

/** The product, in the visitor's own hands: they say a role and sort real jobs that are open now.
 *  What they chose goes with them into sign-up, so it is not asked again. */
export function TryIt({ onPick }: { onPick: () => void }) {
  const was = useRef(savedHunt()).current;
  const guess = useProviders().data?.country;
  const [role, setRole] = useState(was?.role ?? "");
  const [chosen, setChosen] = useState<string | null>(was?.country ?? null);
  const country = chosen ?? guess ?? "";
  const typed = useSettled(role.trim());
  const asked = typed.length >= 2 ? typed : "";
  const jobs = useOpenJobs(asked, country);
  const navigate = useNavigate();
  const go = () => {
    saveHunt({ role: role.trim(), country });
    navigate("/signup");
    window.scrollTo(0, 0);
  };
  return (
    <div className="relative grid items-center gap-7 px-5 pb-20 pt-8 sm:px-10 sm:pb-16 sm:pt-12 lg:grid-cols-[1fr_1.05fr] lg:gap-14 lg:px-14 lg:py-16">
      <div className="text-left">
        <h2
          id="try-h"
          className="text-3xl font-semibold leading-[1.05] tracking-tight sm:text-5xl"
        >
          Try it now.
        </h2>
        <p className="mt-2 text-surface/80 sm:text-lg">
          Real jobs, open today. Swipe right on the ones you want.
        </p>
        <form
          className="mt-6 space-y-3 rounded-3xl bg-surface p-5 text-ink"
          onSubmit={(e) => e.preventDefault()}
        >
          <RoleInput
            id="try-role"
            label="The job you want"
            value={role}
            onChange={setRole}
            placeholder="e.g. Product manager"
          />
          <CountrySelect
            id="try-country"
            label="Where you can work"
            value={country}
            onChange={setChosen}
            prompt="Anywhere"
          />
        </form>
        <p role="status" className="mt-4 min-h-6 text-surface/80">
          {jobs.data && !jobs.isPlaceholderData && (
            <Found found={jobs.data.found} role={asked} country={country} />
          )}
        </p>
      </div>
      <Deck
        key={`${asked}|${country}`}
        data={jobs.data}
        failed={jobs.isError}
        role={asked}
        country={country}
        onPick={onPick}
        onAnywhere={() => setChosen("")}
        onStart={go}
      />
    </div>
  );
}

function Found({
  found,
  role,
  country,
}: {
  found: number;
  role: string;
  country: string;
}) {
  if (!found) return null; // the deck says what that means
  return (
    <>
      <strong className="font-semibold text-surface">
        {found.toLocaleString("en")} open
      </strong>{" "}
      {role ? `for ${role}` : found === 1 ? "job" : "jobs"}
      {country ? ` in ${country}` : ""}
    </>
  );
}

function Deck({
  data,
  failed,
  role,
  country,
  onPick,
  onAnywhere,
  onStart,
}: {
  data?: OpenJobs;
  failed: boolean;
  role: string;
  country: string;
  onPick: () => void;
  onAnywhere: () => void;
  onStart: () => void;
}) {
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [way, setWay] = useState(1); // where the last card went: 1 right, -1 left
  const box = useRef<HTMLDivElement>(null);
  const seen = useInView(box, { once: true, amount: 0.6 });
  const jobs = data?.jobs ?? [];
  const job = picked.length < GOAL ? jobs[at] : undefined;
  const answer = (yes: boolean) => {
    if (!job) return;
    setWay(yes ? 1 : -1);
    setAt(at + 1);
    if (yes) {
      setPicked([...picked, job.title]);
      onPick();
    }
  };
  return (
    <div ref={box} className="mx-auto w-full max-w-[25rem]">
      <div
        aria-hidden="true"
        className="mb-4 flex items-center justify-between text-sm font-medium"
      >
        <span>Your day</span>
        <span className="flex gap-1.5">
          {Array.from({ length: GOAL }, (_, i) => (
            <m.span
              key={i}
              className="h-1.5 w-9 rounded-full"
              initial={false}
              animate={{
                backgroundColor:
                  i < picked.length ? "#FF4D1F" : "rgba(255,255,255,.25)",
                scaleY: i === picked.length - 1 ? [1, 2.4, 1] : 1,
              }}
              transition={{ duration: 0.45 }}
            />
          ))}
        </span>
      </div>
      <div className="relative h-[19.5rem]">
        {/* the cards still to come, a little smaller behind */}
        {job &&
          jobs.slice(at + 1, at + 3).map((_, i) => (
            <span
              key={i}
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 h-full origin-bottom rounded-[1.9rem] bg-surface"
              style={{
                transform: `translateY(${(i + 1) * 12}px) scale(${1 - (i + 1) * 0.06})`,
                opacity: 0.45 - i * 0.22,
              }}
            />
          ))}
        <AnimatePresence initial={false} custom={way}>
          {job ? (
            <JobCard
              key={at}
              job={job}
              hint={seen && at === 0}
              onAnswer={answer}
            />
          ) : (
            <End
              key="end"
              state={
                !data && !failed
                  ? "loading"
                  : picked.length
                    ? "picked"
                    : data && jobs.length === 0 && role
                      ? "none"
                      : "open"
              }
              picked={picked}
              role={role}
              country={country}
              onAnywhere={onAnywhere}
              onStart={onStart}
            />
          )}
        </AnimatePresence>
      </div>
      <p className="mt-9 text-center text-sm text-surface/75">
        {job
          ? "Nothing is sent until you sign up and say so."
          : "No card needed."}
      </p>
    </div>
  );
}

const leave = {
  exit: (way: number) => ({
    x: way * 460,
    rotate: way * 16,
    opacity: 0,
    transition: { duration: 0.4, ease: "easeIn" as const },
  }),
};

function JobCard({
  job,
  hint,
  onAnswer,
}: {
  job: OpenJob;
  hint: boolean;
  onAnswer: (yes: boolean) => void;
}) {
  const still = useStill();
  const facts = [styleOf(job), postedOf(job)].filter(Boolean);
  return (
    <m.article
      className="absolute inset-0 flex touch-pan-y cursor-grab flex-col rounded-[1.9rem] bg-surface p-6 text-left text-ink shadow-lift active:cursor-grabbing"
      variants={leave}
      initial={{ scale: 0.94, y: 12, opacity: 0.4 }}
      animate={{
        scale: 1,
        y: 0,
        opacity: 1,
        // the first one leans each way once, to show that it can be moved
        x: hint && !still ? [0, 34, -18, 0] : 0,
        rotate: hint && !still ? [0, 4, -2, 0] : 0,
      }}
      exit="exit"
      transition={{
        duration: 0.35,
        x: { duration: 1.3, delay: 0.7 },
        rotate: { duration: 1.3, delay: 0.7 },
      }}
      drag="x"
      dragSnapToOrigin
      dragElastic={0.8}
      whileDrag={{ rotate: 3, scale: 1.02 }}
      onDragEnd={(_, i) => {
        if (i.offset.x > FAR || i.velocity.x > FAST) onAnswer(true);
        else if (i.offset.x < -FAR || i.velocity.x < -FAST) onAnswer(false);
      }}
    >
      <p className="truncate font-medium text-muted">{job.company}</p>
      <h3 className="mt-1 line-clamp-3 text-2xl font-semibold leading-tight tracking-tight">
        {job.title}
      </h3>
      {job.place && (
        <p className="mt-3 flex items-center gap-2 text-muted">
          <MapPin aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span className="truncate">{job.place}</span>
        </p>
      )}
      <ul className="mt-3 flex flex-wrap gap-2 text-sm font-medium">
        {facts.map((f) => (
          <li key={f} className="rounded-full bg-canvas px-3 py-1.5">
            {f}
          </li>
        ))}
      </ul>
      {job.via && <p className="mt-2 text-xs text-muted">Found on {job.via}</p>}
      <div className="mt-auto flex gap-3 pt-4">
        <m.button
          type="button"
          whileTap={{ scale: 0.92 }}
          onClick={() => onAnswer(false)}
          aria-label="Not for me"
          className="flex h-[3.25rem] w-[3.25rem] shrink-0 items-center justify-center rounded-full bg-canvas hover:bg-line"
        >
          <X aria-hidden="true" className="h-5 w-5" />
        </m.button>
        <m.button
          type="button"
          whileTap={{ scale: 0.96 }}
          onClick={() => onAnswer(true)}
          className="btn-primary btn-lg flex-1"
        >
          <Check aria-hidden="true" className="h-4 w-4" strokeWidth={3} />I want
          this
        </m.button>
      </div>
    </m.article>
  );
}

/** What comes after the last card: always the way in. */
function End({
  state,
  picked,
  role,
  country,
  onAnywhere,
  onStart,
}: {
  state: "loading" | "picked" | "none" | "open";
  picked: string[];
  role: string;
  country: string;
  onAnywhere: () => void;
  onStart: () => void;
}) {
  const [title, line] = {
    loading: ["Finding open jobs", "One moment."],
    picked: [
      picked.length >= GOAL ? "That's a day's work." : "Good choice.",
      "Sign up and we find jobs like these every day, fill in the forms and apply.",
    ],
    none: [
      `No ${role} jobs${country ? ` in ${country}` : ""} right now.`,
      "New ones come in every day. Sign up and we keep looking for you.",
    ],
    open: [
      "We keep looking.",
      "New jobs come in every day. Sign up and we apply to the ones that fit.",
    ],
  }[state];
  return (
    <m.div
      className="absolute inset-0 flex flex-col rounded-[1.9rem] bg-surface p-6 text-left text-ink shadow-lift"
      variants={leave}
      initial={{ scale: 0.92, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      exit="exit"
      transition={{ type: "spring", stiffness: 220, damping: 22 }}
    >
      <div role="status">
        <p className="text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">
          {title}
        </p>
        <p className="mt-2 text-muted">{line}</p>
      </div>
      {state === "picked" && (
        <ul className="mt-4 space-y-2">
          {picked.map((t, i) => (
            <m.li
              key={`${i}${t}`}
              initial={{ opacity: 0, x: -14 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.15 + i * 0.1 }}
              className="flex items-center gap-2 text-sm font-medium"
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent">
                <Check
                  aria-hidden="true"
                  className="h-3 w-3"
                  strokeWidth={3.5}
                />
              </span>
              <span className="truncate">{t}</span>
            </m.li>
          ))}
        </ul>
      )}
      {state !== "loading" && (
        <div className="mt-auto space-y-1 pt-3">
          <button
            type="button"
            onClick={onStart}
            className="btn-primary btn-lg w-full"
          >
            Get started for free
          </button>
          {state === "none" && country && (
            <button
              type="button"
              onClick={onAnywhere}
              className="min-h-[44px] w-full text-sm font-medium underline underline-offset-4"
            >
              Look anywhere
            </button>
          )}
        </div>
      )}
    </m.div>
  );
}

/** A number that counts up to what it is. Read aloud, it is only ever the real one. */
export function Count({ to }: { to: number }) {
  const still = useStill();
  const [n, setN] = useState(still ? to : Math.round(to * 0.9));
  useEffect(() => {
    if (still) return setN(to);
    const run = animate(Math.round(to * 0.9), to, {
      duration: 1.4,
      ease: "easeOut",
      onUpdate: (v) => setN(Math.round(v)),
    });
    return () => run.stop();
  }, [to, still]);
  return (
    <>
      <span aria-hidden="true" className="tabular-nums">
        {n.toLocaleString("en")}
      </span>
      <span className="sr-only">{to.toLocaleString("en")}</span>
    </>
  );
}
