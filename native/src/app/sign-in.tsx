import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { initialsOf } from "@web/features/phone/initials";

import { api, post } from "@/lib/api";
import { newChallenge } from "@/lib/browser";
import { type Me, client } from "@/lib/data";
import { forgetPerson, usePerson } from "@/lib/person";
import { AuthTop, TextLink } from "@/ui/Auth";
import { GoogleButton } from "@/ui/GoogleButton";
import { Button, Fail, Field, Note, Screen } from "@/ui/kit";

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

  const person = usePerson();
  const who = person.data;
  const known = who ? who.email : "";
  useEffect(() => {
    if (known) setEmail(known);
  }, [known]);
  if (person.isPending) return null; // read from the phone: a moment at most
  const someoneElse = async () => {
    await forgetPerson();
    client.setQueryData(["person"], null);
    setEmail("");
    setPassword("");
    setError(null);
    setSent(false);
  };
  const byLinkOnly = !!who && !who.password; // they come in with Google or an emailed link
  const first = who?.name.trim().split(/\s+/)[0];

  return (
    <Screen>
      <View style={{ height: top + 24 }} />
      {who ? (
        <AuthTop
          title={first ? `Welcome back, ${first}` : "Welcome back"}
          line={who.email}
          initials={initialsOf(who.name, who.email)}
        />
      ) : (
        <>
          <AuthTop title="Sign in" />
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
        </>
      )}
      {byLinkOnly ? null : (
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={() => email.trim() && password && void signIn()}
        />
      )}
      <Fail error={error} />
      {sent ? <Note tone="good">Check your email and open the link on this phone.</Note> : null}
      {byLinkOnly ? (
        <Button
          label="Email me a sign-in link"
          busy={busy === "link"}
          onPress={() => void link()}
        />
      ) : (
        <>
          <Button
            label="Sign in"
            busy={busy === "password"}
            disabled={!email.trim() || !password}
            onPress={() => void signIn()}
          />
          <View style={{ flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap" }}>
            <TextLink onPress={() => router.push("/forgot")}>Forgot password?</TextLink>
            <TextLink disabled={!email.trim() || busy !== null} onPress={() => void link()}>
              Email me a link
            </TextLink>
          </View>
        </>
      )}
      <GoogleButton mode="signin" />
      <View style={{ alignItems: "center" }}>
        {who ? (
          <TextLink strong onPress={() => void someoneElse()}>
            Not you?
          </TextLink>
        ) : (
          <TextLink strong onPress={() => router.push("/sign-up")}>
            New here? Get started for free
          </TextLink>
        )}
      </View>
    </Screen>
  );
}
