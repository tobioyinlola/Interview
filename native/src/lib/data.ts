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
  AADeck,
  AACampaign,
  AADashboard,
  AAQuickChecks,
  AADisclosure,
  AAFacts,
  AAGaps,
  AAGapsAnswered,
  AAProfile,
  AAProfileIn,
  Billing,
  CvUpload,
  Me,
  Notes,
  OnboardingInput,
} from "@web/api/types";

import { browserZone } from "@web/features/autoapply/setup/draft";

import { ApiError, api, post, put } from "./api";
import { forgetPerson } from "./person";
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

/** The answers given after signing up. The new account record lets the rest of the app open. */
export const useOnboard = () =>
  useMutation({
    mutationFn: (b: OnboardingInput) => put<Me>("/api/onboarding", b),
    onSuccess: (me) => client.setQueryData(["me"], me),
  });

export const useProviders = () =>
  useQuery({
    queryKey: ["providers"],
    queryFn: () =>
      api<{ google: boolean; country?: string | null }>(
        `/api/auth/providers?zone=${encodeURIComponent(browserZone())}`,
      ),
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
  await leave();
}

/** Nothing of this person stays on the phone but their name and address, for coming back (see
 *  person.ts). */
async function leave() {
  await saveToken(null);
  await searches.clear();
  forget();
}

/** Every other device is signed out. This one gets a fresh sign-in with the answer. */
export const changePassword = (b: { current_password?: string; new_password: string }) =>
  put<Me>("/api/account/password", b);

/** Deletes the account and everything in it on the server, then clears this phone. */
export async function deleteAccount() {
  await api("/api/account", { method: "DELETE" });
  await forgetPerson();
  await leave();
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
/** The few answers that free the most waiting jobs. */
export const useGaps = (enabled = true) =>
  useQuery({
    queryKey: ["aa", "gaps"],
    queryFn: () => api<AAGaps>(`${P}/gaps`),
    refetchInterval: 300_000,
    enabled,
  });
/** Applications that only wait for a check or an emailed code. */
export const useChecks = (enabled = true) =>
  useQuery({
    queryKey: ["aa", "checks"],
    queryFn: () => api<AAQuickChecks>(`${P}/quick-checks`),
    refetchInterval: 300_000,
    enabled,
  });
/** What to narrow the jobs by. Several values are separated by commas. */
export type Look = {
  status?: string;
  arrangement?: string;
  contract?: string;
  seniority?: string;
  paid?: boolean;
  q?: string;
  saved?: boolean;
  limit?: number;
};

export type Filters = Required<Omit<Look, "q" | "saved" | "limit">>;
export const NO_FILTERS: Filters = {
  status: "",
  arrangement: "",
  contract: "",
  seniority: "",
  paid: false,
};
const FILTERS = ["filters"];

/** Home's filters, shared with the sheet that edits them. Nothing is fetched: it only lives here
 *  while the app is open. */
export const useFilters = () =>
  useQuery({
    queryKey: FILTERS,
    enabled: false,
    gcTime: Infinity,
    queryFn: () => NO_FILTERS,
    initialData: NO_FILTERS,
  }).data;
export const setFilters = (f: Partial<Filters>) =>
  client.setQueryData<Filters>(FILTERS, (old) => ({ ...NO_FILTERS, ...old, ...f }));

const query = (o: object) => {
  const q = Object.entries(o)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return q.length ? `?${q.join("&")}` : "";
};

const DECK = ["aa", "deck"];

/** Today's matches, waiting for a swipe. */
export const useDeck = ({ status: _, ...narrow }: Filters, enabled: boolean) =>
  useQuery({
    queryKey: [...DECK, narrow],
    enabled,
    placeholderData: keepPreviousData,
    // an empty deck may be the first search still running
    refetchInterval: (q) => (q.state.data?.total ? 60_000 : 8_000),
    queryFn: () => api<AADeck>(`${P}/deck${query(narrow)}`),
  });

export type Choice = "apply" | "pass" | "undo";

/** A swipe. The card goes at once; if the server says no, the deck is read again. */
export function useChoose() {
  return useMutation({
    mutationKey: DECK,
    mutationFn: (v: { a: AAApplication; choice: Choice }) =>
      post<AAApplication>(`${P}/applications/${v.a.id}/choose`, { choice: v.choice }),
    onMutate: async ({ a, choice }) => {
      await client.cancelQueries({ queryKey: DECK });
      client.setQueriesData<AADeck>({ queryKey: DECK }, (old) => {
        if (!old) return old;
        const rest = old.items.filter((x) => x.id !== a.id);
        const back = choice === "undo";
        const was = rest.length < old.items.length;
        return {
          items: back ? [a, ...rest] : rest,
          total: Math.max(0, old.total + (back ? (was ? 0 : 1) : was ? -1 : 0)),
        };
      });
    },
    // only after the last of several quick swipes, or a card just swiped could come back
    onSettled: () => {
      if (client.isMutating({ mutationKey: DECK }) === 1)
        void client.invalidateQueries({ queryKey: ["aa"] });
    },
  });
}

/** The jobs we found, newest first, narrowed by whatever is asked for. */
export const useJobs = (look: Look, enabled = true) =>
  useInfiniteQuery({
    queryKey: ["aa", "applications", look],
    enabled,
    initialPageParam: "",
    placeholderData: keepPreviousData, // changing a filter does not flash an empty screen
    queryFn: ({ pageParam }) => {
      return api<AAApplicationPage>(`${P}/applications${query({ ...look, before: pageParam })}`);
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
    client.setQueriesData<{ items: AAApplication[]; total: number }>(
      { queryKey: ["aa", "deck"] },
      (old) =>
        old && {
          ...old,
          items: old.items.map((a) => (a.id === id ? { ...a, saved } : a)),
        },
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
    // while the employer's page waits for a code, every second counts
    refetchInterval: (q) => (q.state.data?.code ? 2000 : false),
  });
export const useSearchProfile = (enabled = true) =>
  useQuery({
    enabled,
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
  pickFirst: (on: boolean) => put<AAProfile>(`${P}/profile`, { pick_first: on }),
  saveProfile: (b: AAProfileIn) => put<AAProfile>(`${P}/profile`, b),
  readCv: () => post<AAFacts>(`${P}/facts/extract`),
  saveFacts: (data: unknown) => put<AAFacts>(`${P}/facts`, { data, verified: true }),
  saveAnswer: (a: { field: string; question: string; value: string; reusable: boolean }) =>
    put<AAAnswer>(`${P}/answers/${encodeURIComponent(a.field)}`, {
      question: a.question,
      value: a.value,
      reusable: a.reusable,
    }),
  answerGaps: (answers: { key: string; value: string }[]) =>
    post<AAGapsAnswered>(`${P}/gaps`, { answers }),
  enable: (policy_version: string) =>
    post<AACampaign>(`${P}/campaign/enable`, { policy_version, accept: true }),
  campaign: (what: "pause" | "resume") => post<AACampaign>(`${P}/campaign/${what}`),
  search: () => post(`${P}/discovery/run`),
  addJob: (url: string) => post<AAApplication>(`${P}/jobs`, { url }),
  application: (id: string, what: string, body?: unknown) =>
    post<AAApplication>(`${P}/applications/${id}/${what}`, body),
};
