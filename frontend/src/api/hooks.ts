import { zone } from "../analytics/context";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { trackFeature } from "../analytics";
import { setOptOut } from "../analytics/client";
import { ApiError, apiFetch } from "./client";
import { APP_SHELL, hasSessionToken } from "./session";
import { isIosApp, isNativeApp } from "../app/native";
import { newAppChallenge } from "../features/auth/nativeGoogle";
import { forgetPerson } from "../features/auth/remembered";
import { savedUtm } from "../features/referral/invite";
import { POLL_MS, isActive } from "./polling";
import type {
  Billing,
  BriefEdit,
  BriefEditResult,
  Company,
  CompanyCreated,
  CompanyDetail,
  CompanyInput,
  CompanySummary,
  Me,
  Notes,
  NotesInput,
  OnboardingInput,
  CvUpload,
  SessionCreated,
  SessionDetail,
  SessionList,
  UsageSummary,
  Source,
} from "./types";

const json = (body: unknown) => JSON.stringify(body);

/** The signed-in user, or null when not signed in (a 401 is an answer, not an error). */
export function useMe() {
  return useQuery<Me | null>({
    queryKey: ["me"],
    retry: false,
    staleTime: 60_000,
    queryFn: async () => {
      // The installed apps sign in with a saved token, never a cookie. With none saved, nobody can
      // be signed in and the server would only say no, so a first launch does not wait for it:
      // the sign-in page opens at once instead of an empty screen until the first call is answered.
      if (APP_SHELL && !hasSessionToken()) return null;
      try {
        return await apiFetch<Me>("/api/me");
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
  });
}

/** Which sign-in methods the server offers (Google only when it is configured). */
export function useProviders() {
  return useQuery<{ google: boolean; country?: string | null }>({
    queryKey: ["providers"],
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: () =>
      apiFetch<{ google: boolean; country?: string | null }>(
        `/api/auth/providers?zone=${encodeURIComponent(zone())}`,
      ),
  });
}

/** In an installed app the emailed link opens in the phone's or computer's browser. Sending a
 *  challenge with the request lets that browser hand the person back to the app, signed in. */
const appChallenge = async () =>
  isNativeApp() ? { app_challenge: await newAppChallenge() } : {};

export function useSignUp() {
  return useMutation({
    mutationFn: async (v: {
      email: string;
      password: string;
      full_name: string;
      country: string;
      news: boolean;
      ref?: string;
    }) =>
      apiFetch<{ status: string }>("/api/auth/signup", {
        method: "POST",
        body: json({
          ...v,
          utm: savedUtm(),
          // Apple does not let an app ask for posts in return for a feature
          can_share: !isIosApp(),
          ...(await appChallenge()),
        }),
      }),
    onSuccess: () => trackFeature("signup_submit"),
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { email: string; password: string }) =>
      apiFetch<Me>("/api/auth/login", { method: "POST", body: json(v) }),
    onSuccess: (me) => {
      qc.setQueryData(["me"], me);
      trackFeature("login_submit");
    },
  });
}

/** What a person can change about themselves. Only the fields sent are changed; "" clears one. */
export interface ProfileChange {
  full_name?: string;
  phone?: string;
  location?: string;
  headline?: string;
  linkedin_url?: string;
}

export function useSaveProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (change: ProfileChange) =>
      apiFetch<Me>("/api/profile", {
        method: "PUT",
        body: json(change),
      }),
    onSuccess: (me) => qc.setQueryData(["me"], me),
  });
}

/** Change the password, or set a first one (no current password then). */
export function useChangePassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { current_password?: string; new_password: string }) =>
      apiFetch<Me>("/api/account/password", {
        method: "PUT",
        body: json(v),
      }),
    onSuccess: (me) => qc.setQueryData(["me"], me),
  });
}

export function useBilling() {
  return useQuery<Billing>({
    queryKey: ["billing"],
    queryFn: () => apiFetch<Billing>("/api/billing"),
  });
}

/** Claim the free Pro days earned by inviting friends. */
export function useRedeemReward() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<Billing>("/api/billing/redeem", { method: "POST" }),
    onSuccess: (b) => {
      qc.setQueryData(["billing"], b);
      void qc.invalidateQueries({ queryKey: ["billing", "history"] });
    },
  });
}

/** Turn usage statistics off or on for the account, on every device. Off also deletes what was kept. */
export function useAnalyticsPreference() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (optOut: boolean) =>
      apiFetch<{ opt_out: boolean }>("/api/analytics/preference", {
        method: "PUT",
        body: json({ opt_out: optOut }),
      }),
    onSuccess: ({ opt_out }) => {
      setOptOut(opt_out);
      qc.setQueryData<Me | null>(["me"], (me) =>
        me ? { ...me, analytics_opt_out: opt_out } : me,
      );
    },
  });
}

