import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";

import { ArrowUp } from "./icons";
import { s } from "./kit";
import { c } from "./theme";

/** A line to write in and a round button to send it, for the bottom of a screen. What was typed
 *  stays when sending fails. */
export function MessageBox({
  label,
  action,
  send,
  busy = false,
  max = 4000,
}: {
  label: string;
  action: string;
  send: (text: string) => unknown; // a promise that fails keeps the words
  busy?: boolean;
  max?: number;
}) {
  const [text, setText] = useState("");
  const off = busy || !text.trim();
  return (
    <View style={[s.row, { alignItems: "flex-end", gap: 8 }]}>
      <TextInput
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={c.faint}
        multiline
        maxLength={max}
        value={text}
        onChangeText={setText}
        style={[s.input, { flex: 1, maxHeight: 160 }]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={action}
        accessibilityState={{ disabled: off, busy }}
        disabled={off}
        onPress={async () => {
          try {
            await send(text.trim());
            setText("");
          } catch {
            /* the screen says why */
          }
        }}
        style={[
          s.round,
          { width: 54, height: 54, borderRadius: 27, backgroundColor: c.ink },
          off && { opacity: 0.4 },
        ]}
      >
        <ArrowUp color={c.surface} size={22} />
      </Pressable>
    </View>
  );
}
