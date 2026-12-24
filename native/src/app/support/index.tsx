import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import { client } from "@/lib/data";
import { when } from "@/lib/format";
import { useTickets } from "@/lib/support";
import { TicketState } from "@/ui/TicketState";
import { MessageCircle } from "@/ui/icons";
import { Button, Card, Screen, T, Waiting, s } from "@/ui/kit";
import { c } from "@/ui/theme";

export default function Support() {
  const router = useRouter();
  const q = useTickets();
  if (!q.data) return <Waiting error={q.error} retry={() => void q.refetch()} />;
  return (
    <Screen
      refresh={() => client.invalidateQueries({ queryKey: ["support"] })}
      footer={<Button label="New message" onPress={() => router.push("/support/new")} />}
    >
      {!q.data.items.length ? (
        <View style={{ alignItems: "center", gap: 12, paddingVertical: 60 }}>
          <View style={[s.round, { width: 72, height: 72, borderRadius: 36 }]}>
            <MessageCircle color={c.ink} size={28} strokeWidth={1.6} />
          </View>
          <T kind="title">How can we help?</T>
          <T kind="small" style={{ textAlign: "center" }}>
            We answer here and by email, usually within a day.
          </T>
        </View>
      ) : null}
      {q.data.items.map((t) => (
        <Pressable
          key={t.id}
          accessibilityRole="button"
          accessibilityLabel={`${t.subject}${t.unread ? ", new reply" : ""}`}
          onPress={() => router.push(`/support/${t.id}`)}
        >
          <Card>
            <View style={[s.row, { gap: 10 }]}>
              {t.unread ? (
                <View
                  style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: c.glow[2] }}
                />
              ) : null}
              <T kind="strong" numberOfLines={1} style={{ flex: 1 }}>
                {t.subject}
              </T>
              <TicketState status={t.status} />
            </View>
            <T kind="small" numberOfLines={2}>
              {t.last_message}
            </T>
            <T kind="small">{when(t.updated_at)}</T>
          </Card>
        </Pressable>
      ))}
    </Screen>
  );
}
