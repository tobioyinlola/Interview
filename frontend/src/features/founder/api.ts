import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { trackFeature } from "../../analytics";
import { apiFetch } from "../../api/client";
import type { Intro, IntroAsk, IntroEdit, IntroPreview } from "./words";

const P = "/api/intro";
const KEY = ["intro"];

export const useIntroPreview = (role: string, region: string) =>
  useQuery<IntroPreview>({
    queryKey: ["intro-preview", role, region],
    staleTime: 600_000,
    placeholderData: keepPreviousData,
    queryFn: () =>
      apiFetch(`${P}/preview?${new URLSearchParams({ role, region })}`),
  });

export const useIntro = () =>
  useQuery<Intro>({
    queryKey: KEY,
    queryFn: () => apiFetch(P),
    refetchInterval: 60_000, // replies are read in the background
  });

const send = <T>(method: string, path: string, body: unknown) =>
  apiFetch<T>(`${P}${path}`, { method, body: JSON.stringify(body) });

export function useIntroActions() {
  const qc = useQueryClient();
  const keep = (now: Intro) => qc.setQueryData(KEY, now);
  const refresh = () => void qc.invalidateQueries({ queryKey: KEY });
  return {
    refresh,
    draft: useMutation({
      mutationFn: (b: IntroAsk) => send<Intro>("POST", "/draft", b),
      onSuccess: (now) => {
        keep(now);
        trackFeature("founder_draft");
      },
      onError: refresh,
    }),
    save: useMutation({
      mutationFn: ({ id, ...b }: IntroEdit & { id: string }) =>
        send<Intro>("PUT", `/${id}`, b),
      onSuccess: keep,
    }),
    send: useMutation({
      mutationFn: ({ id, ...b }: IntroEdit & { id: string }) =>
        send<Intro>("POST", `/${id}/send`, b),
      onSuccess: (now) => {
        keep(now);
        trackFeature("founder_send");
      },
      onError: refresh, // the draft may be gone (that startup is no longer free)
    }),
  };
}
