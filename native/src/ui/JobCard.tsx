import { useRouter } from "expo-router";
import { useId } from "react";
import { Pressable, Text, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { type AAApplication, useSave } from "@/lib/data";
import { STAGE, STATUS, salary, words } from "@/lib/format";
import { Bookmark, MapPin } from "./icons";
import { Pill, Round, T, type Tone, s } from "./kit";
import { c, f } from "./theme";

const TILES = [
  ["#7B5CFF", "#4B2BD6"],
  ["#FF7A3D", "#F0246E"],
  ["#1FA2FF", "#2456E6"],
  ["#14B88A", "#0A7F78"],
  ["#F5A524", "#E0622B"],
  ["#3B3B40", "#1A1A1C"],
];

/** A company's first letter on a colour that is always the same for that company. We have no logos,
 *  and will not guess at one. */
export function Tile({ company, size = 48 }: { company: string; size?: number }) {
  const n = [...company].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) % 9973, 7);
  const [from, to] = TILES[n % TILES.length];
  const id = `tile${useId().replace(/\W/g, "")}`;
  return (
    <View
      style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={size} height={size} style={{ position: "absolute" }}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={from} />
            <Stop offset="1" stopColor={to} />
          </LinearGradient>
        </Defs>
        <Rect width={size} height={size} rx={size * 0.3} fill={`url(#${id})`} />
      </Svg>
      <Text style={{ color: "#fff", fontFamily: f.bold, fontSize: size * 0.42 }}>
        {(company.trim()[0] ?? "?").toUpperCase()}
      </Text>
    </View>
  );
}

export const Tag = ({ children }: { children: string }) => (
  <View style={s.tag}>
    <Text style={{ color: c.muted, fontSize: 13, lineHeight: 17, fontFamily: f.medium }}>
      {children}
    </Text>
  </View>
);

export const Status = ({ a }: { a: AAApplication }) => {
  const st =
    a.status === "eligible" && a.picked
      ? { label: "With Auto-Apply", tone: "info" }
      : (STATUS[a.status] ?? { label: a.status, tone: "muted" });
  return (
    <Pill tone={(a.recruiting_stage ? "good" : st.tone) as Tone}>
      {(a.recruiting_stage && STAGE[a.recruiting_stage]) || st.label}
    </Pill>
  );
};

export function Pay({ p }: { p: AAApplication["posting"] }) {
  const pay = salary(p);
  return (
    <T kind="small" numberOfLines={1} style={{ flexShrink: 1 }}>
      Salary:{" "}
      {pay ? (
        <>
          <Text style={{ color: c.ink, fontFamily: f.semi }}>{pay[0]}</Text>
          {pay[1] ? ` / ${pay[1]}` : ""}
        </>
      ) : (
        "not listed"
      )}
    </T>
  );
}

/** One job in a list. Opens the job sheet. */
export function JobCard({ a }: { a: AAApplication }) {
  const router = useRouter();
  const save = useSave();
  const p = a.posting;
  const tags = [p.arrangement, p.contract, p.seniority].filter((x): x is string => !!x);
  return (
    <View style={[s.card, { marginHorizontal: 20, marginBottom: 12 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${p.title} at ${p.company}`}
        onPress={() => router.push(`/application/${a.id}`)}
        style={({ pressed }) => ({ gap: 14, opacity: pressed ? 0.6 : 1 })}
      >
        <View style={{ flexDirection: "row", gap: 12, alignItems: "center", paddingRight: 52 }}>
          <Tile company={p.company} />
          <View style={{ flex: 1 }}>
            <T kind="head" numberOfLines={2}>
              {p.title}
            </T>
            <T kind="small" numberOfLines={1}>
              {p.company}
            </T>
          </View>
        </View>
        {p.summary ? (
          <T kind="small" numberOfLines={2}>
            {p.summary}
          </T>
        ) : null}
        <View style={[s.wrap, { alignItems: "center" }]}>
          <Status a={a} />
          {tags.map((t) => (
            <Tag key={t}>{words(t)}</Tag>
          ))}
        </View>
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap", // a long salary pushes the place to its own line
            justifyContent: "space-between",
            columnGap: 12,
            rowGap: 4,
          }}
        >
          <Pay p={p} />
          {p.region ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 }}>
              <MapPin size={16} strokeWidth={1.7} color={c.muted} />
              <T kind="small" numberOfLines={1} style={{ flexShrink: 1 }}>
                {p.region}
              </T>
            </View>
          ) : null}
        </View>
      </Pressable>
      <View style={{ position: "absolute", top: 18, right: 16 }}>
        <Round
          flat
          icon={Bookmark}
          filled={a.saved}
          label={a.saved ? `Remove ${p.title} from saved` : `Save ${p.title}`}
          onPress={() => save.mutate({ id: a.id, saved: !a.saved })}
        />
      </View>
    </View>
  );
}
