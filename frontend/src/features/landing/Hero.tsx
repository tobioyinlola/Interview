import { Check, Download, Pause, Play } from "lucide-react";
import { AnimatePresence, useScroll, useTransform } from "motion/react";
import * as m from "motion/react-m";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { ANDROID_DOWNLOAD_URL } from "./downloadLinks";
import { ExampleTag, JOBS, Mark, type Job } from "./Mockups";
import { EASE, Rise, useStill } from "./motion";

const CHECKS = ["Your role", "Where you can work", "Your pay"];
const DONE = CHECKS.length + 1; // the step at which the application has gone
const STEP_MS = 620;

const second = "btn btn-lg bg-surface !px-7 text-ink hover:bg-accent-soft";

/** Roles drifting past behind the match being made. */
const LANES = [
  [
    "Product Designer",
    "Data Analyst",
    "Nurse",
    "Backend Engineer",
    "Accountant",
  ],
  [
    "Marketing Lead",
    "Teacher",
    "UX Researcher",
    "Sales Manager",
    "Project Manager",
  ],
  [
    "Support Lead",
    "Copywriter",
    "Mechanical Engineer",
    "Recruiter",
    "Designer",
  ],
];

export function Hero({
  free,
  days,
  onWatch,
  onStill,
}: {
  free?: number;
  days?: number;
  onWatch: () => void;
  onStill: () => void;
}) {
  const still = useStill();
  const stage = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: stage,
    offset: ["start end", "center center"],
  });
  const rotateX = useTransform(scrollYProgress, [0, 1], [22, 0]);
  const scale = useTransform(scrollYProgress, [0, 1], [0.9, 1]);
  return (
    <section className="overflow-hidden pb-16 pt-10 sm:pb-24 sm:pt-16">
      <div className="mx-auto max-w-6xl px-4 text-center sm:px-6">
        <h1 className="text-[clamp(1.9rem,10.3vw,3.4rem)] font-semibold leading-[1.02] tracking-[-0.045em] sm:text-7xl lg:text-[6.2rem]">
          <Rise>Wake up to jobs</Rise>{" "}
          <Rise delay={0.12} className="text-muted">
            already applied for.
          </Rise>
        </h1>
        <m.div
          initial={still ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.35, ease: EASE }}
        >
          <p className="mx-auto mt-6 max-w-lg text-lg text-muted sm:text-xl">
            Add your CV once. We hunt every day, apply to the roles that fit,
            and show you proof of every one.
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link to="/signup" className="btn-primary btn-lg !px-8">
              Get started for free
            </Link>
            {/Android/i.test(navigator.userAgent) ? (
              <a href={ANDROID_DOWNLOAD_URL} rel="noopener" className={second}>
                <Download className="h-4 w-4" aria-hidden="true" />
                Get the app
              </a>
            ) : (
              <Link to="/#download" className={second}>
                <Download className="h-4 w-4" aria-hidden="true" />
                Get the app
              </Link>
            )}
          </div>
          <p className="mt-4 text-sm text-muted">
            {free
              ? `${free} applications a day, free${days ? ` for ${days} days` : ""}. `
              : ""}
            No card needed.
          </p>
          <button
            type="button"
            onClick={onWatch}
            className="mt-2 inline-flex min-h-[44px] items-center gap-2 font-medium underline underline-offset-4"
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            Watch the tour
          </button>
        </m.div>
      </div>

      <div
        ref={stage}
        className="relative mx-auto mt-6 max-w-6xl px-4 [perspective:1400px] sm:mt-8 sm:px-6"
      >
        <m.div
          style={still ? undefined : { rotateX, scale }}
          className="relative origin-bottom"
        >
          <Matching />
        </m.div>
        <button
          type="button"
          onClick={onStill}
          className="absolute bottom-3 right-7 flex h-11 w-11 items-center justify-center rounded-full bg-surface/15 text-surface hover:bg-surface/25 sm:bottom-5 sm:right-11"
          aria-label={still ? "Play the animations" : "Pause the animations"}
        >
          {still ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
        </button>
      </div>
    </section>
  );
}

