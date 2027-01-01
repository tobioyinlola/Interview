import { Check } from "lucide-react";
import { AnimatePresence, useInView } from "motion/react";
import * as m from "motion/react-m";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import {
  ANDROID_DOWNLOAD_URL,
  MAC_ARM_DOWNLOAD_URL,
  MAC_INTEL_DOWNLOAD_URL,
  TAURI_MAC_DOWNLOAD_URL,
  TAURI_WINDOWS_DOWNLOAD_URL,
  WINDOWS_DOWNLOAD_URL,
} from "./downloadLinks";
import { Wordmark } from "./Logo";
import { BIG, EASE, useStill } from "./motion";
import { styleOf, useOpenJobs } from "./openJobs";

export function Downloads() {
  return (
    <section
      id="download"
      aria-labelledby="download-h"
      className="mx-auto max-w-6xl scroll-mt-16 px-4 py-10 sm:py-14 sm:px-6"
    >
      <div className="card grid overflow-hidden !rounded-[2rem] !pb-0 sm:!px-12 sm:!pt-12 lg:grid-cols-[1.1fr_1fr] lg:gap-10">
        <div className="lg:pb-12">
          <h2 id="download-h" className={BIG}>
            Your job hunt, in your pocket.
          </h2>
          <p className="mt-2 text-muted">
            Swipe right on a job and we apply. Free on Android, Windows and Mac.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap lg:flex-col lg:items-start xl:flex-row">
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
          <p className="mt-4 text-sm text-muted">
            On an iPhone? It works in your browser.{" "}
            <Link to="/signup" className="font-medium text-ink underline">
              Get started for free
            </Link>
          </p>
          <details className="mt-3 text-sm text-muted">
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
                <strong>Mac, macOS 14.2 or later:</strong> drag RoleQuiver to
                Applications, then right-click it and choose Open the first
                time. Apple menu, About This Mac: &ldquo;Apple M&rdquo; means
                Apple silicon, otherwise get{" "}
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
        <Phone />
      </div>
    </section>
  );
}

/** The phone app's own gesture, with jobs that are really open: one goes right, the next comes up. */
function Phone() {
  const still = useStill();
  const jobs = useOpenJobs("", "").data?.jobs ?? [];
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const seen = useInView(box, { amount: 0.4 });
  useEffect(() => {
    if (still || !seen) return;
    const t = setInterval(() => setAt((n) => n + 1), 2600);
    return () => clearInterval(t);
  }, [still, seen]);
  const job = jobs.length ? jobs[at % jobs.length] : undefined;
  return (
    <div
      ref={box}
      aria-hidden="true"
      className="relative mt-10 flex h-[23rem] justify-center self-end overflow-hidden lg:mt-0 lg:h-[27rem]"
    >
      <div className="absolute bottom-[-12%] h-[50%] w-[62%] rounded-[50%] bg-glow opacity-70 blur-[50px]" />
      <div className="relative h-[34rem] w-[16.5rem] rounded-[2.6rem] border-[8px] border-ink bg-canvas p-4 pt-9 shadow-lift">
        <span className="absolute left-1/2 top-2.5 h-5 w-20 -translate-x-1/2 rounded-full bg-ink" />
        <Wordmark className="h-3.5" />
        <div className="relative mt-4 h-[15.5rem]">
          <AnimatePresence initial={false}>
            <m.div
              key={at}
              className="absolute inset-0 flex flex-col rounded-3xl bg-surface p-5 shadow-lift"
              initial={{ scale: 0.9, y: 16, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ x: 260, rotate: 14, opacity: 0 }}
              transition={{ duration: 0.5, ease: EASE }}
            >
              {job ? (
                <>
                  <p className="truncate text-sm text-muted">{job.company}</p>
                  <p className="mt-1 line-clamp-3 text-xl font-semibold leading-tight tracking-tight">
                    {job.title}
                  </p>
                  <p className="mt-2 truncate text-sm text-muted">
                    {job.place ?? styleOf(job)}
                  </p>
                </>
              ) : (
                <p className="text-xl font-semibold leading-tight tracking-tight">
                  Swipe right and we apply.
                </p>
              )}
              <span className="mt-auto flex h-11 items-center justify-center gap-2 rounded-full bg-accent text-sm font-semibold">
                <Check className="h-4 w-4" strokeWidth={3} /> Apply
              </span>
            </m.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
