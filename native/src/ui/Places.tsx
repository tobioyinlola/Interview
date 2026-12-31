import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { Linking, View } from "react-native";

import type { Place, Shares } from "@/lib/shares";
import { Check } from "@/ui/icons";
import { Button, Card, T, s } from "@/ui/kit";
import { c, f } from "@/ui/theme";

/** What to do once the network has opened. */
const HOW: Record<string, string> = {
  whatsapp: "Choose My status, then send.",
  x: "Press Post.",
  linkedin: "Paste the words, then press Post.",
};

/** One place to share. `short` is a line in a list: how to do it instead of the words. */
export function PlaceCard({
  p,
  short,
  onShare,
}: {
  p: Place;
  short?: boolean;
  onShare?: () => void;
}) {
  const [pressed, setPressed] = useState(false);
  const [copied, setCopied] = useState(false);
  const copy = () => Clipboard.setStringAsync(`${p.words} ${p.link}`).then(() => setCopied(true));
  const share = async () => {
    setPressed(true);
    onShare?.();
    if (p.paste) await copy().catch(() => {});
    // straight into its app, or its page when the app is not on this phone
    await Linking.openURL(p.app ?? p.compose).catch(() =>
      p.app ? Linking.openURL(p.compose).catch(() => {}) : undefined,
    );
  };
  const waiting =
    pressed && !p.seen ? (
      <T kind="small" accessibilityLiveRegion="polite">
        {p.paste && copied ? "Words copied: paste them in your post. " : ""}
        {p.key === "whatsapp" && !short ? `${HOW.whatsapp} ` : ""}
        Waiting for your post…
      </T>
    ) : null;
  const ticked = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}>
      <Check color={c.good} size={20} />
      <T style={{ fontFamily: f.medium }}>Shared</T>
    </View>
  );
  if (short)
    return (
      <View style={{ gap: 4 }}>
        <View style={[s.row, { gap: 12 }]}>
          <View style={{ flex: 1 }}>
            <T style={{ color: c.ink, fontFamily: f.semi }}>{p.label}</T>
            {p.seen ? null : <T kind="small">{HOW[p.key]}</T>}
          </View>
          {p.seen ? (
            ticked
          ) : (
            <Button label="Share" says={`Share on ${p.label}`} onPress={() => void share()} />
          )}
        </View>
        {waiting}
      </View>
    );
  return (
    <Card title={p.label}>
      <T kind="small">{p.words}</T>
      <T kind="small" style={{ color: c.ink }}>
        {p.link}
      </T>
      {p.seen ? ticked : <Button label={`Share on ${p.label}`} onPress={() => void share()} />}
      <Button
        kind="plain"
        label={copied ? "Copied" : "Copy words"}
        onPress={() => void copy().catch(() => {})}
      />
      {waiting}
    </Card>
  );
}

/** How many of the places are done, as pieces of a line. */
export function SharedBar({ d }: { d: Shares }) {
  const done = Math.min(d.done, d.needed);
  return (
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
  );
}
