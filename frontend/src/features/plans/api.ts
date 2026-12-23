import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "../../api/client";
import type { components } from "../../api/schema";
import type { Billing } from "../../api/types";

type TopUp = components["schemas"]["TopUpOut"];
type TopUpStatus = components["schemas"]["TopUpStatus"];
export type WalletLine = components["schemas"]["WalletLine"];

/** Kobo as naira: 500000 is "₦5,000". */
export const naira = (kobo: number) =>
  `₦${(kobo / 100).toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;

export function useWalletHistory() {
  return useQuery<WalletLine[]>({
    queryKey: ["billing", "history"],
    queryFn: () => apiFetch<WalletLine[]>("/api/billing/history"),
  });
}

export function useStartTopUp() {
  return useMutation({
    mutationFn: (days: number) =>
      apiFetch<TopUp>("/api/billing/topup", {
        method: "POST",
        body: JSON.stringify({ days }),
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
        void qc.invalidateQueries({ queryKey: ["billing", "history"] });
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
