import { Link } from "react-router-dom";

import { Wordmark } from "./Logo";
import { Cite, HeroDevice, PhoneMock, Waveform, Window } from "./Mockups";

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

const FEATURES = [
  {
    n: "01",
    title: "Company research",
    body: "Add a company and a job link. A cited brief is ready before you interview: every fact shows its source, and anything without one is dropped.",
  },
  {
    n: "02",
    title: "Live answer outlines",
    body: "When your partner asks a question on Google Meet, the question appears as it is spoken and a full answer streams in seconds. It stays put until the next real question.",
  },
  {
    n: "03",
    title: "Grounded in your CV",
    body: "Your own stories come only from your CV, company facts only from the brief, and a full sample answer fills the rest. A check flags any number or name that is in neither.",
  },
  {
    n: "04",
    title: "Live captions",
    body: "Your partner's words are captioned from the shared Meet tab. Add your microphone to capture your own answers too.",
  },
  {
    n: "05",
    title: "Scored review",
    body: "After the call, each answer is scored on structure, specificity, impact, relevance and pace, with the exact fixes.",
  },
  {
    n: "06",
    title: "Gap finder",
    body: "See which questions your CV could not answer, so you know what to add before the real interview.",
  },
];

const STEPS = [
  {
    n: "01",
    title: "Prepare",
    body: "Upload your CV and add the company and role you are interviewing for. We build the brief.",
  },
  {
    n: "02",
    title: "Interview on Meet",
    body: "Join a Google Meet with a friend, share the Meet tab with audio, and answer their questions as outlines appear.",
  },
  {
    n: "03",
    title: "Review",
    body: "Read the transcript, the scores and the fixes, then run it again.",
  },
];

const PRINCIPLES = [
  {
    big: "0",
    label:
      "audio recordings stored. Audio is relayed, transcribed and discarded.",
  },
  {
    big: "100%",
    label: "of brief facts cite a source. Uncited facts are dropped.",
  },
  {
    big: "1",
    label:
      "rule: your partner knows the assistant is on, and you agree to that when you sign up.",
  },
];

function Heading({ eyebrow, a, b }: { eyebrow: string; a: string; b: string }) {
  return (
    <div className="text-center">
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted">
        {eyebrow}
      </p>
      <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-5xl">
        {a} <em className="text-muted">{b}</em>
      </h2>
    </div>
  );
}

