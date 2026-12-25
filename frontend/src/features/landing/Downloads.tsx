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
      className="mx-auto max-w-6xl scroll-mt-6 px-4 py-10 sm:py-14 sm:px-6"
    >
      <div className="card !rounded-[2rem] sm:p-12">
        <h2 id="download-h" className={BIG}>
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
              <strong>Mac, macOS 14.2 or later:</strong> drag RoleQuiver to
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
