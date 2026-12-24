import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Platform, Pressable, Text, View, useWindowDimensions } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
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

import { type AAApplication, type Choice, useChoose } from "@/lib/data";
import { words } from "@/lib/format";
import { Check, MapPin, Send, Undo, X } from "./icons";
import { Pay, Tag, Tile } from "./JobCard";
import { Fail, Round, T, s } from "./kit";
import { c, f } from "./theme";

/** What is left between the header and the tab bar, so the card and its buttons fit without
 *  scrolling on most phones. */
function useHeight(above: number) {
  const inset = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const room = height - above - inset.top - 216 - 145 - 72 - Math.max(inset.bottom, 14);
  return Math.max(320 * Math.max(1, fontScale), Math.min(room, 440));
}

const WISH: Record<string, string> = {
  role: "role",
  location: "place",
  arrangement: "way of working",
  seniority: "level",
  contract: "type of work",
  industry: "industry",
  salary: "pay",
  sponsorship: "visa",
};
/** "Fits your role, place and pay". */
const fitsLine = (keys: string[]) => {
  const w = keys.map((k) => WISH[k]).filter(Boolean);
  return w.length > 1 ? `${w.slice(0, -1).join(", ")} and ${w.at(-1)}` : w[0];
};

function Face({ a, height }: { a: AAApplication; height: number }) {
  const p = a.posting;
  const fits = fitsLine(a.fits ?? []);
  const tags = [p.arrangement, p.contract, p.seniority].filter((x): x is string => !!x);
  return (
    <>
      <View style={[s.row, { gap: 14 }]}>
        <Tile company={p.company} size={56} />
        <View style={{ flex: 1 }}>
          <T kind="head" numberOfLines={2} style={{ fontSize: 19, lineHeight: 25 }}>
            {p.title}
          </T>
          <T kind="small" numberOfLines={1}>
            {p.company}
          </T>
        </View>
      </View>
      <View style={[s.wrap, { maxHeight: 31, overflow: "hidden" }]}>
        {a.fit ? <Tag>{`${a.fit}% fit`}</Tag> : null}
        {tags.map((t) => (
          <Tag key={t}>{words(t)}</Tag>
        ))}
      </View>
      {p.summary ? (
        <T kind="small" numberOfLines={height > 370 ? 4 : 2}>
          {p.summary}
        </T>
      ) : null}
      <View style={{ flex: 1, justifyContent: "flex-end", gap: 8 }}>
        {fits ? (
          <View style={[s.row, { gap: 8 }]}>
            <Check size={16} strokeWidth={2.4} color={c.good} />
            <T kind="small" numberOfLines={2} style={{ flex: 1, color: c.ink }}>
              Fits your {fits}
            </T>
          </View>
        ) : null}
      </View>
      <View
        style={[
          s.row,
          {
            justifyContent: "space-between",
            borderTopWidth: 1,
            borderColor: c.line,
            paddingTop: 14,
          },
        ]}
      >
        <Pay p={p} />
        {p.region ? (
          <View style={[s.row, { gap: 4, flexShrink: 1 }]}>
            <MapPin size={16} strokeWidth={1.7} color={c.muted} />
            <T kind="small" numberOfLines={1} style={{ flexShrink: 1 }}>
              {p.region}
            </T>
          </View>
        ) : null}
      </View>
    </>
  );
}

const face = [s.card, { padding: 20, gap: 14 }] as const;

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

const Big = ({
  label,
  dark = false,
  disabled,
  onPress,
}: {
  label: "Pass" | "Apply";
  dark?: boolean;
  disabled: boolean;
  onPress: () => void;
}) => {
  const Glyph = dark ? Send : X;
  const color = dark ? c.surface : c.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 56,
        borderRadius: 28,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        backgroundColor: dark ? c.ink : c.surface,
        opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
      })}
    >
      <Glyph size={19} strokeWidth={2} color={color} />
      <Text style={{ color, fontSize: 16, fontFamily: f.semi }}>{label}</Text>
    </Pressable>
  );
};

/** Matches to go through one by one. Right gives the job to Auto-Apply, left passes on it. The
 *  buttons do the same for anyone who cannot, or would rather not, swipe. */
export function Deck({ items, above = 0 }: { items: AAApplication[]; above?: number }) {
  const choose = useChoose();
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
      ? `${last.a.posting.company} is with Auto-Apply.`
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
      {top || last ? (
        <View style={[s.row, { gap: 12 }]}>
          {last ? (
            <Round
              icon={Undo}
              label={`Undo ${last.choice === "apply" ? "applying to" : "passing on"} ${last.a.posting.title}`}
              onPress={() => decide(last.a, "undo")}
            />
          ) : null}
          {top ? (
            <>
              <Big label="Pass" disabled={false} onPress={() => leave.current?.("pass")} />
              <Big label="Apply" dark disabled={false} onPress={() => leave.current?.("apply")} />
            </>
          ) : (
            <T kind="small" style={{ flex: 1 }}>
              {said}
            </T>
          )}
        </View>
      ) : null}
      {choose.error ? (
        <Fail error={choose.error} />
      ) : top ? (
        <T kind="small" accessibilityLiveRegion="polite" style={{ textAlign: "center" }}>
          {said}
        </T>
      ) : null}
    </View>
  );
}
