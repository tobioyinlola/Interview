import { useMe } from "@/lib/data";
import { JobList } from "@/ui/JobList";

export default function Saved() {
  return (
    <JobList
      look={{ saved: true }}
      enabled={!!useMe().data?.autoapply}
      empty="Tap the bookmark on a job to keep it here."
      tab={false}
    />
  );
}
