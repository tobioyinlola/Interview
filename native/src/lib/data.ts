import {
  type InfiniteData,
  QueryClient,
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { File } from "expo-file-system";
import { Platform } from "react-native";

import type {
  AAAnswer,
  AAApplication,
  AAApplicationDetail,
  AAApplicationPage,
  AACampaign,
  AADashboard,
  AADisclosure,
  AAFacts,
  AAProfile,
  AAProfileIn,
  Billing,
  CvUpload,
  Me,
  Notes,
} from "@web/api/types";

import { ApiError, api, post, put } from "./api";
import { searches } from "./searches";
import { loadToken, saveToken, token } from "./session";

export type { AAApplication, AADashboard, Billing, Me };

export const client = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // a refusal will not change by asking again; a dropped connection might
      retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500),
    },
  },
});

/** The signed-in person, or null when nobody is. */
export const useMe = () =>
  useQuery<Me | null>({
    queryKey: ["me"],
    queryFn: async () => {
      await loadToken();
      if (!token()) return null;
      try {
        return await api<Me>("/api/me");
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
  });

export const useProviders = () =>
  useQuery({
    queryKey: ["providers"],
    queryFn: () => api<{ google: boolean }>("/api/auth/providers"),
  });

/** Nothing of this person stays in memory. The account itself is set to nobody rather than removed:
 *  screens only notice a change to a record they are still attached to. */
export function forget() {
  void client.cancelQueries();
  client.setQueryData(["me"], null);
  client.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
}

export async function signOut() {
  try {
    await post("/api/auth/logout");
  } catch {
    /* offline: the sign-in is still removed from this phone */
  }
  await saveToken(null);
  await searches.clear();
  forget();
}

export const useBilling = () =>
  useQuery({
    queryKey: ["billing"],
    queryFn: () => api<Billing>("/api/billing"),
  });

export const useNotes = () =>
  useQuery({ queryKey: ["notes"], queryFn: () => api<Notes>("/api/notes") });

/** A change to Auto-Apply can alter any of its screens, so all of them refresh. */
export function useChange<V, R = unknown>(fn: (v: V) => Promise<R>, keys: string[] = ["aa"]) {
  const qc = useQueryClient();
  return useMutation<R, Error, V>({
    mutationFn: fn,
    onSuccess: () => Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: [k] }))),
  });
}

export const uploadCv = async (f: { uri: string; name: string }) =>
  api<CvUpload>("/api/notes/cv", {
    method: "POST",
    raw:
      Platform.OS === "web" // only when looking at the app in a browser while developing
        ? new Uint8Array(await (await fetch(f.uri)).arrayBuffer())
        : await new File(f.uri).bytes(),
    headers: {
      "content-type": "application/octet-stream",
      "x-filename": encodeURIComponent(f.name),
    },
  });

const P = "/api/autoapply";

export const useDashboard = (enabled = true) =>
  useQuery({
    queryKey: ["aa", "dashboard"],
    queryFn: () => api<AADashboard>(`${P}/dashboard`),
    refetchInterval: 60_000,
    enabled,
  });
export type Look = { status?: string; arrangement?: string; q?: string; saved?: boolean };

/** The jobs we found, newest first, narrowed by whatever is asked for. */
export const useJobs = (look: Look, enabled = true) =>
  useInfiniteQuery({
    queryKey: ["aa", "applications", look],
    enabled,
    initialPageParam: "",
    placeholderData: keepPreviousData, // changing a filter does not flash an empty screen
    queryFn: ({ pageParam }) => {
      const q = Object.entries({ ...look, before: pageParam })
        .filter(([, v]) => v)
        .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
      return api<AAApplicationPage>(`${P}/applications${q.length ? `?${q.join("&")}` : ""}`);
    },
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });

/** Bookmark a job. It shows at once and is put back if the server says no. */
export function useSave() {
  const mark = (id: string, saved: boolean) => {
    client.setQueriesData<InfiniteData<AAApplicationPage>>(
      { queryKey: ["aa", "applications"] },
      (old) =>
        old && {
          ...old,
          pages: old.pages.map((p) => ({
            ...p,
            items: p.items.map((a) => (a.id === id ? { ...a, saved } : a)),
          })),
        },
    );
    client.setQueryData<AAApplicationDetail>(
      ["aa", "application", id],
      (old) => old && { ...old, saved },
    );
  };
  return useMutation({
    mutationFn: (v: { id: string; saved: boolean }) =>
      post(`${P}/applications/${v.id}/save`, { saved: v.saved }),
    onMutate: (v) => mark(v.id, v.saved),
    onError: (_, v) => mark(v.id, !v.saved),
    onSettled: () =>
      client.invalidateQueries({
        queryKey: ["aa", "applications"],
        predicate: (q) => !!(q.queryKey[2] as Look).saved,
      }),
  });
}

export const useApplication = (id: string) =>
  useQuery({
    queryKey: ["aa", "application", id],
    queryFn: () => api<AAApplicationDetail>(`${P}/applications/${id}`),
  });
export const useSearchProfile = () =>
  useQuery({
    queryKey: ["aa", "profile"],
    queryFn: () => api<AAProfile>(`${P}/profile`),
  });
export const useFacts = () =>
  useQuery({
    queryKey: ["aa", "facts"],
    queryFn: () => api<AAFacts | null>(`${P}/facts`),
  });
export const useAnswers = () =>
  useQuery({
    queryKey: ["aa", "answers"],
    queryFn: () => api<AAAnswer[]>(`${P}/answers`),
  });
export const useDisclosure = () =>
  useQuery({
    queryKey: ["aa", "authorization"],
    queryFn: () => api<AADisclosure>(`${P}/authorization`),
  });

export const aa = {
  saveProfile: (b: AAProfileIn) => put<AAProfile>(`${P}/profile`, b),
  readCv: () => post<AAFacts>(`${P}/facts/extract`),
  saveFacts: (data: unknown) => put<AAFacts>(`${P}/facts`, { data, verified: true }),
  saveAnswer: (a: { field: string; question: string; value: string; reusable: boolean }) =>
    put<AAAnswer>(`${P}/answers/${encodeURIComponent(a.field)}`, {
      question: a.question,
      value: a.value,
      reusable: a.reusable,
    }),
  enable: (policy_version: string) =>
    post<AACampaign>(`${P}/campaign/enable`, { policy_version, accept: true }),
  campaign: (what: "pause" | "resume") => post<AACampaign>(`${P}/campaign/${what}`),
  search: () => post(`${P}/discovery/run`),
  addJob: (url: string) => post<AAApplication>(`${P}/jobs`, { url }),
  application: (id: string, what: string, body?: unknown) =>
    post<AAApplication>(`${P}/applications/${id}/${what}`, body),
};
