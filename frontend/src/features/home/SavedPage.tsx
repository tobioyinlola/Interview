import { JobList } from "./JobList";

export function SavedPage() {
  return (
    <main className="page-wide">
      <h1 className="text-3xl font-semibold tracking-tight">Saved</h1>
      <JobList
        look={{ saved: true }}
        empty="Tap the bookmark on a job to keep it here."
      />
    </main>
  );
}
