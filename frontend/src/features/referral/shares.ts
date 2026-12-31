import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { apiFetch } from "../../api/client";
import { useBilling } from "../../api/hooks";
import type { components } from "../../api/schema";
import { isIosApp } from "../../app/native";

export type Shares = components["schemas"]["SharesOut"];
export type Place = components["schemas"]["SharePlaceOut"];

/** Where they have shared so far. `watch` looks every few seconds, which is how soon a post shows. */
export function useShares(watch = true, enabled = true) {
  const qc = useQueryClient();
  const q = useQuery<Shares>({
    queryKey: ["shares"],
    queryFn: () => apiFetch("/api/shares"),
    enabled,
    refetchInterval: (x) =>
      x.state.data?.locked === false ? false : watch ? 4000 : 30000,
  });
  const locked = q.data?.locked;
  useEffect(() => {
    // the rest of the app stops saying that they wait
    if (locked === false) void qc.invalidateQueries({ queryKey: ["billing"] });
  }, [locked, qc]);
  return q;
}

/** They have to share before they can set up Auto-Apply. Apple does not let an app ask for posts to
 *  open a feature, so the iPhone app never does. */
export const useMustShare = () =>
  !!useBilling().data?.share_locked && !isIosApp();
