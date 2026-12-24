/** What someone chose on the public "Reach a founder" page, kept in the browser so it is still there
 *  after they sign up. It also says why they came: they go straight to it, and may use it in any
 *  browser (it needs none of what a live interview does). */
const KEY = "im-founder";

export type Start = { role: string; region: string };
type Saved = Start & { waiting: boolean };

function read(): Saved | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null; // storage can be blocked: they just choose again
  }
}

function write(v: Saved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    /* not remembered */
  }
}

export const saveStart = (s: Start): void => write({ ...s, waiting: true });
export const savedStart = (): Start | null => read();
export const cameForFounder = (): boolean => read() !== null;
/** They signed up or in to do this and have not been taken there yet. */
export const isWaiting = (): boolean => read()?.waiting === true;
export function arrived(): void {
  const s = read();
  if (s?.waiting) write({ ...s, waiting: false });
}
