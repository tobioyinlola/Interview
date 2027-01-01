import { Suspense, useEffect, useRef, useState } from "react";
import { Loading } from "../ui/Loading";
import {
  Link,
  Outlet,
  useLocation,
  useNavigate,
  useNavigationType,
} from "react-router-dom";

import { Bookmark, Handshake, Wallet } from "lucide-react";

import { useMe } from "../api/hooks";
import { useSignOut } from "../ui/SignOut";
import { isDesktopApp } from "./desktop";
import { useStealthHud } from "../features/session/useStealthHud";
import { DesktopTitleBar } from "./DesktopTitleBar";
import { LogoMark, Wordmark } from "../features/landing/Logo";
import { GlobalSearch } from "../features/search/GlobalSearch";
import { NotificationBell } from "../features/home/Notifications";
import { ProfileMenu } from "./ProfileMenu";
import { Announcements } from "./Announcements";
import { UpdateBanner } from "./UpdateBanner";
import { useUnread } from "../features/support/api";
import { rememberPage } from "../features/support/lastPage";
import { TourProvider } from "../features/tour/TourProvider";
import {
  CloseIcon,
  GearIcon,
  HomeIcon,
  LogoutIcon,
  MenuIcon,
  MicIcon,
  ChevronIcon,
  GiftIcon,
  MailIcon,
  SendIcon,
  RocketIcon,
} from "./icons";

type Item = {
  to: string;
  label: string;
  icon: React.ReactNode;
  also?: string[]; // other places this link stands for
  badge?: number; // a small count on the link, for something waiting for the person
};

const item = (
  to: string,
  label: string,
  icon: React.ReactNode,
  also?: string[],
): Item => ({
  to,
  label,
  icon,
  also,
});

const isHere = (i: Item, path: string) =>
  [i.to, ...(i.also ?? [])].some((p) => path === p || path.startsWith(`${p}/`));

const COLLAPSE_KEY = "meet-practice-sidebar-collapsed";
const readCollapsed = (): boolean => {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false; // storage can be unavailable: the choice just is not remembered
  }
};

/** The collapsed sidebar (large screens only) shows icons; the names stay available to screen
 *  readers and as tooltips. On a phone the menu is a drawer and is never collapsed. */
const linkClass = (collapsed: boolean, isActive: boolean) =>
  `relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors ${
    collapsed ? "lg:justify-center lg:px-0" : ""
  } ${
    isActive
      ? "bg-canvas font-medium text-ink lg:bg-surface/10 lg:text-surface [&>svg]:text-accent"
      : "text-muted hover:bg-canvas hover:text-ink lg:text-surface/75 lg:hover:bg-surface/10 lg:hover:text-surface"
  }`;

