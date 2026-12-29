import type { components } from "../../api/schema";

type Billing = components["schemas"]["BillingOut"];
export type Price = components["schemas"]["PlanPrice"];
export type Currency = Price["currency"];

const SIGN: Record<string, string> = { NGN: "₦", USD: "$" };

/** Kobo or cents as people write them: "₦5,000", "$5", "$21.50". Grouped by hand, as not every
 *  phone knows every locale. */
export function money(amount: number, currency: string) {
  const cents = currency === "NGN" ? 0 : amount % 100;
  const whole = String(
    currency === "NGN" ? Math.round(amount / 100) : Math.floor(amount / 100),
  ).replace(/\B(?=(\d{3})+$)/g, ",");
  return `${SIGN[currency] ?? `${currency} `}${whole}${cents ? `.${String(cents).padStart(2, "0")}` : ""}`;
}

export const sign = (currency: string) => SIGN[currency] ?? currency;

/** What to show first: what they paid in before, else naira in Nigeria and dollars elsewhere. The
 *  device's own time zone says where it is, so nobody is asked and nothing is looked up. */
export function firstCurrency(
  b: { currency?: Billing["currency"]; prices: Price[] },
  zone = Intl.DateTimeFormat().resolvedOptions().timeZone,
): Currency {
  const has = (c?: string | null) => b.prices.some((p) => p.currency === c);
  if (has(b.currency)) return b.currency as Currency;
  const here = zone === "Africa/Lagos" ? "NGN" : "USD";
  return has(here) ? here : b.prices[0].currency;
}

/** "50 credits", "1 credit" */
export const credits = (n: number) =>
  `${n.toLocaleString("en")} ${n === 1 ? "credit" : "credits"}`;

/** What is free right now: "3 applications a day are free. 4 days left." */
export function freeLine(
  b: Pick<
    Billing,
    "free_daily_applications" | "free_application_days" | "free_days_left"
  >,
) {
  if (!b.free_daily_applications) return "Each application uses 1 credit.";
  const free = `${b.free_daily_applications} applications a day are free`;
  if (!b.free_application_days) return `${free}.`;
  if (b.free_days_left === b.free_application_days)
    return `${free} for ${b.free_application_days} days.`;
  return b.free_days_left === 1
    ? `${free}. Last day.`
    : `${free}. ${b.free_days_left} days left.`;
}

/** The most someone can choose to send in a day: the free ones, or more once they hold credits. */
export function mostADay(
  b:
    | Pick<
        Billing,
        | "plans_enabled"
        | "credits"
        | "free_daily_applications"
        | "max_daily_applications"
      >
    | undefined,
) {
  if (!b) return 3; // not known yet: never offer more than what is free
  return b.plans_enabled && b.credits <= 0
    ? Math.max(1, b.free_daily_applications)
    : b.max_daily_applications;
}

/** What one application costs in a pack: "₦91", "$0.09". */
export const each = (
  o: { credits: number; amount: number },
  currency: string,
) => {
  const unit = currency === "NGN" ? 100 : 1; // whole naira, whole cents
  return money(Math.round(o.amount / o.credits / unit) * unit, currency);
};

/** How a line of the wallet's history reads. */
export function lineTitle(l: { kind: string; credits: number }) {
  if (l.kind === "used")
    return `${-l.credits} ${l.credits === -1 ? "application" : "applications"}`;
  if (l.kind === "referral") return "Invite reward";
  if (l.kind === "refund") return "Refunded";
  return l.kind === "moved" ? "Your days, as credits" : "Bought";
}

/** Can credits be bought here? Never in an iPhone app: Apple does not allow it. */
export const canBuy = (
  b: Pick<Billing, "payments_enabled"> | undefined,
  iphone: boolean,
) => !!b?.payments_enabled && !iphone;
