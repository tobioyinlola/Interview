import { trackFeature } from "../../analytics";
import { openGoogleStep } from "../auth/nativeGoogle";
import {
  type InfiniteData,
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { apiFetch } from "../../api/client";
import type {
  AAAnswer,
  AAApplication,
  AAApplicationDetail,
  AAApplicationPage,
  AAEmail,
  AAEmailPreview,
  AACampaign,
  AADashboard,
  AADeck,
  AADisclosure,
  AAFacts,
  AAGaps,
  AAQuickChecks,
  AAGapsAnswered,
  AAInterview,
  AAMailbox,
  AAMailboxCheck,
  AAOutreach,
  AAPrepared,
  AAProfile,
  AAProfileIn,
  AARecruiting,
  AARun,
} from "../../api/types";

const P = "/api/autoapply";
const json = (body: unknown) => JSON.stringify(body);
const post = <T>(path: string, body?: unknown) =>
  apiFetch<T>(`${P}${path}`, {
    method: "POST",
    body: body === undefined ? undefined : json(body),
  });

/** Every Auto-Apply query shares one key prefix, so one call refreshes whatever changed. */
function useRefresh() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: ["aa"] });
}

export const useDashboard = (enabled = true) =>
  useQuery<AADashboard>({
    queryKey: ["aa", "dashboard"],
    queryFn: () => apiFetch(`${P}/dashboard`),
    refetchInterval: 60_000,
    enabled,
  });

/** The few answers that free the most waiting jobs. */
export const useGaps = (enabled = true) =>
  useQuery<AAGaps>({
    queryKey: ["aa", "gaps"],
    queryFn: () => apiFetch(`${P}/gaps`),
    refetchInterval: 300_000,
    enabled,
    retry: false,
  });

/** Applications that only wait for a check or an emailed code. */
export const useChecks = (enabled = true) =>
  useQuery<AAQuickChecks>({
    queryKey: ["aa", "checks"],
    queryFn: () => apiFetch(`${P}/quick-checks`),
    refetchInterval: 300_000,
    enabled,
    retry: false,
  });

/** They are at the screen: fill in this one now, ahead of the others. */
export function useStartCheck() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (id: string) =>
      post<AAApplication>(`/applications/${id}/send-with-code`),
    onSuccess: refresh,
  });
}

export const tapCheck = (id: string, t: { x: number; y: number; at: number }) =>
  post(`/applications/${id}/tap`, t);

export function useAnswerGaps() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (answers: { key: string; value: string }[]) =>
      post<AAGapsAnswered>("/gaps", { answers }),
    onSuccess: refresh,
  });
}

export interface AATestimonialState {
  ask: boolean;
  mine: {
    quote: string;
    display_name: string;
    allow_public: boolean;
    status: string;
  } | null;
}

export const useTestimonial = (enabled = true) =>
  useQuery<AATestimonialState>({
    queryKey: ["aa", "testimonial"],
    queryFn: () => apiFetch(`${P}/testimonial`),
    enabled,
    retry: false,
  });

export function useSaveTestimonial() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      quote: string;
      display_name: string;
      allow_public: boolean;
    }) => apiFetch(`${P}/testimonial`, { method: "PUT", body: json(body) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["aa", "testimonial"] }),
  });
}

export interface AADigestItem {
  company: string;
  title: string;
  reason?: string;
}
export interface AADigest {
  hours: number;
  sent: number;
  proven: number;
  checking?: number; // gone through the button, not yet known to have arrived
  skipped: number;
  failed: number;
  waiting: number;
  for_you: number;
  sent_items: AADigestItem[];
  skipped_items: AADigestItem[];
  failed_items: AADigestItem[];
}

/** What Auto-Apply did in the last day: sent, skipped (and why), failed. */
export const useDigest = (enabled = true) =>
  useQuery<AADigest>({
    queryKey: ["aa", "digest"],
    queryFn: () => apiFetch(`${P}/digest`),
    refetchInterval: 300_000,
    enabled,
    retry: false,
  });

export const useAAProfile = (enabled = true) =>
  useQuery<AAProfile>({
    enabled,
    queryKey: ["aa", "profile"],
    queryFn: () => apiFetch(`${P}/profile`),
  });

export function useSaveProfile() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: AAProfileIn) =>
      apiFetch<AAProfile>(`${P}/profile`, { method: "PUT", body: json(body) }),
    onSuccess: refresh,
  });
}

export const useFacts = () =>
  useQuery<AAFacts | null>({
    queryKey: ["aa", "facts"],
    queryFn: () => apiFetch(`${P}/facts`),
  });

export const useExtractFacts = () =>
  useMutation({ mutationFn: () => post<AAFacts>("/facts/extract") });

