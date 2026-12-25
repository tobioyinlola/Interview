/** Looks like a whole email address. The link we send is the real check. */
export const emailOk = (raw: string): boolean =>
  /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(raw.trim());

const SLIPS: Record<string, string> = {
  "gmial.com": "gmail.com",
  "gmai.com": "gmail.com",
  "gmal.com": "gmail.com",
  "gmil.com": "gmail.com",
  "gnail.com": "gmail.com",
  "gamil.com": "gmail.com",
  "gmaill.com": "gmail.com",
  "gmail.con": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.cm": "gmail.com",
  "yaho.com": "yahoo.com",
  "yahooo.com": "yahoo.com",
  "yahoo.con": "yahoo.com",
  "hotmial.com": "hotmail.com",
  "hotmai.com": "hotmail.com",
  "hotmail.con": "hotmail.com",
  "outlok.com": "outlook.com",
  "outlook.con": "outlook.com",
  "iclod.com": "icloud.com",
  "icloud.con": "icloud.com",
};

/** The address they probably meant, when the end of it is a common slip; otherwise null. */
export function suggestEmail(raw: string): string | null {
  const [name, host, ...rest] = raw.trim().split("@");
  if (!name || !host || rest.length) return null;
  const right = SLIPS[host.toLowerCase()];
  return right ? `${name}@${right}` : null;
}
