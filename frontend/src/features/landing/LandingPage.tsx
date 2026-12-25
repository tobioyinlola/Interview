import { useQuery } from "@tanstack/react-query";
import {
  domAnimation,
  LazyMotion,
  MotionConfig,
  useReducedMotion,
  useScroll,
  useTransform,
  type MotionValue,
} from "motion/react";
import * as m from "motion/react-m";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { useIntroPreview } from "../founder/api";
import { Clips, Tour } from "./Clips";
import { Downloads } from "./Downloads";
import { Features } from "./Features";
import { Hero } from "./Hero";
import { Wordmark } from "./Logo";
import { BIG, Rise, Still, useStill } from "./motion";
import { PlanCards, type Plans } from "./PlanCards";
import { Story } from "./Story";

const usePlans = () =>
  useQuery<Plans>({
    queryKey: ["plans"],
    staleTime: 600_000,
    queryFn: () => apiFetch<Plans>("/api/plans"),
  });

const PROMISE =
  "Employers get the exact CV you uploaded. Every note comes from your real experience. Nothing is made up. Pause or stop at any time.";

export function LandingPage() {
  const plans = usePlans().data;
  const intro = useIntroPreview("", "").data;
  const showPlans = plans?.plans_enabled === true && plans.prices.length > 0;
  const [touring, setTouring] = useState(false);
  const watch = useCallback(() => setTouring(true), []);
  const calm = useReducedMotion() === true;
  const [chosen, setChosen] = useState<boolean | null>(null);
  const still = chosen ?? calm;
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion={still ? "always" : "never"}>
        <Still.Provider value={still}>
          <div className="min-h-screen bg-canvas text-ink">
            <a
              href="#main"
              className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2"
            >
              Skip to content
            </a>
            <Header showPlans={showPlans} />
            <main id="main">
              <Hero
                free={showPlans ? plans.free_daily_applications : undefined}
                onWatch={watch}
                onStill={() => setChosen(!still)}
              />
              <Story />
              <Clips onWatch={watch} />
              <Features
                founderOpen={!intro || intro.open}
                invite={
                  showPlans
                    ? {
                        friends: plans.referrals_per_reward,
                        credits: plans.referral_reward_credits,
                      }
                    : undefined
                }
              />
              <Vow />
              {showPlans && <PlanCards plans={plans} />}
              <Questions plans={showPlans ? plans : undefined} />
              <Downloads />
              <Last />
            </main>
            <Footer />
            <PhoneAction />
          </div>
          <Tour open={touring} onClose={() => setTouring(false)} />
        </Still.Provider>
      </MotionConfig>
    </LazyMotion>
  );
}

function Header({ showPlans }: { showPlans: boolean }) {
  return (
    <header className="pt-[max(1rem,env(safe-area-inset-top))]">
      <nav
        aria-label="Main"
        className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6"
      >
        <Link to="/" aria-label="InterviewMeet home">
          <Wordmark collapseOnTiny />
        </Link>
        <div className="hidden items-center gap-7 text-sm text-muted md:flex">
          <a href="#how" className="hover:text-ink">
            How it works
          </a>
          <a href="#features" className="hover:text-ink">
            Features
          </a>
          <Link to="/founders" className="hover:text-ink">
            Reach a founder
          </Link>
          {showPlans && (
            <a href="#plans" className="hover:text-ink">
              Plans
            </a>
          )}
          <a href="#download" className="hover:text-ink">
            Download
          </a>
        </div>
        <div className="flex items-center gap-1">
          <Link
            to="/login"
            className="inline-flex min-h-[44px] items-center px-3 text-sm font-medium hover:text-muted"
          >
            Sign in
          </Link>
          <Link to="/signup" className="btn-primary whitespace-nowrap">
            Get started
          </Link>
        </div>
      </nav>
    </header>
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
            "What does it cost?",
            `Up to ${plans.free_daily_applications} applications a day are free. After that, each one uses 1 credit, up to ${plans.max_daily_applications} a day.`,
          ],
        ]
      : []),
    [
      "Can I stop?",
      "Yes, at any time. You can also delete your account and everything in it from Settings.",
    ],
  ];
  return (
    <section
      aria-labelledby="faq-h"
      className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:px-6 sm:py-20 lg:grid-cols-[1fr_1.4fr]"
    >
      <h2 id="faq-h" className={BIG}>
        <Rise>Good</Rise> <Rise delay={0.1}>questions.</Rise>
      </h2>
      <div className="divide-y divide-line-strong border-y border-line-strong">
        {all.map(([q, a]) => (
          <details key={q} className="group">
            <summary className="flex min-h-[4.5rem] cursor-pointer list-none items-center justify-between gap-4 text-lg font-semibold tracking-tight sm:text-xl [&::-webkit-details-marker]:hidden">
              {q}
              <span
                aria-hidden="true"
                className="text-2xl font-normal transition-transform duration-300 group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <p className="max-w-xl pb-6 text-lg text-muted">{a}</p>
          </details>
        ))}
      </div>
    </section>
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
            <Rise>Start today.</Rise>
          </h2>
          <Link
            to="/signup"
            className="btn btn-lg mt-10 bg-surface !px-9 text-ink hover:bg-canvas"
          >
            Get started free
          </Link>
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-4 text-sm text-muted max-md:pb-24 sm:px-6">
      <span>© 2026 InterviewMeet</span>
      <nav aria-label="Footer" className="flex flex-wrap gap-x-6">
        <Link className="py-3 hover:text-ink" to="/founders">
          Reach a founder
        </Link>
        <Link className="py-3 hover:text-ink" to="/terms">
          Terms
        </Link>
        <Link className="py-3 hover:text-ink" to="/privacy">
          Privacy
        </Link>
      </nav>
    </footer>
  );
}

/** On a phone, the way in stays in reach once the first one has scrolled away. */
function PhoneAction() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const look = () => {
      const left =
        document.documentElement.scrollHeight - window.innerHeight - scrollY;
      setShow(scrollY > window.innerHeight * 0.9 && left > 700);
    };
    look();
    window.addEventListener("scroll", look, { passive: true });
    return () => window.removeEventListener("scroll", look);
  }, []);
  if (!show) return null;
  return (
    <div className="fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 flex justify-center md:hidden">
      <Link to="/signup" className="btn-primary btn-lg !px-8 shadow-lift">
        Get started free
      </Link>
    </div>
  );
}
