import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";

import { splitAnswer } from "@web/features/session/splitAnswer";

import { T, tap } from "./kit";
import { c, f } from "./theme";

const MONO = Platform.select({ ios: "Menlo", default: "monospace" });

function Code({ lang, code, open }: { lang: string; code: string; open: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <View style={{ backgroundColor: c.ink, borderRadius: 18, overflow: "hidden" }}>
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
          paddingLeft: 16,
        }}
      >
        <Text style={{ color: "#B9B9C2", fontSize: 13, fontFamily: f.medium }}>
          {lang || "code"}
        </Text>
        {open ? (
          <View style={{ height: 44 }} />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Copy code"
            onPress={() => {
              tap();
              void Clipboard.setStringAsync(code).then(() => setCopied(true));
            }}
            style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 16 }}
          >
            <Text style={{ color: c.surface, fontSize: 13, fontFamily: f.semi }}>
              {copied ? "Copied" : "Copy"}
            </Text>
          </Pressable>
        )}
      </View>
      <ScrollView horizontal contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 }}>
        <Text
          selectable
          style={{ color: c.surface, fontFamily: MONO, fontSize: 13, lineHeight: 20 }}
        >
          {code}
        </Text>
      </ScrollView>
    </View>
  );
}

/** What to say, with any code set apart so it can be read and copied. */
export const Answer = ({ text, big = false }: { text: string; big?: boolean }) => (
  <View style={{ gap: 12 }}>
    {splitAnswer(text).map((p, i) =>
      p.kind === "code" ? (
        <Code key={i} lang={p.lang} code={p.code} open={p.open} />
      ) : (
        <T key={i} selectable style={big && { fontSize: 18, lineHeight: 28 }}>
          {p.text}
        </T>
      ),
    )}
  </View>
);
