import { useQuery } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Image, Linking, View } from "react-native";

import type { components } from "@web/api/schema";

import { api } from "@/lib/api";
import { client } from "@/lib/data";
import { Check } from "@/ui/icons";
import { Button, Card, Screen, T, Waiting } from "@/ui/kit";
import { c, f } from "@/ui/theme";

type Shares = components["schemas"]["SharesOut"];
type Place = components["schemas"]["SharePlaceOut"];

function PlaceCard({ p }: { p: Place }) {
  const [pressed, setPressed] = useState(false);
  const [copied, setCopied] = useState(false);
  const copy = () => Clipboard.setStringAsync(`${p.words} ${p.link}`).then(() => setCopied(true));
  const share = async () => {
    setPressed(true);
    if (p.paste) await copy().catch(() => {});
    // straight into its app, or its page when the app is not on this phone
    await Linking.openURL(p.app ?? p.compose).catch(() =>
      p.app ? Linking.openURL(p.compose).catch(() => {}) : undefined,
    );
  };
  return (
    <Card title={p.label}>
      <T kind="small">{p.words}</T>
      <T kind="small" style={{ color: c.ink }}>
        {p.link}
      </T>
      {p.seen ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}>
          <Check color={c.good} size={20} />
          <T style={{ fontFamily: f.medium }}>Shared</T>
        </View>
      ) : (
        <Button label={`Share on ${p.label}`} onPress={() => void share()} />
      )}
      <Button
        kind="plain"
        label={copied ? "Copied" : "Copy words"}
        onPress={() => void copy().catch(() => {})}
      />
      {pressed && !p.seen ? (
        <T kind="small" accessibilityLiveRegion="polite">
          {p.paste && copied ? "Words copied: paste them in your post. " : ""}
          {p.key === "whatsapp" ? "Choose My status, then send. " : ""}
          Waiting for your post…
        </T>
      ) : null}
    </Card>
  );
}

/** New people share RoleQuiver in a few places, and their free applications start. */
export default function Share() {
  const router = useRouter();
  const q = useQuery({
    queryKey: ["shares"],
    queryFn: () => api<Shares>("/api/shares"),
    // each share shows up a few seconds after it is posted
    refetchInterval: (x) => (x.state.data?.locked === false ? false : 4000),
  });
  const locked = q.data?.locked;
  useEffect(() => {
    if (locked === false) void client.invalidateQueries({ queryKey: ["billing"] });
  }, [locked]);
  if (!q.data) return <Waiting error={q.error} retry={() => void q.refetch()} />;
  const d = q.data;
  const done = Math.min(d.done, d.needed);
  return (
    <Screen>
      <T kind="hero">
        {d.locked
          ? `Share in ${d.needed} places, apply for free`
          : "Your free applications are open"}
      </T>
      <T style={{ color: c.muted }}>
        {d.locked
          ? "Post your link and leave it up. We tick each one when your post shows it."
          : "Thank you. You can still share: friends join with your code."}
      </T>
      {d.locked ? (
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="Places shared"
          accessibilityValue={{ min: 0, max: d.needed, now: done }}
          style={{ flexDirection: "row", gap: 8 }}
        >
          {Array.from({ length: d.needed }, (_, i) => (
            <View
              key={i}
              style={{
                flex: 1,
                height: 8,
                borderRadius: 4,
                backgroundColor: i < done ? c.brand : c.press,
              }}
            />
          ))}
        </View>
      ) : (
        <Button label="Go to jobs" onPress={() => router.replace("/jobs")} />
      )}
      <Image
        source={{ uri: d.image }}
        accessibilityLabel="The picture shown with your link: stop filling in job forms, we do it for you"
        style={{ width: "100%", aspectRatio: 1200 / 630, borderRadius: 24 }}
      />
      {d.places.map((p) => (
        <PlaceCard key={p.key} p={p} />
      ))}
      {d.locked ? (
        <Button
          kind="plain"
          label="Shared but no tick? Tell us"
          onPress={() => router.push("/support")}
        />
      ) : null}
    </Screen>
  );
}
