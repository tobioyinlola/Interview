import { useState } from "react";

import { post } from "@/lib/api";
import { Button, Fail, Field, Note, Screen, T } from "@/ui/kit";

export default function Forgot() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const [error, setError] = useState<unknown>(null);
  return (
    <Screen>
      <T>We will email you a link to choose a new password.</T>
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
        <Note tone="good">
          If that address has an account, a link is on its way.
        </Note>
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
