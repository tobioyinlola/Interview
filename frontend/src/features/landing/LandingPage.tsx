import {
  AnimatePresence,
  domMax,
  LazyMotion,
  MotionConfig,
  useReducedMotion,
  useScroll,
  useTransform,
  type MotionValue,
} from "motion/react";
import * as m from "motion/react-m";
import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";

import { useIntroPreview } from "../founder/api";
import { type Plans, usePublicPlans } from "../site/plans";
import { SiteFooter, SiteHeader, SkipLink } from "../site/Site";
import { Downloads } from "./Downloads";
import { Features } from "./Features";
import { Free } from "./Free";
import { Hero, Turn } from "./Hero";
import { BIG, EASE, Rise, Still, useStill } from "./motion";
import { Story } from "./Story";
import { Why } from "./Why";

/** Goes to the part of the page a link asked for ("/#free"). Some parts arrive late and push down
 *  what is under them, so it goes there once more then, unless the person has already moved on. */
function useJump(ready: unknown) {
  const { hash, key } = useLocation();
  const moved = useRef("");
  useEffect(() => {
    if (!hash || moved.current === key) return;
    document.getElementById(hash.slice(1))?.scrollIntoView?.();
    const stop = () => (moved.current = key);
    const own = ["wheel", "touchmove", "keydown", "pointerdown"];
    own.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    return () => own.forEach((e) => window.removeEventListener(e, stop));
  }, [hash, key, ready]);
}

const PROMISE =
  "Employers get the exact CV you uploaded. Every note comes from your real experience. Nothing is made up. Pause or stop at any time.";

export function LandingPage() {
  const plans = usePublicPlans();
  useJump(plans);
  const intro = useIntroPreview("", "").data;
  const calm = useReducedMotion() === true;
  const [chosen, setChosen] = useState<boolean | null>(null);
  const still = chosen ?? calm;
  return (
    <LazyMotion features={domMax} strict>
      <MotionConfig reducedMotion={still ? "always" : "never"}>
        <Still.Provider value={still}>
          <div className="min-h-screen bg-canvas text-ink">
            <SkipLink />
            <Progress />
            <SiteHeader />
            <main id="main">
              <Hero
                free={plans?.free_daily_applications}
                days={plans?.free_application_days}
              />
              <Turn onStill={() => setChosen(!still)} />
              <Why />
              <Story />
              <Features
                founderOpen={!intro || intro.open}
                invite={
                  plans
                    ? {
                        friends: plans.referrals_per_reward,
                        applications: plans.referral_reward_credits,
                      }
                    : undefined
                }
              />
              <Vow />
              <Free plans={plans} />
              <Questions plans={plans} />
              <Downloads />
              <Last />
            </main>
            <SiteFooter />
          </div>
        </Still.Provider>
      </MotionConfig>
    </LazyMotion>
  );
}

/** What we promise, read out word by word as the page moves. */
function Vow() {
  const ref = useRef<HTMLParagraphElement>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start 0.85", "end 0.5"],
  });
  const words = PROMISE.split(" ");
  return (
    <section
      aria-label="What we promise"
      className="mx-auto max-w-5xl px-4 py-16 sm:px-6 sm:py-32"
    >
      <p
        ref={ref}
        className="text-3xl font-semibold leading-[1.2] tracking-tight sm:text-6xl sm:leading-[1.12]"
      >
        {words.map((w, i) => (
          <Word key={i} at={i / words.length} progress={scrollYProgress}>
            {w}
          </Word>
        ))}
      </p>
      <Link to="/signup" className="btn-primary btn-lg mt-10 !px-8 sm:mt-14">
        Get started for free
      </Link>
    </section>
  );
}

function Word({
  children,
  at,
  progress,
}: {
  children: string;
  at: number;
  progress: MotionValue<number>;
}) {
  const still = useStill();
  const opacity = useTransform(progress, [at, at + 0.08], [0.18, 1]);
  return <m.span style={still ? undefined : { opacity }}>{children} </m.span>;
}

