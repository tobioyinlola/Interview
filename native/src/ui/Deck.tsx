import type { LucideIcon } from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useId, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { type AAApplication, type Choice, useChoose, useDashboard, useSave } from "@/lib/data";
import { queueLine } from "@web/features/home/queue";
import { fitsLine, salary, tileOf, words } from "@/lib/format";
import { Bookmark, Check, MapPin, Send, Undo, X } from "./icons";
import { Tile } from "./JobCard";
import { Fail, T, s, tap } from "./kit";
import { c, f } from "./theme";

/** What is left between the header and the tab bar, so the card and its buttons fit without
 *  scrolling on most phones. */
function useHeight(above: number) {
  const inset = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const room = height - above - inset.top - 208 - 150 - 72 - Math.max(inset.bottom, 14);
  return Math.max(204 * Math.max(1, fontScale), Math.min(room, 464));
}

/** The top half in the company's own colour with the job's name, then the pay and what it is like. */
function Face({ a, height }: { a: AAApplication; height: number }) {
  const p = a.posting;
  const fits = fitsLine(a.fits ?? []);
  const tags = [p.arrangement, p.contract, p.seniority].filter((x): x is string => !!x);
  const pay = salary(p);
  const [from, to] = tileOf(p.company);
  const id = `face${useId().replace(/\W/g, "")}`;
  const small = height < 320;
  return (
    <>
      <View
        style={{
          flex: 1,
          justifyContent: "space-between",
          gap: 12,
          padding: 16,
          borderRadius: 24,
          overflow: "hidden",
        }}
      >
        <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="0.6" y2="1">
              <Stop offset="0" stopColor={from} stopOpacity={0.15} />
              <Stop offset="1" stopColor={to} stopOpacity={0.28} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${id})`} />
        </Svg>
        <View style={[s.row, { gap: 12 }]}>
          <Tile company={p.company} />
          <View style={{ flex: 1 }}>
            <T style={{ fontFamily: f.semi }} numberOfLines={1}>
              {p.company}
            </T>
            {p.region ? (
              <View style={[s.row, { gap: 4 }]}>
                <MapPin size={14} strokeWidth={1.7} color="#55555D" />
                <T kind="small" numberOfLines={1} style={{ flexShrink: 1, color: "#55555D" }}>
                  {p.region}
                </T>
              </View>
            ) : null}
          </View>
          {a.fit ? (
            <View
              style={{
                borderRadius: 99,
                paddingHorizontal: 12,
                paddingVertical: 6,
                backgroundColor: c.surface,
              }}
            >
              <Text style={{ color: c.ink, fontSize: 14, fontFamily: f.semi }}>{a.fit}% fit</Text>
            </View>
          ) : null}
        </View>
        <View style={{ gap: 10 }}>
          {small ? null : (
            <View style={[s.wrap, { gap: 6, maxHeight: 27, overflow: "hidden" }]}>
              {tags.map((t) => (
                <View
                  key={t}
                  style={{
                    borderRadius: 99,
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    backgroundColor: "rgba(255,255,255,0.75)",
                  }}
                >
                  <Text
                    style={{ color: c.ink, fontSize: 12, lineHeight: 17, fontFamily: f.medium }}
                  >
                    {words(t)}
                  </Text>
                </View>
              ))}
            </View>
          )}
          <T
            numberOfLines={height < 250 ? 1 : small ? 2 : 3}
            style={{
              fontFamily: f.semi,
              fontSize: small ? 24 : 28,
              lineHeight: small ? 30 : 35,
              letterSpacing: -0.6,
            }}
          >
            {p.title}
          </T>
        </View>
      </View>
      <View style={{ gap: 12, paddingHorizontal: 12, paddingTop: 16, paddingBottom: 10 }}>
        <T kind="small" numberOfLines={1} style={{ flexShrink: 1 }}>
          {pay ? (
            <>
              <Text style={{ color: c.ink, fontFamily: f.semi, fontSize: 20 }}>{pay[0]}</Text>
              {pay[1] ? ` / ${pay[1]}` : ""}
            </>
          ) : (
            "Salary not listed"
          )}
        </T>
        {p.summary && height > 340 ? (
          <T kind="small" numberOfLines={2}>
            {p.summary}
          </T>
        ) : null}
        {fits && height > 300 ? (
          <View style={[s.row, { gap: 8 }]}>
            <Check size={16} strokeWidth={2.4} color={c.good} />
            <T kind="small" numberOfLines={1} style={{ flex: 1, color: c.ink }}>
              Fits your {fits}
            </T>
          </View>
        ) : null}
      </View>
    </>
  );
}

const face = [s.card, { padding: 10, gap: 0, borderRadius: 32 }] as const;

/** The card on top: drag it, or tap it to read more. */
function Top({
  a,
  height,
  leave,
  onGone,
}: {
  a: AAApplication;
  height: number;
  leave: { current: ((c: "apply" | "pass") => void) | null };
  onGone: (choice: "apply" | "pass") => void;
}) {
  const router = useRouter();
  const width = useWindowDimensions().width;
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const far = Math.min(width, 680) * 0.28;
  const [gone, setGone] = useState(false);

  const go = (choice: "apply" | "pass") => {
    if (gone) return; // one swipe per card, however fast the buttons are pressed
    setGone(true);
    if (Platform.OS !== "web")
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    x.set(
      withTiming((choice === "apply" ? 1 : -1) * width * 1.3, { duration: 240 }, () => {
        scheduleOnRN(onGone, choice);
      }),
    );
  };
  leave.current = go;

  const pan = Gesture.Pan()
    .enabled(!gone)
    .activeOffsetX([-12, 12]) // up and down still scrolls the page
    .failOffsetY([-14, 14])
    .onUpdate((e) => {
      x.set(e.translationX);
      y.set(e.translationY * 0.25);
    })
    .onEnd((e) => {
      const flung = Math.abs(e.velocityX) > 800 && e.velocityX * e.translationX > 0;
      if (Math.abs(e.translationX) > far || (flung && Math.abs(e.translationX) > 40))
        scheduleOnRN(go, e.translationX > 0 ? "apply" : "pass");
      else {
        x.set(withSpring(0, { damping: 18, stiffness: 220 }));
        y.set(withSpring(0, { damping: 18, stiffness: 220 }));
      }
    });

  const open = () => router.push(`/application/${a.id}`);
  const press = Gesture.Tap().onEnd((_, ok) => {
    if (ok) scheduleOnRN(open);
  });

  const move = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.get() },
      { translateY: y.get() },
      { rotate: `${interpolate(x.get(), [-width, width], [-14, 14])}deg` },
    ],
  }));
  const yes = useAnimatedStyle(() => ({
    opacity: interpolate(x.get(), [12, far * 0.6], [0, 1], Extrapolation.CLAMP),
  }));
  const no = useAnimatedStyle(() => ({
    opacity: interpolate(x.get(), [-far * 0.6, -12], [1, 0], Extrapolation.CLAMP),
  }));
  const stamp = {
    position: "absolute",
    top: height / 2 - 24,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 99,
    paddingHorizontal: 18,
    paddingVertical: 12,
    pointerEvents: "none",
  } as const;
  const word = { color: c.surface, fontSize: 16, fontFamily: f.semi };

  return (
    <GestureDetector gesture={Gesture.Exclusive(pan, press)}>
      <Animated.View style={[{ zIndex: 3 }, move]}>
        <View
          accessible
          accessibilityRole="button"
          accessibilityLabel={`${a.posting.title} at ${a.posting.company}`}
          accessibilityHint="Opens the job"
          accessibilityActions={[
            { name: "activate" },
            { name: "apply", label: "Apply" },
            { name: "pass", label: "Pass" },
          ]}
          onAccessibilityAction={({ nativeEvent: { actionName: what } }) =>
            what === "apply" || what === "pass" ? go(what) : open()
          }
          style={[face, { height, boxShadow: "0px 10px 30px rgba(26,26,28,0.10)" }]}
        >
          <Face a={a} height={height} />
        </View>
        <Animated.View style={[stamp, { backgroundColor: c.good }, yes]}>
          <Send size={18} color={c.surface} />
          <Text style={word}>Apply</Text>
        </Animated.View>
        <Animated.View style={[stamp, { backgroundColor: c.ink }, no]}>
          <X size={18} color={c.surface} />
          <Text style={word}>Pass</Text>
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

/** The two round buttons either side of Apply. */
const Side = ({
  icon: Glyph,
  label,
  filled = false,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  filled?: boolean;
  onPress: () => void;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ selected: filled }}
    onPress={onPress}
    style={({ pressed }) => ({
      width: 60,
      height: 60,
      borderRadius: 30,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: c.surface,
      opacity: pressed ? 0.6 : 1,
    })}
  >
    <Glyph size={23} strokeWidth={1.9} color={c.ink} fill={filled ? c.ink : "none"} />
  </Pressable>
);

/** Matches to go through one by one. Right gives the job to Auto-Apply, left passes on it. The
 *  buttons do the same for anyone who cannot, or would rather not, swipe. */
export function Deck({ items, above = 0 }: { items: AAApplication[]; above?: number }) {
  const choose = useChoose();
  const save = useSave();
  const dash = useDashboard();
  const [last, setLast] = useState<{ a: AAApplication; choice: Choice } | null>(null);
  const [leave] = useState<{ current: ((c: "apply" | "pass") => void) | null }>({ current: null });
  const height = useHeight(above);
  const top = items[0];
  const decide = (a: AAApplication, choice: Choice) => {
    choose.mutate({ a, choice });
    setLast(choice === "undo" ? null : { a, choice });
  };
  const said = !last
    ? "Swipe right to apply, left to pass."
    : last.choice === "apply"
      ? `Added. ${queueLine(dash.data)}`
      : `Passed on ${last.a.posting.company}.`;
  if (!top && !last && !choose.error) return null;
  return (
    <View style={{ gap: 16 }}>
      {top ? (
        <View style={{ height: height + 20 }}>
          {[2, 1].map((n) =>
            items[n] ? (
              <View
                key={items[n].id}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{
                  position: "absolute",
                  top: n * 10,
                  left: n * 12,
                  right: n * 12,
                  zIndex: 3 - n,
                  pointerEvents: "none",
                }}
              >
                <View style={[face, { height, backgroundColor: n === 1 ? "#FAFAFB" : "#ECECEF" }]}>
                  {n === 1 ? <Face a={items[1]} height={height} /> : null}
                </View>
              </View>
            ) : null,
          )}
          <Top
            key={top.id}
            a={top}
            height={height}
            leave={leave}
            onGone={(ch) => decide(top, ch)}
          />
        </View>
      ) : null}
      {top ? (
        <View style={[s.row, { gap: 12 }]}>
          <Side icon={X} label="Pass" onPress={() => leave.current?.("pass")} />
          <Pressable
            accessibilityRole="button"
            onPress={() => leave.current?.("apply")}
            style={({ pressed }) => ({
              flex: 1,
              minHeight: 60,
              borderRadius: 30,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              backgroundColor: c.brand,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <Send size={20} strokeWidth={2} color={c.ink} />
            <Text style={{ color: c.ink, fontSize: 18, fontFamily: f.semi }}>Apply</Text>
          </Pressable>
          <Side
            icon={Bookmark}
            filled={top.saved}
            label={top.saved ? "Remove from saved" : "Save this job"}
            onPress={() => {
              tap();
              save.mutate({ id: top.id, saved: !top.saved });
            }}
          />
        </View>
      ) : null}
      <Fail error={choose.error ?? save.error} />
      {choose.error ? null : (
        <View style={[s.row, { justifyContent: "center", gap: 4 }]}>
          <T
            kind="small"
            accessibilityLiveRegion="polite"
            numberOfLines={1}
            style={{ flexShrink: 1 }}
          >
            {said}
          </T>
          {last ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Undo ${last.choice === "apply" ? "applying to" : "passing on"} ${last.a.posting.title}`}
              hitSlop={14}
              onPress={() => decide(last.a, "undo")}
              style={[s.row, { gap: 4, paddingHorizontal: 6 }]}
            >
              <Undo size={15} color={c.ink} />
              <Text style={{ color: c.ink, fontSize: 14, fontFamily: f.semi }}>Undo</Text>
            </Pressable>
          ) : null}
        </View>
      )}
    </View>
  );
}
