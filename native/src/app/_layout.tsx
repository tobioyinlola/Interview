import { QueryClientProvider, focusManager } from "@tanstack/react-query";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { AppState } from "react-native";

import { whenSignedOut } from "@/lib/api";
import { client, forget, useMe } from "@/lib/data";
import { Waiting } from "@/ui/kit";
import { c } from "@/ui/theme";

void SplashScreen.preventAutoHideAsync().catch(() => {});

function Screens() {
  const me = useMe();
  const settled = !me.isPending;
  useEffect(() => {
    if (settled) void SplashScreen.hideAsync().catch(() => {});
  }, [settled]);
  if (!settled) return null; // the splash is still up
  // no answer at all (offline on a first open): not signed out, just not known yet
  if (me.isError && !me.data)
    return <Waiting error={me.error} retry={() => void me.refetch()} />;
  const signedIn = !!me.data;
  return (
    <Stack
      screenOptions={{
        headerTintColor: c.accentDark,
        headerTitleStyle: { color: c.ink },
        headerShadowVisible: false,
        headerStyle: { backgroundColor: c.canvas },
        headerBackButtonDisplayMode: "minimal",
        contentStyle: { backgroundColor: c.canvas },
      }}
    >
      <Stack.Protected guard={signedIn} redirectTo="/sign-in">
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="application/[id]"
          options={{ title: "Application" }}
        />
        <Stack.Screen
          name="setup/[step]"
          options={{ title: "Set up Auto-Apply" }}
        />
        <Stack.Screen name="plan" options={{ title: "Plan and wallet" }} />
        <Stack.Screen name="invite" options={{ title: "Invite friends" }} />
        <Stack.Screen name="cv" options={{ title: "Your CV" }} />
        <Stack.Screen name="details" options={{ title: "Your details" }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn} redirectTo="/">
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="sign-up" options={{ title: "Create account" }} />
        <Stack.Screen name="forgot" options={{ title: "Reset password" }} />
      </Stack.Protected>
      <Stack.Screen name="auth" options={{ headerShown: false }} />
    </Stack>
  );
}

export default function RootLayout() {
  useEffect(() => {
    whenSignedOut(forget);
    // coming back to the app refreshes what is on screen
    const sub = AppState.addEventListener("change", (st) =>
      focusManager.setFocused(st === "active"),
    );
    return () => sub.remove();
  }, []);
  return (
    <QueryClientProvider client={client}>
      <StatusBar style="dark" />
      <Screens />
    </QueryClientProvider>
  );
}
