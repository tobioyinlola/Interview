import { useState } from "react";

import { post } from "@/lib/api";
import { usePerson } from "@/lib/person";
import { AuthTop } from "@/ui/Auth";
import { Button, Fail, Field, Note, Screen } from "@/ui/kit";

export default function Forgot() {
  const known = usePerson().data?.email;
  const [typed, setEmail] = useState<string | null>(null);
  const email = typed ?? known ?? "";
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const [error, setError] = useState<unknown>(null);
  return (
    <Screen>
      <AuthTop title="Reset your password" line="We will email you a link." />
      <Field
        label="Email address"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
      />
      <Fail error={error} />
      {state === "sent" ? (
        <Note tone="good">If that address has an account, a link is on its way.</Note>
      ) : null}
      <Button
        label="Send the link"
        busy={state === "busy"}
        disabled={!email.trim()}
        onPress={async () => {
          setState("busy");
          setError(null);
          try {
            await post("/api/auth/request-reset", { email: email.trim() });
            setState("sent");
          } catch (e) {
            setError(e);
            setState("idle");
          }
        }}
      />
    </Screen>
  );
}
