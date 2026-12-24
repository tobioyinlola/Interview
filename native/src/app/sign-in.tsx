import { useRouter } from "expo-router";
import { useState } from "react";
import { Image, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, post } from "@/lib/api";
import { newChallenge } from "@/lib/browser";
import { type Me, client } from "@/lib/data";
import { GoogleButton } from "@/ui/GoogleButton";
import { Button, Fail, Field, Note, Screen, T } from "@/ui/kit";

export default function SignIn() {
  const router = useRouter();
  const top = useSafeAreaInsets().top;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"password" | "link" | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [sent, setSent] = useState(false);

  const run = async (what: "password" | "link", fn: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    setSent(false);
    try {
      await fn();
    } catch (e) {
      setError(e);
    }
    setBusy(null);
  };
  const signIn = () =>
    run("password", async () => {
      const me = await api<Me>("/api/auth/login", {
        method: "POST",
        body: { email: email.trim(), password },
      });
      client.setQueryData(["me"], me);
    });
  const link = () =>
    run("link", async () => {
      await post("/api/auth/request-link", {
        email: email.trim(),
        app_challenge: await newChallenge(),
      });
      setSent(true);
    });

  return (
    <Screen>
      <View
        style={{
          alignItems: "center",
          gap: 14,
          paddingTop: top + 24,
          paddingBottom: 8,
        }}
      >
        <Image
          source={require("../../assets/splash.png")}
          style={{ width: 72, height: 72 }}
          accessibilityIgnoresInvertColors
        />
        <T kind="title">Welcome back</T>
        <T kind="small" style={{ textAlign: "center" }}>
          We find roles that fit you and apply for you.
        </T>
      </View>
      <GoogleButton mode="signin" />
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
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={() => email && password && void signIn()}
      />
      <Fail error={error} />
      {sent ? (
        <Note tone="good">
          Check your email and open the link on this phone.
        </Note>
      ) : null}
      <Button
        label="Sign in"
        busy={busy === "password"}
        disabled={!email.trim() || !password}
        onPress={() => void signIn()}
      />
      <Button
        kind="soft"
        label="Email me a sign-in link"
        busy={busy === "link"}
        disabled={!email.trim()}
        onPress={() => void link()}
      />
      <Button
        kind="plain"
        label="Forgot password?"
        onPress={() => router.push("/forgot")}
      />
      <Button
        kind="plain"
        label="New here? Create an account"
        onPress={() => router.push("/sign-up")}
      />
    </Screen>
  );
}
