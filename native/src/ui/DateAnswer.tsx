import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import type { Ask } from "@web/features/autoapply/ask";
import {
  type Day,
  MONTHS,
  SOON,
  dayOf,
  daysIn,
  monthOf,
  sayDay,
  sayMonth,
} from "@web/features/autoapply/dates";

import { ChevronLeft, ChevronRight } from "./icons";
import { Button, Round, T, s } from "./kit";
import { c, f } from "./theme";

const FROM = 1940;

function Pick({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={{
        minHeight: 46,
        paddingHorizontal: 16,
        borderRadius: 23,
        justifyContent: "center",
        alignItems: "center",
        backgroundColor: on ? c.ink : c.soft,
      }}
    >
      <Text style={{ fontFamily: f.medium, fontSize: 15, color: on ? c.surface : c.ink }}>
        {label}
      </Text>
    </Pressable>
  );
}

/** A date: quick choices where "in two weeks" is an answer, and always a date of their own. */
export function DateAnswer({
  q,
  value,
  onChange,
}: {
  q: Ask;
  value: string;
  onChange: (v: string) => void;
}) {
  const now = new Date();
  const month = q.date === "month";
  const day = dayOf(value);
  const start = day ?? monthOf(value) ?? { y: now.getFullYear(), m: now.getMonth() + 1 };
  const [at, setAt] = useState({ y: start.y, m: start.m });
  const [years, setYears] = useState(false); // a year far away is not reached month by month
  const step = (by: number) => {
    if (month || years) return setAt({ ...at, y: at.y + by * (years ? 12 : 1) });
    const m = at.m + by;
    setAt(m < 1 ? { y: at.y - 1, m: 12 } : m > 12 ? { y: at.y + 1, m: 1 } : { ...at, m });
  };
  const said = monthOf(value);
  const blank = (new Date(at.y, at.m - 1, 1).getDay() + 6) % 7; // Monday first
  const same = (d: Day) => !!day && day.y === d.y && day.m === d.m && day.d === d.d;
  const cells = Array.from({ length: daysIn(at.y, at.m) }, (_, i) => ({ ...at, d: i + 1 }));
  return (
    <View style={{ gap: 12 }}>
      {q.soon ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {SOON.map((o) => (
            <Pick key={o} label={o} on={value === o} onPress={() => onChange(o)} />
          ))}
        </View>
      ) : null}
      {q.soon ? <T kind="strong">Or pick a date</T> : null}
      <View style={s.row}>
        <Round flat icon={ChevronLeft} label="Earlier" onPress={() => at.y > FROM && step(-1)} />
        <View style={{ flex: 1 }}>
          <Button
            kind="plain"
            label={years ? "Choose a year" : month ? String(at.y) : sayMonth(at.y, at.m)}
            onPress={() => setYears(!years)}
          />
        </View>
        <Round flat icon={ChevronRight} label="Later" onPress={() => step(1)} />
      </View>
      {years ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {Array.from({ length: 12 }, (_, i) => at.y - 6 + i).map((y) => (
            <Pick
              key={y}
              label={String(y)}
              on={y === at.y}
              onPress={() => {
                setAt({ ...at, y });
                setYears(false);
              }}
            />
          ))}
        </View>
      ) : month ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {MONTHS.map((name, i) => (
            <Pick
              key={name}
              label={name.slice(0, 3)}
              on={said?.y === at.y && said.m === i + 1}
              onPress={() => onChange(sayMonth(at.y, i + 1))}
            />
          ))}
        </View>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
            <Text
              key={i}
              importantForAccessibility="no"
              style={{
                width: `${100 / 7}%`,
                textAlign: "center",
                color: c.muted,
                fontFamily: f.medium,
                fontSize: 13,
              }}
            >
              {d}
            </Text>
          ))}
          {Array.from({ length: blank }, (_, i) => (
            <View key={`b${i}`} style={{ width: `${100 / 7}%`, height: 46 }} />
          ))}
          {cells.map((d) => (
            <Pressable
              key={d.d}
              accessibilityRole="button"
              accessibilityLabel={sayDay(d)}
              accessibilityState={{ selected: same(d) }}
              onPress={() => onChange(sayDay(d))}
              style={{
                width: `${100 / 7}%`,
                height: 46,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <View
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 21,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: same(d) ? c.ink : "transparent",
                }}
              >
                <Text
                  style={{ fontFamily: f.medium, fontSize: 16, color: same(d) ? c.surface : c.ink }}
                >
                  {d.d}
                </Text>
              </View>
            </Pressable>
          ))}
        </View>
      )}
      {value ? <T kind="strong">{value}</T> : null}
    </View>
  );
}
