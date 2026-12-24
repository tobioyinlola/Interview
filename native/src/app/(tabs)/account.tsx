import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";

import { API_URL, put } from "@/lib/api";
import { openPage } from "@/lib/browser";
import { type Me, client, signOut, useBilling, useChange, useMe } from "@/lib/data";
import { days } from "@/lib/format";
import { useUnread } from "@/lib/support";
import { CvPanel } from "@/ui/CvCard";
import {
  Building,
  FileText,
  Gift,
  Handshake,
  Lock,
  Mail,
  MessageCircle,
  Mic,
  Rocket,
  Shield,
  Sliders,
  Wallet,
} from "@/ui/icons";
import { Button, Fail, Field, List, Note, Row, Screen, Segments, T, s, useConfirm } from "@/ui/kit";
import { c, f } from "@/ui/theme";

const PARTS = [
  ["about", "About"],
  ["cv", "CV"],
  ["account", "Account"],
] as const;

function About({ me }: { me: Me }) {
  const [d, setD] = useState({
    full_name: me.full_name ?? "",
    phone: me.phone ?? "",
    location: me.location ?? "",
    headline: me.headline ?? "",
    linkedin_url: me.linkedin_url ?? "",
  });
  const save = useChange((b: typeof d) => put<Me>("/api/profile", b), []);
  const field = (k: keyof typeof d) => ({
    value: d[k],
    onChangeText: (v: string) => setD((old) => ({ ...old, [k]: v })),
  });
  return (
    <>
      <Field label="Full name" autoComplete="name" {...field("full_name")} />
      <Field label="What you do" placeholder="e.g. Product designer" {...field("headline")} />
      <Field label="Phone number" keyboardType="phone-pad" autoComplete="tel" {...field("phone")} />
      <Field label="Where you live" {...field("location")} />
      <Field
        label="LinkedIn address"
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        {...field("linkedin_url")}
      />
      <Fail error={save.error} />
      {save.isSuccess ? <Note tone="good">Saved.</Note> : null}
      <Button
        label="Save"
        busy={save.isPending}
        disabled={!d.full_name.trim()}
        onPress={() => save.mutate(d, { onSuccess: (next) => client.setQueryData(["me"], next) })}
      />
    </>
  );
}

function Settings({ me }: { me: Me }) {
  const router = useRouter();
  const plan = useBilling().data;
  const sends = me.autoapply || me.startup_outreach || me.founder_intro; // what an email address is for
  const unread = useUnread().data?.count;
  const { ask, dialog } = useConfirm();
  return (
    <>
      <List>
        <Row icon={Mic} label="Interviews" onPress={() => router.push("/interviews")} />
        <Row
          last={!sends}
          icon={Building}
          label="Companies"
          onPress={() => router.push("/companies")}
        />
        {me.founder_intro ? (
          <Row
            icon={Handshake}
            label="Reach a founder"
            detail="One free a week"
            onPress={() => router.push("/founder")}
          />
        ) : null}
        {me.startup_outreach ? (
          <Row icon={Rocket} label="Startups" onPress={() => router.push("/startups")} />
        ) : null}
        {sends ? (
          <Row last icon={Mail} label="Your email" onPress={() => router.push("/email")} />
        ) : null}
      </List>
      <List>
        <Row
          icon={Wallet}
          label="Wallet"
          detail={
            plan?.plans_enabled
              ? plan.plan === "pro"
                ? plan.days_left
                  ? `Pro · ${days(plan.days_left)}`
                  : "Pro · last day"
                : "Free"
              : undefined
          }
          onPress={() => router.push("/plan")}
        />
        <Row
          icon={Sliders}
          label="Your goals"
          detail="What you told us when you joined"
          onPress={() => router.push("/welcome")}
        />
        <Row
          last
          icon={Gift}
          label="Invite friends"
          detail={plan ? `Get ${days(plan.referral_reward_days)} free` : undefined}
          onPress={() => router.push("/invite")}
        />
      </List>
      <List>
        <Row
          icon={MessageCircle}
          label="Support"
          detail={unread ? (unread === 1 ? "New reply" : `${unread} new replies`) : undefined}
          onPress={() => router.push("/support")}
        />
        <Row icon={Lock} label="Password" onPress={() => router.push("/password")} />
        <Row icon={Shield} label="Privacy" onPress={() => void openPage(`${API_URL}/privacy`)} />
        <Row last icon={FileText} label="Terms" onPress={() => void openPage(`${API_URL}/terms`)} />
      </List>
      <Button
        kind="danger"
        label="Sign out"
        onPress={() =>
          ask(
            "Sign out?",
            "You will need to sign in again on this phone.",
            "Sign out",
            () => void signOut(),
          )
        }
      />
      <Button kind="plain" label="Delete account" onPress={() => router.push("/delete-account")} />
      {dialog}
    </>
  );
}

export default function Profile() {
  const me = useMe().data;
  const [part, setPart] = useState<(typeof PARTS)[number][0]>("about");
  if (!me) return null;
  return (
    <Screen tab>
      <View style={[s.row, { gap: 16 }]}>
        <View
          style={[s.round, { width: 68, height: 68, borderRadius: 34, backgroundColor: c.ink }]}
        >
          <Text style={{ color: c.surface, fontFamily: f.semi, fontSize: 27 }}>
            {(me.full_name || me.email)[0].toUpperCase()}
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <T kind="title" numberOfLines={1}>
            {me.full_name || "Your profile"}
          </T>
          <T kind="small" numberOfLines={1}>
            {me.headline || me.email}
          </T>
        </View>
      </View>
      <Segments options={PARTS} value={part} onChange={setPart} />
      {part === "about" ? <About me={me} /> : part === "cv" ? <CvPanel /> : <Settings me={me} />}
    </Screen>
  );
}
