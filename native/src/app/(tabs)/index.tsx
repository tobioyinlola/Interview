import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { useDashboard, useMe, useNotes } from "@/lib/data";
import { ArrowRight, Bell, Search, Sliders } from "@/ui/icons";
import { JobList } from "@/ui/JobList";
import { Chip, Round, T, s } from "@/ui/kit";
import { c, f } from "@/ui/theme";

const PLACES = [
  ["", "All"],
  ["remote", "Remote"],
  ["onsite", "On-Site"],
  ["hybrid", "Hybrid"],
] as const;
const STATES = [
  ["", "Any status"],
  ["submitted,sent_email,confirmation_pending", "Sent"],
  ["queued,sending", "Next up"],
  ["needs_input", "Needs you"],
  ["apply_yourself,applied_by_you", "Apply yourself"],
  ["skipped", "Skipped"],
  ["failed", "Failed"],
] as const;

const Chips = ({
  options,
  value,
  onChange,
}: {
  options: readonly (readonly [string, string])[];
  value: string;
  onChange: (v: string) => void;
}) => (
  <ScrollView
    horizontal
    showsHorizontalScrollIndicator={false}
    style={{ marginHorizontal: -18 }}
    contentContainerStyle={{ gap: 8, paddingHorizontal: 18 }}
  >
    {options.map(([k, label]) => (
      <Chip key={label} label={label} on={k === value} onPress={() => onChange(k)} />
    ))}
  </ScrollView>
);

/** The one most useful thing to do now, when there is one. */
function useNext() {
  const on = !!useMe().data?.autoapply;
  const d = useDashboard(on).data;
  const notes = useNotes();
  const camp = d?.campaign;
  const waiting = d?.needs_input.length ?? 0;
  if (notes.isSuccess && !notes.data.content.trim())
    return { to: "/cv", title: "Add your CV", line: "Everything starts from it." };
  if (waiting > 0)
    return {
      to: "/inbox",
      title: `${waiting} waiting for you`,
      line: "A quick answer unlocks them.",
    };
  if (camp && camp.state !== "active" && camp.state !== "paused")
    return {
      to: "/setup/details",
      title: camp.state === "ended" ? "Start another 30 days" : "Set up Auto-Apply",
      line: "A few questions, then we apply for you.",
    };
  if (camp?.state === "paused")
    return { to: "/jobs", title: "Auto-Apply is paused", line: "Resume it to keep applying." };
  return null;
}

export default function Home() {
  const router = useRouter();
  const me = useMe().data;
  const on = !!me?.autoapply;
  const d = useDashboard(on).data;
  const next = useNext();
  const [place, setPlace] = useState("");
  const [status, setStatus] = useState("");
  const [more, setMore] = useState(false);
  const first = me?.full_name?.split(" ")[0];
  const used = d?.usage?.applications_used ?? 0;
  const left = Math.max(0, (d?.usage?.applications_cap ?? 0) - used);
  // once it is running, the headline is the day's count
  const [black, grey] =
    d?.campaign.state === "active" && d.usage
      ? [`${used} sent.`, left ? `${left} left today` : "Done for today"]
      : ["Ready?", "Apply Fast"];

  return (
    <JobList
      look={{ arrangement: place, status }}
      enabled={on}
      empty={
        place || status
          ? "No jobs match that."
          : d?.campaign.state === "active"
            ? "We are looking. Jobs show up here as we find them."
            : "The jobs we find for you show up here."
      }
      header={
        <View style={{ paddingHorizontal: 18, paddingBottom: 18, gap: 16 }}>
          <View style={s.row}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Your profile"
              onPress={() => router.push("/account")}
              style={[s.round, { backgroundColor: c.ink }]}
            >
              <Text style={{ color: c.surface, fontFamily: f.semi, fontSize: 19 }}>
                {(first?.[0] ?? me?.email?.[0] ?? "?").toUpperCase()}
              </Text>
            </Pressable>
            <View style={{ flex: 1 }}>
              <T style={{ fontSize: 19, lineHeight: 25, fontFamily: f.medium }} numberOfLines={1}>
                {first ? `Hi, ${first}` : "Hi"}
              </T>
              <T kind="small" numberOfLines={1}>
                Discover your next opportunity
              </T>
            </View>
            <Round
              icon={Bell}
              dot={!!d?.needs_input.length}
              label={d?.needs_input.length ? "Needs you, something is waiting" : "Needs you"}
              onPress={() => router.push("/inbox")}
            />
          </View>
          <T kind="hero">
            {black} <Text style={{ color: "#85858D" }}>{grey}</Text>
          </T>
          <View style={s.row}>
            <Pressable
              accessibilityRole="search"
              accessibilityLabel="Search jobs, companies, or skills"
              onPress={() => router.push("/search")}
              style={[s.input, { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 }]}
            >
              <Search size={20} strokeWidth={1.7} color={c.muted} />
              <T kind="small" numberOfLines={1} style={{ flex: 1 }}>
                Search jobs, companies, or skills
              </T>
            </Pressable>
            <Round
              dark
              icon={Sliders}
              dot={!!status}
              label={more ? "Hide status filters" : "Filter by status"}
              onPress={() => setMore(!more)}
            />
          </View>
          <Chips options={PLACES} value={place} onChange={setPlace} />
          {more || status ? <Chips options={STATES} value={status} onChange={setStatus} /> : null}
          {next ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push(next.to as never)}
              style={({ pressed }) => [
                s.card,
                {
                  backgroundColor: c.ink,
                  flexDirection: "row",
                  alignItems: "center",
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <View style={{ flex: 1 }}>
                <T kind="head" style={{ color: c.surface }}>
                  {next.title}
                </T>
                <T kind="small" style={{ color: "#C4C4CA" }}>
                  {next.line}
                </T>
              </View>
              <View style={s.round}>
                <ArrowRight color={c.ink} size={20} />
              </View>
            </Pressable>
          ) : null}
        </View>
      }
    />
  );
}
