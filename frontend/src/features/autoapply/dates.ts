/** Dates as an answer. The phone app reads this too (native/src/ui/DateAnswer.tsx). */
export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** When they can start: these stay true whenever a form asks. */
export const SOON = ["Immediately", "In 2 weeks", "In 1 month", "In 2 months"];

export type Day = { y: number; m: number; d: number }; // m from 1

export const daysIn = (y: number, m: number) => new Date(y, m, 0).getDate();

/** "15 January 2027", or "January 2027" for a month. */
export const sayDay = ({ y, m, d }: Day) => `${d} ${MONTHS[m - 1]} ${y}`;
export const sayMonth = (y: number, m: number) => `${MONTHS[m - 1]} ${y}`;

/** The day in an answer, or null when it is not one. */
export function dayOf(value: string): Day | null {
  const x = /^(\d{1,2}) ([A-Za-z]+) (\d{4})$/.exec(value.trim());
  const m = x ? MONTHS.indexOf(x[2]) + 1 : 0;
  return x && m ? { y: +x[3], m, d: +x[1] } : null;
}

export function monthOf(value: string): { y: number; m: number } | null {
  const x = /^([A-Za-z]+) (\d{4})$/.exec(value.trim());
  const m = x ? MONTHS.indexOf(x[1]) + 1 : 0;
  return x && m ? { y: +x[2], m } : null;
}

const two = (n: number) => String(n).padStart(2, "0");
export const isoOf = ({ y, m, d }: Day) => `${y}-${two(m)}-${two(d)}`;
export function dayFromIso(iso: string): Day | null {
  const [y, m, d] = iso.split("-").map(Number);
  return y > 1900 && m && d ? { y, m, d } : null;
}
