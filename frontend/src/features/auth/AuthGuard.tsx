import { useEffect, useRef } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";

import { useMe } from "../../api/hooks";
import { Loading } from "../../ui/Loading";
import { isWaiting } from "../founder/start";
import { IdleGuard } from "./IdleGuard";
import { remember } from "./remembered";

export function AuthGuard() {
  const { data: me, isPending, isError } = useMe();
  const { pathname, search } = useLocation();
  const wasIn = useRef(false); // signing out is not a reason to come back to the same page
  useEffect(() => {
    if (!me) return;
    remember(me); // next time only the password is asked for
    wasIn.current = true;
  }, [me]);
  if (isPending) return <Loading full />;
  if (isError)
    return (
      <p className="p-8 text-muted">
        Couldn&apos;t reach the server. Reload to try again.
      </p>
    );
  if (!me)
    return (
      <Navigate
        to="/login"
        replace
        // a link from an email opens what it was about once they have signed in
        state={wasIn.current ? undefined : { next: pathname + search }}
      />
    );
  // They came to write to a founder: take them there first. The welcome questions can wait.
  if (me.founder_intro && isWaiting() && pathname !== "/founder")
    return <Navigate to="/founder" replace />;
  // Straight after sign-up the person is taken through onboarding once (they can skip it).
  if (
    me.onboarded === false &&
    pathname !== "/onboarding" &&
    !(me.founder_intro && pathname === "/founder")
  )
    return <Navigate to="/onboarding" replace />;
  return (
    <>
      <IdleGuard />
      <Outlet />
    </>
  );
}
