import { useEffect, useRef, useState } from "react";
import { Image, type LayoutChangeEvent, Pressable, View } from "react-native";

import { livePicture } from "@/lib/api";

import { T } from "./kit";
import { c } from "./theme";

type Spot = { x: number; y: number };

/** The employer's page as it is being filled in, or the check it shows: then a tap on the picture is
 *  a tap on that page. */
export function LiveCheck({
  company,
  onTap,
}: {
  company: string;
  onTap?: (t: Spot & { at: number }) => void;
}) {
  const [pic, setPic] = useState<{ uri: string; at: number } | null>(null);
  const [shape, setShape] = useState(1.6);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [dot, setDot] = useState<Spot | null>(null);
  const often = useRef(1500);
  const checking = !!onTap;
  useEffect(() => {
    often.current = checking ? 500 : 1500;
  }, [checking]);
  useEffect(() => {
    let stop = false;
    let after = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const next = async () => {
      try {
        const got = await livePicture(after);
        if (stop) return;
        if (got) {
          after = got.at;
          setPic(got);
          setDot(null);
        }
      } catch {
        /* offline or restarting: try again */
      }
      if (!stop) timer = setTimeout(() => void next(), often.current);
    };
    void next();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, []);
  if (!pic)
    return (
      <View
        style={{
          aspectRatio: 1.6,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 24,
          backgroundColor: c.surface,
        }}
      >
        <T kind="small">Opening the page…</T>
      </View>
    );
  return (
    <Pressable
      accessibilityRole="image"
      accessibilityLabel={
        onTap
          ? `The check on ${company}'s page. Tap the picture to pass it`
          : `${company}'s application form being filled in`
      }
      disabled={!onTap}
      onLayout={(e: LayoutChangeEvent) => setSize(e.nativeEvent.layout)}
      onPress={(e) => {
        if (!size.width || !size.height) return;
        const share = (v: number, of: number) => Math.min(1, Math.max(0, v / of));
        const spot = {
          x: share(e.nativeEvent.locationX, size.width),
          y: share(e.nativeEvent.locationY, size.height),
        };
        setDot(spot);
        onTap?.({ ...spot, at: pic.at });
      }}
      style={{ width: "100%", aspectRatio: shape, borderRadius: 16, overflow: "hidden" }}
    >
      <View style={{ flex: 1, pointerEvents: "none" }}>
        <Image
          source={{ uri: pic.uri }}
          style={{ flex: 1 }}
          resizeMode="stretch"
          fadeDuration={0}
          onLoad={(e) => {
            const { width, height } = e.nativeEvent.source;
            if (width && height) setShape(width / height);
          }}
        />
        {dot ? (
          <View
            style={{
              position: "absolute",
              left: dot.x * size.width - 12,
              top: dot.y * size.height - 12,
              width: 24,
              height: 24,
              borderRadius: 12,
              borderWidth: 2,
              borderColor: c.brand,
            }}
          />
        ) : null}
      </View>
    </Pressable>
  );
}
