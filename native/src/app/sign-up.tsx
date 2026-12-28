import { useRouter } from "expo-router";
import { useState } from "react";
import { Platform, View } from "react-native";

import { emailOk, suggestEmail } from "@web/features/auth/emailRule";
import { passwordOk } from "@web/features/auth/passwordRule";

import { post, SITE_URL } from "@/lib/api";
import { newChallenge, openPage } from "@/lib/browser";
import { useProviders } from "@/lib/data";
import { AuthTop, TextLink } from "@/ui/Auth";
import { CountryPicker } from "@/ui/CountryPicker";
import { GoogleButton } from "@/ui/GoogleButton";
import { Button, Card, Fail, Field, Screen, T, Toggle } from "@/ui/kit";
import { c } from "@/ui/theme";

export default function SignUp() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const seems = useProviders().data?.country ?? ""; // where they seem to be, until they choose
  const [chosen, setCountry] = useState<string | null>(null);
  const country = chosen ?? seems;
  const [code, setCode] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [news, setNews] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [sent, setSent] = useState(false);

  const [asked, setAsked] = useState(false); // they pressed Create account: say what is missing

  const parts = [name.trim().length >= 2, emailOk(email), !!country, passwordOk(password), agreed];
  const [nameOk, mailOk, countryOk, longEnough] = parts;
  const better = suggestEmail(email);
  const submit = async () => {
    setAsked(true);
    if (parts.includes(false)) return;
    setBusy(true);
    setError(null);
    try {
      await post("/api/auth/signup", {
        full_name: name.trim(),
        email: email.trim(),
        password,
        country,
        ref: code.trim() || undefined,
        news,
        app_challenge: await newChallenge(),
        // Apple does not let an app ask for posts in return for a feature
        can_share: Platform.OS !== "ios",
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
          <T>We sent a link to {email.trim()}. Open it on this phone to finish.</T>
          <Button kind="soft" label="Use a different email" onPress={() => setSent(false)} />
        </Card>
      </Screen>
    );
  return (
    <Screen>
      <AuthTop
        title={nameOk ? `Welcome, ${name.trim().split(/\s+/)[0]}` : "Create your account"}
        line="Free to start. No card needed."
      />
      <GoogleButton mode="signup" code={code.trim()}>
        <T kind="small" style={{ textAlign: "center" }}>
          By continuing with Google you agree to our Terms and Privacy Policy, linked below, and to
          practise only with a partner who knows the assistant is on.
        </T>
      </GoogleButton>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel="Sign-up form"
        accessibilityValue={{ min: 0, max: parts.length, now: parts.filter(Boolean).length }}
        style={{ flexDirection: "row", gap: 6 }}
      >
        {parts.map((_, i) => (
          <View
            key={i}
            style={{
              flex: 1,
              height: 6,
              borderRadius: 3,
              backgroundColor: i < parts.filter(Boolean).length ? c.brand : c.press,
            }}
          />
        ))}
      </View>
      <Field
        label="Full name"
        value={name}
        onChangeText={setName}
        autoComplete="name"
        textContentType="name"
        ok={nameOk}
        problem={asked && !nameOk ? "Enter your full name." : null}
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
        ok={mailOk && !better}
        problem={asked && !mailOk ? "Enter an email like you@example.com." : null}
      />
      {better ? (
        <TextLink strong onPress={() => setEmail(better)}>
          Did you mean {better}?
        </TextLink>
      ) : null}
      <CountryPicker
        value={country}
        onChange={setCountry}
        problem={asked && !countryOk ? "Choose your country." : null}
      />
      <Field
        label="Password"
        hint="At least 8 characters, with a symbol like ! or @."
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        problem={
          asked && !longEnough ? "Use at least 8 characters, with a symbol like ! or @." : null
        }
      />
      <Field
        label="Referral code (optional)"
        value={code}
        onChangeText={setCode}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={16}
      />
      <Toggle label="Email me tips and news (optional)" value={news} onChange={setNews} />
      <Toggle
        label="I agree to the Terms and the Privacy Policy"
        hint="Practice interviews are only with a partner who knows the assistant is on."
        value={agreed}
        onChange={setAgreed}
      />
      <View style={{ flexDirection: "row", gap: 24 }}>
        <TextLink onPress={() => void openPage(`${SITE_URL}/terms`)}>Terms</TextLink>
        <TextLink onPress={() => void openPage(`${SITE_URL}/privacy`)}>Privacy Policy</TextLink>
      </View>
      {asked && !agreed ? (
        <T kind="small" accessibilityLiveRegion="polite" style={{ color: c.bad }}>
          Please accept the terms to carry on.
        </T>
      ) : null}
      <Fail error={error} />
      <Button label="Create account" busy={busy} onPress={() => void submit()} />
      <View style={{ alignItems: "center" }}>
        <TextLink strong onPress={() => router.back()}>
          I have an account
        </TextLink>
      </View>
    </Screen>
  );
}
