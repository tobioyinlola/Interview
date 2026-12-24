import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import type { AAApplication } from "@/lib/data";
import { STAGE, STATUS } from "@/lib/format";
import { Pill, T, type Tone, s } from "./kit";
import { c } from "./theme";

/** One job application in a list. */
export function AppRow({
  a,
  last = false,
}: {
  a: AAApplication;
  last?: boolean;
}) {
  const router = useRouter();
  const st = STATUS[a.status] ?? { label: a.status, tone: "muted" };
  return (
    <Pressable
      accessibilityRole="button"
      android_ripple={{ color: c.accentSoft }}
      onPress={() => router.push(`/application/${a.id}`)}
      style={({ pressed }) => [
        s.listRow,
        !last && s.divider,
        pressed && { opacity: 0.7 },
      ]}
    >
      <View
        style={{
          width: 42,
          height: 42,
          borderRadius: 12,
          backgroundColor: c.accentSoft,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <T kind="strong" style={{ color: c.accentDark }}>
          {(a.posting.company.trim()[0] ?? "?").toUpperCase()}
        </T>
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <T numberOfLines={1} style={{ fontWeight: "500" }}>
          {a.posting.title}
        </T>
        <T kind="small" numberOfLines={1}>
          {a.posting.company}
          {a.posting.region ? ` · ${a.posting.region}` : ""}
        </T>
        <Pill tone={st.tone as Tone}>
          {(a.recruiting_stage && STAGE[a.recruiting_stage]) || st.label}
        </Pill>
      </View>
    </Pressable>
  );
}
