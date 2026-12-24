import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { openGmail } from "@/lib/browser";
import { client, useChange, useMe } from "@/lib/data";
import { type AAMailbox, mailbox, useMailbox } from "@/lib/outreach";
import { Mail } from "@/ui/icons";
import {
  Button,
  Card,
  Chip,
  Fail,
  Field,
  Fold,
  Note,
  Pill,
  Screen,
  T,
  Waiting,
  s,
  useConfirm,
} from "@/ui/kit";
import { c } from "@/ui/theme";

/** An app password: made at the email provider for this one use, never the person's own. */
function AppPassword({ b, done }: { b: AAMailbox; done: () => void }) {
  const me = useMe().data;
  const all = b.smtp_providers;
  const [provider, setProvider] = useState(all[0].id);
  const [address, setAddress] = useState(me?.email ?? "");
  const [password, setPassword] = useState("");
  const save = useChange(
    () => mailbox.password({ provider, address: address.trim(), password }),
    ["aa", "hunt", "intro"],
  );
  return (
    <>
      <View style={s.wrap}>
        {all.map((p) => (
          <Chip
            key={p.id}
            label={p.label}
            on={p.id === provider}
            onPress={() => setProvider(p.id)}
          />
        ))}
      </View>
      <Field
        label="Email"
        keyboardType="email-address"
        autoComplete="email"
        autoCapitalize="none"
        value={address}
        onChangeText={setAddress}
      />
      <Field
        label="App password"
        secureTextEntry
        autoComplete="off"
        autoCapitalize="none"
        value={password}
        onChangeText={setPassword}
        hint={`Not your usual password. ${all.find((p) => p.id === provider)?.help}`}
      />
      <Fail error={save.error} />
      <Button
        kind={b.can_connect ? "soft" : "primary"}
        label="Connect"
        busy={save.isPending}
        disabled={password.length < 4 || !address.trim()}
        onPress={() =>
          save.mutate(undefined, {
            onSuccess: () => {
              setPassword("");
              done();
            },
          })
        }
      />
    </>
  );
}

/** The one address applications and startup emails go out from. */
export default function Email() {
  const router = useRouter();
  const q = useMailbox();
  const gmail = useChange(openGmail, ["aa", "hunt", "intro"]);
  const check = useChange(mailbox.check, ["aa"]);
  const drop = useChange(mailbox.disconnect, ["aa", "hunt", "intro"]);
  const [changing, setChanging] = useState(false);
  const { ask, dialog } = useConfirm();
  if (!q.data) return <Waiting error={q.error} retry={() => void q.refetch()} />;
  const b = q.data;
  const again = b.status === "reauth_needed";
  const connect = !b.connected || changing || again;
  return (
    <Screen refresh={() => client.invalidateQueries({ queryKey: ["aa", "mailbox"] })}>
      <View style={{ alignItems: "center", gap: 12, paddingVertical: 20 }}>
        <View style={[s.round, { width: 72, height: 72, borderRadius: 36 }]}>
          <Mail color={c.ink} size={28} strokeWidth={1.6} />
        </View>
        <T
          kind={b.connected ? "head" : "title"}
          numberOfLines={2}
          style={{ textAlign: "center", alignSelf: "stretch" }}
        >
          {b.connected ? b.address : "Connect your email"}
        </T>
        {b.connected ? (
          <View style={{ alignSelf: "center" }}>
            <Pill tone={again ? "warn" : "good"}>{again ? "Connect again" : "Connected"}</Pill>
          </View>
        ) : null}
        <T kind="small" style={{ textAlign: "center" }}>
          Emails go from your own address. We only read the replies.
        </T>
      </View>

      {connect && b.can_connect ? (
        <Button
          label="Connect Gmail"
          busy={gmail.isPending}
          onPress={() =>
            gmail.mutate(undefined, {
              onSuccess: (back) => {
                setChanging(false);
                if (back) router.replace(`/auth${new URL(back).search}` as never);
              },
            })
          }
        />
      ) : null}
      <Fail error={gmail.error} />
      {connect && b.smtp_providers.length ? (
        <Card>
          <Fold title="Use an app password" open={!b.can_connect}>
            <AppPassword b={b} done={() => setChanging(false)} />
          </Fold>
        </Card>
      ) : null}
      {connect && !b.can_connect && !b.smtp_providers.length ? (
        <Note>Connecting email is not ready yet.</Note>
      ) : null}

      {check.data ? (
        check.data.connected && check.data.status !== "reauth_needed" ? (
          <Note tone="good">It works.</Note>
        ) : (
          <Note tone="warn">We could not sign in. Connect it again.</Note>
        )
      ) : null}
      <Fail error={check.error ?? drop.error} />
      {b.connected ? (
        <>
          <Button
            kind="soft"
            label="Check it works"
            busy={check.isPending}
            onPress={() => check.mutate(undefined)}
          />
          {!connect ? (
            <Button kind="soft" label="Use another email" onPress={() => setChanging(true)} />
          ) : null}
          <Button
            kind="danger"
            label="Disconnect"
            busy={drop.isPending}
            onPress={() =>
              ask("Disconnect your email?", "Nothing more is sent from it.", "Disconnect", () =>
                drop.mutate(undefined),
              )
            }
          />
        </>
      ) : null}
      {dialog}
    </Screen>
  );
}
