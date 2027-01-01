import { useQuery } from "@tanstack/react-query";

import { apiFetch } from "../../api/client";
import type { components } from "../../api/schema";

export type Plans = components["schemas"]["PlansOut"];

/** The server's own limits, or nothing while plans are off. */
export function usePublicPlans(): Plans | undefined {
  const plans = useQuery<Plans>({
    queryKey: ["plans"],
    staleTime: 600_000,
    queryFn: () => apiFetch<Plans>("/api/plans"),
  }).data;
  return plans?.plans_enabled === true ? plans : undefined;
}
