import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";

import type {
  AAInterview,
  BriefEdit,
  BriefEditResult,
  Company,
  CompanyCreated,
  CompanyDetail,
  CompanyInput,
  CompanySummary,
  SessionCreated,
  SessionDetail,
  SessionList,
} from "@web/api/types";
import { POLL_MS, isActive } from "@web/api/polling";
import type { InterviewKind, InterviewMode } from "@web/features/session/options";

import { api, post, put } from "./api";
import { useMe } from "./data";

const once = () => ({ "idempotency-key": Crypto.randomUUID() }); // a double tap makes one

// ------------------------------------------------------------------ interviews

/** Interviews employers offered through Auto-Apply. */
export const useUpcoming = (enabled: boolean) =>
  useQuery({
    queryKey: ["aa", "interviews"],
    enabled,
    queryFn: () => api<AAInterview[]>("/api/autoapply/interviews"),
  });

export const useSessions = () =>
  useInfiniteQuery({
    queryKey: ["sessions"],
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      api<SessionList>(
        `/api/sessions?limit=20${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`,
      ),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });

export const useSession = (id: string) =>
  useQuery({
    queryKey: ["session", id],
    queryFn: () => api<SessionDetail>(`/api/sessions/${id}`),
    refetchInterval: (q) => (q.state.data?.scoring_status === "running" ? POLL_MS : false),
  });

export type NewInterview = {
  company: string | null;
  interview?: string; // from Auto-Apply: brings its own company, CV and job
  role?: string;
  mode: InterviewMode;
  kind: InterviewKind;
  language: string;
  stack: string[];
  level: string;
  authorizedBy: string;
};

/** Interviews are switched on per person when they ask. Locked only when the server says so. */
export function useInterviewAccess(): "none" | "requested" | "active" {
  const access = useMe().data?.interview_access;
  return access === "none" || access === "requested" ? access : "active";
}

export const interviews = {
  ask: () => post("/api/interviews/request"),
  start: (v: NewInterview) =>
    api<SessionCreated>("/api/sessions", {
      method: "POST",
      headers: once(),
      body: {
        ...(v.interview ? { interview_id: v.interview } : { company_id: v.company, role: v.role }),
        mode: v.mode,
        kind: v.kind,
        ...(v.kind === "technical"
          ? { code_language: v.language, tech_stack: v.stack, tech_level: v.level }
          : {}),
        ...(v.mode === "assisted"
          ? { assist_authorized: true, assist_authorized_by: v.authorizedBy }
          : {}),
      },
    }),
  prepare: (id: string) => post(`/api/autoapply/interviews/${id}/prepare`),
  audioToken: async (id: string) =>
    (await post<{ audio_token: string }>(`/api/sessions/${id}/audio-token`)).audio_token,
  end: (id: string) => post(`/api/sessions/${id}/end`),
  score: (id: string) => post(`/api/sessions/${id}/score`),
  remove: (id: string) => api(`/api/sessions/${id}`, { method: "DELETE" }),
  transcript: (id: string) => api<string>(`/api/sessions/${id}/transcript.txt`, { text: true }),
  rate: (suggestion: string, value: "up" | "down") =>
    post(`/api/suggestions/${suggestion}/feedback`, { value }),
};

// ------------------------------------------------------------------- companies

export const useCompanies = () =>
  useQuery({
    queryKey: ["companies"],
    queryFn: () => api<CompanySummary[]>("/api/companies"),
    refetchInterval: (q) => (q.state.data?.some((x) => isActive(x.job_status)) ? POLL_MS : false),
  });

export const useCompany = (id: string) =>
  useQuery({
    queryKey: ["companies", id],
    enabled: !!id,
    queryFn: () => api<CompanyDetail>(`/api/companies/${id}`),
    refetchInterval: (q) => (isActive(q.state.data?.job?.status) ? POLL_MS : false),
  });

const C = "/api/companies";
export const companies = {
  add: (body: CompanyInput) =>
    api<CompanyCreated>(C, { method: "POST", body, headers: once() }).then((r) => r.company),
  save: (id: string, body: CompanyInput) => put<Company>(`${C}/${id}`, body),
  remove: (id: string) => api(`${C}/${id}`, { method: "DELETE" }),
  research: (id: string) => post(`${C}/${id}/research`),
  facts: (id: string, facts: BriefEdit[]) => put<BriefEditResult>(`${C}/${id}/brief`, { facts }),
  paste: (id: string, b: { title: string; text: string }) => post(`${C}/${id}/sources/paste`, b),
  removeSource: (id: string, source: string) =>
    api(`${C}/${id}/sources/${source}`, { method: "DELETE" }),
};
