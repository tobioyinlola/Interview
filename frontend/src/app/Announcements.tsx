import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

import { platform } from "../analytics/context";
import { apiFetch } from "../api/client";
import type { Notices } from "../api/types";
import { NoticeBanner } from "./NoticeBanner";

const KEY = ["announcements"];

/** What the team wants this person to see. The same account sees the same notice on the website
 *  and in every app; it is asked for again when the app comes back to the front. */
export function Announcements() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const device = platform();
  const q = useQuery<Notices>({
    queryKey: KEY,
    queryFn: () => apiFetch(`/api/announcements/active?platform=${device}`),
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const note = q.data?.items[0];
  const id = note?.id;

  // count a view once for each time the app is opened, not on every refresh
  useEffect(() => {
    if (!id) return;
    const mark = `announcement-seen-${id}`;
    try {
      if (sessionStorage.getItem(mark)) return;
      sessionStorage.setItem(mark, "1");
    } catch {
      /* storage can be unavailable: then it is counted again, which is harmless */
    }
    void report(id, "seen", device);
  }, [id, device]);

  if (!note) return null;
  const drop = () =>
    qc.setQueryData<Notices>(KEY, (old) =>
      old ? { items: old.items.filter((n) => n.id !== note.id) } : old,
    );
  const go = () => {
    void report(note.id, "click", device);
    const url = note.cta_url ?? "";
    if (url.startsWith("/")) navigate(url);
    else window.open(url, "_blank", "noopener,noreferrer");
  };
  return (
    <NoticeBanner
      title={note.title}
      body={note.body}
      kind={note.kind}
      action={
        note.cta_label && note.cta_url ? (
          <button
            type="button"
            data-ev="announcement.click"
            onClick={go}
            className="btn-primary !min-h-[36px]"
          >
            {note.cta_label}
          </button>
        ) : undefined
      }
      onClose={
        note.dismissible
          ? () => {
              void report(note.id, "dismiss", device);
              drop();
            }
          : undefined
      }
    />
  );
}

async function report(
  id: string,
  what: "seen" | "click" | "dismiss",
  p: string,
) {
  try {
    await apiFetch(`/api/announcements/${id}/${what}`, {
      method: "POST",
      body: JSON.stringify({ platform: p }),
    });
  } catch {
    /* a missed count must never get in the way of the person */
  }
}