export function useSaveFacts() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (v: { data: Record<string, unknown>; verified: boolean }) =>
      apiFetch<AAFacts>(`${P}/facts`, { method: "PUT", body: json(v) }),
    onSuccess: refresh,
  });
}

export const useAnswers = () =>
  useQuery<AAAnswer[]>({
    queryKey: ["aa", "answers"],
    queryFn: () => apiFetch(`${P}/answers`),
  });

export function useSaveAnswer() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (v: {
      field: string;
      question: string;
      value: string;
      reusable: boolean;
    }) =>
      apiFetch<AAAnswer>(`${P}/answers/${encodeURIComponent(v.field)}`, {
        method: "PUT",
        body: json({
          question: v.question,
          value: v.value,
          reusable: v.reusable,
        }),
      }),
    onSuccess: refresh,
  });
}

export function useDeleteAnswer() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (field: string) =>
      apiFetch(`${P}/answers/${encodeURIComponent(field)}`, {
        method: "DELETE",
      }),
    onSuccess: refresh,
  });
}

export const useDisclosure = () =>
  useQuery<AADisclosure>({
    queryKey: ["aa", "authorization"],
    queryFn: () => apiFetch(`${P}/authorization`),
  });

export function useCampaignActions() {
  const refresh = useRefresh();
  const opts = { onSuccess: refresh };
  return {
    enable: useMutation({
      mutationFn: (policy_version: string) =>
        post<AACampaign>("/campaign/enable", { policy_version, accept: true }),
      onSuccess: () => {
        trackFeature("autoapply_enable");
        refresh();
      },
    }),
    pause: useMutation({
      mutationFn: () => post<AACampaign>("/campaign/pause"),
      onSuccess: () => {
        trackFeature("autoapply_pause");
        refresh();
      },
    }),
    resume: useMutation({
      mutationFn: () => post<AACampaign>("/campaign/resume"),
      ...opts,
    }),
  };
}

export const useMailbox = () =>
  useQuery<AAMailbox>({
    queryKey: ["aa", "mailbox"],
    queryFn: () => apiFetch(`${P}/mailbox`),
  });

export function useMailboxActions() {
  const refresh = useRefresh();
  return {
    connect: useMutation({
      // `back` names the page of ours to return to after Google (Auto-Apply when not given)
      mutationFn: (back: "founder" | void) =>
        post<{ connected: boolean; url: string | null }>(
          "/mailbox/connect",
          back ? { back } : undefined,
        ),
      onSuccess: (res) => {
        if (res.url) void openGoogleStep(res.url);
        else refresh();
      },
    }),
    disconnect: useMutation({
      mutationFn: () => post<AAMailbox>("/mailbox/disconnect"),
      onSuccess: refresh,
    }),
    /** Log in to the connected mailbox again to confirm it works (nothing is sent). */
    check: useMutation({
      mutationFn: () => post<AAMailboxCheck>("/mailbox/check"),
      onSettled: refresh,
    }),
    /** Connect with an app password: Gmail, Outlook or Yahoo. */
    connectWithPassword: useMutation({
      mutationFn: (b: {
        provider: string;
        address: string;
        password: string;
      }) => post<AAMailbox>("/mailbox/connect-smtp", b),
      onSuccess: refresh,
    }),
  };
}

export function useRunDiscovery() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: () => post<AARun | null>("/discovery/run"),
    onSuccess: refresh,
  });
}

export function useAddJob() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (url: string) => post<AAApplication>("/jobs", { url }),
    onSuccess: refresh,
  });
}

/** What to narrow the matches by. Several values are separated by commas. */
export type Narrow = {
  arrangement?: string;
  contract?: string;
  seniority?: string;
  paid?: boolean;
};
export type ListOptions = Narrow & {
  q?: string;
  sort?: string;
  saved?: boolean;
  limit?: number;
};

const DECK = ["aa", "deck"];

/** Today's matches, waiting for a swipe. */
export const useDeck = (narrow: Narrow, enabled: boolean) =>
  useQuery<AADeck>({
    queryKey: [...DECK, narrow],
    enabled,
    placeholderData: keepPreviousData,
    // an empty deck may be the first search still running
    refetchInterval: (q) => (q.state.data?.total ? 60_000 : 8_000),
    queryFn: () => {
      const q = new URLSearchParams();
      for (const [k, v] of Object.entries(narrow)) if (v) q.set(k, String(v));
      const s = q.toString();
      return apiFetch(`${P}/deck${s ? `?${s}` : ""}`);
    },
  });

export type Choice = "apply" | "pass" | "undo";

