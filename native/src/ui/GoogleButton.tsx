import { useRouter } from "expo-router";
import { useState } from "react";

import { openGoogle } from "@/lib/browser";
import { useProviders } from "@/lib/data";
import { Or } from "./Auth";
import { Button, Fail } from "./kit";

/** Shown only when the server offers Google. */
export function GoogleButton({
  mode,
  code,
  disabled,
}: {
  mode: "signin" | "signup";
  code?: string;
  disabled?: boolean;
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
      <Or />
      <Button
        kind="soft"
        label="Continue with Google"
        disabled={disabled}
        onPress={() => void go()}
      />
      <Fail error={error} />
    </>
  );
}
