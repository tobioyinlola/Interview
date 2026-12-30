import { PlusJakartaSans_400Regular } from "@expo-google-fonts/plus-jakarta-sans/400Regular";
import { PlusJakartaSans_500Medium } from "@expo-google-fonts/plus-jakarta-sans/500Medium";
import { PlusJakartaSans_600SemiBold } from "@expo-google-fonts/plus-jakarta-sans/600SemiBold";
import { PlusJakartaSans_700Bold } from "@expo-google-fonts/plus-jakarta-sans/700Bold";
import { useFonts } from "expo-font";
import { QueryClientProvider, focusManager } from "@tanstack/react-query";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { AppState } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";

import { whenSignedOut } from "@/lib/api";
import { client, forget, useMe } from "@/lib/data";
import { rememberPerson } from "@/lib/person";
import { Opening } from "@/ui/Opening";
import { Waiting } from "@/ui/kit";
import { c, f } from "@/ui/theme";

void SplashScreen.preventAutoHideAsync().catch(() => {});

function Screens() {
  const me = useMe();
  useEffect(() => {
    if (me.data) void rememberPerson(me.data); // next time only the password is asked for
  }, [me.data]);
  // bundled in the app, so this takes a moment at most; without them the phone's font is used
  const [fonts, fontError] = useFonts({
    [f.regular]: PlusJakartaSans_400Regular,
    [f.medium]: PlusJakartaSans_500Medium,
    [f.semi]: PlusJakartaSans_600SemiBold,
    [f.bold]: PlusJakartaSans_700Bold,
  });
  const lettered = fonts || !!fontError;
  useEffect(() => {
    if (lettered) void SplashScreen.hideAsync().catch(() => {});
  }, [lettered]);
  if (!lettered) return null; // the phone's own splash is still up
  return (
    <>
      <App me={me} />
      <Opening ready={!me.isPending} />
    </>
  );
}

function App({ me }: { me: ReturnType<typeof useMe> }) {
  if (me.isPending) return null; // the opening covers the screen until we know who this is
  // no answer at all (offline on a first open): not signed out, just not known yet
  if (me.isError && !me.data) return <Waiting error={me.error} retry={() => void me.refetch()} />;
  const signedIn = !!me.data;
  const ready = !!me.data?.onboarded;
  return (
    <Stack
      screenOptions={{
        headerTintColor: c.ink,
        headerTitleStyle: { color: c.ink, fontFamily: f.semi },
        headerShadowVisible: false,
        headerStyle: { backgroundColor: c.canvas },
        headerBackButtonDisplayMode: "minimal",
        contentStyle: { backgroundColor: c.canvas },
      }}
    >
      <Stack.Protected guard={signedIn} redirectTo="/sign-in">
        <Stack.Screen name="welcome" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={ready} redirectTo={signedIn ? "/welcome" : "/sign-in"}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="application/[id]"
          options={{
            // the phone's own sheet. On Android it is drawn inside the app's protected window
            presentation: "formSheet",
            headerShown: false,
            sheetAllowedDetents: [0.78, 1],
            sheetGrabberVisible: true,
            sheetCornerRadius: 34,
            contentStyle: { backgroundColor: c.surface },
          }}
        />
        <Stack.Screen
          name="filter"
          options={{
            presentation: "formSheet",
            headerShown: false,
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
            sheetCornerRadius: 34,
            contentStyle: { backgroundColor: c.surface },
          }}
        />
        <Stack.Screen
          name="search"
          options={{
            presentation: "transparentModal",
            animation: "fade",
            headerShown: false,
            contentStyle: { backgroundColor: "transparent" },
          }}
        />
        <Stack.Screen name="setup/[step]" options={{ title: "Set up Auto-Apply" }} />
        <Stack.Screen name="plan" options={{ title: "Wallet" }} />
        <Stack.Screen name="share" options={{ title: "Share" }} />
        <Stack.Screen name="invite" options={{ title: "Invite friends" }} />
        <Stack.Screen name="cv" options={{ title: "Your CV" }} />
        <Stack.Screen name="interviews" options={{ title: "Interviews" }} />
        <Stack.Screen name="interview/new" options={{ title: "New interview" }} />
        {/* only End leaves it: a stray swipe must not stop an interview */}
        <Stack.Screen
          name="live/[id]"
          options={{ title: "Interview", gestureEnabled: false, headerBackVisible: false }}
        />
        <Stack.Screen name="session/[id]" options={{ title: "Review" }} />
        <Stack.Screen name="companies" options={{ title: "Companies" }} />
        <Stack.Screen name="company/new" options={{ title: "Company" }} />
        <Stack.Screen name="company/[id]" options={{ title: "" }} />
        <Stack.Screen name="questions" options={{ title: "A few questions" }} />
        <Stack.Screen name="checks" options={{ title: "Quick checks" }} />
        <Stack.Screen name="saved" options={{ title: "Saved jobs" }} />
        <Stack.Screen name="notifications" options={{ title: "Notifications" }} />
        <Stack.Screen name="founder" options={{ title: "Reach a founder" }} />
        <Stack.Screen name="email" options={{ title: "Your email" }} />
        <Stack.Screen name="application-email" options={{ title: "Application email" }} />
        <Stack.Screen name="password" options={{ title: "Password" }} />
        <Stack.Screen name="support/index" options={{ title: "Support" }} />
        <Stack.Screen name="support/new" options={{ title: "New message" }} />
        <Stack.Screen name="support/[id]" options={{ title: "" }} />
        <Stack.Screen name="delete-account" options={{ title: "" }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn} redirectTo="/">
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="sign-up" options={{ title: "" }} />
        <Stack.Screen name="forgot" options={{ title: "" }} />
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
    <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryClientProvider client={client}>
        <StatusBar style="dark" />
        <Screens />
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