function Group({
  title,
  items,
  collapsed,
}: {
  title: string;
  items: Item[];
  collapsed: boolean;
}) {
  const { pathname } = useLocation();
  return (
    <div className="mt-6">
      <p
        className={`px-3 pb-2 text-xs text-muted lg:text-surface/50 ${collapsed ? "lg:sr-only" : ""}`}
      >
        {title}
      </p>
      {collapsed && <div className="mb-2 hidden lg:block" />}
      <ul className="space-y-1">
        {items.map((i) => (
          <li key={i.to}>
            <Link
              to={i.to}
              aria-current={isHere(i, pathname) ? "page" : undefined}
              className={linkClass(collapsed, isHere(i, pathname))}
              data-tour={`nav${i.to.replace(/\W+/g, "-")}`}
              title={collapsed ? i.label : undefined}
            >
              {i.icon}
              <span className={collapsed ? "lg:sr-only" : ""}>{i.label}</span>
              {!!i.badge && (
                <span
                  className={`ml-auto rounded-full px-2 py-0.5 text-[11px] font-semibold text-ink bg-accent ${
                    collapsed
                      ? "lg:absolute lg:right-1 lg:top-1 lg:ml-0 lg:px-1.5"
                      : ""
                  }`}
                >
                  <span className="sr-only">{i.badge} new: </span>
                  {i.badge}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Reaching one founder by hand, or many startups: shown on both pages when both are open. */
function OutreachTabs() {
  const { data: me } = useMe();
  const { pathname } = useLocation();
  const tabs = [
    ["/founder", "One introduction"],
    ["/startups", "Startup outreach"],
  ];
  if (!me?.founder_intro || !me.startup_outreach) return null;
  if (!tabs.some(([to]) => to === pathname)) return null;
  return (
    <nav aria-label="Reach a founder" className="px-4 pt-2 sm:px-5 lg:px-6">
      <span className="inline-flex gap-1 rounded-full bg-line p-1">
        {tabs.map(([to, name]) => (
          <Link
            key={to}
            to={to}
            aria-current={to === pathname ? "page" : undefined}
            className={`inline-flex min-h-[44px] items-center rounded-full px-5 text-sm font-medium ${
              to === pathname ? "bg-surface shadow-card" : "text-muted"
            }`}
          >
            {name}
          </Link>
        ))}
      </span>
    </nav>
  );
}

export function Layout() {
  const stealth = useStealthHud();
  const { data: me } = useMe();
  const signOut = useSignOut();
  const navigate = useNavigate();
  const location = useLocation();
  // a page opened from a link or a button starts at its top; going back keeps the place
  const moved = useNavigationType();
  const from = useRef(location.pathname);
  useEffect(() => {
    if (from.current === location.pathname) return;
    from.current = location.pathname;
    if (moved !== "POP" && !location.hash) window.scrollTo(0, 0);
  }, [location.pathname, location.hash, moved]);
  const home = location.pathname === "/dashboard";
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggleCollapsed = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      } catch {
        /* not remembered */
      }
      return !c;
    });
  useEffect(() => setOpen(false), [location.pathname]); // close the drawer after navigating
  useEffect(() => rememberPage(location.pathname), [location.pathname]);
  const unread = useUnread(Boolean(me));

  const menu = [
    item("/dashboard", "Overview", <HomeIcon />),
    ...(me?.autoapply
      ? [
          item("/auto-apply", "Auto-Apply", <RocketIcon />),
          item("/saved", "Saved", <Bookmark size={20} aria-hidden="true" />),
        ]
      : []),
    // one founder or many: two ways to do the same thing, so one link (see OutreachTabs)
    ...(me?.startup_outreach && !me.founder_intro
      ? [item("/startups", "Startup", <SendIcon />)]
      : []),
    ...(me?.founder_intro
      ? [
          item(
            "/founder",
            "Reach a founder",
            <Handshake size={20} aria-hidden="true" />,
            ["/startups"],
          ),
        ]
      : []),
    item("/session/new", "Interview", <MicIcon />, ["/sessions", "/session"]),
  ];
  const account = [
    item("/plans", "Wallet", <Wallet size={20} aria-hidden="true" />),
    item("/referrals", "Invite friends", <GiftIcon />),
    item("/settings", "Settings", <GearIcon />),
    {
      ...item("/support", "Contact support", <MailIcon />),
      badge: unread.data?.count,
    },
  ];

  // In the floating HUD only the page is shown, without the shell's chrome. The page must stay at
  // the same place in the tree either way: swapping a bare <Outlet /> for the full shell remounted
  // it on every change, which restarted the session page (it turned the HUD straight back on and
  // stopped capture). So the chrome is switched off, never the structure.
  const hud = isDesktopApp() && stealth.state.active;

  return (
    <TourProvider>
      <div
        className={
          hud ? undefined : "flex min-h-screen flex-col bg-canvas lg:bg-ink"
        }
      >
        {!hud && <DesktopTitleBar />}
        <div
          className={
            hud ? undefined : "flex min-h-0 flex-1 flex-col lg:flex-row"
          }
        >
          {/* Mobile top bar */}
          {!hud && (
            <div className="flex items-center justify-between bg-surface px-4 py-3 text-ink lg:hidden">
              <Link
                to="/dashboard"
                className="flex items-center gap-2 font-semibold"
              >
                <Wordmark />
              </Link>
              <button
                type="button"
                aria-label={open ? "Close menu" : "Open menu"}
                aria-expanded={open}
                aria-controls="sidebar"
                onClick={() => setOpen((v) => !v)}
                className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-canvas"
              >
                {open ? <CloseIcon /> : <MenuIcon />}
              </button>
            </div>
          )}

          {!hud && (
            <aside
              id="sidebar"
              className={`${
                open ? "flex" : "hidden"
              } flex-col bg-surface px-4 pb-5 pt-1 text-ink transition-[width] duration-200 lg:sticky lg:top-0 lg:bg-ink lg:py-5 lg:text-surface lg:flex lg:h-screen lg:shrink-0 ${
                collapsed ? "lg:w-[84px] lg:px-3" : "lg:w-64"
              }`}
            >
              <div
                className={`hidden items-center lg:flex ${
                  collapsed ? "justify-center" : "justify-between"
                }`}
              >
                <Link
                  to="/dashboard"
                  title={collapsed ? "RoleQuiver" : undefined}
                  className="flex items-center gap-2 px-1 text-lg font-semibold"
                >
                  {collapsed ? (
                    <>
                      <LogoMark className="h-8 w-8" />
                      <span className="sr-only">RoleQuiver</span>
                    </>
                  ) : (
                    <Wordmark />
                  )}
                </Link>
                {!collapsed && (
                  <button
                    type="button"
                    aria-label="Collapse sidebar"
                    aria-expanded={true}
                    aria-controls="sidebar-nav"
                    onClick={toggleCollapsed}
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-surface/70 hover:bg-surface/10 hover:text-surface"
                  >
                    <ChevronIcon className="h-5 w-5" direction="left" />
                  </button>
                )}
              </div>
              {collapsed && (
                <button
                  type="button"
                  aria-label="Expand sidebar"
                  aria-expanded={false}
                  aria-controls="sidebar-nav"
                  onClick={toggleCollapsed}
                  className="mx-auto mt-3 hidden h-9 w-9 items-center justify-center rounded-lg text-surface/70 hover:bg-surface/10 hover:text-surface lg:flex"
                >
                  <ChevronIcon className="h-5 w-5" direction="right" />
                </button>
              )}
              <nav
                id="sidebar-nav"
                aria-label="Main"
                className="lg:mt-2 lg:flex-1 lg:overflow-y-auto"
              >
                <Group title="Menu" items={menu} collapsed={collapsed} />
                <Group title="Account" items={account} collapsed={collapsed} />
              </nav>
              <div className="mt-6 pt-4">
                <p
                  className={`truncate px-3 text-xs text-muted lg:text-surface/60 ${collapsed ? "lg:sr-only" : ""}`}
                >
                  {me?.email}
                </p>
                <button
                  type="button"
                  title={collapsed ? "Sign out" : undefined}
                  className={`mt-2 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-muted hover:bg-canvas hover:text-ink lg:text-surface/75 lg:hover:bg-surface/10 lg:hover:text-surface ${
                    collapsed ? "lg:justify-center lg:px-0" : ""
                  }`}
                  onClick={signOut.ask}
                >
                  <LogoutIcon />
                  <span className={collapsed ? "lg:sr-only" : ""}>
                    Sign out
                  </span>
                </button>
              </div>
            </aside>
          )}

          <div
            className={
              hud
                ? undefined
                : "min-w-0 flex-1 bg-canvas lg:min-h-screen lg:rounded-l-[2rem]"
            }
          >
            {!hud && <UpdateBanner />}
            {!hud && <Announcements />}
            {/* The top bar: search on the left, the person's account on the right. Home has both of its
                own, so it goes without once Auto-Apply is there to search. */}
            {!hud && !(home && me?.autoapply) && (
              <header className="sticky top-0 z-30 flex items-center justify-between gap-3 bg-canvas/85 px-4 py-3 backdrop-blur sm:px-5 lg:rounded-tl-[2rem] lg:px-5">
                <div className="flex min-w-0 items-center gap-3">
                  {!home && (
                    <button
                      type="button"
                      aria-label="Back to the previous page"
                      title="Back"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface text-ink shadow-card transition-colors hover:bg-accent-soft"
                      // "default" means this page was opened directly, so there is no earlier page of ours
                      onClick={() =>
                        location.key !== "default"
                          ? navigate(-1)
                          : navigate("/dashboard")
                      }
                    >
                      <ChevronIcon className="h-5 w-5" direction="left" />
                    </button>
                  )}
                  <GlobalSearch />
                </div>
                {/* Home carries the account circle in its own greeting row */}
                {home ? (
                  <NotificationBell small />
                ) : (
                  <div className="flex shrink-0 items-center gap-2">
                    <NotificationBell small />
                    <ProfileMenu />
                  </div>
                )}
              </header>
            )}
            {!hud && <OutreachTabs />}
            <Suspense fallback={<Loading />}>
              <Outlet />
            </Suspense>
          </div>
        </div>
      </div>
      {signOut.dialog}
    </TourProvider>
  );
}
