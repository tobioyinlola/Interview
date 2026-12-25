import { useEffect, useState } from "react";
import { StyleSheet } from "react-native";
import Animated, { FadeInDown, FadeOut } from "react-native-reanimated";

import { LogoLoader } from "./LogoLoader";
import { c, f } from "./theme";

const TURN_MS = 1700; // one turn of the logo

/** The app's opening. It starts as an exact copy of the phone's own splash, so the logo never
 *  jumps; then the logo turns with the name rising under it, for one turn or for as long as the app
 *  still needs, and the app fades in. Touches go straight through. */
export function Opening({ ready }: { ready: boolean }) {
  const [turned, setTurned] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setTurned(true), TURN_MS);
    return () => clearTimeout(t);
  }, []);
  if (turned && ready) return null;
  return (
    <Animated.View
      exiting={FadeOut.duration(280)}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: c.canvas, alignItems: "center", justifyContent: "center" },
      ]}
    >
      <LogoLoader size={86} />
      <Animated.Text
        entering={FadeInDown.delay(120).duration(420)}
        style={{
          position: "absolute",
          top: "50%",
          marginTop: 80, // under the logo, which stays in the exact middle
          fontSize: 26,
          fontFamily: f.semi,
          letterSpacing: -0.7,
          color: c.ink,
        }}
      >
        RoleQuiver
      </Animated.Text>
    </Animated.View>
  );
}
