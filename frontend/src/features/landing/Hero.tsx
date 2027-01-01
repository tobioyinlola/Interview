import { Download, Pause, Play } from "lucide-react";
import { useScroll, useTransform } from "motion/react";
import * as m from "motion/react-m";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";

import { ANDROID_DOWNLOAD_URL } from "./downloadLinks";
import { Film } from "./Film";
import { EASE, Rise, useStill } from "./motion";
import { useOpenJobs } from "./openJobs";
import { Count, TryIt } from "./TryIt";

const second = "btn btn-lg bg-surface !px-7 text-ink hover:bg-accent-soft";

/** Kinds of work, drifting past behind the jobs. */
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
  ["Support Lead", "Copywriter", "Mechanical Engineer", "Recruiter", "Driver"],
];

export function Hero({ free, days }: { free?: number; days?: number }) {
  const still = useStill();
  const stage = useRef<HTMLDivElement>(null);
  const all = useOpenJobs("", "").data;
  const { scrollYProgress } = useScroll({
    target: stage,
    offset: ["start end", "start 0.35"],
  });
  const rotateX = useTransform(scrollYProgress, [0, 1], [14, 0]);
  const scale = useTransform(scrollYProgress, [0, 1], [0.94, 1]);
  return (
    <section
      aria-label="Start here"
      className="overflow-hidden pb-6 pt-8 sm:pb-8 sm:pt-12"
    >
      <div className="mx-auto max-w-6xl px-4 text-center sm:px-6">
        <p className="mb-5 flex min-h-9 justify-center sm:mb-7">
          {all && all.open > 0 && (
            <m.span
              initial={still ? false : { opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              className="inline-flex items-center gap-2.5 rounded-full bg-surface px-4 py-2 text-sm font-medium"
            >
              <span aria-hidden="true" className="relative flex h-2 w-2">
                {!still && (
                  <span className="absolute inset-0 animate-ping rounded-full bg-emerald-600 opacity-60" />
                )}
                <span className="h-2 w-2 rounded-full bg-emerald-600" />
              </span>
              <span>
                <Count to={all.open} /> jobs open right now
              </span>
            </m.span>
          )}
        </p>
        <h1 className="text-[clamp(1.9rem,10.3vw,3.4rem)] font-semibold leading-[1.02] tracking-[-0.045em] sm:text-7xl lg:text-[6.2rem]">
          <Rise>We find the jobs</Rise>{" "}
          <Rise delay={0.12} className="text-muted">
            and apply for you.
          </Rise>
        </h1>
        <m.div
          initial={still ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.35, ease: EASE }}
        >
          <p className="mx-auto mt-6 max-w-lg text-lg text-muted sm:text-xl">
            Add your CV and say what you want. We search every day and apply to
            the roles that fit.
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
        </m.div>
      </div>

      <div
        ref={stage}
        id="film"
        className="mx-auto mt-10 max-w-6xl scroll-mt-20 px-4 [perspective:1400px] sm:mt-12 sm:px-6"
      >
        <m.div
          style={still ? undefined : { rotateX, scale }}
          className="origin-bottom overflow-hidden rounded-[2rem] bg-ink text-surface sm:rounded-[2.75rem]"
        >
          <Film />
        </m.div>
      </div>
    </section>
  );
}

/** Their turn, right after the film: real jobs to sort. */
export function Turn({ onStill }: { onStill: () => void }) {
  const still = useStill();
  const [picks, setPicks] = useState(0);
  return (
    <div
      id="try"
      className="mx-auto max-w-6xl scroll-mt-20 px-4 pb-16 sm:px-6 sm:pb-24"
    >
      <m.section
        aria-labelledby="try-h"
        initial={still ? false : { opacity: 0, y: 60 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.15 }}
        transition={{ duration: 0.8, ease: EASE }}
        className="relative overflow-hidden rounded-[2rem] bg-ink text-surface sm:rounded-[2.75rem]"
      >
        <m.div
          aria-hidden="true"
          className="absolute -bottom-1/2 left-[5%] h-[85%] w-[90%] rounded-[50%] bg-glow blur-[90px]"
          initial={{ opacity: 0.55 }}
          // it glows brighter with every job they pick
          animate={{ opacity: Math.min(0.55 + picks * 0.15, 1) }}
          transition={{ duration: 0.7 }}
        />
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-[8%] hidden space-y-8 sm:block"
        >
          {LANES.map((lane, i) => (
            <Lane key={i} roles={lane} back={i % 2 === 1} />
          ))}
        </div>
        <TryIt onPick={() => setPicks((n) => n + 1)} />
        <button
          type="button"
          onClick={onStill}
          className="absolute bottom-4 left-5 flex h-11 w-11 items-center justify-center rounded-full bg-surface/15 text-surface hover:bg-surface/25 lg:bottom-5"
          aria-label={still ? "Play the animations" : "Pause the animations"}
        >
          {still ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
        </button>
      </m.section>
    </div>
  );
}

function Lane({ roles, back }: { roles: string[]; back: boolean }) {
  const still = useStill();
  const twice = [...roles, ...roles];
  return (
    <div
      className="flex w-max gap-7 whitespace-nowrap text-6xl font-semibold tracking-tight text-surface/[0.05] motion-safe:animate-lane"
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
