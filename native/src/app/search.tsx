import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { searches } from "@/lib/searches";
import { ChevronLeft, History, Search as Glass } from "@/ui/icons";
import { JobList } from "@/ui/JobList";
import { Round, T, s } from "@/ui/kit";
import { c, f } from "@/ui/theme";

/** Search drops down over the screen it was opened from. Once there is something to show, the results
 *  take the rest of the screen. */
export default function Search() {
  const router = useRouter();
  const top = useSafeAreaInsets().top;
  const [text, setText] = useState("");
  const [asked, setAsked] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    void searches.list().then(setRecent);
  }, []);
  const go = (what: string) => {
    const t = what.trim();
    setText(t);
    setAsked(t);
    if (t) void searches.add(t).then(setRecent);
  };
  return (
    <View style={{ flex: 1, backgroundColor: asked ? c.canvas : "rgba(26,26,28,0.45)" }}>
      <View
        style={{
          backgroundColor: c.canvas,
          paddingTop: top + 12,
          paddingHorizontal: 18,
          paddingBottom: asked ? 8 : 26,
          gap: 20,
          borderBottomLeftRadius: 36,
          borderBottomRightRadius: 36,
        }}
      >
        <View style={s.row}>
          <Round icon={ChevronLeft} label="Back" onPress={() => router.back()} />
          <View
            style={[
              s.input,
              { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 0 },
            ]}
          >
            <Glass size={20} strokeWidth={1.7} color={c.muted} />
            <TextInput
              autoFocus
              accessibilityLabel="Search jobs, companies, or skills"
              placeholder="Search jobs, companies, or skills"
              placeholderTextColor={c.faint}
              value={text}
              onChangeText={(v) => {
                setText(v);
                if (!v) setAsked("");
              }}
              onSubmitEditing={() => go(text)}
              returnKeyType="search"
              autoCorrect={false}
              maxLength={100}
              clearButtonMode="while-editing"
              style={{ flex: 1, minHeight: 52, fontSize: 15, fontFamily: f.regular, color: c.ink }}
            />
          </View>
        </View>
        {asked ? null : (
          <View style={{ gap: 14 }}>
            <T kind="head">Recent Searches</T>
            {recent.length ? (
              <View style={s.wrap}>
                {recent.map((r) => (
                  <Pressable
                    key={r}
                    accessibilityRole="button"
                    accessibilityLabel={`Search ${r}`}
                    onPress={() => go(r)}
                    style={[s.chip, { flexDirection: "row", alignItems: "center", gap: 8 }]}
                  >
                    <History size={18} strokeWidth={1.7} color={c.muted} />
                    <Text style={{ color: c.muted, fontSize: 15, fontFamily: f.medium }}>{r}</Text>
                  </Pressable>
                ))}
              </View>
            ) : (
              <T kind="small">Try a job title, a company, or a skill.</T>
            )}
          </View>
        )}
      </View>
      {asked ? (
        <JobList tab={false} look={{ q: asked }} empty={`Nothing we found mentions “${asked}”.`} />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close search"
          style={{ flex: 1 }}
          onPress={() => router.back()}
        />
      )}
    </View>
  );
}
