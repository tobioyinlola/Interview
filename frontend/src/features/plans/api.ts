import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "../../api/client";
import type { components } from "../../api/schema";
import type { Billing } from "../../api/types";

type TopUpIn = components["schemas"]["TopUpIn"];
type TopUp = components["schemas"]["TopUpOut"];
type TopUpStatus = components["schemas"]["TopUpStatus"];
export type WalletLine = components["schemas"]["WalletLine"];

export function useWalletHistory() {
  return useQuery<WalletLine[]>({
    queryKey: ["billing", "history"],
    queryFn: () => apiFetch<WalletLine[]>("/api/billing/history"),
  });
}

export function useStartTopUp() {
  return useMutation({
    mutationFn: (body: TopUpIn) =>
      apiFetch<TopUp>("/api/billing/topup", {
        method: "POST",
        body: JSON.stringify(body),
      }),
  });
}

/** Asks whether a payment went through, again every few seconds until it did or did not. */
export function useTopUpStatus(reference: string | null) {
  const qc = useQueryClient();
  return useQuery<TopUpStatus>({
    queryKey: ["topup", reference],
    enabled: Boolean(reference),
    queryFn: async () => {
      const r = await apiFetch<TopUpStatus>(
        `/api/billing/topup/${encodeURIComponent(reference!)}/check`,
        { method: "POST" },
      );
      qc.setQueryData<Billing>(["billing"], r.billing);
      if (r.status === "paid") {
        // the plan too: an answer asked for before the payment may still be on its way
        void qc.invalidateQueries({ queryKey: ["billing"] });
        void qc.invalidateQueries({ queryKey: ["autoapply"] });
      }
      return r;
    },
    refetchInterval: (q) =>
      q.state.data?.status === "pending" && q.state.dataUpdateCount < 60
        ? 5000
        : false,
  });
}
