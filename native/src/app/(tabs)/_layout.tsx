import { NativeTabs } from "expo-router/native-tabs";

import { useDashboard, useMe } from "@/lib/data";
import { c } from "@/ui/theme";

/** The tab bar is the phone's own: Apple's on iPhone, Material's on Android. */
export default function Tabs() {
  const on = !!useMe().data?.autoapply;
  const waiting = useDashboard(on).data?.needs_input.length ?? 0;
  return (
    <NativeTabs tintColor={c.accentDark} indicatorColor={c.accentSoft}>
      <NativeTabs.Trigger name="(home)">
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "house", selected: "house.fill" }}
          md="home"
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="jobs">
        <NativeTabs.Trigger.Label>Auto-Apply</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "paperplane", selected: "paperplane.fill" }}
          md="rocket_launch"
        />
        {waiting > 0 ? (
          <NativeTabs.Trigger.Badge>{String(waiting)}</NativeTabs.Trigger.Badge>
        ) : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="applications">
        <NativeTabs.Trigger.Label>Applications</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: "tray.full", selected: "tray.full.fill" }}
          md="inbox"
        />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="account">
        <NativeTabs.Trigger.Label>Account</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{
            default: "person.crop.circle",
            selected: "person.crop.circle.fill",
          }}
          md="account_circle"
        />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
