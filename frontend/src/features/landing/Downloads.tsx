import { Link } from "react-router-dom";

import auto from "./media/app-auto.webp";
import home from "./media/app-home.webp";
import saved from "./media/app-saved.webp";
import {
  ANDROID_DOWNLOAD_URL,
  MAC_ARM_DOWNLOAD_URL,
  MAC_INTEL_DOWNLOAD_URL,
  TAURI_MAC_DOWNLOAD_URL,
  TAURI_WINDOWS_DOWNLOAD_URL,
  WINDOWS_DOWNLOAD_URL,
} from "./downloadLinks";
import { BIG } from "./motion";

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
        <Phones />
      </div>
    </section>
  );
}

/** The real phone app, with an example account: one phone in front and one either side of it. */
function Phones() {
  const phone =
    "w-[42%] max-w-[13.5rem] rounded-t-[1.6rem] border-[5px] border-b-0 border-ink bg-ink sm:rounded-t-[2.2rem] sm:border-[7px] sm:border-b-0";
  return (
    <figure className="mt-10 self-end lg:mt-0">
      <div className="relative flex h-[17rem] justify-center sm:h-[24rem]">
        <img
          src={auto}
          alt=""
          loading="lazy"
          width={600}
          height={1298}
          className={`absolute left-0 top-12 h-auto ${phone}`}
        />
        <img
          src={saved}
          alt=""
          loading="lazy"
          width={600}
          height={1298}
          className={`absolute right-0 top-12 h-auto ${phone}`}
        />
        <img
          src={home}
          alt="The phone app: a job to pass on or apply to, with your day so far above it"
          loading="lazy"
          width={600}
          height={1298}
          className={`relative h-max shadow-lift ${phone}`}
        />
        <figcaption className="absolute bottom-3 right-1/2 z-10 translate-x-1/2 rounded-full bg-surface px-3 py-1 text-xs font-medium text-muted shadow-lift">
          Example account
        </figcaption>
      </div>
    </figure>
  );
}
