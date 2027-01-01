import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { apiFetch } from "../../api/client";
import type { components } from "../../api/schema";

export type OpenJobs = components["schemas"]["OpenJobsOut"];
export type OpenJob = OpenJobs["jobs"][number];

/** Real jobs that are open now, and how many there are. */
export const useOpenJobs = (role: string, country: string) =>
  useQuery<OpenJobs>({
    queryKey: ["open-jobs", role, country],
    staleTime: 600_000,
    placeholderData: keepPreviousData,
    queryFn: () =>
      apiFetch(`/api/open-jobs?${new URLSearchParams({ role, country })}`),
  });

const STYLE: Record<string, string> = {
  remote: "Remote",
  hybrid: "Hybrid",
  onsite: "On-site",
};
export const styleOf = (j: OpenJob) => STYLE[j.arrangement ?? ""];

export const postedOf = (j: OpenJob) =>
  j.days === null || j.days > 30
    ? "Open now"
    : j.days === 0
      ? "Posted today"
      : j.days === 1
        ? "Posted yesterday"
        : `Posted ${j.days} days ago`;