/** A swipe. The card goes at once; if the server says no, the deck is read again. */
export function useChoose() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: DECK,
    mutationFn: (v: { a: AAApplication; choice: Choice }) =>
      post<AAApplication>(`/applications/${v.a.id}/choose`, {
        choice: v.choice,
      }),
    onMutate: async ({ a, choice }) => {
      await qc.cancelQueries({ queryKey: DECK });
      qc.setQueriesData<AADeck>({ queryKey: DECK }, (old) => {
        if (!old) return old;
        const rest = old.items.filter((x) => x.id !== a.id);
        const was = rest.length < old.items.length;
        const back = choice === "undo";
        return {
          items: back ? [a, ...rest] : rest,
          total: Math.max(0, old.total + (back ? (was ? 0 : 1) : was ? -1 : 0)),
        };
      });
    },
    // only after the last of several quick swipes, or a card just swiped could come back
    onSettled: () => {
      if (qc.isMutating({ mutationKey: DECK }) === 1)
        void qc.invalidateQueries({ queryKey: ["aa"] });
    },
  });
}

/** Apply only to the jobs the person says yes to, or to every one that fits. */
export function usePickFirst() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (on: boolean) =>
      apiFetch<AAProfile>(`${P}/profile`, {
        method: "PUT",
        body: json({ pick_first: on }),
      }),
    onSuccess: refresh,
  });
}

/** Bookmark a job. It shows at once and is put back if the server says no. */
export function useSave() {
  const qc = useQueryClient();
  const mark = (id: string, saved: boolean) => {
    qc.setQueriesData<InfiniteData<AAApplicationPage>>(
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
    qc.setQueriesData<{ items: AAApplication[]; total: number }>(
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
      post(`/applications/${v.id}/save`, { saved: v.saved }),
    onMutate: (v) => mark(v.id, v.saved),
    onError: (_, v) => mark(v.id, !v.saved),
    onSettled: () =>
      qc.invalidateQueries({
        queryKey: ["aa", "applications"],
        predicate: (q) => !!(q.queryKey[3] as ListOptions | undefined)?.saved,
      }),
  });
}

export const useApplications = (
  status: string,
  more: ListOptions = {},
  enabled = true,
) =>
  useInfiniteQuery<AAApplicationPage>({
    enabled,
    queryKey: ["aa", "applications", status, more],
    // typing or sorting keeps the rows on screen until the new ones arrive; another tab does not
    placeholderData: (before, query) =>
      query?.queryKey[2] === status
        ? (before as InfiniteData<AAApplicationPage> | undefined)
        : undefined,
    initialPageParam: "",
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams();
      if (status) q.set("status", status);
      for (const [k, v] of Object.entries(more)) if (v) q.set(k, String(v));
      if (pageParam) q.set("before", String(pageParam));
      const s = q.toString();
      return apiFetch(`${P}/applications${s ? `?${s}` : ""}`);
    },
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });

export type RecheckResult = {
  checked: number;
  now_ready: number;
  still_skipped: number;
  left_alone: number;
};

/** Judge many skipped roles again. The server takes 50 at a time, so a long list goes in turns. */
export function useRecheckSkipped() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (ids: string[]): Promise<RecheckResult> => {
      const total: RecheckResult = {
        checked: 0,
        now_ready: 0,
        still_skipped: 0,
        left_alone: 0,
      };
      for (let i = 0; i < ids.length; i += 50) {
        const r = await post<RecheckResult>("/applications/recheck", {
          ids: ids.slice(i, i + 50),
        });
        total.checked += r.checked;
        total.now_ready += r.now_ready;
        total.still_skipped += r.still_skipped;
        total.left_alone += r.left_alone;
      }
      return total;
    },
    onSuccess: () => {
      trackFeature("autoapply_recheck_skipped");
      refresh();
    },
  });
}

export type RetryFailedResult = {
  retried: number;
  queued: number;
  need_you: number;
  left_alone: number;
};

/** Try failed applications again: the ones named, or every failed one. One that may already have
 *  reached the employer is never repeated (it is counted as left alone). */
export function useRetryFailed() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (ids: string[] = []) =>
      post<RetryFailedResult>("/applications/retry-failed", { ids }),
    onSuccess: () => refresh(),
  });
}

/** One plain sentence for what a retry did. */
export function retrySummary(r: RetryFailedResult): string {
  if (r.retried === 0 && r.left_alone === 0)
    return "There was nothing to try again.";
  const parts: string[] = [];
  if (r.queued) parts.push(`${r.queued} back in the queue`);
  if (r.need_you) parts.push(`${r.need_you} need an answer from you first`);
  const rest = r.retried - r.queued - r.need_you;
  if (rest > 0) parts.push(`${rest} checked again (see each one for why)`);
  if (r.left_alone)
    parts.push(
      `${r.left_alone} may already have reached the employer, so left alone`,
    );
  return parts.join(" · ") + ".";
}

