import { useMe } from "../../api/hooks";
import { Loading } from "../../ui/Loading";
import { ConnectGmail } from "../autoapply/ConnectGmail";
import { useDashboard } from "../autoapply/api";
import { Fail } from "../autoapply/ui";
import { InterviewCard } from "../dashboard/Overview";
import { NoticeRow, useNotices } from "./Notifications";

/** Everything that is waiting for the person: questions, invitations, the next interview, startup
 *  emails to read and answers from our team. */
export function NotificationsPage() {
  const on = !!useMe().data?.autoapply;
  const { data: d, error } = useDashboard(on);
  // the next interview has a card of its own here
  const all = useNotices().filter((n) => n.kind !== "interview");
  return (
    <main className="page-reading">
      <h1 className="text-3xl font-semibold tracking-tight">Notifications</h1>
      {error && !d && <Fail error={error} />}
      {on && !d && !error && <Loading label="Loading your notifications" />}
      {d?.next_interview && <InterviewCard d={d} />}
      {all.length > 0 && (
        <ul className="card !p-2">
          {all.map((n) => (
            <li key={n.key}>
              <NoticeRow n={n} />
            </li>
          ))}
        </ul>
      )}
      {(d || !on) && !all.length && !d?.next_interview && (
        <p className="card text-sm text-muted">
          You&apos;re all caught up. We will tell you here when something needs
          you.
        </p>
      )}
      {on && <ConnectGmail />}
    </main>
  );
}
