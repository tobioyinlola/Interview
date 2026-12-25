import { Link } from "react-router-dom";

import { useMe } from "../../api/hooks";
import { QuickActions, RecentActivity } from "../dashboard/shared";
import { HomeFeed } from "../home/HomeFeed";
import { Avatar } from "./Avatar";

/** The phone's home: the same screen as the website's, on its own. */
export function PhoneHome() {
  const { data: me } = useMe();
  return (
    <main className="space-y-6 overflow-x-clip px-5 pt-[max(1rem,env(safe-area-inset-top))]">
      <HomeFeed
        profile={
          <Link to="/me" aria-label="Your profile">
            <Avatar name={me?.full_name} email={me?.email} />
          </Link>
        }
      />
      {me && !me.autoapply && (
        <>
          <QuickActions />
          <RecentActivity />
        </>
      )}
    </main>
  );
}