export function LandingPage() {
  return (
    <div className="min-h-screen bg-canvas text-ink">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>

      <header className="px-4 pt-4 sm:px-6">
        <nav
          aria-label="Main"
          className="mx-auto flex max-w-5xl items-center justify-between py-3"
        >
          <Link to="/" aria-label="InterviewMeet home">
            <Wordmark collapseOnTiny />
          </Link>
          <div className="hidden items-center gap-7 text-sm text-muted md:flex">
            <a href="#features" className="hover:text-ink">
              Features
            </a>
            <a href="#how" className="hover:text-ink">
              How it works
            </a>
            <a href="#principles" className="hover:text-ink">
              Principles
            </a>
            <a href="#download" className="hover:text-ink">
              Download
            </a>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/login"
              className="px-3 py-2 text-sm font-medium hover:text-accent-dark"
            >
              Sign in
            </Link>
            <Link
              to="/signup"
              className="rounded-full bg-ink px-4 py-2 text-sm font-medium text-surface hover:bg-ink/90"
            >
              Get started
            </Link>
          </div>
        </nav>
      </header>

      <main id="main">
        {/* Hero */}
        <section className="mx-auto max-w-5xl px-4 pb-16 pt-16 text-center sm:px-6 sm:pt-24">
          <span className="inline-flex items-center gap-2 rounded-full bg-accent-soft px-4 py-1.5 text-sm font-medium text-accent-dark">
            ✦ Interview on Google Meet
          </span>
          <h1 className="mx-auto mt-6 max-w-3xl text-4xl font-semibold leading-[1.08] tracking-tight sm:text-6xl">
            Ace every interview,{" "}
            <em className="text-muted">answer with confidence</em>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg text-muted">
            Rehearse on a real Meet call with a friend. InterviewMeet listens to
            the questions and drafts answer outlines from your CV and a cited
            company brief, then scores the session so you walk in calm,
            rehearsed and ready.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              to="/signup"
              className="w-full rounded-full bg-ink px-7 py-3.5 font-medium text-surface shadow-card hover:bg-ink/90 sm:w-auto"
            >
              Get started
            </Link>
            <a
              href="#how"
              className="w-full rounded-xl bg-surface px-7 py-3.5 font-medium shadow-card hover:shadow-lift sm:w-auto"
            >
              See how it works
            </a>
          </div>
          <p className="mt-4 text-sm">
            <a
              href="#download"
              className="font-medium text-accent-dark hover:underline"
            >
              Download the Windows app
            </a>
          </p>
          <p className="mt-3 text-sm text-muted">
            Sign up with Google or just your email. For mock interviews with a
            partner who knows it is on.
          </p>
          <div className="mt-14 grid items-end gap-8 lg:grid-cols-[1fr_auto]">
            <HeroDevice />
            <div className="hidden lg:block">
              <PhoneMock />
            </div>
          </div>
        </section>

        {/* The desktop app */}
        <section
          id="download"
          aria-labelledby="download-h"
          className="mx-auto max-w-5xl px-4 pb-16 sm:px-6"
        >
          <div className="rounded-3xl bg-gradient-to-br from-ink via-ink to-accent-dark p-6 text-surface shadow-lift sm:p-10">
            <div className="grid items-center gap-8 md:grid-cols-[1fr_auto]">
              <div>
                <h2
                  id="download-h"
                  className="text-2xl font-semibold tracking-tight sm:text-3xl"
                >
                  Get the desktop app
                </h2>
                <p className="mt-3 max-w-xl text-surface/80">
                  It hears the interviewer from Meet, Zoom or Teams without
                  picking a browser tab. Everything else works exactly as it
                  does on the website, and it updates itself.
                </p>
                <ul className="mt-4 space-y-1 text-sm text-surface/80">
                  <li>
                    For Windows 10 and 11, and Macs on macOS 14.2 or later.
                  </li>
                  <li>
                    Windows may show a &ldquo;protected your PC&rdquo; notice
                    while we finish signing the app. Choose{" "}
                    <strong>More info</strong>, then <strong>Run anyway</strong>
                    .
                  </li>
                  <li>
                    On a Mac, open the downloaded file, drag InterviewMeet to
                    Applications, then{" "}
                    <strong>right-click it and choose Open</strong> the first
                    time. Not sure which Mac you have? Apple menu, About This
                    Mac: &ldquo;Apple M&rdquo; means Apple silicon, otherwise
                    Intel.
                  </li>
                  <li>
                    On Android, open the downloaded file and allow installs from
                    your browser if asked. Android may call the app
                    &ldquo;unknown&rdquo; until it is on Google Play.
                  </li>
                </ul>
              </div>
              <div className="flex flex-col items-start gap-2 md:items-end">
                <a
                  href={WINDOWS_DOWNLOAD_URL}
                  rel="noopener"
                  className="btn btn-lg bg-surface text-ink hover:bg-canvas"
                >
                  Download for Windows
                </a>
                <a
                  href={MAC_ARM_DOWNLOAD_URL}
                  rel="noopener"
                  className="btn btn-lg bg-surface/15 text-surface hover:bg-surface/25"
                >
                  Download for Mac (Apple silicon)
                </a>
                <a
                  href={ANDROID_DOWNLOAD_URL}
                  rel="noopener"
                  className="btn btn-lg bg-surface/15 text-surface hover:bg-surface/25"
                >
                  Download for Android
                </a>
                <a
                  href={MAC_INTEL_DOWNLOAD_URL}
                  rel="noopener"
                  className="text-sm text-surface/80 underline hover:text-surface"
                >
                  Mac with an Intel chip
                </a>
                <span className="text-xs text-surface/70">
                  Free &middot; about 100 MB
                </span>
                <p className="mt-2 text-sm text-surface/80">
                  New desktop app (beta):{" "}
                  <a
                    href={TAURI_WINDOWS_DOWNLOAD_URL}
                    rel="noopener"
                    className="underline hover:text-surface"
                  >
                    Windows
                  </a>
                  {" · "}
                  <a
                    href={TAURI_MAC_DOWNLOAD_URL}
                    rel="noopener"
                    className="underline hover:text-surface"
                  >
                    Mac (Apple silicon)
                  </a>
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Principles in place of logos and statistics */}
        <section id="principles" className="bg-canvas py-16">
          <div className="mx-auto max-w-5xl px-4 sm:px-6">
            <p className="text-center font-mono text-xs uppercase tracking-[0.2em] text-muted">
              Built around
            </p>
            <div className="mt-8 grid gap-4 sm:grid-cols-3">
              {PRINCIPLES.map((p) => (
                <div
                  key={p.big}
                  className="rounded-2xl bg-surface p-6 text-center shadow-card"
                >
                  <div className="text-4xl font-semibold tracking-tight">
                    {p.big}
                  </div>
                  <p className="mt-2 text-sm text-muted">{p.label}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="mx-auto max-w-5xl px-4 py-20 sm:px-6">
          <Heading
            eyebrow="Features"
            a="Everything you need,"
            b="nothing you don't."
          />
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <article
                key={f.n}
                className="rounded-2xl bg-surface p-6 shadow-card"
              >
                <p className="font-mono text-[11px] uppercase tracking-wider text-muted">
                  Feature {f.n}
                </p>
                <p
                  aria-hidden="true"
                  className="mt-3 text-6xl font-semibold text-line"
                >
                  {f.n}
                </p>
                <h3 className="mt-3 font-semibold">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  {f.body}
                </p>
              </article>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="mx-auto max-w-3xl px-4 py-20 sm:px-6">
          <Heading
            eyebrow="How it works"
            a="Three steps,"
            b="one interview loop."
          />
          <ol className="mt-12 space-y-8">
            {STEPS.map((s, i) => (
              <li key={s.n} className="relative flex gap-5">
                {i < STEPS.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="absolute left-[19px] top-11 h-[calc(100%-1rem)] w-px bg-line"
                  />
                )}
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-semibold text-surface">
                  {s.n}
                </span>
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-wider text-muted">
                    Step {s.n}
                  </p>
                  <h3 className="text-xl font-semibold">{s.title}</h3>
                  <p className="mt-1 text-muted">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* Product */}
        <section className="mx-auto max-w-5xl px-4 py-20 sm:px-6">
          <Heading
            eyebrow="The product"
            a="A studio for your"
            b="best answers."
          />
          <div className="mt-12 grid gap-4 lg:grid-cols-[1.3fr_1fr]">
            <Window title="Company brief">
              <p className="text-lg font-semibold">What they do</p>
              <ul className="mt-3 space-y-2 text-sm">
                <li>
                  A statement drawn from the company&apos;s own site.
                  <Cite>source 1</Cite>
                </li>
                <li>
                  Something from the job posting you linked.
                  <Cite>source 2</Cite>
                </li>
                <li className="text-muted">Recent news: Not found</li>
              </ul>
              <p className="mt-4 text-xs text-muted">
                Empty sections say so. Nothing is filled in without a source.
              </p>
            </Window>
            <div className="grid gap-4">
              <Window title="Live session">
                <p className="text-sm font-medium">
                  &ldquo;Why do you want to work here?&rdquo;
                </p>
                <Waveform className="mt-3" />
              </Window>
              <Window title="Review">
                <p className="text-sm font-medium">
                  Overall: strong, with one structural note.
                </p>
                <p className="mt-2 text-xs text-muted">
                  Scores and fixes for every answer, plus the full transcript.
                </p>
              </Window>
            </div>
          </div>
        </section>

        {/* Mock interviews, openly */}
        <section className="mx-auto max-w-3xl px-4 py-12 text-center sm:px-6">
          <Heading
            eyebrow="Mock interviews, openly"
            a="Made for rehearsal,"
            b="not for hiding."
          />
          <p className="mt-6 text-muted">
            InterviewMeet is for mock interviews with a friend who knows the
            assistant is on, and you agree to that when you sign up. There is no
            feature to hide it, and none will be added. Use it to prepare, then
            walk into the real interview on your own words.
          </p>
        </section>

        {/* Call to action */}
        <section className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
          <div className="rounded-[28px] bg-ink px-6 py-16 text-center text-surface shadow-lift sm:px-12">
            <h2 className="text-4xl font-semibold tracking-tight sm:text-6xl">
              Your next interview{" "}
              <em className="text-surface/60">starts here.</em>
            </h2>
            <p className="mx-auto mt-5 max-w-xl text-surface/80">
              Create your account, upload your CV and add a company, and run
              your first interview session.
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Link
                to="/signup"
                className="w-full rounded-xl bg-surface px-7 py-3.5 font-medium text-ink hover:bg-canvas sm:w-auto"
              >
                Get started →
              </Link>
              <a
                href="#features"
                className="w-full rounded-xl bg-surface/10 px-7 py-3.5 font-medium text-surface hover:bg-surface/20 sm:w-auto"
              >
                See features
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-surface">
        <div className="mx-auto grid max-w-5xl gap-10 px-4 py-14 sm:grid-cols-[1.4fr_1fr_1fr] sm:px-6">
          <div>
            <Wordmark />
            <p className="mt-4 max-w-xs text-sm text-muted">
              A quiet studio for mock interviews, built around consent and your
              own words.
            </p>
          </div>
          <div>
            <p className="font-mono text-xs uppercase tracking-wider text-muted">
              Product
            </p>
            <ul className="mt-4 space-y-3 text-sm">
              <li>
                <a href="#features">Features</a>
              </li>
              <li>
                <a href="#how">How it works</a>
              </li>
              <li>
                <Link to="/signup">Create account</Link>
              </li>
              <li>
                <Link to="/login">Sign in</Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="font-mono text-xs uppercase tracking-wider text-muted">
              Legal
            </p>
            <ul className="mt-4 space-y-3 text-sm">
              <li>
                <Link to="/terms">Terms</Link>
              </li>
              <li>
                <Link to="/privacy">Privacy</Link>
              </li>
            </ul>
          </div>
        </div>
        <div className="mx-auto max-w-5xl px-4 py-8 text-xs text-muted sm:px-6">
          © 2026 InterviewMeet
        </div>
      </footer>
    </div>
  );
}
