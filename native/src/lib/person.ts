import { useQuery } from "@tanstack/react-query";

import type { Me } from "@web/api/types";

import { store } from "./store";

/** Who last signed in on this phone, so coming back asks for the password alone. Kept in the
 *  phone's locked storage: an address and a name, never anything that signs them in. "Not you?" and
 *  deleting the account remove it. */
export type Person = {
  email: string;
  name: string;
  password: boolean; // false for people who only use Google or an emailed link
};

const KEY = "im-last-person";

export const rememberPerson = (me: Me) =>
  store
    .set(
      KEY,
      JSON.stringify({
        email: me.email,
        name: me.full_name ?? "",
        password: !!me.has_password,
      } satisfies Person),
    )
    .catch(() => {}); // next time they type their email

export const forgetPerson = () => store.remove(KEY).catch(() => {});

export async function lastPerson(): Promise<Person | null> {
  try {
    const p = JSON.parse((await store.get(KEY)) ?? "null") as Person | null;
    return p?.email ? p : null;
  } catch {
    return null;
  }
}

export const usePerson = () =>
  useQuery({ queryKey: ["person"], queryFn: lastPerson, gcTime: 0, staleTime: 0 });
