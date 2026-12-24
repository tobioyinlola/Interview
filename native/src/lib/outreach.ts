import { useQuery } from "@tanstack/react-query";

import type { AAMailbox, AAMailboxCheck } from "@web/api/types";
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
