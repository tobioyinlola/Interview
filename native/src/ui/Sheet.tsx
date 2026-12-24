import type { ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { X } from "./icons";
import { Round, T, s } from "./kit";
import { c } from "./theme";

/** A small form over the screen. React Native's Modal copies the screen protection of the app's own
 *  window on Android, and the iPhone shield sits above it. */
export function Sheet({
  title,
  open,
  close,
  children,
}: {
  title: string;
  open: boolean;
  close: () => void;
  children: ReactNode;
}) {
  const inset = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(26,26,28,0.5)" }}
      >
        <View
          accessibilityViewIsModal
          style={{
            backgroundColor: c.surface,
            borderTopLeftRadius: 34,
            borderTopRightRadius: 34,
            maxHeight: "88%",
          }}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              padding: 20,
              gap: 16,
              paddingBottom: Math.max(inset.bottom, 20),
            }}
          >
            <View style={s.row}>
              <T kind="title" style={{ flex: 1 }}>
                {title}
              </T>
              <Round flat icon={X} label="Close" onPress={close} />
            </View>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
