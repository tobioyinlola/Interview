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

const SIGNS: Record<string, string> = { USD: "$", GBP: "£", EUR: "€", NGN: "₦" };
type Salary = {
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
  salary_period?: string | null;
};
/** The employer's own figures: ["$4,500 – $6,000", "month"], or null when the listing has none. */
export function salary(p: Salary): [string, string | null] | null {
  const code = p.salary_currency ?? "";
  const sign = SIGNS[code] ?? (code ? `${code} ` : "");
  const n = (v: number) => sign + String(Math.round(v)).replace(/\B(?=(\d{3})+$)/g, ",");
  const lo = p.salary_min || null;
  const hi = p.salary_max || null;
  if (!lo && !hi) return null;
  const text =
    lo && hi && lo !== hi
      ? `${n(lo)} – ${n(hi)}`
      : !hi
        ? `From ${n(lo!)}`
        : !lo
          ? `Up to ${n(hi)}`
          : n(hi);
  return [text, p.salary_period ?? null];
}

const WORDS: Record<string, string> = {
  onsite: "On-site",
  full_time: "Full-time",
  part_time: "Part-time",
};
export const words = (v: string) =>
  WORDS[v] ?? (v[0].toUpperCase() + v.slice(1)).replace(/_/g, " ");
