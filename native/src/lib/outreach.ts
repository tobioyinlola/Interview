import { useQuery } from "@tanstack/react-query";

import type { AAEmail, AAEmailPreview, AAMailbox, AAMailboxCheck } from "@web/api/types";
import type { Intro, IntroAsk, IntroEdit } from "@web/features/founder/words";
import type {
  Funnel,
  HuntDelivery,
  HuntSettings,
  HuntTarget,
  HuntTemplate,
  TemplatePreview,
} from "@web/features/startups/types";

import { api, post, put } from "./api";

export type { AAMailbox, HuntSettings, HuntTarget, HuntTemplate };

// --------------------------------------------------------------------- mailbox

const M = "/api/autoapply/mailbox";
export const useMailbox = (enabled = true) =>
  useQuery({ queryKey: ["aa", "mailbox"], enabled, queryFn: () => api<AAMailbox>(M) });

export const mailbox = {
  check: () => post<AAMailboxCheck>(`${M}/check`),
  disconnect: () => post<AAMailbox>(`${M}/disconnect`),
  password: (b: { provider: string; address: string; password: string }) =>
    post<AAMailbox>(`${M}/connect-smtp`, b),
};

// ----------------------------------------- the email sent when a job asks for one

export type AppEmailIn = { subject: string; body: string; variables: Record<string, string> };
export const useAppEmail = (enabled = true) =>
  useQuery({
    queryKey: ["aa", "email"],
    enabled,
    queryFn: () => api<AAEmail>("/api/autoapply/email"),
  });
export const appEmail = {
  save: (b: AppEmailIn) => put<AAEmail>("/api/autoapply/email", b),
  preview: (b: AppEmailIn) => post<AAEmailPreview>("/api/autoapply/email/preview", b),
};

// -------------------------------------------------------------------- startups

const H = "/api/hunt";
const minute = { refetchInterval: 60_000 };
export const useHunt = () =>
  useQuery({ queryKey: ["hunt", "settings"], queryFn: () => api<HuntSettings>(`${H}/settings`) });
export const useTargets = () =>
  useQuery({
    queryKey: ["hunt", "targets"],
    queryFn: () => api<HuntTarget[]>(`${H}/targets`),
    ...minute,
  });
export const useDelivery = () =>
  useQuery({
    queryKey: ["hunt", "delivery"],
    queryFn: () => api<HuntDelivery>(`${H}/delivery`),
    ...minute,
  });
export const useFunnel = () =>
  useQuery({
    queryKey: ["hunt", "funnel"],
    queryFn: () => api<Funnel>(`${H}/funnel`),
    ...minute,
  });
export const useReach = () =>
  useQuery({
    queryKey: ["hunt", "reach"],
    staleTime: 600_000,
    queryFn: () => api<{ companies: number; label: string }>(`${H}/reach`),
  });
export const useTemplate = () =>
  useQuery({ queryKey: ["hunt", "template"], queryFn: () => api<HuntTemplate>(`${H}/template`) });

// ------------------------------------------- reach a founder: one free note a week

const I = "/api/intro";
export const useIntro = () =>
  useQuery({ queryKey: ["intro"], queryFn: () => api<Intro>(I), ...minute });
export const intro = {
  draft: (b: IntroAsk) => post<Intro>(`${I}/draft`, b),
  save: (id: string, b: IntroEdit) => put<Intro>(`${I}/${id}`, b),
  send: (id: string, b: IntroEdit) => post<Intro>(`${I}/${id}/send`, b),
};

export type SettingsIn = Omit<HuntSettings, "mailbox" | "ready" | "prefilled" | "paused">;
export type TemplateIn = Omit<
  HuntTemplate,
  "builtin" | "job_builtin" | "starter" | "unknown" | "redrafted"
>;
export const hunt = {
  ask: () => post(`${H}/access/request`),
  save: (b: SettingsIn) => put<HuntSettings>(`${H}/settings`, b),
  pause: (on: boolean) => post(`${H}/${on ? "pause" : "unpause"}`),
  resume: () => post(`${H}/resume`), // after sending stopped by itself
  reopen: () => post(`${H}/targets/reopen-skipped`),
  act: (id: string, what: "approve" | "skip") => post<HuntTarget>(`${H}/targets/${id}/${what}`),
  edit: (id: string, b: { subject: string; body: string }) =>
    put<HuntTarget>(`${H}/targets/${id}`, b),
  addJob: (url: string) => post("/api/autoapply/jobs", { url }), // an opening, for Auto-Apply
  template: (b: TemplateIn) => put<HuntTemplate>(`${H}/template`, b),
  preview: (b: {
    which: "first" | "follow";
    subject: string;
    body: string;
    variables: Record<string, string>;
  }) => post<TemplatePreview>(`${H}/template/preview`, b),
};
