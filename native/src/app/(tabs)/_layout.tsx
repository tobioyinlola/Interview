import { Tabs } from "expo-router/js-tabs";

import { useMe } from "@/lib/data";
import { TabBar } from "@/ui/TabBar";
import { c } from "@/ui/theme";

export default function Layout() {
  // startup outreach has its place only where it is switched on
  const startups = !!useMe().data?.startup_outreach;
  return (
    <Tabs
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.canvas } }}
      tabBar={({ state, navigateToTab }) => (
        <TabBar
          routes={state.routes.map((r) => r.name).filter((r) => startups || r !== "startups")}
          active={state.routes[state.index].name}
          go={(name) => navigateToTab(state.routes.find((r) => r.name === name)!.key)}
        />
      )}
    >
      <Tabs.Screen name="index" options={{ title: "Home" }} />
      <Tabs.Screen name="startups" options={{ title: "Startups" }} />
      <Tabs.Screen name="jobs" options={{ title: "Auto-Apply" }} />
      <Tabs.Screen name="saved" options={{ title: "Saved" }} />
      <Tabs.Screen name="account" options={{ title: "Profile" }} />
    </Tabs>
  );
}
