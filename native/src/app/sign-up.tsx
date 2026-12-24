import { useState } from "react";

import { API_URL, post } from "@/lib/api";
import { newChallenge, openPage } from "@/lib/browser";
import { GoogleButton } from "@/ui/GoogleButton";
import { Button, Card, Fail, Field, Screen, T, Toggle } from "@/ui/kit";

export default function SignUp() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [sent, setSent] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await post("/api/auth/signup", {
        full_name: name.trim(),
        email: email.trim(),
        password,
        ref: code.trim() || undefined,
        app_challenge: await newChallenge(),
      });
      setSent(true);
    } catch (e) {
      setError(e);
    }
    setBusy(false);
  };

  if (sent)
    return (
      <Screen>
        <Card title="Confirm your address">
          <T>
            We sent a link to {email.trim()}. Open it on this phone to finish.
          </T>
          <Button
            kind="soft"
            label="Use a different email"
            onPress={() => setSent(false)}
          />
        </Card>
      </Screen>
    );
  return (
    <Screen>
      <Field
        label="Full name"
        value={name}
        onChangeText={setName}
        autoComplete="name"
        textContentType="name"
      />
      <Field
        label="Email address"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="username"
      />
      <Field
        label="Password"
        hint="At least 8 characters, with a symbol like ! or @."
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
      />
      <Field
        label="Referral code (optional)"
        value={code}
        onChangeText={setCode}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={16}
      />
      <Toggle
        label="I agree to the Terms and the Privacy Notice"
        hint="Practice interviews are only with a partner who knows the assistant is on."
        value={agreed}
        onChange={setAgreed}
      />
      <Button
        kind="plain"
        label="Read the terms"
        onPress={() => void openPage(`${API_URL}/terms`)}
      />
      <Fail error={error} />
      <Button
        label="Create account"
        busy={busy}
        disabled={
          !agreed || !name.trim() || !email.trim() || password.length < 8
        }
        onPress={() => void submit()}
      />
      <GoogleButton mode="signup" code={code.trim()} disabled={!agreed} />
    </Screen>
  );
}
