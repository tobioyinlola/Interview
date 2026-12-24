import { store } from "./store";

const KEY = "im-session-token";
let current: string | null = null;
let loading: Promise<void> | null = null;

/** Reads the saved sign-in once, before the first request. */
export function loadToken(): Promise<void> {
  loading ??= store
    .get(KEY)
    .then((v) => {
      current = v;
    })
    .catch(() => {
      current = null;
    });
  return loading;
}

export const token = () => current;

export async function saveToken(next: string | null): Promise<void> {
  current = next;
  try {
    if (next) await store.set(KEY, next);
    else await store.remove(KEY);
  } catch {
    /* storage refused: they stay signed in until the app closes */
  }
}
