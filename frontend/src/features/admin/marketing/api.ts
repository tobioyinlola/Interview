import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "../../../api/client";
import type {
  AnnouncementDraft,
  AnnouncementList,
  AnnouncementOut,
  MarketingBuilder,
  Rules,
  SegmentList,
  SegmentOut,
  SegmentPreview,
  TagsOut,
} from "../../../api/types";

const base = "/api/admin/marketing";
const post = <T>(path: string, body?: unknown) =>
  apiFetch<T>(`${base}${path}`, {
    method: "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** Everything that changes who is in a segment, a tag or an audience refreshes all of them. */
function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["admin"] });
}

export const useBuilder = () =>
  useQuery<MarketingBuilder>({
    queryKey: ["admin", "marketing", "builder"],
    queryFn: () => apiFetch(`${base}/builder`),
  });

export const useSegments = () =>
  useQuery<SegmentList>({
    queryKey: ["admin", "marketing", "segments"],
    queryFn: () => apiFetch(`${base}/segments`),
  });

export const usePreview = () =>
  useMutation({
    mutationFn: (rules: Rules) =>
      post<SegmentPreview>("/segments/preview", { rules }),
  });

export interface SegmentDraft {
  name: string;
  description: string;
  rules: Rules;
}

export function useSaveSegment(id: string | null) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (d: SegmentDraft) =>
      id
        ? apiFetch<SegmentOut>(`${base}/segments/${id}`, {
            method: "PUT",
            body: JSON.stringify(d),
          })
        : post<SegmentOut>("/segments", d),
    onSuccess: refresh,
  });
}

export function useDeleteSegment() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<void>(`${base}/segments/${id}`, { method: "DELETE" }),
    onSuccess: refresh,
  });
}

export function useTagSegment() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (v: { id: string; tag: string }) =>
      post<{ tag: string; newly_tagged: number }>(`/segments/${v.id}/tag`, {
        tag: v.tag,
      }),
    onSuccess: refresh,
  });
}

export const useTags = () =>
  useQuery<TagsOut>({
    queryKey: ["admin", "marketing", "tags"],
    queryFn: () => apiFetch(`${base}/tags`),
  });

export function useRefreshTags() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: () => post<TagsOut>("/tags/refresh"),
    onSuccess: refresh,
  });
}

export function useDeleteTag() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (tag: string) =>
      apiFetch<void>(`${base}/tags/${encodeURIComponent(tag)}`, {
        method: "DELETE",
      }),
    onSuccess: refresh,
  });
}

export function useTagUser(userId: string) {
  const refresh = useRefresh();
  return {
    add: useMutation({
      mutationFn: (tag: string) =>
        post<{ tag: string }>(`/users/${userId}/tags`, { tag }),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (tag: string) =>
        apiFetch<void>(
          `${base}/users/${userId}/tags/${encodeURIComponent(tag)}`,
          { method: "DELETE" },
        ),
      onSuccess: refresh,
    }),
  };
}

export const useAnnouncements = () =>
  useQuery<AnnouncementList>({
    queryKey: ["admin", "marketing", "announcements"],
    queryFn: () => apiFetch(`${base}/announcements`),
  });

export function useSaveAnnouncement(id: string | null) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (d: AnnouncementDraft) =>
      id
        ? apiFetch<AnnouncementOut>(`${base}/announcements/${id}`, {
            method: "PUT",
            body: JSON.stringify(d),
          })
        : post<AnnouncementOut>("/announcements", d),
    onSuccess: refresh,
  });
}

export function useAnnouncementAction() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (v: {
      id: string;
      action: "pause" | "resume" | "delete";
    }): Promise<void> => {
      if (v.action === "delete")
        await apiFetch<void>(`${base}/announcements/${v.id}`, {
          method: "DELETE",
        });
      else await post<AnnouncementOut>(`/announcements/${v.id}/${v.action}`);
    },
    onSuccess: refresh,
  });
}
