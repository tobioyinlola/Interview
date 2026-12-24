import { Tabs } from "expo-router/js-tabs";

import { useDashboard, useMe } from "@/lib/data";
import { TabBar } from "@/ui/TabBar";
import { c } from "@/ui/theme";

export default function Layout() {
  const waiting = useDashboard(!!useMe().data?.autoapply).data?.needs_input.length ?? 0;
  return (
    <Tabs
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.canvas } }}
      tabBar={({ state, navigateToTab }) => (
        <TabBar
          routes={state.routes.map((r) => r.name)}
          active={state.routes[state.index].name}
          go={(name) => navigateToTab(state.routes.find((r) => r.name === name)!.key)}
          waiting={waiting}
        />
      )}
    >
      <Tabs.Screen name="index" options={{ title: "Home" }} />
      <Tabs.Screen name="inbox" options={{ title: "Needs you" }} />
      <Tabs.Screen name="jobs" options={{ title: "Auto-Apply" }} />
      <Tabs.Screen name="saved" options={{ title: "Saved" }} />
      <Tabs.Screen name="account" options={{ title: "Profile" }} />
    </Tabs>
  );
}
