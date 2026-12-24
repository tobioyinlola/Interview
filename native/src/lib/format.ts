export { STAGE, STATUS } from "@web/features/autoapply/status";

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
/** Kobo as naira: 500000 is "₦5,000". Grouped by hand, as not every phone knows en-NG. */
export const naira = (kobo: number) =>
  `₦${String(Math.round(kobo / 100)).replace(/\B(?=(\d{3})+$)/g, ",")}`;
export const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
