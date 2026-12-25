import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { Pressable, Share, View } from "react-native";

import { credits } from "@web/features/plans/money";

import { post } from "@/lib/api";
import { type Billing, client, useBilling, useChange } from "@/lib/data";
import { Check, Copy } from "@/ui/icons";
import { Button, Fail, Note, Screen, T, Waiting, tap } from "@/ui/kit";
import { c, f } from "@/ui/theme";

export default function Invite() {
  const q = useBilling();
  const claim = useChange(() => post<Billing>("/api/billing/redeem"), ["billing", "aa", "wallet"]);
  const [copied, setCopied] = useState(false);
  if (!q.data) return <Waiting error={q.error} retry={() => void q.refetch()} />;
  const b = q.data;
  const code = b.referral_code.toUpperCase();
  const all = b.referrals_per_reward;
  const part = b.referrals_qualified % all;
  // a full set waiting to be claimed shows as full, not as one that started over
  const done = b.rewards_redeemable > 0 && part === 0 ? all : part;
  const reward = credits(b.referral_reward_credits);
  const aside = [
    b.referrals_pending > 0 && `${b.referrals_pending} yet to start`,
    b.referrals_held > 0 && `${b.referrals_held} didn't count`,
  ].filter(Boolean);
  const claims = b.rewards_redeemable > 0;
  return (
    <Screen
      refresh={() => client.invalidateQueries({ queryKey: ["billing"] })}
      footer={
        <>
          {claims ? (
            <Button
              label={`Claim ${reward} free`}
              busy={claim.isPending}
              onPress={() => claim.mutate(undefined)}
            />
          ) : null}
          <Button
            kind={claims ? "plain" : "primary"}
            label="Share code"
            onPress={() =>
              void Share.share({
                message: `RoleQuiver finds and applies to jobs for me. Get started for free with my code ${code}.`,
              }).catch(() => {})
            }
          />
        </>
      }
    >
      <T kind="hero" style={{ textAlign: "center", marginTop: 28 }}>
        {`Invite ${all} friends,\nget ${reward} free`}
      </T>

      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={`${done} of ${all} friends`}
        accessibilityValue={{ min: 0, max: all, now: done }}
        style={{ flexDirection: "row", justifyContent: "center", gap: 10, marginVertical: 20 }}
      >
        {Array.from({ length: all }, (_, i) => (
          <View
            key={i}
            style={{
              width: 48,
              height: 48,
              borderRadius: 24,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: i < done ? c.brand : c.press,
            }}
          >
            {i < done ? (
              <Check color={c.ink} size={20} strokeWidth={2.4} />
            ) : (
              <T style={{ color: c.muted, fontFamily: f.medium }}>{i + 1}</T>
            )}
          </View>
        ))}
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Copy referral code ${code.split("").join(" ")}`}
        onPress={() => {
          tap();
          void Clipboard.setStringAsync(code).then(() => setCopied(true));
        }}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 14,
          minHeight: 92,
          borderRadius: 28,
          backgroundColor: c.surface,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <T style={{ fontSize: 28, lineHeight: 36, fontFamily: f.bold, letterSpacing: 5 }}>{code}</T>
        {copied ? <Check color={c.good} size={20} /> : <Copy color={c.muted} size={20} />}
      </Pressable>
      <T kind="small" accessibilityLiveRegion="polite" style={{ textAlign: "center" }}>
        {copied ? "Copied" : "A friend counts once they turn on Auto-Apply"}
      </T>
      {aside.length ? (
        <T kind="small" style={{ textAlign: "center" }}>
          {aside.join(" · ")}
        </T>
      ) : null}
      {claim.isSuccess ? <Note tone="good">{reward} added.</Note> : null}
      <Fail error={claim.error} />
    </Screen>
  );
}
