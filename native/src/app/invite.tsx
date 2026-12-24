import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { Share, View } from "react-native";

import { post } from "@/lib/api";
import { type Billing, client, useBilling, useChange } from "@/lib/data";
import { Bar, Button, Card, Fail, Note, Screen, T, Waiting } from "@/ui/kit";
import { c } from "@/ui/theme";

export default function Invite() {
  const q = useBilling();
  const claim = useChange(
    () => post<Billing>("/api/billing/redeem"),
    ["billing", "aa"],
  );
  const [copied, setCopied] = useState(false);
  if (!q.data)
    return <Waiting error={q.error} retry={() => void q.refetch()} />;
  const b = q.data;
  const code = b.referral_code.toUpperCase();
  const part = b.referrals_qualified % b.referrals_per_reward;
  // a full set waiting to be claimed shows as full, not as a bar that started over
  const done =
    b.rewards_redeemable > 0 && part === 0 ? b.referrals_per_reward : part;
  return (
    <Screen refresh={() => client.invalidateQueries({ queryKey: ["billing"] })}>
      <T>
        Invite {b.referrals_per_reward} friends and get {b.referral_reward_days}{" "}
        days of Pro free.
      </T>
      <Card title="Your referral code">
        <View
          style={{
            backgroundColor: c.accentSoft,
            borderRadius: 16,
            paddingVertical: 20,
          }}
        >
          <T
            selectable
            accessibilityLabel={`Referral code ${code.split("").join(" ")}`}
            style={{
              textAlign: "center",
              fontSize: 30,
              lineHeight: 38,
              fontWeight: "700",
              letterSpacing: 6,
              color: c.accentDark,
            }}
          >
            {code}
          </T>
        </View>
        <Button
          label="Share"
          onPress={() =>
            void Share.share({
              message: `I use InterviewMeet to find and apply for jobs. Sign up with my code ${code}.`,
            }).catch(() => {})
          }
        />
        <Button
          kind="soft"
          label={copied ? "Copied" : "Copy code"}
          onPress={() =>
            void Clipboard.setStringAsync(code).then(() => setCopied(true))
          }
        />
      </Card>
      <Card title="Your progress">
        <Bar
          label="Friends toward your next free days"
          value={done / b.referrals_per_reward}
        />
        <T>
          {done} of {b.referrals_per_reward} friends
        </T>
        {b.referrals_pending > 0 ? (
          <T kind="small">
            {b.referrals_pending} signed up but not using Auto-Apply yet. They
            count when they start.
          </T>
        ) : null}
        {b.referrals_held > 0 ? (
          <T kind="small">
            {b.referrals_held} didn&apos;t count: they looked like you or
            someone who already has an account.
          </T>
        ) : null}
        {b.rewards_redeemable > 0 ? (
          <Button
            label={`Claim ${b.referral_reward_days} days of Pro`}
            busy={claim.isPending}
            onPress={() => claim.mutate(undefined)}
          />
        ) : null}
        {claim.isSuccess ? (
          <Note tone="good">Added to your wallet.</Note>
        ) : null}
        <Fail error={claim.error} />
      </Card>
      <T kind="small">
        A friend counts once they sign up with your code, confirm their email
        and switch on Auto-Apply with their own CV.
      </T>
    </Screen>
  );
}
