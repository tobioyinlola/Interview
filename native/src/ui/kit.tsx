import * as Haptics from "expo-haptics";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { type ReactNode, useState } from "react";
import {
  ActivityIndicator,
  Alert,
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

import { c } from "./theme";

export type IconName = Exclude<SymbolViewProps["name"], string>;

export const Icon = ({
  name,
  color = c.accentDark,
  size = 22,
}: {
  name: IconName;
  color?: string;
  size?: number;
}) => (
  <SymbolView
    name={name}
    tintColor={color}
    size={size}
    style={{ width: size, height: size }}
  />
);

const TYPE = {
  title: { fontSize: 28, fontWeight: "700", color: c.ink, letterSpacing: -0.4 },
  head: { fontSize: 18, fontWeight: "600", color: c.ink },
  body: { fontSize: 16, color: c.ink, lineHeight: 22 },
  strong: { fontSize: 16, fontWeight: "600", color: c.ink },
  small: { fontSize: 14, color: c.muted, lineHeight: 20 },
} as const;

export const T = ({
  kind = "body",
  style,
  ...p
}: TextProps & { kind?: keyof typeof TYPE }) => (
  <Text
    accessibilityRole={
      kind === "title" || kind === "head" ? "header" : undefined
    }
    {...p}
    style={[TYPE[kind], style]}
  />
);

/** A scrolling screen under the phone's own header: it slides under the bars, moves out of the
 *  keyboard's way and pulls down to refresh. */
export function Screen({
  children,
  refresh,
}: {
  children: ReactNode;
  refresh?: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: c.canvas }}
      behavior={Platform.OS === "ios" ? undefined : "height"}
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={s.screen}
        refreshControl={
          refresh ? (
            <RefreshControl
              refreshing={busy}
              tintColor={c.accent}
              colors={[c.accent]}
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
    </KeyboardAvoidingView>
  );
}

export const Card = ({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) => (
  <View style={s.card}>
    {title ? <T kind="head">{title}</T> : null}
    {children}
  </View>
);

export function Button({
  label,
  onPress,
  kind = "primary",
  busy = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  kind?: "primary" | "soft" | "plain" | "danger";
  busy?: boolean;
  disabled?: boolean;
}) {
  const off = busy || disabled;
  const color =
    kind === "primary" ? c.surface : kind === "danger" ? c.bad : c.accentDark;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      android_ripple={{ color: "rgba(28,27,46,0.12)" }}
      onPress={() => {
        if (kind === "primary" && Platform.OS !== "web")
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
            () => {},
          );
        onPress();
      }}
      style={({ pressed }) => [
        s.button,
        kind === "primary" && { backgroundColor: c.accent },
        kind === "soft" && { backgroundColor: c.accentSoft },
        kind === "danger" && { backgroundColor: c.surface },
        off && { opacity: 0.5 },
        pressed && Platform.OS === "ios" && { opacity: 0.7 },
      ]}
    >
      {busy ? <ActivityIndicator color={color} /> : null}
      <Text style={{ color, fontSize: 16, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

export function Field({
  label,
  hint,
  ...p
}: TextInputProps & { label: string; hint?: string }) {
  const [on, setOn] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 14, fontWeight: "500", color: c.ink }}>
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor="#8E8BA8"
        {...p}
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
          on && { borderColor: c.accent },
          p.multiline && { minHeight: 96, textAlignVertical: "top" },
        ]}
      />
      {hint ? <T kind="small">{hint}</T> : null}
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
      trackColor={{ true: c.accent, false: c.line }}
      thumbColor={Platform.OS === "android" ? c.surface : undefined}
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
    style={[s.chip, on && { backgroundColor: c.ink }]}
  >
    <Text style={{ color: on ? c.surface : c.ink, fontSize: 15 }}>{label}</Text>
  </Pressable>
);