/** Tips and news by email, on or off. */
export function useMarketingEmails() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (on: boolean) =>
      apiFetch<{ on: boolean }>("/api/account/marketing-emails", {
        method: "PUT",
        body: json({ on }),
      }),
    onSuccess: ({ on }) =>
      qc.setQueryData<Me | null>(["me"], (me) =>
        me ? { ...me, marketing_emails: on } : me,
      ),
  });
}

/** Remember that the first-time tour was finished or skipped. */
export function useSaveTour() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (done: boolean) =>
      apiFetch<Me>("/api/tour", { method: "PUT", body: json({ done }) }),
    onSuccess: (me) => qc.setQueryData(["me"], me),
  });
}

export function useSaveOnboarding() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: OnboardingInput) =>
      apiFetch<Me>("/api/onboarding", { method: "PUT", body: json(input) }),
    onSuccess: (me) => qc.setQueryData(["me"], me),
  });
}

export function useRequestReset() {
  return useMutation({
    mutationFn: (email: string) =>
      apiFetch<{ status: string }>("/api/auth/request-reset", {
        method: "POST",
        body: json({ email }),
      }),
  });
}

export function useResetPassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { token: string; password: string }) =>
      apiFetch<Me>("/api/auth/reset-password", {
        method: "POST",
        body: json(v),
      }),
    onSuccess: (me) => qc.setQueryData(["me"], me),
  });
}

/** Opening an emailed link signs this browser in, unless an installed app asked for the link: then
 *  the browser gets a one-time code to hand back to the app instead. */
export function useVerifyLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (token: string) =>
      apiFetch<Me | { app_code: string }>("/api/auth/verify", {
        method: "POST",
        body: json({ token }),
      }),
    onSuccess: (result) => {
      if (!("app_code" in result)) qc.setQueryData(["me"], result);
    },
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<{ status: string }>("/api/auth/logout", { method: "POST" }),
    onSuccess: () => {
      qc.clear();
      qc.setQueryData(["me"], null);
    },
  });
}

export function useNotes() {
  return useQuery<Notes>({
    queryKey: ["notes"],
    queryFn: () => apiFetch<Notes>("/api/notes"),
  });
}

/** The target role. The text of the notes comes only from the CV upload. */
export function saveRole(role: string) {
  return apiFetch<Notes>("/api/notes", {
    method: "PUT",
    body: json({ role } satisfies NotesInput),
  });
}

/** Send a CV as the raw request body. The server reads the type from the file's own bytes. */
export function useUploadCv() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) =>
      apiFetch<CvUpload>("/api/notes/cv", {
        method: "POST",
        body: file,
        headers: {
          "content-type": file.type || "application/octet-stream",
          "x-filename": encodeURIComponent(file.name),
        },
      }),
    onSuccess: (notes) => {
      qc.setQueryData(["notes"], notes);
      trackFeature("cv_upload");
    },
  });
}

export function useRemoveCv() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<Notes>("/api/notes/cv", { method: "DELETE" }),
    onSuccess: (notes) => {
      qc.setQueryData(["notes"], notes);
      trackFeature("cv_remove");
    },
  });
}

export function useDeleteAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<{ status: string }>("/api/account", { method: "DELETE" }),
    onSuccess: () => {
      forgetPerson();
      qc.clear();
      qc.setQueryData(["me"], null);
    },
  });
}

// ----------------------------------------------------------------- companies

export function useCompanies() {
  return useQuery<CompanySummary[]>({
    queryKey: ["companies"],
    queryFn: () => apiFetch<CompanySummary[]>("/api/companies"),
    // keep the list's status chips fresh while anything is still researching
    refetchInterval: (q) =>
      q.state.data?.some((c) => isActive(c.job_status)) ? POLL_MS : false,
  });
}

/** One company with its brief, sources and latest job. Polls while research is running, so the
 *  page updates without a reload and survives leaving and coming back. */
export function useCompany(id: string) {
  return useQuery<CompanyDetail>({
    queryKey: ["company", id],
    queryFn: () => apiFetch<CompanyDetail>(`/api/companies/${id}`),
    refetchInterval: (q) =>
      isActive(q.state.data?.job?.status) ? POLL_MS : false,
  });
}

export function useCreateCompany() {
  const qc = useQueryClient();
  return useMutation({
    // One key per attempt: a double click or retry cannot start two research jobs.
    mutationFn: ({ input, key }: { input: CompanyInput; key: string }) =>
      apiFetch<CompanyCreated>("/api/companies", {
        method: "POST",
        body: json(input),
        headers: { "idempotency-key": key },
      }),
    onSuccess: () => {
      trackFeature("company_add");
      return qc.invalidateQueries({ queryKey: ["companies"] });
    },
  });
}

export function useUpdateCompany(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CompanyInput) =>
      apiFetch<Company>(`/api/companies/${id}`, {
        method: "PUT",
        body: json(input),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["company", id] });
      void qc.invalidateQueries({ queryKey: ["companies"] });
    },
  });
}

