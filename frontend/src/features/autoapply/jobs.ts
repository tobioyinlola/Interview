/** How a job is described, on the website and in the phone app (native/src/lib/format.ts). */
const SIGNS: Record<string, string> = {
  USD: "$",
  GBP: "£",
  EUR: "€",
  NGN: "₦",
};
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
  const n = (v: number) =>
    sign + String(Math.round(v)).replace(/\B(?=(\d{3})+$)/g, ",");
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

const WISH: Record<string, string> = {
  role: "role",
  location: "place",
  arrangement: "way of working",
  seniority: "level",
  contract: "type of work",
  industry: "industry",
  salary: "pay",
  sponsorship: "visa",
};
/** "role, place and pay", for "Fits your …". */
export const fitsLine = (keys: string[]): string | undefined => {
  const w = keys.map((k) => WISH[k]).filter(Boolean);
  return w.length > 1
    ? `${w.slice(0, -1).join(", ")} and ${w[w.length - 1]}`
    : w[0];
};

const TILES = [
  ["#7B5CFF", "#4B2BD6"],
  ["#FF7A3D", "#F0246E"],
  ["#1FA2FF", "#2456E6"],
  ["#14B88A", "#0A7F78"],
  ["#F5A524", "#E0622B"],
  ["#3B3B40", "#1A1A1C"],
];
/** The two colours behind a company's first letter, always the same for that company. */
export const tileOf = (company: string) =>
  TILES[
    [...company].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) % 9973, 7) %
      TILES.length
  ];

/** What the jobs on Home can be narrowed by, besides what the search itself uses. */
export const PLACES = ["remote", "hybrid", "onsite"];
export const STATES = [
  ["queue", "In queue"],
  ["submitted,sent_email", "Sent"],
  ["available", "Available"],
  ["confirmation_pending", "Checking it arrived"],
  ["needs_input,needs_answer", "Needs you"],
  ["apply_yourself,applied_by_you", "Apply yourself"],
  ["skipped", "Skipped"],
  ["failed", "Failed"],
] as const;
