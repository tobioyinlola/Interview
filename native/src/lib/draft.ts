import { useQuery } from "@tanstack/react-query";

import type { AAProfile, Me, Notes } from "@web/api/types";
import { type Draft, fromProfile, toProfileIn } from "@web/features/autoapply/setup/draft";

import { api } from "./api";
import { aa, client } from "./data";

export type { Draft };

const KEY = ["setup-draft"];

/** What the setup screens edit. It starts from what is saved and is shared by every step, since each
 *  step is its own screen. Choices this app has no control for yet travel through untouched. */
export function useDraft() {
  const q = useQuery({
    queryKey: KEY,
    staleTime: Infinity,
    gcTime: 0, // forgotten when setup closes, so opening it again starts from what is saved
    queryFn: async (): Promise<Draft> => {
      const [profile, me, notes] = await Promise.all([
        api<AAProfile>("/api/autoapply/profile"),
        api<Me>("/api/me"),
        api<Notes>("/api/notes"),
      ]);
      const d = fromProfile(profile);
      if (profile.version === 0) {
        // a first search starts from what they said when they signed up
        if (!d.arrangement.length) d.arrangement = [...(me.onboarding?.arrangement ?? [])];
        // near misses are still worth seeing, so their level only puts better matches first
        const level = me.onboarding?.level;
        if (!d.seniority.length && level) d.seniority = [level === "entry" ? "junior" : level];
        d.pickFirst = true;
        if (!d.roles.length && notes.role.trim()) d.roles = [notes.role.trim()];
      }
      return d;
    },
  });
  const set = (patch: Partial<Draft>) =>
    client.setQueryData<Draft>(KEY, (old) => (old ? { ...old, ...patch } : old));
  return { d: q.data, error: q.error, retry: () => void q.refetch(), set };
}

/** Saves the choices as they are now, not as last drawn: a quick tap on Next right after a choice
 *  must not lose it. */
export async function saveDraft(patch: Partial<Draft> = {}) {
  const d = client.getQueryData<Draft>(KEY);
  if (!d) throw new Error("Your choices are still loading. Try again.");
  await aa.saveProfile(toProfileIn({ ...d, ...patch }));
  await client.invalidateQueries({ queryKey: ["aa"] });
}
