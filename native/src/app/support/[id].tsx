import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { client, useChange } from "@/lib/data";
import { when } from "@/lib/format";
import { support, useTicket } from "@/lib/support";
import { Links } from "@/ui/Links";
import { MessageBox } from "@/ui/MessageBox";
import { TicketState } from "@/ui/TicketState";
import { Button, Fail, Screen, T, Waiting, s } from "@/ui/kit";
import { c } from "@/ui/theme";

export default function Ticket() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useTicket(id);
  const reply = useChange((text: string) => support.reply(id, text), ["support"]);
  const resolve = useChange(() => support.resolve(id), ["support"]);
  if (!q.data) return <Waiting error={q.error} retry={() => void q.refetch()} />;
  const t = q.data;
  const over = t.status === "resolved" || t.status === "closed";
  return (
    <Screen
      newest
      refresh={() => client.invalidateQueries({ queryKey: ["support"] })}
      footer={
        <View style={{ gap: 8 }}>
          <Fail error={reply.error ?? resolve.error} />
          <MessageBox
            label={over ? "Write back to reopen it" : "Write a message"}
            action="Send"
            busy={reply.isPending}
            send={(text) => reply.mutateAsync(text)}
          />
        </View>
      }
    >
      <View style={[s.row, { alignItems: "flex-start" }]}>
        <T kind="title" style={{ flex: 1 }}>
          {t.subject}
        </T>
        <TicketState status={t.status} />
      </View>
      {t.messages.map((m) => {
        const mine = m.kind === "user";
        return (
          <View
            key={m.id}
            style={{ alignSelf: mine ? "flex-end" : "flex-start", maxWidth: "86%", gap: 4 }}
          >
            <View
              style={{
                backgroundColor: mine ? c.ink : c.surface,
                borderRadius: 24,
                paddingHorizontal: 18,
                paddingVertical: 12,
              }}
            >
              <Links style={{ color: mine ? c.surface : c.ink }}>{m.body}</Links>
            </View>
            <T kind="small" style={{ textAlign: mine ? "right" : "left", paddingHorizontal: 8 }}>
              {mine ? "" : `${m.author} · `}
              {when(m.created_at)}
            </T>
          </View>
        );
      })}
      {over ? null : (
        <Button
          kind="plain"
          label="This is sorted out"
          busy={resolve.isPending}
          onPress={() => resolve.mutate(undefined)}
        />
      )}
    </Screen>
  );
}
