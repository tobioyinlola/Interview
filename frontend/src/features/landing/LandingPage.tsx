import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";

import { apiFetch } from "../../api/client";
import type { components } from "../../api/schema";
import { useIntroPreview } from "../founder/api";
import { credits, each, firstCurrency, money } from "../plans/money";
import { Wordmark } from "./Logo";
import {
  AnswerArt,
  ApplicationsMock,
  FounderNoteArt,
  JobCardMock,
} from "./Mockups";

/** The installers live on one fixed release ("desktop-latest") that every desktop build refreshes, so
 *  these addresses never depend on which build is newest. The file names are fixed in
 *  desktop/electron-builder.yml. */
const DOWNLOADS =
  "https://github.com/tobioyinlola/Interview/releases/download/desktop-latest";
export const WINDOWS_DOWNLOAD_URL = `${DOWNLOADS}/InterviewMeet-Setup.exe`;

export const MAC_ARM_DOWNLOAD_URL = `${DOWNLOADS}/InterviewMeet-mac-arm64.dmg`;
export const MAC_INTEL_DOWNLOAD_URL = `${DOWNLOADS}/InterviewMeet-mac-x64.dmg`;
/** The new desktop app (Tauri) is a beta: it has its own fixed pre-release so it never touches the
 *  Electron downloads above or what installed apps update from. */
const TAURI_DOWNLOADS =
  "https://github.com/tobioyinlola/Interview/releases/download/tauri-latest";
export const TAURI_WINDOWS_DOWNLOAD_URL = `${TAURI_DOWNLOADS}/InterviewMeet-Tauri-Setup.exe`;
export const TAURI_MAC_DOWNLOAD_URL = `${TAURI_DOWNLOADS}/InterviewMeet-Tauri-mac-arm64.dmg`;
/** The Android app lives on its own fixed release so a new desktop release never hides it. */
export const ANDROID_DOWNLOAD_URL =
  "https://github.com/tobioyinlola/Interview/releases/download/android-latest/InterviewMeet-android.apk";

type Plans = components["schemas"]["PlansOut"];

const usePlans = () =>
  useQuery<Plans>({
    queryKey: ["plans"],
    staleTime: 600_000,
    queryFn: () => apiFetch<Plans>("/api/plans"),
  });

const STEPS = [
  ["Add your CV", "We read it, you check it."],
  ["Say what you want", "Role, place, pay. Mark what is a must."],
  ["We apply every day", "Clear fits go out. Unsure ones wait for you."],
];

const PROMISES = [
  ["Your CV, untouched", "Employers get the exact file you uploaded."],
  ["Nothing made up", "Every note is written from your real experience."],
  ["You stay in charge", "Pause or stop at any time."],
];

const BIG = "text-3xl font-semibold tracking-tight sm:text-5xl";

