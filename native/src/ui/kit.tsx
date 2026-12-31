import * as Haptics from "expo-haptics";
import type { LucideIcon } from "lucide-react-native";
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  type TextInputProps,
  type TextProps,
  View,
} from "react-native";

import { Check, ChevronDown, ChevronRight, Eye, EyeOff } from "./icons";
import { LogoLoader } from "./LogoLoader";
import { c, f } from "./theme";

const TYPE = {
  hero: { fontSize: 32, lineHeight: 40, fontFamily: f.semi, color: c.ink, letterSpacing: -1 },
  title: { fontSize: 26, lineHeight: 33, fontFamily: f.semi, color: c.ink, letterSpacing: -0.7 },
  head: { fontSize: 17, lineHeight: 23, fontFamily: f.semi, color: c.ink, letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 23, fontFamily: f.regular, color: c.ink },
  strong: { fontSize: 16, lineHeight: 23, fontFamily: f.semi, color: c.ink },
  small: { fontSize: 14, lineHeight: 21, fontFamily: f.regular, color: c.muted },
} as const;

export const T = ({ kind = "body", style, ...p }: TextProps & { kind?: keyof typeof TYPE }) => (
  <Text
    accessibilityRole={
      kind === "hero" || kind === "title" || kind === "head" ? "header" : undefined
    }
    {...p}
    style={[TYPE[kind], style]}
  />
);

/** How much of the screen the iPhone keyboard covers. The scrolling part looks after itself there,
 *  but what stays at the bottom has to be lifted. Android makes the whole screen shorter instead. */
function useKeyboard() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS !== "ios") return;
    const sub = Keyboard.addListener("keyboardWillChangeFrame", (e) => {
      Keyboard.scheduleLayoutAnimation(e);
      setHeight(Math.max(0, Dimensions.get("window").height - e.endCoordinates.screenY));
    });
    return () => sub.remove();
  }, []);
  return height;
}

/** A scrolling screen under the phone's own header: it slides under the bars, moves out of the
 *  keyboard's way and pulls down to refresh. */