/** A line that opens something, as in the phone's own Settings. */
export const Row = ({
  icon,
  label,
  detail,
  onPress,
  last = false,
}: {
  icon?: IconName;
  label: string;
  detail?: string;
  onPress: () => void;
  last?: boolean;
}) => (
  <Pressable
    accessibilityRole="button"
    onPress={onPress}
    android_ripple={{ color: c.accentSoft }}
    style={({ pressed }) => [
      s.listRow,
      !last && s.divider,
      pressed && Platform.OS === "ios" && { backgroundColor: c.canvas },
    ]}
  >
    {icon ? <Icon name={icon} /> : null}
    <View style={{ flex: 1 }}>
      <T numberOfLines={2}>{label}</T>
      {detail ? (
        <T kind="small" numberOfLines={2}>
          {detail}
        </T>
      ) : null}
    </View>
    <Icon
      name={{
        ios: "chevron.right",
        android: "chevron_right",
        web: "chevron_right",
      }}
      color="#A5A2BD"
      size={16}
    />
  </Pressable>
);

export const List = ({ children }: { children: ReactNode }) => (
  <View style={s.list}>{children}</View>
);

const TONES = {
  bad: [c.badSoft, c.bad],
  warn: [c.warnSoft, c.warn],
  good: [c.goodSoft, c.good],
  info: [c.accentSoft, c.accentDark],
  muted: [c.line, c.muted],
} as const;
export type Tone = keyof typeof TONES;

export const Note = ({
  tone = "info",
  children,
}: {
  tone?: Tone;
  children: ReactNode;
}) => (
  <View
    accessibilityRole={tone === "bad" ? "alert" : undefined}
    accessibilityLiveRegion="polite"
    style={{ backgroundColor: TONES[tone][0], borderRadius: 14, padding: 14 }}
  >
    <Text style={{ color: TONES[tone][1], fontSize: 15, lineHeight: 21 }}>
      {children}
    </Text>
  </View>
);

export const Pill = ({ tone, children }: { tone: Tone; children: string }) => (
  <View
    style={{
      backgroundColor: TONES[tone][0],
      borderRadius: 99,
      paddingHorizontal: 10,
      paddingVertical: 3,
      alignSelf: "flex-start",
    }}
  >
    <Text style={{ color: TONES[tone][1], fontSize: 12, fontWeight: "600" }}>
      {children}
    </Text>
  </View>
);

export const Fail = ({ error }: { error: unknown }) =>
  error ? (
    <Note tone="bad">
      {error instanceof Error ? error.message : "Something went wrong."}
    </Note>
  ) : null;

/** What a screen shows until its first answer arrives: a spinner, or why not and a way to retry. */
export const Waiting = ({
  error,
  retry,
}: {
  error?: unknown;
  retry?: () => void;
}) => (
  <View style={s.waiting}>
    {error ? (
      <>
        <Fail error={error} />
        {retry ? (
          <Button kind="soft" label="Try again" onPress={retry} />
        ) : null}
      </>
    ) : (
      <ActivityIndicator
        size="large"
        color={c.accent}
        accessibilityLabel="Loading"
      />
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
        backgroundColor: c.accent,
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
    <Modal
      visible={!!q}
      transparent
      animationType="fade"
      onRequestClose={() => setQ(null)}
    >
      <View style={s.scrim}>
        <View
          style={[s.card, { alignSelf: "stretch" }]}
          accessibilityViewIsModal
        >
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

export const s = StyleSheet.create({
  screen: {
    padding: 16,
    paddingBottom: 40,
    gap: 16,
    width: "100%",
    maxWidth: 680,
    alignSelf: "center",
  },
  card: {
    backgroundColor: c.surface,
    borderRadius: 20,
    padding: 18,
    gap: 12,
  },
  button: {
    minHeight: 50,
    borderRadius: 14,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    overflow: "hidden",
  },
  input: {
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: c.line,
    backgroundColor: c.surface,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: c.ink,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    minHeight: 44,
    justifyContent: "center",
    borderRadius: 99,
    paddingHorizontal: 16,
    backgroundColor: c.accentSoft,
  },
  list: { backgroundColor: c.surface, borderRadius: 20, overflow: "hidden" },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 58,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  divider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.line,
  },
  waiting: {
    flex: 1,
    justifyContent: "center",
    padding: 24,
    gap: 16,
    backgroundColor: c.canvas,
  },
  scrim: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    backgroundColor: "rgba(28,27,46,0.5)",
  },
});
