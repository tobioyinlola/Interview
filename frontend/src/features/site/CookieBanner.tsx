import { Link, useLocation } from "react-router-dom";

import { browserSaysNo } from "../../analytics/client";
import {
  chooseCookies,
  useAskedAgain,
  useCookieChoice,
} from "../../analytics/consent";
import { isNativeApp } from "../../app/native";

/** Never over a live interview, and not for staff. */
const QUIET = /^\/(admin|session)(\/|$)/;

/** Asks a new visitor to the website about cookies. It covers nothing they need, saying no is as easy
 *  as saying yes, and nothing optional runs before they answer. */
export function CookieBanner() {
  const { pathname } = useLocation();
  const choice = useCookieChoice();
  const again = useAskedAgain();
  if (isNativeApp() || QUIET.test(pathname)) return null;
  // a browser that already says "do not track" has answered; they can still open this themselves
  const said = browserSaysNo();
  if (!again && (choice || said)) return null;
  return (
    <section
      aria-labelledby="cookies-h"
      className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-[55] rounded-[1.75rem] bg-ink p-5 text-surface shadow-lift sm:left-6 sm:right-auto sm:max-w-sm sm:p-6"
    >
      <h2 id="cookies-h" className="text-lg font-semibold tracking-tight">
        Can we use cookies?
      </h2>
      <p className="mt-1.5 text-sm leading-relaxed text-[#C4C4CA]">
        {said
          ? "Your browser asks sites not to track you, so optional cookies stay off here."
          : "Some keep RoleQuiver working. With your OK, others show us what people use, so we can improve it. No adverts."}{" "}
        <Link to="/cookies" className="text-surface underline">
          Cookie policy
        </Link>
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        {said ? (
          <button
            type="button"
            className="btn col-span-2 bg-surface text-ink"
            onClick={() => chooseCookies("needed")}
          >
            OK
          </button>
        ) : (
          (
            [
              ["needed", "Decline"],
              ["all", "Accept"],
            ] as const
          ).map(([c, label]) => (
            <button
              key={c}
              type="button"
              aria-pressed={again ? choice === c : undefined}
              className="btn bg-surface text-ink hover:bg-line"
              onClick={() => chooseCookies(c)}
            >
              {label}
            </button>
          ))
        )}
      </div>
    </section>
  );
}
