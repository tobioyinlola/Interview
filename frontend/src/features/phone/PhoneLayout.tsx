import { Link, Outlet, useLocation } from "react-router-dom";

import { useMe } from "../../api/hooks";
import { Announcements } from "../../app/Announcements";
import { UpdateBanner } from "../../app/UpdateBanner";
import { Wordmark } from "../landing/Logo";
import { TourProvider } from "../tour/TourProvider";
import { Avatar } from "./Avatar";
import { FloatingNav } from "./FloatingNav";
import { useNativeTabs, type PhoneTab } from "./useNativeTabs";

/** The frame of the phone app: a quiet top row, the page, and the floating bar. The website's
 *  sidebar, search box and long menus are not used here. */
export function PhoneLayout() {
  const { data: me } = useMe();
  const { pathname } = useLocation();
  // the home screen has its own greeting row, with the profile button in it
  const showTop = pathname !== "/dashboard";
  // The same three tabs as the floating bar. With the phone app's system tab bar available it is
  // used (and the page's own bar is left out); otherwise nothing changes.
  const tabs: PhoneTab[] = [
    { id: "home", label: "Home", icon: "home", to: "/dashboard" },
    me?.autoapply
      ? { id: "apply", label: "Auto-Apply", icon: "apply", to: "/auto-apply" }
      : { id: "history", label: "Sessions", icon: "history", to: "/sessions" },
    me?.startup_outreach
      ? { id: "send", label: "Startups", icon: "send", to: "/startups" }
      : { id: "sessions", label: "History", icon: "history", to: "/sessions" },
  ];
  const nativeBar = useNativeTabs(tabs, pathname);
  return (
    <TourProvider>
      <div className="phone-app min-h-screen bg-canvas [min-height:100dvh]">
        <UpdateBanner />
        <Announcements />
        {showTop && (
          <header className="sticky top-0 z-30 flex items-center justify-between bg-canvas/90 px-5 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur">
            <Link to="/dashboard" className="flex min-h-[44px] items-center">
              <Wordmark className="h-[1.125rem]" />
            </Link>
            <Link to="/me" aria-label="Your profile">
              <Avatar name={me?.full_name} email={me?.email} />
            </Link>
          </header>
        )}
        <Outlet />
        <div
          aria-hidden="true"
          className={nativeBar ? undefined : "h-32"}
          style={
            nativeBar
              ? { height: "calc(var(--native-tab-padding, 0px) + 1rem)" }
              : undefined
          }
        />
        {!nativeBar && (
          <FloatingNav
            autoapply={!!me?.autoapply}
            outreach={!!me?.startup_outreach}
          />
        )}
      </div>
    </TourProvider>
  );
}
