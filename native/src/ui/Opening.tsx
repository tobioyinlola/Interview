import { useEffect, useState } from "react";
import { Image, StyleSheet } from "react-native";
import Animated, { FadeInDown, FadeOut } from "react-native-reanimated";

import { c, f } from "./theme";

/** The first second after the app opens. It starts as an exact copy of the phone's own splash, so
 *  the logo never jumps; the name rises under it and the app fades in. Touches go straight
 *  through. */
export function Opening() {
  const [up, setUp] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setUp(false), 1000);
    return () => clearTimeout(t);
  }, []);
  if (!up) return null;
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
      <Image source={require("../../assets/splash.png")} style={{ width: 120, height: 120 }} />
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
        InterviewMeet
      </Animated.Text>
    </Animated.View>
  );
}
