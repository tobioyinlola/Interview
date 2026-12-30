import type { AAGap } from "../../api/types";

/** How a question is put to the person. The phone app reads this too (native/src/ui/AnswerBox.tsx),
 *  so both ask the same way. */
export type Ask = Partial<
  Pick<
    AAGap,
    | "control"
    | "options"
    | "note"
    | "multi"
    | "pick_min"
    | "pick_max"
    | "details"
    | "typed"
    | "may_not_apply"
    | "limit"
    | "after"
    | "date"
    | "soon"
  >
>;

export const YES_NO = ["Yes", "No"];

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Above the choices, when more than one may be picked. */
export function pickLine(q: Ask): string {
  const { pick_min: least, pick_max: most } = q;
  if (!q.multi) return "";
  if (least && least === most) return `Choose ${least}`;
  if (least && most) return `Choose ${least} to ${most}`;
  if (most) return `Choose up to ${most}`;
  if (least && least > 1) return `Choose at least ${least}`;
  return "Choose all that fit you";
}

/** The choices to show, or null when it is answered in words. */
export const choicesOf = (q: Ask): string[] | null =>
  q.options?.length ? q.options : q.control === "yesno" ? YES_NO : null;

/** Several choices travel as one text, with ";" between them. */
export const picksOf = (value: string) => value.split(";").filter(Boolean);

export function togglePick(q: Ask, value: string, option: string): string {
  const on = picksOf(value);
  if (on.includes(option)) return on.filter((o) => o !== option).join(";");
  if (q.pick_max && on.length >= q.pick_max) return value; // take one away first
  return [...on, option].join(";");
}

/** "Yes. I built one last year" is a choice and a few words about it. */
export function splitDetails(value: string): [string, string] {
  const m = /^(yes|no)(?:\. ?|$)/i.exec(value);
  return m ? [m[1], value.slice(m[0].length)] : ["", value];
}
export const joinDetails = (said: string, more: string) =>
  more ? `${said}. ${more}` : said;

/** Is this enough to go on? */
export function answered(q: Ask, value: string): boolean {
  if (!value.trim()) return false;
  if (!q.multi) return true;
  const n = picksOf(value).length;
  return n >= (q.pick_min || 1) && (!q.pick_max || n <= q.pick_max);
}

/** Picking the choice is the whole answer: nothing else to press. */
export const oneTap = (q: Ask) => !!choicesOf(q) && !q.multi && !q.details;

/** The job a question is for. */
export function jobLine(q: AAGap): string {
  const [first] = q.asked_by ?? [];
  if (!first) return `Asked by ${count(q.jobs, "job")}`;
  const { title, company, region } = first.posting;
  const more = q.jobs > 1 ? ` and ${count(q.jobs - 1, "more job")}` : "";
  return `${title} at ${company}${more || (region ? ` · ${region}` : "")}`;
}

/** The card and the notice about all of them. */
export function asksLine(g: {
  questions: unknown[];
  unlocks: number;
  waiting: number;
}): string {
  const n = g.questions.length;
  return n > 5
    ? `${count(g.waiting, "job")} ${g.waiting === 1 ? "needs" : "need"} your answers`
    : `Answer ${count(n, "question")}, unlock ${count(g.unlocks || g.waiting, "job")}`;
}
