import { LoadingRows } from "../../ui/Loading";
import { type ListOptions, useApplications } from "../autoapply/api";
import { Fail } from "../autoapply/ui";
import { JobCard } from "./JobCard";

/** Every place that lists jobs as cards. */
export function JobList({
  status = "",
  look,
  empty,
}: {
  status?: string;
  look: ListOptions;
  empty: string;
}) {
  const q = useApplications(status, look);
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  if (q.isPending) return <LoadingRows label="Loading jobs" />;
  if (q.isError)
    return (
      <div className="space-y-3">
        <Fail error={q.error} />
        <button
          type="button"
          className="btn-secondary"
          onClick={() => void q.refetch()}
        >
          Try again
        </button>
      </div>
    );
  if (!items.length)
    return <p className="p-8 text-center text-sm text-muted">{empty}</p>;
  return (
    <>
      <ul
        aria-label="Jobs"
        className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-2"
      >
        {items.map((a) => (
          <JobCard key={a.id} a={a} />
        ))}
      </ul>
      {q.hasNextPage && (
        <button
          type="button"
          className="btn-secondary mx-auto mt-4 flex"
          disabled={q.isFetchingNextPage}
          onClick={() => void q.fetchNextPage()}
        >
          {q.isFetchingNextPage ? "Loading…" : "Show more"}
        </button>
      )}
    </>
  );
}
