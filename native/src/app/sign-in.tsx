import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { initialsOf } from "@web/features/phone/initials";

import { api } from "@/lib/api";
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const signIn = async () => {
    setBusy(true);
    setError(null);
    try {
      const me = await api<Me>("/api/auth/login", {
        method: "POST",
        body: { email: email.trim(), password },
      });
      client.setQueryData(["me"], me);
    } catch (e) {
      setError(e);
    }
    setBusy(false);
  };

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
  };
  const noPassword = !!who && !who.password; // they came in another way and never made one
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
        <AuthTop title="Sign in" />
      )}
      <GoogleButton mode="signin" />
      {who ? null : (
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
      )}
      {noPassword ? null : (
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
      {noPassword ? (
        <>
          <Note>You have no password yet. We will email you a link to make one.</Note>
          <Button label="Make a password" onPress={() => router.push("/forgot")} />
        </>
      ) : (
        <>
          <Button
            label="Sign in"
            busy={busy}
            disabled={!email.trim() || !password}
            onPress={() => void signIn()}
          />
          <View style={{ flexDirection: "row" }}>
            <TextLink onPress={() => router.push("/forgot")}>Forgot password?</TextLink>
          </View>
        </>
      )}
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
