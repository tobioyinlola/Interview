import { useQuery } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Platform, View } from "react-native";

import type { components } from "@web/api/schema";

import { api, post } from "@/lib/api";
import { client, useBilling } from "@/lib/data";
import { day, days, naira } from "@/lib/format";
import {
  Button,
  Card,
  Chip,
  Fail,
  Note,
  Screen,
  T,
  Waiting,
  s,
} from "@/ui/kit";

type Schemas = components["schemas"];

const WHAT: Record<string, string> = {
  topup: "Top-up",
  referral: "Free days for inviting friends",
  day: "One day of Pro",
  free_day: "One free day of Pro",
  start: "First day, on us",
};

function TopUp() {
  const b = useBilling().data!;
  const [choice, setChoice] = useState(b.offers[0].days);
  const [ref, setRef] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // asks the server until the payment went through, or did not
  const check = useQuery({
    queryKey: ["topup", ref],
    enabled: !!ref,
    queryFn: async () => {
      const r = await post<Schemas["TopUpStatus"]>(
        `/api/billing/topup/${ref}/check`,
      );
      client.setQueryData(["billing"], r.billing);
      if (r.status === "paid")
        void client.invalidateQueries({ queryKey: ["wallet"] });
      return r;
    },
    refetchInterval: (q) =>
      q.state.data?.status === "pending" && q.state.dataUpdateCount < 60
        ? 5000
        : false,
  });
  const pay = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await post<Schemas["TopUpOut"]>("/api/billing/topup", {
        days: choice,
      });
      setRef(r.reference);
      await WebBrowser.openBrowserAsync(r.pay_url);
    } catch (e) {
      setError(e);
    }
    setBusy(false);
  };
  const status = check.data?.status;
  return (
    <Card title={`Pro: up to ${b.pro_daily_applications} applications a day`}>
      <T kind="small">
        Free sends up to {b.free_daily_applications}. About{" "}
        {naira(b.day_price_kobo)} is taken for each day Auto-Apply is on. Paused
        days cost nothing, and nothing renews by itself.
      </T>
      <View style={s.wrap}>
        {b.offers.map((o) => (
          <Chip
            key={o.days}
            label={`${days(o.days)} · ${naira(o.amount_kobo)}`}
            on={choice === o.days}
            onPress={() => setChoice(o.days)}
          />
        ))}
      </View>
      {status === "paid" ? (
        <Note tone="good">Payment received. You&apos;re on Pro.</Note>
      ) : null}
      {status === "pending" ? (
        <Note>Waiting for your payment to go through.</Note>
      ) : null}
      {status === "failed" ? (
        <Note tone="bad">
          That payment did not go through and nothing was added.
        </Note>
      ) : null}
      <Fail error={error} />
      {b.payments_enabled ? (
        <Button
          label={`Top up ${days(choice)}`}
          busy={busy}
          onPress={() => void pay()}
        />
      ) : (
        <Note>
          Payments open soon. Until then you can earn Pro by inviting friends.
        </Note>
      )}
    </Card>
  );
}

export default function Plan() {
  const q = useBilling();
  const wallet = useQuery({
    queryKey: ["wallet"],
    queryFn: () => api<Schemas["WalletLine"][]>("/api/billing/history"),
  });
  if (!q.data)
    return <Waiting error={q.error} retry={() => void q.refetch()} />;
  const b = q.data;
  return (
    <Screen refresh={() => Promise.all([q.refetch(), wallet.refetch()])}>
      <Card title={b.plan === "pro" ? "You're on Pro" : "You're on Free"}>
        <T kind="small">
          We apply to up to {b.daily_applications} matching jobs for you each
          day.
        </T>
        <View style={{ flexDirection: "row", gap: 24 }}>
          <View>
            <T kind="small">Wallet</T>
            <T kind="title">{naira(b.wallet_kobo)}</T>
          </View>
          <View>
            <T kind="small">Pro left</T>
            <T kind="title">{days(b.days_left)}</T>
          </View>
        </View>
      </Card>
      {/* Apple does not allow paying outside the App Store from an iPhone app */}
      {b.plans_enabled && Platform.OS !== "ios" ? <TopUp /> : null}
      <Card title="Wallet history">
        <Fail error={wallet.error} />
        {wallet.data?.length ? (
          wallet.data.map((l, i) => (
            <View
              key={i}
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <View style={{ flex: 1 }}>
                <T>{WHAT[l.kind] ?? l.kind}</T>
                <T kind="small">{day(l.at)}</T>
              </View>
              <T kind="strong">
                {l.amount_kobo || !l.days
                  ? `${l.amount_kobo > 0 ? "+" : l.amount_kobo < 0 ? "−" : ""}${naira(Math.abs(l.amount_kobo))}`
                  : `${l.days > 0 ? "+" : "−"}${days(Math.abs(l.days))}`}
              </T>
            </View>
          ))
        ) : (
          <T kind="small">Nothing here yet.</T>
        )}
      </Card>
    </Screen>
  );
}
