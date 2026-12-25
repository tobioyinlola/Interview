import { useQuery } from "@tanstack/react-query";

import { apiFetch } from "../../api/client";
import type { Plans } from "../landing/PlanCards";

/** The server's own limits and prices, or nothing while plans are off. */
export function usePublicPlans(): Plans | undefined {
  const plans = useQuery<Plans>({
    queryKey: ["plans"],
    staleTime: 600_000,
    queryFn: () => apiFetch<Plans>("/api/plans"),
  }).data;
  return plans?.plans_enabled === true && plans.prices.length > 0
    ? plans
    : undefined;
}