export function Screen({
  children,
  refresh,
  tab = false,
  sheet = false,
  newest = false,
  footer,
}: {
  children: ReactNode;
  newest?: boolean; // starts, and stays, at the end: a conversation
  footer?: ReactNode; // stays at the bottom while the rest scrolls
  refresh?: () => Promise<unknown>;
  tab?: boolean; // draws its own header and leaves room for the floating bar
  sheet?: boolean; // white, inside a sheet
}) {
  const inset = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const keyboard = useKeyboard();
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: sheet ? c.surface : c.canvas }}
      behavior={Platform.OS === "ios" ? undefined : "height"}
    >
      <ScrollView
        ref={scroll}
        onContentSizeChange={
          newest ? () => scroll.current?.scrollToEnd({ animated: false }) : undefined
        }
        contentInsetAdjustmentBehavior={tab ? "never" : "automatic"}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={[
          s.screen,
          { paddingBottom: footer ? 24 : inset.bottom + (tab ? 120 : 32) },
          tab && { paddingTop: inset.top + 12 },
          sheet && { paddingTop: 28 },
        ]}
        nestedScrollEnabled
        refreshControl={
          refresh ? (
            <RefreshControl
              refreshing={busy}
              tintColor={c.brand}
              colors={[c.brand]}
              onRefresh={async () => {
                setBusy(true);
                await refresh().catch(() => {});
                setBusy(false);
              }}
            />
          ) : undefined
        }
      >
        {children}
      </ScrollView>
      {footer ? (
        <View
          style={[
            s.footer,
            { paddingBottom: keyboard ? keyboard + 12 : Math.max(inset.bottom, 16) },
          ]}
        >
          {footer}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

export const Card = ({
  title,
  outline = false,
  children,
}: {
  title?: string;
  outline?: boolean; // for a sheet, which is already white
  children: ReactNode;
}) => (
  <View style={[s.card, outline && { borderWidth: 1, borderColor: c.line }]}>
    {title ? <T kind="head">{title}</T> : null}
    {children}
  </View>
);

export function Button({
  label,
  says,
  onPress,
  kind = "primary",
  busy = false,
  disabled = false,
}: {
  label: string;
  /** what a screen reader says, where the words alone do not tell buttons apart */
  says?: string;
  onPress: () => void;
  kind?: "primary" | "soft" | "white" | "plain" | "danger";
  busy?: boolean;
  disabled?: boolean;
}) {
  const off = busy || disabled;
  const grey = disabled && !busy && kind === "primary"; // a faded orange looks like an error
  const color = grey ? c.muted : kind === "danger" ? c.bad : c.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={says}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      android_ripple={{ color: "rgba(28,27,46,0.12)" }}
      onPress={() => {
        if (kind === "primary" && Platform.OS !== "web")
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        onPress();
      }}
      style={({ pressed }) => [
        s.button,
        kind === "primary" && { backgroundColor: grey ? c.press : c.brand },
        kind === "soft" && { backgroundColor: c.press },
        kind === "white" && { backgroundColor: c.surface, borderWidth: 1, borderColor: c.line },
        kind === "danger" && { backgroundColor: c.surface },
        off && !grey && { opacity: 0.5 },
        pressed && Platform.OS === "ios" && { opacity: 0.7 },
      ]}
    >
      {busy ? <ActivityIndicator color={color} /> : null}
      <Text style={{ color, fontSize: 16, fontFamily: f.semi }}>{label}</Text>
    </Pressable>
  );
}

export function Field({
  label,
  hint,
  ok = false,
  problem,
  ...p
}: TextInputProps & {
  label: string;
  hint?: string;
  ok?: boolean; // right as it is: shows a tick
  problem?: string | null; // what to fix, in place of the hint
}) {
  const [on, setOn] = useState(false);
  const [shown, setShown] = useState(false); // a password, while they look at it
  const Glyph = shown ? EyeOff : Eye;
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 14, fontFamily: f.medium, color: c.ink }}>{label}</Text>
      <View style={{ justifyContent: "center" }}>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={c.faint}
          {...p}
          secureTextEntry={p.secureTextEntry && !shown}
          onFocus={(e) => {
            setOn(true);
            p.onFocus?.(e);
          }}
          onBlur={(e) => {
            setOn(false);
            p.onBlur?.(e);
          }}
          style={[
            s.input,
            on && { borderColor: c.brandStrong },
            problem ? { borderColor: c.bad } : null,
            ok && { paddingRight: 48 },
            p.multiline && { minHeight: 96, textAlignVertical: "top" },
            p.secureTextEntry && { paddingRight: 56 },
          ]}
        />
        {p.secureTextEntry ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${shown ? "Hide" : "Show"} ${label.toLowerCase()}`}
            onPress={() => setShown((v) => !v)}
            style={{
              position: "absolute",
              right: 4,
              width: 48,
              height: 48,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Glyph color={c.muted} size={20} strokeWidth={1.7} />
          </Pressable>
        ) : ok ? (
          <View
            style={{
              position: "absolute",
              right: 14,
              width: 24,
              height: 24,
              borderRadius: 12,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: c.goodSoft,
              pointerEvents: "none",
            }}
          >
            <Check color={c.good} size={14} strokeWidth={3} />
          </View>
        ) : null}
      </View>
      {problem ? (
        <T kind="small" accessibilityLiveRegion="polite" style={{ color: c.bad }}>
          {problem}
        </T>
      ) : hint ? (
        <T kind="small">{hint}</T>
      ) : null}
    </View>
  );
}

export const Toggle = ({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) => (
  <View style={s.row}>
    <View style={{ flex: 1 }}>
      <T>{label}</T>
      {hint ? <T kind="small">{hint}</T> : null}
    </View>
    <Switch
      accessibilityLabel={label}
      value={value}
      onValueChange={onChange}
      trackColor={{ true: c.brand, false: c.line }}
      thumbColor={Platform.OS === "android" ? c.surface : undefined}
      {...(Platform.OS === "web" ? { activeThumbColor: c.surface } : null)}
    />
  </View>
);

export const Chip = ({
  label,
  on,
  onPress,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityState={{ selected: on }}
    onPress={() => {
      if (Platform.OS !== "web") void Haptics.selectionAsync().catch(() => {});
      onPress();
    }}
    style={[s.chip, on && { backgroundColor: c.brand, borderColor: c.brand }]}
  >
    <Text style={{ color: c.ink, fontSize: 15, fontFamily: f.medium }}>{label}</Text>
  </Pressable>
);

/** A line that opens something, as in the phone's own Settings. */
export const Row = ({
  icon: Glyph,
  label,
  detail,
  onPress,
  last = false,
}: {
  icon?: LucideIcon;
  label: string;
  detail?: string;
  onPress: () => void;
  last?: boolean;
}) => (
  <Pressable
    accessibilityRole="button"
    onPress={onPress}
    android_ripple={{ color: c.soft }}
    style={({ pressed }) => [
      s.listRow,
      !last && s.divider,
      pressed && Platform.OS === "ios" && { backgroundColor: c.canvas },
    ]}
  >
    {Glyph ? <Glyph color={c.ink} size={21} strokeWidth={1.7} /> : null}
    <View style={{ flex: 1 }}>
      <T numberOfLines={2}>{label}</T>
      {detail ? (
        <T kind="small" numberOfLines={2}>
          {detail}
        </T>
      ) : null}
    </View>
    <ChevronRight color={c.faint} size={18} />
  </Pressable>
);

export const List = ({ children }: { children: ReactNode }) => (
  <View style={s.list}>{children}</View>
);

const TONES = {
  bad: [c.badSoft, c.bad],
  warn: [c.warnSoft, c.warn],
  good: [c.goodSoft, c.good],
  info: [c.press, c.ink],
  muted: [c.soft, c.muted],
} as const;
export type Tone = keyof typeof TONES;

export const Note = ({ tone = "info", children }: { tone?: Tone; children: ReactNode }) => (
  <View
    accessibilityRole={tone === "bad" ? "alert" : undefined}
    accessibilityLiveRegion="polite"
    style={{ backgroundColor: TONES[tone][0], borderRadius: 20, padding: 16 }}
  >
    <Text style={{ color: TONES[tone][1], fontSize: 15, lineHeight: 22, fontFamily: f.regular }}>
      {children}
    </Text>
  </View>
);

export const Pill = ({ tone, children }: { tone: Tone; children: string }) => (
  <View
    style={{
      backgroundColor: TONES[tone][0],
      borderRadius: 99,
      paddingHorizontal: 13,
      paddingVertical: 7,
      alignSelf: "flex-start",
    }}
  >
    <Text style={{ color: TONES[tone][1], fontSize: 13, lineHeight: 17, fontFamily: f.semi }}>
      {children}
    </Text>
  </View>
);

export const Fail = ({ error }: { error: unknown }) =>
  error ? (
    <Note tone="bad">{error instanceof Error ? error.message : "Something went wrong."}</Note>
  ) : null;

/** What a screen shows until its first answer arrives: the logo at work, or why not and a way to retry. */
export const Waiting = ({ error, retry }: { error?: unknown; retry?: () => void }) => (
  <View style={s.waiting}>
    {error ? (
      <>
        <Fail error={error} />
        {retry ? <Button kind="soft" label="Try again" onPress={retry} /> : null}
      </>
    ) : (
      <LogoLoader />
    )}
  </View>
);

export const Bar = ({ value, label }: { value: number; label: string }) => (
  <View
    accessibilityRole="progressbar"
    accessibilityLabel={label}
    accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
    style={{
      height: 8,
      borderRadius: 8,
      backgroundColor: c.line,
      overflow: "hidden",
    }}
  >
    <View
      style={{
        height: 8,
        width: `${Math.min(1, Math.max(0, value)) * 100}%`,
        backgroundColor: c.brand,
      }}
    />
  </View>
);

/** Asks before something that cannot be undone. iPhone shows its own alert (the screen shield sits
 *  above it). Android's alert is a separate window without our screen protection, so there it is a
 *  Modal, which copies the protection from the app's window. */
export function useConfirm() {
  const [q, setQ] = useState<{
    title: string;
    body: string;
    yes: string;
    run: () => void;
  } | null>(null);
  const ask = (title: string, body: string, yes: string, run: () => void) =>
    Platform.OS === "ios"
      ? Alert.alert(title, body, [
          { text: "Cancel", style: "cancel" },
          { text: yes, style: "destructive", onPress: run },
        ])
      : setQ({ title, body, yes, run });
  const dialog = (
    <Modal visible={!!q} transparent animationType="fade" onRequestClose={() => setQ(null)}>
      <View style={s.scrim}>
        <View style={[s.card, { alignSelf: "stretch" }]} accessibilityViewIsModal>
          <T kind="head">{q?.title}</T>
          <T kind="small">{q?.body}</T>
          <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
            <Button kind="plain" label="Cancel" onPress={() => setQ(null)} />
            <Button
              kind="danger"
              label={q?.yes ?? ""}
              onPress={() => {
                const run = q?.run;
                setQ(null);
                run?.();
              }}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
  return { ask, dialog };
}

/** A round white button holding one icon, as in the header. */
export const Round = ({
  icon: Glyph,
  label,
  onPress,
  dark = false,
  filled = false,
  dot = false,
  flat = false,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  dark?: boolean;
  filled?: boolean; // the icon itself is filled in, e.g. a saved bookmark
  dot?: boolean;
  flat?: boolean;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ selected: filled }}
    hitSlop={4}
    onPress={() => {
      tap();
      onPress();
    }}
    style={({ pressed }) => [
      s.round,
      flat && { backgroundColor: c.soft },
      dark && { backgroundColor: c.ink },
      pressed && { opacity: 0.6 },
    ]}
  >
    <Glyph
      size={20}
      strokeWidth={1.7}
      color={dark ? c.surface : c.ink}
      fill={filled ? c.ink : "none"}
    />
    {dot ? <View style={s.dot} /> : null}
  </Pressable>
);

export const tap = () => {
  if (Platform.OS !== "web") void Haptics.selectionAsync().catch(() => {});
};

/** About | CV | Account: one white pill sliding over grey. */
export const Segments = <K extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly (readonly [K, string])[];
  value: K;
  onChange: (v: K) => void;
}) => (
  <View style={s.segments} accessibilityRole="tablist">
    {options.map(([k, label]) => (
      <Pressable
        key={k}
        accessibilityRole="tab"
        accessibilityState={{ selected: k === value }}
        onPress={() => {
          tap();
          onChange(k);
        }}
        style={[s.segment, k === value && s.segmentOn]}
      >
        <Text
          style={{
            fontSize: 15,
            fontFamily: k === value ? f.semi : f.medium,
            color: k === value ? c.ink : c.muted,
          }}
        >
          {label}
        </Text>
      </Pressable>
    ))}
  </View>
);

/** A titled part of a sheet that folds away. */
export function Fold({
  title,
  open: first = true,
  children,
}: {
  title: string;
  open?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(first);
  return (
    <View style={{ gap: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{ flexDirection: "row", alignItems: "center", minHeight: 44 }}
      >
        <T kind="head" style={{ flex: 1 }}>
          {title}
        </T>
        <View style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }}>
          <ChevronDown color={c.ink} size={20} />
        </View>
      </Pressable>
      {open ? children : null}
    </View>
  );
}

export const s = StyleSheet.create({
  screen: { padding: 20, gap: 16, width: "100%", maxWidth: 680, alignSelf: "center" },
  card: { backgroundColor: c.surface, borderRadius: 28, padding: 20, gap: 12 },
  button: {
    minHeight: 54,
    borderRadius: 99,
    paddingHorizontal: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    overflow: "hidden",
  },
  input: {
    minHeight: 54,
    borderRadius: 27,
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: c.surface,
    paddingHorizontal: 20,
    paddingVertical: 14,
    fontSize: 16,
    fontFamily: f.regular,
    color: c.ink,
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    gap: 4,
    width: "100%",
    maxWidth: 680,
    alignSelf: "center",
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    minHeight: 46,
    justifyContent: "center",
    borderRadius: 99,
    paddingHorizontal: 17,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.line,
  },
  tag: { backgroundColor: c.soft, borderRadius: 99, paddingHorizontal: 13, paddingVertical: 7 },
  round: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: c.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: {
    position: "absolute",
    top: 12,
    right: 13,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: c.brand,
    borderWidth: 1.5,
    borderColor: c.surface,
  },
  segments: { flexDirection: "row", backgroundColor: c.press, borderRadius: 99, padding: 4 },
  segment: {
    flex: 1,
    minHeight: 46,
    borderRadius: 99,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentOn: {
    backgroundColor: c.surface,
    boxShadow: "0px 1px 4px rgba(26,26,28,0.10)",
  },
  list: { backgroundColor: c.surface, borderRadius: 28, overflow: "hidden" },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 62,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line },
  waiting: { flex: 1, justifyContent: "center", padding: 24, gap: 16, backgroundColor: c.canvas },
  scrim: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    backgroundColor: "rgba(26,26,28,0.5)",
  },
});
