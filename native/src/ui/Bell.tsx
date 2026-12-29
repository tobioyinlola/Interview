import type { LucideIcon } from "lucide-react-native";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { FEW, type Notice, noticesOf } from "@web/features/home/notices";

import { useDashboard, useGaps, useMe } from "@/lib/data";
import { useUnread } from "@/lib/support";
import * as I from "@/ui/icons";
import { Button, Round, T, s, tap } from "@/ui/kit";
import { c, f } from "@/ui/theme";

const ICON: Record<Notice["kind"], LucideIcon> = {
  invite: I.CalendarCheck,
  interview: I.CalendarCheck,
  check: I.UserCheck,
  question: I.Question,
  answers: I.Question,
  mail: I.MailOpen,
  pitches: I.Rocket,
  support: I.MessageCircle,
};
const TO: Record<Notice["kind"], string> = {
  invite: "/notifications",
  interview: "/notifications",
  check: "/application/",
  question: "/application/",
  answers: "/questions",
  mail: "/jobs",
  pitches: "/startups",
  support: "/support",
};

export function useNotices(): Notice[] {
  const on = !!useMe().data?.autoapply;
  return noticesOf(useDashboard(on).data, useUnread().data?.count, useGaps(on).data);
}

export function NoticeRow({ n, leave }: { n: Notice; leave?: () => void }) {
  const router = useRouter();
  const Glyph = ICON[n.kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${n.title}. ${n.line}`}
      onPress={() => {
        tap();
        leave?.();
        router.push((TO[n.kind] + (n.id ?? "")) as never);
      }}
      style={({ pressed }) => ({
        minHeight: 64,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        borderRadius: 20,
        paddingHorizontal: 10,
        paddingVertical: 8,
        backgroundColor: pressed ? c.canvas : "transparent",
      })}
    >
      <View
        style={{
          width: 44,
          height: 44,
          borderRadius: 22,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: c.brandSoft,
        }}
      >
        <Glyph size={20} strokeWidth={1.7} color={c.brandDeep} />
      </View>
      <View style={{ flex: 1 }}>
        <T style={{ fontFamily: f.medium }} numberOfLines={2}>
          {n.title}
        </T>
        <T kind="small" numberOfLines={1}>
          {n.line}
        </T>
      </View>
    </Pressable>
  );
}

/** The bell, and what opens from it: the few most pressing things, and the way to all of them. It is
 *  React Native's own Modal, which keeps the app's screen protection. */
export function Bell() {
  const router = useRouter();
  const inset = useSafeAreaInsets();
  const all = useNotices();
  const [open, setOpen] = useState(false);
  const n = all.length;
  const close = () => setOpen(false);
  return (
    <View>
      <Round
        icon={I.Bell}
        label={n ? `Notifications, ${n} waiting` : "Notifications"}
        onPress={() => setOpen(true)}
      />
      {n ? (
        <View
          style={{
            position: "absolute",
            top: -2,
            right: -2,
            minWidth: 22,
            height: 22,
            paddingHorizontal: 5,
            borderRadius: 11,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: c.brand,
            borderWidth: 2,
            borderColor: c.canvas,
            pointerEvents: "none",
          }}
        >
          <Text
            style={{ color: c.ink, fontSize: 11, fontFamily: f.bold }}
            maxFontSizeMultiplier={1.1}
          >
            {n > 9 ? "9+" : n}
          </Text>
        </View>
      ) : null}
      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close notifications"
          onPress={close}
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: 0,
            right: 0,
            backgroundColor: "rgba(26,26,28,0.35)",
          }}
        />
        <View
          accessibilityViewIsModal
          style={{
            marginTop: inset.top + 74,
            marginHorizontal: 16,
            maxWidth: 420,
            width: "auto",
            padding: 10,
            borderRadius: 30,
            backgroundColor: c.surface,
          }}
        >
          <View style={[s.row, { paddingLeft: 10, paddingBottom: 4 }]}>
            <T kind="title" style={{ flex: 1 }}>
              Notifications
            </T>
            <Round flat icon={I.X} label="Close" onPress={close} />
          </View>
          {n ? (
            all.slice(0, FEW).map((x) => <NoticeRow key={x.key} n={x} leave={close} />)
          ) : (
            <T kind="small" style={{ paddingHorizontal: 10, paddingBottom: 16 }}>
              You are all caught up.
            </T>
          )}
          <View style={{ paddingTop: 8 }}>
            <Button
              kind="soft"
              label={n > FEW ? `View all ${n}` : "View all"}
              onPress={() => {
                close();
                router.push("/notifications" as never);
              }}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}
