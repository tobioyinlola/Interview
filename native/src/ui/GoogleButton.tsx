import { useRouter } from "expo-router";
import { type ReactNode, useState } from "react";

import { openGoogle } from "@/lib/browser";
import { useProviders } from "@/lib/data";
import { Or } from "./Auth";
import { Button, Fail } from "./kit";

/** Above the form, and only when the server offers Google. */
export function GoogleButton({
  mode,
  code,
  children,
}: {
  mode: "signin" | "signup";
  code?: string;
  children?: ReactNode; // small print under the button
}) {
  const router = useRouter();
  const google = useProviders().data?.google;
  const [error, setError] = useState<unknown>(null);
  if (!google) return null;
  const go = async () => {
    setError(null);
    try {
      const back = await openGoogle(
        mode === "signup" ? { mode, ...(code ? { ref: code } : {}) } : {},
      );
      if (back) router.replace(`/auth${new URL(back).search}` as never);
    } catch (e) {
      setError(e);
    }
  };
  return (
    <>
      <Button kind="white" label="Continue with Google" onPress={() => void go()} />
      <Fail error={error} />
      {children}
      <Or />
    </>
  );
}