export function LandingPage() {
  const plans = usePlans().data;
  const intro = useIntroPreview("", "").data;
  const showPlans = plans?.plans_enabled === true && plans.prices.length > 0;
  return (
    <div className="min-h-screen bg-canvas text-ink">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>

      <header className="pt-[max(1rem,env(safe-area-inset-top))]">
        <nav
          aria-label="Main"
          className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3 sm:px-6"
        >
          <Link to="/" aria-label="InterviewMeet home">
            <Wordmark collapseOnTiny />
          </Link>
          <div className="hidden items-center gap-7 text-sm text-muted md:flex">
            <a href="#how" className="hover:text-ink">
              How it works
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

      <main id="main">
        <section className="mx-auto grid max-w-5xl items-center gap-12 px-4 pb-20 pt-12 sm:px-6 sm:pt-20 lg:grid-cols-[1.05fr_1fr] [&>*]:min-w-0">
          <div>
            <h1 className="text-[2.5rem] font-semibold leading-[1.04] tracking-tight max-[350px]:text-[2.1rem] sm:text-6xl lg:text-[3.4rem]">
              We find the jobs{" "}
              <em className="block text-muted">and apply for you.</em>
            </h1>
            <p className="mt-5 max-w-md text-lg text-muted">
              Add your CV and say what you want. We search every day and apply
              to the roles that fit.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link to="/signup" className="btn-primary btn-lg !px-7">
                Get started free
              </Link>
              <a
                href="#how"
                className="btn btn-lg bg-surface !px-7 text-ink hover:bg-accent-soft"
              >
                How it works
              </a>
            </div>
            <p className="mt-4 text-sm text-muted">
              {showPlans &&
                `${plans.free_daily_applications} applications a day, free. `}
              No card needed.
            </p>
          </div>
          <ApplicationsMock />
        </section>

        <section
          id="how"
          aria-labelledby="how-h"
          className="mx-auto max-w-5xl scroll-mt-6 px-4 py-10 sm:py-14 sm:px-6"
        >
          <h2 id="how-h" className={BIG}>
            Set it up once.
          </h2>
          <ol className="mt-8 grid gap-4 md:grid-cols-3">
            {STEPS.map(([title, line], i) => (
              <li key={title} className="card sm:p-7">
                <span
                  aria-hidden="true"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-ink text-sm font-semibold text-surface"
                >
                  {i + 1}
                </span>
                <h3 className="mt-8 text-xl font-semibold tracking-tight">
                  {title}
                </h3>
                <p className="mt-1 text-muted">{line}</p>
              </li>
            ))}
          </ol>
        </section>

        <section
          aria-labelledby="more-h"
          className="mx-auto max-w-5xl px-4 py-10 sm:py-14 sm:px-6"
        >
          <h2 id="more-h" className={BIG}>
            Three ways in.
          </h2>
          <div className="mt-8 grid gap-4 md:grid-cols-2">
            <article className="grid items-center gap-8 overflow-hidden rounded-3xl bg-ink p-6 text-surface sm:p-10 md:col-span-2 md:grid-cols-2">
              <div>
                <h3 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                  Auto-Apply
                </h3>
                <p className="mt-2 max-w-sm text-surface/75">
                  New roles every day, matched to your rules. See why each one
                  fits, what was sent, and who replied.
                </p>
                <Link
                  to="/signup"
                  className="btn btn-lg mt-6 bg-surface text-ink hover:bg-canvas"
                >
                  Start applying
                </Link>
              </div>
              <JobCardMock />
            </article>

            <article className="card flex flex-col sm:p-8">
              <div className="flex items-center gap-3">
                <h3 className="text-2xl font-semibold tracking-tight">
                  Reach a founder
                </h3>
                {intro && !intro.open && (
                  <span className="rounded-full bg-accent-soft px-2.5 py-1 text-xs font-medium">
                    Opening soon
                  </span>
                )}
              </div>
              <p className="mt-2 text-muted">
                One free introduction a week to a startup that suits you,
                written from your CV. You send it.
              </p>
              <FounderNoteArt />
              <Link
                to="/founders"
                className="btn-secondary btn-lg mt-6 self-start"
              >
                See who fits
              </Link>
            </article>

            <article className="card flex flex-col sm:p-8">
              <h3 className="text-2xl font-semibold tracking-tight">
                Interview practice
              </h3>
              <p className="mt-2 text-muted">
                Rehearse on a real call with a partner who knows the assistant
                is on. Get answers from your CV, then a score.
              </p>
              <AnswerArt />
              <Link
                to="/signup"
                className="btn-secondary btn-lg mt-6 self-start"
              >
                Start practising
              </Link>
            </article>
          </div>
        </section>

        {showPlans && <PlanCards plans={plans} />}

        <section
          aria-label="What we promise"
          className="mx-auto max-w-5xl px-4 py-10 sm:py-14 sm:px-6"
        >
          <ul className="grid gap-8 sm:grid-cols-3">
            {PROMISES.map(([title, line]) => (
              <li key={title}>
                <p className="text-lg font-semibold tracking-tight">{title}</p>
                <p className="mt-1 text-muted">{line}</p>
              </li>
            ))}
          </ul>
        </section>

        <Downloads />

        <section className="mx-auto max-w-5xl px-4 py-10 sm:py-14 sm:px-6">
          <div className="rounded-3xl bg-ink px-6 py-16 text-center text-surface sm:py-20">
            <h2 className="text-4xl font-semibold tracking-tight sm:text-6xl">
              Start today.
            </h2>
            <Link
              to="/signup"
              className="btn btn-lg mt-8 bg-surface !px-8 text-ink hover:bg-canvas"
            >
              Get started free
            </Link>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-8 gap-y-3 px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-4 text-sm text-muted sm:px-6">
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
    </div>
  );
}

