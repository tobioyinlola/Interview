import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { useDashboard, useMe } from "@/lib/data";
import { useMustShare, useShares } from "@/lib/shares";
import { Check, Lock } from "@/ui/icons";
import { Button, Card, Fail, T } from "@/ui/kit";
import { PlaceCard, SharedBar } from "@/ui/Places";
import { c, f } from "@/ui/theme";

function Step({
  n,
  state,
  title,
  line,
  children,
}: {
  n: number;
  state: "now" | "done" | "locked";
  title: string;
  line: string;
  children?: ReactNode;
}) {
  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: "row", gap: 12 }}>
        <View
          style={{
            width: 34,
            height: 34,
            borderRadius: 17,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: state === "done" ? c.good : state === "now" ? c.brand : c.press,
          }}
        >
          {state === "done" ? (
            <Check color={c.surface} size={18} />
          ) : state === "locked" ? (
            <Lock color={c.muted} size={16} />
          ) : (
            <Text style={{ color: c.ink, fontFamily: f.bold, fontSize: 16 }}>{n}</Text>
          )}
        </View>
        <View style={{ flex: 1 }}>
          <T kind="head">{title}</T>
          <T kind="small">{line}</T>
        </View>
      </View>
      {children}
    </View>
  );
}

/** What a new person does first, in full: share, then set up Auto-Apply. It leaves once a search
 *  is set up. */
export function StartHere() {
  const router = useRouter();
  const on = !!useMe().data?.autoapply;
  const must = useMustShare() && on;
  const state = useDashboard(on).data?.campaign.state;
  const [pressed, setPressed] = useState(false);
  // having just shared, they see it ticked and what comes next instead of the card vanishing
  const [was, setWas] = useState(false);
  useEffect(() => {
    if (must) setWas(true);
  }, [must]);
  const fresh = !state || state === "none";
  const show = must || (was && fresh);
  const q = useShares(pressed, show);
  if (!show) return null;
  const d = q.data;
  return (
    <Card>
      <T kind="small">
        {must
          ? fresh
            ? "Start here: two steps to your first application"
            : "One step left before we can apply"
          : "Step 1 done. One to go."}
      </T>
      <Step
        n={1}
        state={must ? "now" : "done"}
        title={d ? `Share RoleQuiver in ${d.needed} places` : "Share RoleQuiver"}
        line={
          !must
            ? "Thank you. Your free applications are open."
            : d && d.done > 0
              ? `${d.done} done, ${Math.max(0, d.needed - d.done)} to go. Leave your posts up.`
              : "Press Share, then post it. The tick shows here a few seconds later."
        }
      >
        {must && d ? (
          <>
            <SharedBar d={d} />
            {d.places.map((p) => (
              <PlaceCard key={p.key} p={p} short onShare={() => setPressed(true)} />
            ))}
            <Button
              kind="plain"
              label="Shared but no tick? Tell us"
              onPress={() => router.push("/support")}
            />
          </>
        ) : null}
        {must && !d ? <Fail error={q.error} /> : null}
      </Step>
      {fresh ? (
        <Step
          n={2}
          state={must ? "locked" : "now"}
          title="Set up Auto-Apply"
          line={
            must
              ? "Opens as soon as step 1 is done."
              : "Tell us the job you want. We find roles and apply for you."
          }
        >
          {must ? null : (
            <Button label="Set up Auto-Apply" onPress={() => router.push("/setup/details")} />
          )}
        </Step>
      ) : null}
    </Card>
  );
}
