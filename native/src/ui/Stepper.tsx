import { View } from "react-native";

import { Minus, Plus } from "./icons";
import { Round, T, s } from "./kit";
import { f } from "./theme";

/** Moves through a list of values: a number, an hour, a day. */
export function Stepper({
  label,
  value,
  values,
  show = String,
  onChange,
}: {
  label: string;
  value: number;
  values: number[]; // smallest first
  show?: (v: number) => string;
  onChange: (v: number) => void;
}) {
  const less = values.filter((v) => v < value).at(-1);
  const more = values.find((v) => v > value);
  return (
    <View style={[s.row, { minHeight: 48 }]}>
      <T style={{ flex: 1 }}>{label}</T>
      <Round
        flat
        icon={Minus}
        label={`${label}: less`}
        onPress={() => less !== undefined && onChange(less)}
      />
      <T
        accessibilityLiveRegion="polite"
        style={{ minWidth: 62, textAlign: "center", fontFamily: f.semi }}
      >
        {show(value)}
      </T>
      <Round
        flat
        icon={Plus}
        label={`${label}: more`}
        onPress={() => more !== undefined && onChange(more)}
      />
    </View>
  );
}

export const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