/** The product in one picture: roles stream past, one is held against your rules, and it goes. */
function Matching() {
  const still = useStill();
  const [tick, setTick] = useState(0);
  const beats = DONE + 3; // a pause on the finished one, then the next
  useEffect(() => {
    if (still) return;
    const t = setInterval(() => setTick((n) => n + 1), STEP_MS);
    return () => clearInterval(t);
  }, [still]);
  const round = Math.floor(tick / beats);
  const step = still ? DONE : tick % beats;
  const job = JOBS[round % JOBS.length];
  const sent = still ? 3 : (round % 3) + (step >= DONE ? 1 : 0);
  return (
    <div
      aria-hidden="true"
      className="relative h-[30rem] overflow-hidden rounded-[2rem] bg-ink text-surface sm:h-[35rem] sm:rounded-[2.75rem]"
    >
      <m.div
        className="absolute -bottom-1/2 left-[5%] h-[85%] w-[90%] rounded-[50%] bg-glow blur-[90px]"
        animate={
          still ? { opacity: 0.7 } : { opacity: step >= DONE ? 0.95 : 0.55 }
        }
        transition={{ duration: 0.7 }}
      />
      <div className="absolute inset-x-0 top-[13%] space-y-4 sm:space-y-6">
        {LANES.map((lane, i) => (
          <Lane key={i} roles={lane} back={i % 2 === 1} />
        ))}
      </div>
      <div className="absolute left-5 right-5 top-5 flex items-center justify-between sm:left-8 sm:right-8 sm:top-7">
        <ExampleTag dark />
        <span className="flex items-center gap-3 text-sm font-medium">
          <span className="flex gap-1.5">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className={`h-1.5 w-7 rounded-full transition-colors duration-500 ${i < sent ? "bg-surface" : "bg-surface/25"}`}
              />
            ))}
          </span>
          {sent} sent today
        </span>
      </div>
      <div className="absolute inset-0 flex items-center justify-center px-5 pt-6">
        <AnimatePresence initial={false}>
          <MatchCard key={round} job={job} step={step} />
        </AnimatePresence>
      </div>
      <Note
        show={still || (tick > beats && step >= 2)}
        className="left-[5%] top-[62%] hidden lg:flex"
        title="Lumen Health"
        line="Invited to interview"
      />
      <Note
        show={still || (tick > beats * 2 && step >= 3)}
        className="right-[5%] top-[24%] hidden lg:flex"
        title="Amara, co-founder"
        line="Replied to your note"
      />
    </div>
  );
}

function Lane({ roles, back }: { roles: string[]; back: boolean }) {
  const still = useStill();
  const twice = [...roles, ...roles];
  return (
    <div
      className="flex w-max gap-4 whitespace-nowrap text-3xl font-semibold tracking-tight text-surface/[0.13] motion-safe:animate-lane sm:gap-7 sm:text-6xl"
      style={{
        animationDirection: back ? "reverse" : "normal",
        animationPlayState: still ? "paused" : "running",
      }}
    >
      {twice.map((r, i) => (
        <span key={i}>{r}</span>
      ))}
    </div>
  );
}

function MatchCard({ job, step }: { job: Job; step: number }) {
  const gone = step >= DONE;
  return (
    <m.div
      className="absolute w-[calc(100%-2.5rem)] max-w-[23rem] rounded-[1.9rem] bg-surface p-6 text-ink shadow-lift"
      initial={{ y: 380, rotate: 5, opacity: 0 }}
      animate={{ y: 0, rotate: 0, opacity: 1 }}
      exit={{ y: -420, rotate: -7, opacity: 0 }}
      transition={{ type: "spring", stiffness: 150, damping: 21 }}
    >
      <div className="flex items-center gap-4">
        <Mark name={job.at} tint={job.tint} />
        <div className="min-w-0">
          <p className="truncate text-xl font-semibold tracking-tight">
            {job.role}
          </p>
          <p className="text-sm text-muted">
            {job.at} · {job.place}
          </p>
        </div>
      </div>
      <ul className="mt-5 space-y-3">
        {CHECKS.map((c, i) => (
          <li key={c} className="flex items-center gap-3 font-medium">
            <span
              className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors duration-300 ${step > i ? "bg-emerald-600 text-white" : "bg-accent-soft text-transparent"}`}
            >
              <Check className="h-3.5 w-3.5" strokeWidth={3} />
            </span>
            <span
              className={`transition-opacity duration-300 ${step > i ? "" : "opacity-40"}`}
            >
              {c}
            </span>
          </li>
        ))}
      </ul>
      <div className="relative mt-6 flex h-[3.25rem] items-center justify-center overflow-hidden rounded-full bg-accent-soft font-semibold">
        <m.span
          className="absolute inset-0 origin-left bg-accent"
          initial={false}
          animate={{ scaleX: Math.min((step + 1) / DONE, 1) }}
          transition={{ duration: 0.6, ease: EASE }}
        />
        <span className={`relative flex items-center gap-2`}>
          {gone && <Check className="h-4 w-4" strokeWidth={3} />}
          {gone ? "Applied" : "Checking"}
        </span>
      </div>
    </m.div>
  );
}

function Note({
  show,
  title,
  line,
  className,
}: {
  show: boolean;
  title: string;
  line: string;
  className: string;
}) {
  return (
    <m.div
      className={`absolute items-center gap-3 rounded-2xl bg-surface/95 py-3 pl-3 pr-5 text-ink shadow-lift ${className}`}
      initial={false}
      animate={
        show
          ? { opacity: 1, scale: 1, y: 0 }
          : { opacity: 0, scale: 0.85, y: 24 }
      }
      transition={{ type: "spring", stiffness: 220, damping: 20 }}
    >
      <span className="h-9 w-9 rounded-full bg-glow" />
      <span>
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-sm text-muted">{line}</span>
      </span>
    </m.div>
  );
}
