import { Loading } from "../../ui/Loading";
import { ConnectGmail } from "../autoapply/ConnectGmail";
import { useDashboard } from "../autoapply/api";
import { Fail } from "../autoapply/ui";
import { InterviewCard, NeedsYou } from "../dashboard/Overview";
import { waitingOf } from "./HomeFeed";

/** Everything that is waiting for the person: questions, invitations, the next interview. */
export function NeedsYouPage() {
  const { data: d, error } = useDashboard();
  return (
    <main className="page-reading">
      <h1 className="text-3xl font-semibold tracking-tight">Needs you</h1>
      {error && !d && <Fail error={error} />}
      {!d && !error && <Loading label="Loading what needs you" />}
      {d && !waitingOf(d) && !d.next_interview && (
        <p className="card text-sm text-muted">
          Nothing right now. We will show it here when a job needs an answer.
        </p>
      )}
      {d?.next_interview && <InterviewCard d={d} />}
      {d && <NeedsYou d={d} />}
      <ConnectGmail />
    </main>
  );
}
