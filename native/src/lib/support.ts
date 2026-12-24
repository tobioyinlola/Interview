import { useQuery } from "@tanstack/react-query";
import Constants from "expo-constants";
import { Platform } from "react-native";

import type { SupportTicket, SupportTicketDetail, SupportTicketInput } from "@web/api/types";

import { api, post } from "./api";
import { client } from "./data";

export type { SupportTicket };
export type Category = NonNullable<SupportTicketInput["category"]>;

const P = "/api/support";
export const useTickets = () =>
  useQuery({
    queryKey: ["support", "tickets"],
    queryFn: () => api<{ items: SupportTicket[] }>(`${P}/tickets`),
  });
export const useTicket = (id: string) =>
  useQuery({
    queryKey: ["support", "ticket", id],
    refetchInterval: 30_000, // an answer shows up without leaving the screen
    queryFn: async () => {
      const t = await api<SupportTicketDetail>(`${P}/tickets/${id}`);
      // opening it marks it read
      for (const k of ["tickets", "unread"])
        void client.invalidateQueries({ queryKey: ["support", k] });
      return t;
    },
  });
export const useUnread = () =>
  useQuery({
    queryKey: ["support", "unread"],
    refetchInterval: 60_000,
    queryFn: () => api<{ count: number }>(`${P}/unread`),
  });

export const support = {
  open: (b: { subject: string; category: Category; body: string }) =>
    post<SupportTicketDetail>(`${P}/tickets`, {
      ...b,
      context: {
        platform: Platform.OS,
        app_version: Constants.expoConfig?.version ?? "",
        page: "new phone app",
      },
    }),
  reply: (id: string, body: string) =>
    post<SupportTicketDetail>(`${P}/tickets/${id}/messages`, { body }),
  resolve: (id: string) => post<SupportTicketDetail>(`${P}/tickets/${id}/resolve`),
};
