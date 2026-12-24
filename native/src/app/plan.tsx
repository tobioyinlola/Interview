import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Platform, Pressable, View } from "react-native";

import type { components } from "@web/api/schema";
import { firstCurrency, money, sign } from "@web/features/plans/money";

import { api, post } from "@/lib/api";
import { client, useBilling } from "@/lib/data";
import { day, days } from "@/lib/format";
import { Gift } from "@/ui/icons";
import { Button, Fail, List, Note, Row, Screen, Segments, T, Waiting, s, tap } from "@/ui/kit";
import { c, f } from "@/ui/theme";

type Schemas = components["schemas"];

/** Paying for days: opens the payment page, then asks the server until it went through or not. */
function usePay() {
  const [ref, setRef] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const check = useQuery({
    queryKey: ["topup", ref],
    enabled: !!ref,
    queryFn: async () => {
      const r = await post<Schemas["TopUpStatus"]>(`/api/billing/topup/${ref}/check`);
      client.setQueryData(["billing"], r.billing);
      // the plan too: an answer asked for before the payment may still be on its way
      if (r.status === "paid")
        for (const k of ["billing", "wallet", "aa"])
          void client.invalidateQueries({ queryKey: [k] });
      return r;
    },
    refetchInterval: (q) =>
      q.state.data?.status === "pending" && q.state.dataUpdateCount < 60 ? 5000 : false,
  });
  const pay = async (body: Schemas["TopUpIn"]) => {
    setBusy(true);
    setError(null);
    try {
      const r = await post<Schemas["TopUpOut"]>("/api/billing/topup", body);
      setRef(r.reference);
      await WebBrowser.openBrowserAsync(r.pay_url);
    } catch (e) {
      setError(e);
    }
    setBusy(false);
  };
  return { pay, busy, error, status: check.data?.status };
}

export default function Plan() {
  const router = useRouter();
  const q = useBilling();
  const wallet = useQuery({
    queryKey: ["wallet"],
    queryFn: () => api<Schemas["WalletLine"][]>("/api/billing/history"),
  });
  const { pay, busy, error, status } = usePay();
  const [picked, setPicked] = useState<string | null>(null);
  const [length, setLength] = useState<number | null>(null);
  if (!q.data) return <Waiting error={q.error} retry={() => void q.refetch()} />;
  const b = q.data;
  const pro = b.plan === "pro";
  // Apple does not allow paying outside the App Store from an iPhone app
  const sells = b.plans_enabled && b.prices.length > 0 && Platform.OS !== "ios";
  const currency = sells ? (picked ?? firstCurrency(b)) : "";
  const price = b.prices.find((p) => p.currency === currency);
  const offer = price?.offers.find((o) => o.days === length) ?? price?.offers[0];
  return (
    <Screen
      refresh={() => Promise.all([q.refetch(), wallet.refetch()])}
      footer={
        price && offer ? (
          <Button
            label={b.payments_enabled ? `Pay ${money(offer.amount, currency)}` : "Opening soon"}
            disabled={!b.payments_enabled}
            busy={busy}
            onPress={() => void pay({ days: offer.days, currency: price.currency })}
          />
        ) : undefined
      }
    >
      <View style={{ alignItems: "center", paddingVertical: 28 }}>
        <T
          accessibilityRole="header"
          style={{
            fontSize: 64,
            lineHeight: 76,
            letterSpacing: -2.5,
            fontFamily: f.semi,
            color: c.ink,
          }}
        >
          {pro ? (b.days_left ? days(b.days_left) : "Today") : "Free"}
        </T>
        <T style={{ color: c.muted }}>
          {pro ? "Pro · " : ""}
          {b.daily_applications} applications a day
        </T>
      </View>

      {status === "paid" ? <Note tone="good">Paid. You&apos;re on Pro.</Note> : null}
      {status === "pending" ? <Note>Waiting for your payment…</Note> : null}
      {status === "failed" ? <Note tone="bad">Payment failed. Nothing was added.</Note> : null}
      <Fail error={error} />

      {price && offer ? (
        <>
          <View style={[s.row, { justifyContent: "space-between", minHeight: 54 }]}>
            <View>
              <T kind="head">{pro ? "Add days" : "Go Pro"}</T>
              {pro ? null : <T kind="small">{b.pro_daily_applications} applications a day</T>}
            </View>
            {b.prices.length > 1 ? (
              <View style={{ width: 124 }}>
                <Segments
                  options={b.prices.map((p) => [p.currency, sign(p.currency)] as const)}
                  value={price.currency}
                  onChange={setPicked}
                />
              </View>
            ) : null}
          </View>
          <View style={{ gap: 10 }} accessibilityRole="radiogroup">
            {price.offers.map((o) => {
              const on = o.days === offer.days;
              return (
                <Pressable
                  key={o.days}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`${days(o.days)}, ${money(o.amount, currency)}`}
                  onPress={() => {
                    tap();
                    setLength(o.days);
                  }}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 14,
                    minHeight: 68,
                    paddingHorizontal: 20,
                    borderRadius: 24,
                    borderWidth: 2,
                    borderColor: on ? c.ink : c.surface,
                    backgroundColor: c.surface,
                  }}
                >
                  <View
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 11,
                      borderWidth: on ? 7 : 1.5,
                      borderColor: on ? c.ink : c.faint,
                    }}
                  />
                  <T style={{ flex: 1 }}>{days(o.days)}</T>
                  <T kind="head">{money(o.amount, currency)}</T>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}

      <List>
        <Row
          last
          icon={Gift}
          label={`Get ${days(b.referral_reward_days)} free`}
          onPress={() => router.push("/invite")}
        />
      </List>

      <Fail error={wallet.error} />
      {wallet.data?.length ? (
        <>
          <T kind="head" style={{ marginTop: 8 }}>
            History
          </T>
          <View style={[s.list, { paddingHorizontal: 20 }]}>
            {wallet.data.map((l, i) => (
              <View
                key={i}
                style={[s.row, { minHeight: 62 }, i < wallet.data.length - 1 && s.divider]}
              >
                <View style={{ flex: 1 }}>
                  <T>+{days(l.days)}</T>
                  <T kind="small">{day(l.at)}</T>
                </View>
                <T style={{ color: c.muted }}>
                  {l.kind === "referral" ? "Free" : money(l.amount, l.currency)}
                </T>
              </View>
            ))}
          </View>
        </>
      ) : null}
    </Screen>
  );
}
