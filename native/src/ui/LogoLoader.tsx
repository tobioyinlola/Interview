import { View } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { c } from "./theme";

const RING =
  "M50 0A50 50 0 0 0 50 100V78A28 28 0 1 1 78 50H100A50 50 0 0 0 50 0Z";

const TURN = {
  "0%": { transform: [{ rotate: "0deg" }] },
  "8%": { transform: [{ rotate: "0deg" }] },
  "62%": { transform: [{ rotate: "360deg" }] },
  "100%": { transform: [{ rotate: "360deg" }] },
} as const;
const BLINK = {
  "0%": { opacity: 1, transform: [{ scale: 1 }] },
  "4%": { opacity: 1, transform: [{ scale: 1 }] },
  "16%": { opacity: 0, transform: [{ scale: 0.3 }] },
  "46%": { opacity: 0, transform: [{ scale: 0.3 }] },
  "62%": { opacity: 1, transform: [{ scale: 1.14 }] },
  "70%": { opacity: 1, transform: [{ scale: 1 }] },
  "76%": { opacity: 1, transform: [{ scale: 1 }] },
  "84%": { opacity: 0.2, transform: [{ scale: 1 }] },
  "92%": { opacity: 1, transform: [{ scale: 1 }] },
  "100%": { opacity: 1, transform: [{ scale: 1 }] },
} as const;
const CALM = { "0%": { opacity: 1 }, "50%": { opacity: 0.35 }, "100%": { opacity: 1 } } as const;

/** The RoleQuiver logo at work: the ring turns, and the orange square blinks out and lands back in
 *  its place. The one sign of loading in the app, the same as on the web (frontend ui/Loading.tsx).
 *  At rest it is exactly the logo. For people who ask for less motion it only fades gently. */
export function LogoLoader({ size = 56 }: { size?: number }) {
  const calm = useReducedMotion();
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
      style={{ alignItems: "center", justifyContent: "center", padding: 32 }}
    >
      <View style={{ width: size, height: size }}>
        <Animated.View
          style={
            calm
              ? undefined
              : {
                  animationName: TURN,
                  animationDuration: "1.7s",
                  animationTimingFunction: "ease-in-out",
                  animationIterationCount: "infinite",
                }
          }
        >
          <Svg width={size} height={size} viewBox="0 0 100 100">
            <Path d={RING} fill={c.ink} />
          </Svg>
        </Animated.View>
        <Animated.View
          style={{
            position: "absolute",
            left: size * 0.6,
            top: size * 0.6,
            width: size * 0.4,
            height: size * 0.4,
            borderRadius: size * 0.08,
            backgroundColor: c.brand,
            animationName: calm ? CALM : BLINK,
            animationDuration: calm ? "2.4s" : "1.7s",
            animationTimingFunction: "ease-in-out",
            animationIterationCount: "infinite",
          }}
        />
      </View>
    </View>
  );
}
