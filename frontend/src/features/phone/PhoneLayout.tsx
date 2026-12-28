import { Suspense } from "react";
import { Loading } from "../../ui/Loading";
import { Link, Outlet, useLocation } from "react-router-dom";

import { useMe } from "../../api/hooks";
import { Announcements } from "../../app/Announcements";
import { UpdateBanner } from "../../app/UpdateBanner";
import { NotificationBell } from "../home/Notifications";
import { Wordmark } from "../landing/Logo";
import { TourProvider } from "../tour/TourProvider";
import { Avatar } from "./Avatar";
import { FloatingNav } from "./FloatingNav";

/** The frame of the phone app: a quiet top row, the page, and the floating bar. The website's
 *  sidebar, search box and long menus are not used here. */
export function PhoneLayout() {
  const { data: me } = useMe();
  const { pathname } = useLocation();
  // the home screen has its own greeting row, with the profile button in it
  const showTop = pathname !== "/dashboard";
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
            <div className="flex items-center gap-2">
              <NotificationBell small />
              <Link to="/me" aria-label="Your profile">
                <Avatar name={me?.full_name} email={me?.email} />
              </Link>
            </div>
          </header>
        )}
        <Suspense fallback={<Loading />}>
          <Outlet />
        </Suspense>
        <div aria-hidden="true" className="h-32" />
        <FloatingNav startups={!!me?.startup_outreach} />
      </div>
    </TourProvider>
  );
}