export function useDeleteCompany(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<{ status: string }>(`/api/companies/${id}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      qc.removeQueries({ queryKey: ["company", id] });
      void qc.invalidateQueries({ queryKey: ["companies"] });
    },
  });
}

export function useRerunResearch(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<{ job_id: string }>(`/api/companies/${id}/research`, {
        method: "POST",
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["company", id] }),
  });
}

export function usePasteSource(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { title: string; text: string }) =>
      apiFetch<Source>(`/api/companies/${id}/sources/paste`, {
        method: "POST",
        body: json(input),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["company", id] }),
  });
}

export function useRemoveSource(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sourceId: string) =>
      apiFetch<{ status: string }>(`/api/companies/${id}/sources/${sourceId}`, {
        method: "DELETE",
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["company", id] }),
  });
}

// ------------------------------------------------------------------ sessions

/** Interviews are switched on per person when they ask. Locked only when the server says so. */
export function useInterviewAccess(): "none" | "requested" | "active" {
  const access = useMe().data?.interview_access;
  return access === "none" || access === "requested" ? access : "active";
}

export function useRequestInterviews() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<{ access: string }>("/api/interviews/request", {
        method: "POST",
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["me"] }),
  });
}

export function useCreateSession() {
  const qc = useQueryClient();
  return useMutation({
    onSettled: () => void qc.invalidateQueries({ queryKey: ["billing"] }),
    mutationFn: ({
      companyId,
      role,
      key,
      interviewId,
      mode = "mock",
      authorizedBy,
      kind = "general",
      codeLanguage = "python",
      techStack = [],
      techLevel = "",
    }: {
      companyId: string | null;
      role?: string;
      key: string;
      interviewId?: string;
      mode?: "mock" | "assisted" | "standard";
      authorizedBy?: string;
      kind?: "general" | "technical";
      codeLanguage?: string;
      techStack?: string[];
      techLevel?: string;
    }) =>
      apiFetch<SessionCreated>("/api/sessions", {
        method: "POST",
        // Consent was agreed once, at sign-up; the server checks that it is on record.
        body: json({
          ...(interviewId
            ? { interview_id: interviewId }
            : { company_id: companyId, role }),
          mode,
          kind,
          ...(kind === "technical"
            ? {
                code_language: codeLanguage,
                tech_stack: techStack,
                tech_level: techLevel,
              }
            : {}),
          ...(mode === "assisted"
            ? { assist_authorized: true, assist_authorized_by: authorizedBy }
            : {}),
        }),
        headers: { "idempotency-key": key },
      }),
    onSuccess: (_created, v) =>
      trackFeature("interview_start", {
        mode: v.mode ?? "mock",
        detail: v.kind ?? "general",
      }),
  });
}

export function fetchAudioToken(sessionId: string) {
  return apiFetch<{
    audio_token: string;
    expires_in: number;
    sample_rate: number;
  }>(`/api/sessions/${sessionId}/audio-token`, { method: "POST" });
}

export function endSessionApi(sessionId: string) {
  return apiFetch<{ status: string; utterances: number; suggestions: number }>(
    `/api/sessions/${sessionId}/end`,
    { method: "POST" },
  ).then((r) => {
    trackFeature("interview_end");
    return r;
  });
}

export function useSessionDetail(id: string) {
  return useQuery<SessionDetail>({
    queryKey: ["session", id],
    queryFn: () => apiFetch<SessionDetail>(`/api/sessions/${id}`),
    refetchInterval: (q) =>
      q.state.data?.scoring_status === "running" ? POLL_MS : false,
  });
}

// ------------------------------------------------------------- M4: editing etc.

/** Send only the facts that changed: edit text, pin, add the user's own, or delete. */
export function useEditBrief(companyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (facts: BriefEdit[]) =>
      apiFetch<BriefEditResult>(`/api/companies/${companyId}/brief`, {
        method: "PUT",
        body: json({ facts }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["company", companyId] }),
  });
}

export function sendFeedback(suggestionId: string, value: "up" | "down") {
  return apiFetch<{ status: string }>(
    `/api/suggestions/${suggestionId}/feedback`,
    {
      method: "POST",
      body: json({ value }),
    },
  ).then((r) => {
    trackFeature("answer_rate", { detail: value });
    return r;
  });
}

export function useSessions() {
  return useInfiniteQuery<SessionList>({
    queryKey: ["sessions"],
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      apiFetch<SessionList>(
        `/api/sessions?limit=20${pageParam ? `&cursor=${encodeURIComponent(String(pageParam))}` : ""}`,
      ),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
}

export function useDeleteSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ status: string }>(`/api/sessions/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sessions"] }),
  });
}

/** Start scoring, then keep refreshing the session until scoring finishes. */
export function useScoreSession(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<{ status: string }>(`/api/sessions/${id}/score`, {
        method: "POST",
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["session", id] }),
  });
}

/** The owner's cost view. Only admins can load it (everyone else gets a 404). */
export function useAdminUsage(days: number) {
  return useQuery<UsageSummary>({
    queryKey: ["admin-usage", days],
    queryFn: () => apiFetch<UsageSummary>(`/api/admin/usage?days=${days}`),
    retry: false,
  });
}
