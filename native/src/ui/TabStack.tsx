import { Stack } from "expo-router";

import { c } from "./theme";

/** One tab's own stack: Apple's large title that shrinks as you scroll, Android's app bar. */
export const TabStack = ({ title }: { title: string }) => (
  <Stack
    screenOptions={{
      headerLargeTitleEnabled: true,
      headerLargeTitleShadowVisible: false,
      headerShadowVisible: false,
      headerStyle: { backgroundColor: c.canvas },
      headerLargeStyle: { backgroundColor: c.canvas },
      headerTitleStyle: { color: c.ink },
      contentStyle: { backgroundColor: c.canvas },
    }}
  >
    <Stack.Screen name="index" options={{ title }} />
  </Stack>
);
