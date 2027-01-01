import { Menu, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";

import { askAboutCookies } from "../../analytics/consent";
import { useMe } from "../../api/hooks";
import { isNativeApp } from "../../app/native";
import { useIntroPreview } from "../founder/api";
import { PublicShell } from "../../ui/PublicShell";
import { Wordmark } from "../landing/Logo";

/** Places on the home page. Someone signed in has no home page to go to: "/" is their dashboard. */
const HOME: [string, string][] = [
  ["/#try", "Try it"],
  ["/#how", "How it works"],
  ["/#features", "Features"],
  ["/#download", "Download"],
];

/** The top of every page of the website. It stays in reach, and on a phone the links open below. */
export function SiteHeader() {
  const { data: me } = useMe();
  // in the menu only once people can use it: until then it leads to a page with nothing to do
  const founders = useIntroPreview("", "").data?.open || me?.founder_intro;
  const links: [string, string][] = [
    ...(me ? [] : HOME),
    ...(founders
      ? ([["/founders", "Reach a founder"]] as [string, string][])
      : []),
    ["/contact", "Contact"],
  ];
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const { key } = useLocation();
  useEffect(() => setOpen(false), [key]);
  useEffect(() => {
    if (!open) return;
    const wide = window.matchMedia?.("(min-width: 1024px)");
    const close = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      close();
      button.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    wide?.addEventListener?.("change", close);
    document.body.style.overflow = "hidden"; // the page behind stays where it is
    return () => {
      document.removeEventListener("keydown", onKey);
      wide?.removeEventListener?.("change", close);
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <header
      className={`sticky top-0 z-30 pt-[env(safe-area-inset-top)] ${open ? "bg-canvas" : "bg-canvas/85 backdrop-blur-lg"}`}
    >
      <nav
        aria-label="Main"
        className="mx-auto flex h-[4.25rem] max-w-6xl items-center justify-between gap-4 px-4 sm:px-6"
      >
        <Link
          to="/"
          aria-label="RoleQuiver home"
          className="inline-flex min-h-[44px] items-center"
        >
          <Wordmark collapseOnTiny />
        </Link>
        <div className="hidden items-center text-sm text-muted lg:flex">
          {links.map(([to, name]) => (
            <Link
              key={to}
              to={to}
              className="inline-flex min-h-[44px] items-center px-3.5 hover:text-ink"
            >
              {name}
            </Link>
          ))}
        </div>
        <div className="flex items-center gap-1">
          {me ? (
            <Link to="/dashboard" className="btn-primary whitespace-nowrap">
              Open RoleQuiver
            </Link>
          ) : (
            <>
              <Link
                to="/login"
                className="hidden min-h-[44px] items-center whitespace-nowrap px-3 text-sm font-medium hover:text-muted sm:inline-flex"
              >
                Sign in
              </Link>
              <Link to="/signup" className="btn-primary whitespace-nowrap">
                <span className="sm:hidden">Start free</span>
                <span className="max-sm:hidden">Get started for free</span>
              </Link>
            </>
          )}
          <button
            ref={button}
            type="button"
            aria-expanded={open}
            aria-controls="site-menu"
            aria-label={open ? "Close the menu" : "Open the menu"}
            onClick={() => setOpen((o) => !o)}
            className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full lg:hidden"
          >
            {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
        </div>
      </nav>
      {open && (
        <div
          id="site-menu"
          className="absolute inset-x-0 top-full h-[calc(100dvh-4.25rem-env(safe-area-inset-top))] overflow-y-auto bg-canvas px-4 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-6 lg:hidden"
        >
          <ul className="mx-auto max-w-6xl divide-y divide-line-strong pt-2">
            {[...links, ...(me ? [] : [["/login", "Sign in"]])].map(
              ([to, name]) => (
                <li key={to}>
                  <Link
                    to={to}
                    className="flex min-h-[4rem] items-center text-2xl font-semibold tracking-tight"
                  >
                    {name}
                  </Link>
                </li>
              ),
            )}
          </ul>
        </div>
      )}
    </header>
  );
}

/** The foot of every page of the website. */
export function SiteFooter() {
  const { data: me } = useMe();
  const groups: [string, [string, string][]][] = [
    ["Product", [...(me ? [] : HOME), ["/founders", "Reach a founder"]]],
    [
      "Help",
      [
        ["/contact", "Contact us"],
        ...(me
          ? ([["/help", "Help"]] as [string, string][])
          : ([
              ["/#questions", "Questions"],
              ["/login", "Sign in"],
              ["/signup", "Get started for free"],
            ] as [string, string][])),
      ],
    ],
    [
      "Legal",
      [
        ["/terms", "Terms and Conditions"],
        ["/privacy", "Privacy Policy"],
        ["/cookies", "Cookie policy"],
      ],
    ],
  ];
  return (
    <footer className="mt-10 overflow-hidden rounded-t-[2rem] bg-surface sm:rounded-t-[2.75rem]">
      <div className="mx-auto max-w-6xl px-6 pt-14 sm:pt-20">
        <div className="grid gap-12 lg:grid-cols-[1.3fr_2fr]">
          <p className="max-w-xs text-3xl font-semibold leading-[1.1] tracking-tight sm:text-4xl">
            The job hunt,{" "}
            <span className="block text-muted">done for you.</span>
          </p>
          <nav
            aria-label="Footer"
            className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3"
          >
            {groups.map(([title, links]) => (
              <div key={title} className="last:max-sm:col-span-2">
                <h2 className="text-sm font-semibold">{title}</h2>
                <ul className="mt-2">
                  {links.map(([to, name]) => (
                    <li key={to}>
                      <Link
                        to={to}
                        className="inline-flex min-h-[44px] items-center text-muted hover:text-ink"
                      >
                        {name}
                      </Link>
                    </li>
                  ))}
                  {title === "Legal" && (
                    <li>
                      <button
                        type="button"
                        onClick={askAboutCookies}
                        className="inline-flex min-h-[44px] items-center text-muted hover:text-ink"
                      >
                        Cookie choices
                      </button>
                    </li>
                  )}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <p className="mt-14 text-sm text-muted">© 2026 RoleQuiver</p>
        <span
          aria-hidden="true"
          className="mt-6 block pb-[env(safe-area-inset-bottom)]"
        >
          <Wordmark className="mb-8 block h-auto w-full sm:mb-12" />
        </span>
      </div>
    </footer>
  );
}

/** One page of the website: the header, the page and the footer. In an installed app the same page is
 *  only read, so it keeps the plain frame with its way back. */
export function SitePage({
  title,
  about,
  children,
}: {
  title: string;
  about: string;
  children: ReactNode;
}) {
  usePageInfo(`${title} | RoleQuiver`, about);
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) window.scrollTo(0, 0); // a new page starts at its top
  }, [hash]);
  if (isNativeApp()) return <PublicShell>{children}</PublicShell>;
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink [min-height:100dvh]">
      <SkipLink />
      <SiteHeader />
      <div id="main" className="flex-1">
        {children}
      </div>
      <SiteFooter />
    </div>
  );
}

export const SkipLink = () => (
  <a
    href="#main"
    className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2"
  >
    Skip to content
  </a>
);

/** The tab's title and the line a search engine shows, put back when the page is left. */
export function usePageInfo(title: string, about: string): void {
  useEffect(() => {
    const meta = document.querySelector('meta[name="description"]');
    const before = [document.title, meta?.getAttribute("content")] as const;
    document.title = title;
    meta?.setAttribute("content", about);
    return () => {
      document.title = before[0];
      if (before[1]) meta?.setAttribute("content", before[1]);
    };
  }, [title, about]);
}
