export { fitsLine, salary, tileOf, words } from "@web/features/autoapply/jobs";
export { STAGE, STATUS, statusOf } from "@web/features/autoapply/status";

export const day = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
      })
    : "";
export const when = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleString(undefined, {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      })
    : "";
export const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** "1 job", "37 jobs". */
export const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
