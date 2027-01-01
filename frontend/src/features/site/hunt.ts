/** The job someone looked for on the website, kept in the browser so that sign-up and the first
 *  questions start from it instead of asking again. */
const KEY = "im-hunt";

export type Hunt = { role: string; country: string };

export function saveHunt(h: Hunt): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(h));
  } catch {
    /* storage can be blocked: they are asked again */
  }
}

export function savedHunt(): Hunt | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Hunt) : null;
  } catch {
    return null;
  }
}

export function forgetHunt(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing was kept */
  }
}
