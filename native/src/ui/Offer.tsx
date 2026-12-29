import { useRouter } from "expo-router";
import { Platform, View } from "react-native";

import { lockLine, offerOf } from "@web/features/home/queue";
import { canBuy } from "@web/features/plans/money";

import { useBilling, useDashboard } from "@/lib/data";
import { Lock } from "@/ui/icons";
import { Button, T, s } from "@/ui/kit";
import { c, f } from "@/ui/theme";

const useCanBuy = () => canBuy(useBilling().data, Platform.OS === "ios");

/** Once today's free applications are used: what waits, and the way to send more now. */
export function Offer() {
  const router = useRouter();
  const pay = useCanBuy();
  const o = offerOf(useDashboard().data, pay);
  if (!o) return null;
  return (
    <View
      style={[
        s.row,
        { gap: 12, borderRadius: 24, padding: 14, paddingLeft: 18, backgroundColor: c.brandSoft },
      ]}
    >
      <View style={{ flex: 1 }}>
        <T style={{ color: c.ink, fontFamily: f.semi }}>{o.title}</T>
        <T kind="small">{o.line}</T>
      </View>
      <Button label={o.cta} onPress={() => router.push(pay ? "/plan" : "/invite")} />
    </View>
  );
}

/** In the place of a job's link while it is kept back. */
export function LockedLink({ why }: { why: string }) {
  const router = useRouter();
  const pay = useCanBuy();
  const share = why === "share";
  return (
    <View style={{ gap: 14, borderRadius: 24, padding: 18, backgroundColor: c.canvas }}>
      <View style={[s.row, { gap: 14 }]}>
        <View
          style={{
            width: 44,
            height: 44,
            borderRadius: 22,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: c.ink,
          }}
        >
          <Lock size={18} color={c.surface} />
        </View>
        <View style={{ flex: 1 }}>
          <T style={{ color: c.ink, fontFamily: f.semi }}>Job link locked</T>
          <T kind="small">{lockLine(why, pay)}</T>
        </View>
      </View>
      <Button
        kind="soft"
        label={share ? "Share" : pay ? "Get credits" : "Invite friends"}
        onPress={() => router.push(share ? "/share" : pay ? "/plan" : "/invite")}
      />
    </View>
  );
}
