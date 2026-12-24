import { trackFeature } from "../../analytics";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "../../api/client";
import type {
  HuntSettings,
  HuntTarget,
  HuntDelivery,
  HuntTemplate,
  TemplatePreview,
  Funnel,
} from "./types";

export type * from "./types";

const P = "/api/hunt";
const post = <T>(path: string, body?: unknown) =>
  apiFetch<T>(`${P}${path}`, {
    method: "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
  });

function useRefresh() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: ["hunt"] });
}

export const useHuntSettings = () =>
  useQuery<HuntSettings>({
    queryKey: ["hunt", "settings"],
    queryFn: () => apiFetch(`${P}/settings`),
  });

/** Why approved notes are waiting, in words: so a note is never held back in silence. */
export const useHuntDelivery = () =>
  useQuery<HuntDelivery>({
    queryKey: ["hunt", "delivery"],
    queryFn: () => apiFetch(`${P}/delivery`),
    refetchInterval: 60_000,
  });

export const useHuntTargets = () =>
  useQuery<HuntTarget[]>({
    queryKey: ["hunt", "targets"],
    queryFn: () => apiFetch(`${P}/targets`),
    refetchInterval: 60_000,
  });

export function useSaveHuntSettings() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (
      body: Omit<HuntSettings, "mailbox" | "ready" | "prefilled" | "paused">,
    ) =>
      apiFetch<HuntSettings>(`${P}/settings`, {
        method: "PUT",
        body: JSON.stringify(body),
      }),
    onSuccess: refresh,
  });
}

export function useTargetActions() {
  const refresh = useRefresh();
  const opts = { onSuccess: refresh };
  return {
    approve: useMutation({
      mutationFn: (id: string) => post<HuntTarget>(`/targets/${id}/approve`),
      ...opts,
    }),
    skip: useMutation({
      mutationFn: (id: string) => post<HuntTarget>(`/targets/${id}/skip`),
      ...opts,
    }),
    edit: useMutation({
      mutationFn: (v: { id: string; subject: string; body: string }) =>
        apiFetch<HuntTarget>(`${P}/targets/${v.id}`, {
          method: "PUT",
          body: JSON.stringify({ subject: v.subject, body: v.body }),
        }),
      ...opts,
    }),
  };
}

/** Put every skipped note back in the queue (not where someone replied or opted out). */
export function useReopenSkipped() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: () => post<{ reopened: number }>("/targets/reopen-skipped"),
    onSuccess: refresh,
  });
}

/** Startup outreach is by invitation: ask to be let in. */
export function useRequestOutreachAccess() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => post<{ access: string }>("/access/request"),
    onSuccess: () => {
      trackFeature("outreach_request");
      void qc.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

/** How many startups outreach can write to, said the way a headline can honestly say it. */
export const useReach = () =>
  useQuery<{ companies: number; label: string }>({
    queryKey: ["hunt", "reach"],
    queryFn: () => apiFetch(`${P}/reach`),
    staleTime: 10 * 60_000,
  });

// ------------------------------------------------------------ your own emails

export const useHuntTemplate = (enabled = true) =>
  useQuery<HuntTemplate>({
    queryKey: ["hunt", "template"],
    queryFn: () => apiFetch(`${P}/template`),
    enabled,
  });

export function useSaveTemplate() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (
      body: Omit<
        HuntTemplate,
        "builtin" | "job_builtin" | "starter" | "unknown" | "redrafted"
      >,
    ) =>
      apiFetch<HuntTemplate>(`${P}/template`, {
        method: "PUT",
        body: JSON.stringify(body),
      }),
    onSuccess: refresh,
  });
}

/** What an email would look like for a real startup, with nothing sent or saved. */
export const usePreviewTemplate = () =>
  useMutation({
    mutationFn: (v: {
      which: "first" | "follow";
      subject: string;
      body: string;
      variables: Record<string, string>;
    }) => post<TemplatePreview>("/template/preview", v),
  });

// ------------------------------------------------------------ how it is going

export const useFunnel = () =>
  useQuery<Funnel>({
    queryKey: ["hunt", "funnel"],
    queryFn: () => apiFetch(`${P}/funnel`),
    refetchInterval: 60_000,
  });

/** Pause or carry on with outreach (startup pitches and notes to hiring managers). Pausing
 *  Auto-Apply pauses applications only. */
export function useOutreachPause() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (pause: boolean) =>
      post<{ paused: boolean }>(pause ? "/pause" : "/unpause"),
    onSuccess: refresh,
  });
}

/** Sending stopped by itself (too many bounces or requests to stop): turn it back on. */
export function useResumeSending() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: () => post<{ resumed: boolean }>("/resume"),
    onSuccess: refresh,
  });
}
