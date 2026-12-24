import type { Me } from "../../api/types";

/** Who last signed in here, so coming back asks for the password alone. Kept in this browser only:
 *  an email address and a name, never anything that signs them in. "Not you?" and deleting the
 *  account remove it. */
export type Remembered = {
  email: string;
  name: string;
  password: boolean; // false for people who only use Google or an emailed link
};

const KEY = "im-last-person";

export function remember(me: Me): void {
  try {
    const who: Remembered = {
      email: me.email,
      name: me.full_name ?? "",
      password: !!me.has_password,
    };
    localStorage.setItem(KEY, JSON.stringify(who));
  } catch {
    /* storage unavailable: next time they type their email */
  }
}

export function remembered(): Remembered | null {
  try {
    const who = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return who && typeof who.email === "string" && who.email
      ? {
          email: who.email,
          name: String(who.name ?? ""),
          password: !!who.password,
        }
      : null;
  } catch {
    return null;
  }
}

export function forgetPerson(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing to remove */
  }
}
