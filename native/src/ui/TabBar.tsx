import type { LucideIcon } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Keyboard, Platform, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";

import { DISC, H, OUTLINE, STAR, STEP, W } from "@web/features/phone/bar";

import { Bookmark, House, MessageCircle, PenLine } from "./icons";
import { tap } from "./kit";
import { c, f } from "./theme";

const TABS: Record<string, { label: string; icon?: LucideIcon }> = {
  index: { label: "Home", icon: House },
  inbox: { label: "Needs you", icon: MessageCircle },
  jobs: { label: "Auto-Apply" }, // the gradient star
  saved: { label: "Saved", icon: Bookmark },
  account: { label: "Profile", icon: PenLine },
};
const Star = () => (
  <Svg width={DISC} height={DISC} viewBox="0 0 54 54">
    <Defs>
      <LinearGradient id="glow" x1="0.1" y1="0.1" x2="0.9" y2="0.9">
        <Stop offset="0" stopColor={c.glow[0]} />
        <Stop offset="0.5" stopColor={c.glow[1]} />
        <Stop offset="1" stopColor={c.glow[2]} />
      </LinearGradient>
    </Defs>
    <Path d="M27 0a27 27 0 1 1 0 54a27 27 0 1 1 0-54Z" fill="url(#glow)" />
    <Path d={STAR} fill="#fff" />
  </Svg>
);

export function TabBar({
  routes,
  active,
  go,
  waiting,
}: {
  routes: string[];
  active: string;
  go: (name: string) => void;
  waiting: number;
}) {
  const bottom = useSafeAreaInsets().bottom;
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    // out of the way while the keyboard is up
    const on = Keyboard.addListener("keyboardDidShow", () => setTyping(true));
    const off = Keyboard.addListener("keyboardDidHide", () => setTyping(false));
    return () => {
      on.remove();
      off.remove();
    };
  }, []);
  if (typing) return null;
  return (
    <View
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: Math.max(bottom, 14),
        alignItems: "center",
        pointerEvents: "box-none",
      }}
    >
      <View style={{ width: W, height: H }} accessibilityRole="tablist">
        <Svg width={W} height={H} style={{ position: "absolute" }}>
          <Path d={OUTLINE} fill={c.ink} />
        </Svg>
        {routes
          .filter((r) => TABS[r])
          .map((name, i) => {
            const { label, icon: Glyph } = TABS[name];
            const on = name === active;
            const count = name === "inbox" ? waiting : 0;
            return (
              <Pressable
                key={name}
                accessibilityRole="tab"
                accessibilityLabel={count ? `${label}, ${count} waiting` : label}
                accessibilityState={{ selected: on }}
                onPress={() => {
                  tap();
                  go(name);
                }}
                style={({ pressed }) => ({
                  position: "absolute",
                  left: (H - DISC) / 2 + STEP * i,
                  top: (H - DISC) / 2,
                  width: DISC,
                  height: DISC,
                  borderRadius: DISC / 2,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: on ? c.brand : "#2B2B2E",
                  opacity: pressed ? 0.75 : 1,
                })}
              >
                {Glyph ? (
                  <Glyph
                    size={23}
                    strokeWidth={1.7}
                    color={on ? c.ink : "#A9A9B0"}
                    fill={on && name !== "account" ? c.ink : "none"}
                  />
                ) : (
                  <View
                    style={
                      on && {
                        borderRadius: 40,
                        borderWidth: 3,
                        borderColor: c.surface,
                        margin: -3,
                      }
                    }
                  >
                    <Star />
                  </View>
                )}
                {count ? (
                  <View
                    style={{
                      position: "absolute",
                      top: 1,
                      right: 1,
                      minWidth: 19,
                      height: 19,
                      paddingHorizontal: 4,
                      borderRadius: 10,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: c.brand,
                      borderWidth: 1.5,
                      borderColor: c.ink,
                    }}
                  >
                    <Text
                      style={{ color: c.ink, fontSize: 11, fontFamily: f.bold }}
                      maxFontSizeMultiplier={Platform.OS === "web" ? undefined : 1.1}
                    >
                      {count > 9 ? "9+" : count}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
      </View>
    </View>
  );
}
