import type { components } from "../../api/schema";

type S = components["schemas"];
export type Intro = S["IntroOut"];
export type IntroDraft = S["IntroDraft"];
export type IntroSent = S["IntroSent"];
export type IntroPreview = S["IntroPreviewOut"];
export type IntroAsk = { role: string; regions: string[]; another?: boolean };
export type IntroEdit = S["IntroEdit"];

/** What happened to an introduction, in a word or two. */
export const SENT_STATE: Record<string, string> = {
  sent: "Sent",
  replied: "Replied",
  declined: "Not now",
  bounced: "Didn't arrive",
};

/** "Thursday 31 December": the day the next free introduction opens. */
export const day = (iso: string): string =>
  new Date(iso).toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