export const useApplication = (id: string) =>
  useQuery<AAApplicationDetail>({
    queryKey: ["aa", "application", id],
    queryFn: () => apiFetch(`${P}/applications/${id}`),
    // while the employer's page waits for a code, every second counts
    refetchInterval: (q) => (q.state.data?.code ? 2000 : false),
  });

/** Sending an application that needs a code from an email. */
export function useSendWithCode(id: string) {
  const refresh = useRefresh();
  return {
    start: useMutation({
      mutationFn: () =>
        post<AAApplication>(`/applications/${id}/send-with-code`),
      onSuccess: refresh,
    }),
    give: useMutation({
      mutationFn: (code: string) => post(`/applications/${id}/code`, { code }),
      onSuccess: refresh,
    }),
  };
}

export function useApplicationActions(id: string) {
  const refresh = useRefresh();
  const opts = { onSuccess: refresh };
  return {
    answer: useMutation({
      mutationFn: (v: {
        field: string;
        value: string;
        save_for_reuse: boolean;
      }) => post<AAApplication>(`/applications/${id}/answer`, v),
      ...opts,
    }),
    approve: useMutation({
      mutationFn: (rule: string) =>
        post<AAApplication>(`/applications/${id}/approve`, { rule }),
      ...opts,
    }),
    /** Yes to a match, for someone who picks the jobs before we apply. */
    pick: useMutation({
      mutationFn: () =>
        post<AAApplication>(`/applications/${id}/choose`, { choice: "apply" }),
      ...opts,
    }),
    skip: useMutation({
      mutationFn: () => post<AAApplication>(`/applications/${id}/skip`),
      ...opts,
    }),
    retry: useMutation({
      mutationFn: () => post<AAApplication>(`/applications/${id}/retry`),
      ...opts,
    }),
    /** A check stopped our server: their computer fills it in, and they pass the check there. */
    computer: useMutation({
      mutationFn: () => post<AAApplication>(`/applications/${id}/computer`),
      ...opts,
    }),
    applied: useMutation({
      mutationFn: () => post<AAApplication>(`/applications/${id}/applied`),
      onSuccess: () => {
        trackFeature("autoapply_applied_by_you");
        refresh();
      },
    }),
    resolve: useMutation({
      mutationFn: (sent: boolean) =>
        post<AAApplication>(`/applications/${id}/resolve`, { sent }),
      ...opts,
    }),
    outreach: useMutation({
      mutationFn: (recipient: string) =>
        post<AAOutreach>(`/applications/${id}/outreach`, { recipient }),
      ...opts,
    }),
  };
}

export const useInterviews = () =>
  useQuery<AAInterview[]>({
    queryKey: ["aa", "interviews"],
    queryFn: () => apiFetch(`${P}/interviews`),
  });

export const usePrepareInterview = () =>
  useMutation({
    mutationFn: (id: string) => post<AAPrepared>(`/interviews/${id}/prepare`),
  });

export const useReviewQueue = () =>
  useQuery<AARecruiting[]>({
    queryKey: ["aa", "review"],
    queryFn: () => apiFetch(`${P}/recruiting?status=needs_review`),
  });

export function useRecruitingActions() {
  const refresh = useRefresh();
  const opts = { onSuccess: refresh };
  return {
    link: useMutation({
      mutationFn: (v: { id: string; application_id: string }) =>
        post<AARecruiting>(`/recruiting/${v.id}/link`, {
          application_id: v.application_id,
        }),
      ...opts,
    }),
    dismiss: useMutation({
      mutationFn: (id: string) =>
        post<AARecruiting>(`/recruiting/${id}/dismiss`),
      ...opts,
    }),
    confirmTime: useMutation({
      mutationFn: (v: { id: string; timezone: string }) =>
        post<AARecruiting>(`/recruiting/${v.id}/confirm-time`, {
          timezone: v.timezone,
        }),
      ...opts,
    }),
  };
}

/** The first email Auto-Apply says when it applies by email: the person's own words. */
export const useAppEmail = () =>
  useQuery<AAEmail>({
    queryKey: ["aa", "email"],
    queryFn: () => apiFetch(`${P}/email`),
  });

export function useSaveAppEmail() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: {
      subject: string;
      body: string;
      variables: Record<string, string>;
    }) => apiFetch<AAEmail>(`${P}/email`, { method: "PUT", body: json(body) }),
    onSuccess: refresh,
  });
}

export const usePreviewAppEmail = () =>
  useMutation({
    mutationFn: (body: {
      subject: string;
      body: string;
      variables: Record<string, string>;
    }) => post<AAEmailPreview>("/email/preview", body),
  });
