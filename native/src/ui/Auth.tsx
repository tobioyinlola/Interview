import type { ReactNode } from "react";
import { Image, Pressable, Text, View } from "react-native";

import { T } from "./kit";
import { c, f } from "./theme";

/** The top of the signed-out screens: the logo (or a person's initials) and one line. */
export const AuthTop = ({
  title,
  line,
  initials,
}: {
  title: string;
  line?: string;
  initials?: string;
}) => (
  <View style={{ alignItems: "center", gap: 8, paddingBottom: 12 }}>
    {initials ? (
      <View
        style={{
          width: 72,
          height: 72,
          borderRadius: 36,
          marginBottom: 8,
          backgroundColor: c.brandSoft,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text style={{ color: c.brandDeep, fontSize: 24, fontFamily: f.semi }}>{initials}</Text>
      </View>
    ) : (
      <Image
        source={require("../../assets/splash.png")}
        style={{ width: 60, height: 60, marginBottom: 8 }}
        accessibilityIgnoresInvertColors
      />
    )}
    <T kind="title" style={{ textAlign: "center" }}>
      {title}
    </T>
    {line ? (
      <T kind="small" style={{ textAlign: "center" }}>
        {line}
      </T>
    ) : null}
  </View>
);

/** A quiet line of text that can be pressed. */
export const TextLink = ({
  children,
  strong = false,
  disabled = false,
  onPress,
}: {
  children: ReactNode;
  strong?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityState={{ disabled }}
    disabled={disabled}
    onPress={onPress}
    style={({ pressed }) => ({
      minHeight: 48,
      justifyContent: "center",
      opacity: pressed || disabled ? 0.5 : 1,
    })}
  >
    <Text
      style={{
        fontSize: 15,
        fontFamily: strong ? f.semi : f.medium,
        color: strong ? c.ink : c.muted,
      }}
    >
      {children}
    </Text>
  </Pressable>
);

export const Or = () => (
  <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
    <View style={{ flex: 1, height: 1, backgroundColor: c.line }} />
    <T kind="small">or</T>
    <View style={{ flex: 1, height: 1, backgroundColor: c.line }} />
  </View>
);