/** Free and credits, at the server's own prices: naira in Nigeria, dollars elsewhere. */
function PlanCards({ plans }: { plans: Plans }) {
  const currency = firstCurrency(plans);
  const offers = plans.prices.find((p) => p.currency === currency)!.offers;
  const [first, ...longer] = offers;
  return (
    <section
      id="plans"
      aria-labelledby="plans-h"
      className="mx-auto max-w-5xl scroll-mt-6 px-4 py-10 sm:py-14 sm:px-6"
    >
      <h2 id="plans-h" className={BIG}>
        Free to start.
      </h2>
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <article className="card flex flex-col sm:p-8">
          <h3 className="font-semibold">Free</h3>
          <p className="mt-3 text-4xl font-semibold tracking-tight">
            {money(0, currency)}
          </p>
          <p className="mt-4 text-muted">
            Up to {plans.free_daily_applications} applications a day.
          </p>
          <Link
            to="/signup"
            className="btn-secondary btn-lg mt-8 w-full md:mt-auto"
          >
            Get started
          </Link>
        </article>
        <article className="flex flex-col rounded-3xl bg-ink p-5 text-surface sm:p-8">
          <h3 className="font-semibold">Credits</h3>
          <p className="mt-3 text-4xl font-semibold tracking-tight">
            {money(first.amount, currency)}{" "}
            <span className="text-base font-normal tracking-normal text-surface/70">
              for {credits(first.credits)}
            </span>
          </p>
          <p className="mt-4 text-surface/75">
            1 credit sends 1 application, up to {plans.max_daily_applications} a
            day. Nothing sent, nothing used. Credits don&apos;t expire.
          </p>
          {longer.length > 0 && (
            <ul className="mt-5 divide-y divide-surface/15 border-t border-surface/15 text-sm">
              {longer.map((o) => (
                <li key={o.credits} className="flex justify-between py-3">
                  <span>{credits(o.credits)}</span>
                  <span>
                    {money(o.amount, currency)}
                    <span className="text-surface/70">
                      {" "}
                      · {each(o, currency)} each
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {plans.payments_enabled ? (
            <Link
              to="/signup"
              className="btn btn-lg mt-8 w-full bg-surface text-ink hover:bg-canvas"
            >
              Get credits
            </Link>
          ) : (
            <p className="mt-8 flex min-h-[52px] items-center justify-center rounded-full bg-surface/15 font-semibold">
              Opening soon
            </p>
          )}
        </article>
      </div>
      <p className="mt-5 text-center text-muted">
        Invite {plans.referrals_per_reward} friends who start applying, get{" "}
        {credits(plans.referral_reward_credits)} free.
      </p>
    </section>
  );
}

function Downloads() {
  return (
    <section
      id="download"
      aria-labelledby="download-h"
      className="mx-auto max-w-5xl scroll-mt-6 px-4 py-10 sm:py-14 sm:px-6"
    >
      <div className="card sm:p-10">
        <h2
          id="download-h"
          className="text-2xl font-semibold tracking-tight sm:text-3xl"
        >
          Take it with you.
        </h2>
        <p className="mt-2 text-muted">
          Free apps for your phone and computer.
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <a
            href={ANDROID_DOWNLOAD_URL}
            rel="noopener"
            className="btn-primary btn-lg"
          >
            Download for Android
          </a>
          <a
            href={WINDOWS_DOWNLOAD_URL}
            rel="noopener"
            className="btn-secondary btn-lg"
          >
            Download for Windows
          </a>
          <a
            href={MAC_ARM_DOWNLOAD_URL}
            rel="noopener"
            className="btn-secondary btn-lg"
          >
            Download for Mac (Apple silicon)
          </a>
        </div>
        <details className="mt-5 text-sm text-muted">
          <summary className="inline-flex min-h-[44px] cursor-pointer items-center font-medium text-ink underline">
            Installing and other versions
          </summary>
          <ul className="mt-2 max-w-2xl space-y-2">
            <li>
              <strong>Android:</strong> open the downloaded file and allow
              installs from your browser if asked. Android may call the app
              &ldquo;unknown&rdquo; until it is on Google Play.
            </li>
            <li>
              <strong>Windows 10 and 11:</strong> if you see &ldquo;protected
              your PC&rdquo;, choose More info, then Run anyway.
            </li>
            <li>
              <strong>Mac, macOS 14.2 or later:</strong> drag InterviewMeet to
              Applications, then right-click it and choose Open the first time.
              Apple menu, About This Mac: &ldquo;Apple M&rdquo; means Apple
              silicon, otherwise get{" "}
              <a
                href={MAC_INTEL_DOWNLOAD_URL}
                rel="noopener"
                className="text-ink underline"
              >
                Mac with an Intel chip
              </a>
              .
            </li>
            <li>
              <strong>New desktop app (beta):</strong>{" "}
              <a
                href={TAURI_WINDOWS_DOWNLOAD_URL}
                rel="noopener"
                className="text-ink underline"
              >
                Windows
              </a>
              {" · "}
              <a
                href={TAURI_MAC_DOWNLOAD_URL}
                rel="noopener"
                className="text-ink underline"
              >
                Mac (Apple silicon)
              </a>
            </li>
          </ul>
        </details>
      </div>
    </section>
  );
}