function Questions({ plans }: { plans?: Plans }) {
  const all = [
    [
      "Where do the jobs come from?",
      "Public job boards and employers' own career pages. We never touch your LinkedIn or Indeed account.",
    ],
    [
      "Will it make things up about me?",
      "No. Notes and answers use only what is in your CV and what you tell us.",
    ],
    [
      "What if a form asks something new?",
      "That application waits for you. You answer, and it carries on.",
    ],
    ...(plans
      ? [
          [
            "Is it really free?",
            `${plans.free_application_days ? "To start, yes" : "Yes"}. Up to ${plans.free_daily_applications} applications a day are free${plans.free_application_days ? ` for ${plans.free_application_days} days, from the day you sign up` : ""}, with no card.`,
          ],
        ]
      : []),
    [
      "Can it help during an interview?",
      "Yes, where the interviewer allows AI help. It listens, and brings up ideas from your own CV while you talk. You can rehearse with a friend first.",
    ],
    [
      "Can I stop?",
      "Yes, at any time. You can also delete your account and everything in it from Settings.",
    ],
  ];
  return (
    <section
      id="questions"
      aria-labelledby="faq-h"
      className="mx-auto grid scroll-mt-16 max-w-6xl gap-8 px-4 py-12 sm:px-6 sm:py-20 lg:grid-cols-[1fr_1.4fr]"
    >
      <h2 id="faq-h" className={BIG}>
        <Rise>Good</Rise> <Rise delay={0.1}>questions.</Rise>
      </h2>
      <div className="divide-y divide-line-strong border-y border-line-strong">
        {all.map(([q, a]) => (
          <Question key={q} q={q}>
            {a}
          </Question>
        ))}
        <p className="py-6 text-muted">
          Something else?{" "}
          <Link to="/contact" className="font-medium text-ink underline">
            Contact us
          </Link>
        </p>
      </div>
    </section>
  );
}

function Question({ q, children }: { q: string; children: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div>
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="flex min-h-[4.5rem] w-full items-center justify-between gap-4 text-left text-lg font-semibold tracking-tight sm:text-xl"
        >
          {q}
          <m.span
            aria-hidden="true"
            className="text-2xl font-normal"
            initial={false}
            animate={{ rotate: open ? 45 : 0 }}
            transition={{ duration: 0.3 }}
          >
            +
          </m.span>
        </button>
      </h3>
      <div id={id}>
        <AnimatePresence initial={false}>
          {open && (
            <m.div
              className="overflow-hidden"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.4, ease: EASE }}
            >
              <p className="max-w-xl pb-6 text-lg text-muted">{children}</p>
            </m.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

/** How far down the page they are: a thin line along the top. */
function Progress() {
  const { scrollYProgress } = useScroll();
  return (
    <m.div
      aria-hidden="true"
      style={{ scaleX: scrollYProgress }}
      className="fixed inset-x-0 top-0 z-40 h-[3px] origin-left bg-accent"
    />
  );
}

function Last() {
  const ref = useRef<HTMLDivElement>(null);
  const still = useStill();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "end end"],
  });
  const y = useTransform(scrollYProgress, [0, 1], ["70%", "0%"]);
  return (
    <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
      <div
        ref={ref}
        className="relative overflow-hidden rounded-[2rem] bg-ink px-6 py-24 text-center text-surface sm:rounded-[2.75rem] sm:py-40"
      >
        <m.div
          style={still ? undefined : { y }}
          className="absolute inset-x-[5%] -bottom-1/3 h-[80%] rounded-[50%] bg-glow blur-[80px]"
        />
        <div className="relative">
          <h2 className="text-5xl font-semibold leading-none tracking-[-0.045em] sm:text-8xl">
            <Rise>Your next role</Rise>
            <Rise delay={0.1}>won&apos;t wait.</Rise>
          </h2>
          <p className="mx-auto mt-6 max-w-md text-lg text-surface/85">
            Set up today and we start looking today. Free, with no card.
          </p>
          <div className="mt-9 flex flex-col justify-center gap-3 sm:flex-row">
            <Link to="/signup" className="btn-primary btn-lg !px-9">
              Get started for free
            </Link>
            <Link
              to="/#download"
              className="btn btn-lg bg-surface !px-7 text-ink hover:bg-canvas"
            >
              Get the app
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
