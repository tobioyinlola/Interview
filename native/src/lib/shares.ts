import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Platform } from "react-native";

import type { components } from "@web/api/schema";

import { api } from "./api";
import { client, useBilling } from "./data";

export type Shares = components["schemas"]["SharesOut"];
export type Place = components["schemas"]["SharePlaceOut"];

/** Where they have shared so far. `watch` looks every few seconds, which is how soon a post shows. */
export function useShares(watch = true, enabled = true) {
  const q = useQuery({
    queryKey: ["shares"],
    queryFn: () => api<Shares>("/api/shares"),
    enabled,
    refetchInterval: (x) => (x.state.data?.locked === false ? false : watch ? 4000 : 30000),
  });
  const locked = q.data?.locked;
  useEffect(() => {
    if (locked === false) void client.invalidateQueries({ queryKey: ["billing"] });
  }, [locked]);
  return q;
}

/** They have to share before they can set up Auto-Apply. Apple does not let an app ask for posts to
 *  open a feature, so the iPhone app never does. */
export const useMustShare = () => !!useBilling().data?.share_locked && Platform.OS !== "ios";
