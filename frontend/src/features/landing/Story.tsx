import { Check, FileText, Reply } from "lucide-react";
import { AnimatePresence, useMotionValueEvent, useScroll } from "motion/react";
import * as m from "motion/react-m";
import { useRef, useState } from "react";

import { ExampleTag, JOBS, Mark } from "./Mockups";
import { BIG, EASE, Rise, useStill } from "./motion";

const STEPS = [
  ["Add your CV", "We read it, you check it."],
  ["Say what you want", "Role, place, pay. Mark what is a must."],
  ["We apply every day", "Clear fits go out. Unsure ones wait for you."],
  ["You hear back", "Invitations and replies, sorted in one place."],
] as const;

const SCENES = [CvScene, WantScene, ApplyScene, ReplyScene];

/** How it works, told by scrolling: the words stay put while the picture beside them changes. */
export function Story() {
  const still = useStill();
  const track = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({
    target: track,
    offset: ["start start", "end end"],
  });
  const [at, setAt] = useState(0);
  useMotionValueEvent(scrollYProgress, "change", (v) =>
    setAt(
      Math.max(0, Math.min(STEPS.length - 1, Math.floor(v * STEPS.length))),
    ),
  );
  const Scene = SCENES[at];
  const jump = (i: number) => {
    const el = track.current;
    if (!el) return;
    const room = el.offsetHeight - window.innerHeight;
    window.scrollTo({
      top: el.offsetTop + (room * (i + 0.5)) / STEPS.length,
      behavior: still ? "auto" : "smooth",
    });
  };
  return (
    <section
      id="how"
      ref={track}
      aria-labelledby="how-h"
      className="relative h-[330vh] bg-surface"
    >
      <div className="sticky top-0 flex h-screen items-center pt-[4.25rem] [height:100svh]">
        <div className="mx-auto grid w-full max-w-6xl items-center gap-6 px-4 sm:px-6 lg:grid-cols-2 lg:gap-16">
          <div>
            <h2 id="how-h" className={BIG}>
              <Rise>Set it up once.</Rise>
            </h2>
            <ol className="mt-5 lg:mt-10">
              {STEPS.map(([title, line], i) => (
                <li key={title}>
                  <button
                    type="button"
                    onClick={() => jump(i)}
                    aria-current={i === at ? "step" : undefined}
                    className={`flex w-full gap-5 py-2 text-left transition-opacity duration-500 lg:py-3 ${i === at ? "" : "opacity-60 hover:opacity-100"}`}
                  >
                    <span className="relative w-1 shrink-0 overflow-hidden rounded-full bg-line">
                      <span
                        className={`absolute inset-0 origin-top bg-accent transition-transform duration-700 ${i <= at ? "scale-y-100" : "scale-y-0"}`}
                      />
                    </span>
                    <span>
                      <span className="block text-lg font-semibold tracking-tight sm:text-2xl">
                        {title}
                      </span>
                      <span
                        className={`text-ink/75 lg:block ${i === at ? "block" : "sr-only lg:not-sr-only"}`}
                      >
                        {line}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
          <div
            aria-hidden="true"
            className="relative order-first h-[36svh] max-lg:[@media(max-height:700px)]:h-[31svh] overflow-hidden rounded-[2rem] bg-canvas lg:order-none lg:h-[33rem]"
          >
            <span className="absolute right-4 top-4 z-10">
              <ExampleTag />
            </span>
            <AnimatePresence initial={false}>
              <m.div
                key={at}
                className="absolute inset-0 flex items-center justify-center p-5 sm:p-8"
                initial={{ opacity: 0, y: 50 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -50 }}
                transition={{ duration: 0.55, ease: EASE }}
              >
                <div className="flex w-full justify-center max-lg:scale-[0.7] max-lg:[@media(max-height:700px)]:scale-[0.54]">
                  <Scene />
                </div>
              </m.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
}

const pop = (i: number, base = 0.25) => ({
  initial: { opacity: 0, scale: 0.8, y: 14 },
  animate: { opacity: 1, scale: 1, y: 0 },
  transition: {
    type: "spring" as const,
    stiffness: 260,
    damping: 20,
    delay: base + i * 0.13,
  },
});

function CvScene() {
  return (
    <div className="flex w-full max-w-sm flex-col items-center gap-6">
      <div className="relative w-56 overflow-hidden rounded-3xl bg-surface p-6 shadow-lift">
        <FileText className="h-7 w-7" />
        <p className="mt-3 font-semibold">Your CV</p>
        {[90, 70, 82, 55].map((w) => (
          <span
            key={w}
            className="mt-2.5 block h-2 rounded-full bg-line"
            style={{ width: `${w}%` }}
          />
        ))}
        <m.span
          className="absolute inset-x-0 h-20 bg-gradient-to-b from-transparent to-accent/30"
          initial={{ top: "-40%" }}
          animate={{ top: "110%" }}
          transition={{ duration: 1.3, ease: "easeInOut", delay: 0.2 }}
        />
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {["Product Designer", "5 years", "Figma", "User research"].map(
          (x, i) => (
            <m.span
              key={x}
              {...pop(i, 0.7)}
              className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-surface"
            >
              {x}
            </m.span>
          ),
        )}
      </div>
    </div>
  );
}

function WantScene() {
  const rows = [
    ["Role", "Product Designer", true],
    ["Place", "Anywhere in Africa", true],
    ["Style", "Remote", false],
    ["Pay", "₦800,000 a month", false],
  ] as const;
  return (
    <ul className="w-full max-w-md space-y-3">
      {rows.map(([k, v, must], i) => (
        <m.li
          key={k}
          {...pop(i, 0.1)}
          className="flex items-center gap-4 rounded-2xl bg-surface px-5 py-4 shadow-card"
        >
          <span className="w-12 text-sm text-muted">{k}</span>
          <span className="min-w-0 flex-1 truncate font-semibold">{v}</span>
          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold ${must ? "bg-ink text-surface" : "bg-accent-soft"}`}
          >
            {must ? "Must" : "Nice"}
          </span>
        </m.li>
      ))}
    </ul>
  );
}

function ApplyScene() {
  return (
    <ul className="w-full max-w-md space-y-3">
      {JOBS.map((j, i) => (
        <m.li
          key={j.at}
          {...pop(i, 0.1)}
          className="flex items-center gap-4 rounded-2xl bg-surface p-3.5 pr-5 shadow-card"
        >
          <Mark name={j.at} tint={j.tint} small />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{j.role}</span>
            <span className="block text-sm text-muted">{j.at}</span>
          </span>
          {i < 3 ? (
            <m.span
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              transition={{
                type: "spring",
                stiffness: 300,
                damping: 16,
                delay: 0.7 + i * 0.3,
              }}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-white"
            >
              <Check className="h-4 w-4" strokeWidth={3} />
            </m.span>
          ) : (
            <span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900">
              Your call
            </span>
          )}
        </m.li>
      ))}
    </ul>
  );
}

function ReplyScene() {
  const news = [
    ["Lumen Health", "Invited to interview"],
    ["Northwind", "Sent you a test"],
    ["Farmlane", "Asked for a call"],
  ];
  return (
    <div className="relative h-72 w-full max-w-sm">
      {news.map(([who, what], i) => (
        <m.div
          key={who}
          className="absolute inset-x-0 flex items-center gap-4 rounded-3xl bg-surface p-5 shadow-lift"
          style={{ top: i * 88, zIndex: i }}
          initial={{ opacity: 0, y: 120, rotate: i % 2 ? 5 : -5 }}
          animate={{ opacity: 1, y: 0, rotate: i % 2 ? 1.5 : -1.5 }}
          transition={{
            type: "spring",
            stiffness: 170,
            damping: 17,
            delay: 0.15 + i * 0.28,
          }}
        >
          <span
            className={`flex h-11 w-11 items-center justify-center rounded-2xl text-white ${i === 0 ? "bg-glow" : "bg-ink"}`}
          >
            <Reply className="h-5 w-5" />
          </span>
          <span>
            <span className="block font-semibold">{who}</span>
            <span className="block text-sm text-muted">{what}</span>
          </span>
        </m.div>
      ))}
    </div>
  );
}
