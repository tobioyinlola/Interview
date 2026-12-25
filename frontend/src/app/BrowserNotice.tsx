import { Link } from "react-router-dom";

import { ANDROID_DOWNLOAD_URL } from "../features/landing/downloadLinks";

const onAndroid = (ua = navigator.userAgent) => /Android/i.test(ua);
const onIphone = (ua = navigator.userAgent) => /iPhone|iPad|iPod/i.test(ua);

/** In place of a live interview, in a browser that cannot hear the call. The rest of the app works
 *  there, so this says only what this part needs. */
export function BrowserNotice() {
  const android = onAndroid();
  return (
    <main className="page-narrow">
      <h1 className="text-3xl font-semibold tracking-tight">
        {android
          ? "Interviews need the app"
          : "Interviews need Chrome or Edge on a computer"}
      </h1>
      <p className="max-w-xl text-muted">
        {android
          ? "A phone browser cannot listen to your call. The RoleQuiver app can."
          : onIphone()
            ? "A phone browser cannot listen to your call. The iPhone app is coming. Everything else works here."
            : "Other browsers cannot listen to your call. Everything else works here."}
      </p>
      <div className="flex flex-wrap gap-2">
        {android && (
          <a
            href={ANDROID_DOWNLOAD_URL}
            rel="noopener"
            className="btn-primary btn-lg"
          >
            Download for Android
          </a>
        )}
        <Link to="/sessions" className="btn-secondary btn-lg">
          Past interviews
        </Link>
      </div>
    </main>
  );
}
