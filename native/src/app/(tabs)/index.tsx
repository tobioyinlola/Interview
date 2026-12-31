import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { asksLine } from "@web/features/autoapply/ask";
import { checksLine, BY_HAND } from "@web/features/autoapply/checks";

import {
  type Filters,
  NO_FILTERS,
  aa,
  client,
  setFilters,
  useBilling,
  useChange,
  useDashboard,
  useDeck,
  useFilters,
  useChecks,
  useGaps,
  useMe,
  useNotes,
  useSearchProfile,
} from "@/lib/data";
import { words } from "@/lib/format";
import { Deck } from "@/ui/Deck";
import { STATES } from "@/ui/filters";
import { Bell } from "@/ui/Bell";
import { useMustShare } from "@/lib/shares";
import { ArrowRight, Bookmark, Search, Sliders, Sparkles } from "@/ui/icons";
import { JobList } from "@/ui/JobList";
import { Offer } from "@/ui/Offer";
import { StartHere } from "@/ui/StartHere";
import { Button, Card, Chip, Fail, Round, T, s, tap } from "@/ui/kit";
import { LogoLoader } from "@/ui/LogoLoader";
import { c, f } from "@/ui/theme";

const PLACES = [
  ["", "All"],
  ["remote", "Remote"],
  ["onsite", "On-Site"],
  ["hybrid", "Hybrid"],
] as const;

/** What is narrowing the jobs now, each with a way to take it off. */
function useApplied(v: Filters) {
  const several = (key: "arrangement" | "contract" | "seniority") =>
    v[key]
      .split(",")
      .filter(Boolean)
      .map((o, _, all) => ({
        label: words(o),
        off: () => setFilters({ [key]: all.filter((x) => x !== o).join(",") }),
      }));
  return [
    ...several("arrangement"),
    ...several("contract"),
    ...several("seniority"),
    ...(v.paid ? [{ label: "Shows pay", off: () => setFilters({ paid: false }) }] : []),
    ...(v.status
      ? [
          {
            label: STATES.find(([k]) => k === v.status)?.[1] ?? "Status",
            off: () => setFilters({ status: "" }),
          },
        ]
      : []),
  ];
}

/** The new matches, or why there are none to swipe. */
function ForYou({ filters, narrowed }: { filters: Filters; narrowed: boolean }) {
  const router = useRouter();
  const dash = useDashboard().data;
  const camp = dash?.campaign;
  const ran = !!dash?.last_run;
  const profile = useSearchProfile();
  const choosing = !!profile.data?.pick_first;
  const deck = useDeck(filters, choosing);
  const turnOn = useChange(aa.pickFirst);
  const live = camp?.state === "active" || camp?.state === "paused";
  const error = profile.error ?? (choosing ? deck.error : null);
  if (error)
    return (
      <View style={{ gap: 12, paddingHorizontal: 20 }}>
        <Fail error={error} />
        <Button kind="soft" label="Try again" onPress={() => void client.invalidateQueries()} />
      </View>
    );
  if (!profile.data || !camp || (choosing && !deck.data)) return <LogoLoader />;
  const items = choosing ? (deck.data?.items ?? []) : [];
  return (
    <View style={{ paddingHorizontal: 20, gap: 16 }}>
      {choosing ? <Deck items={items} above={narrowed ? 62 : 0} /> : null}
      {items.length ? (
        <NextStep quiet />
      ) : (
        <Card>
          <View style={{ alignItems: "center", gap: 8, paddingVertical: 12 }}>
            <View style={[s.round, { backgroundColor: c.soft, marginBottom: 8 }]}>
              <Sparkles size={21} strokeWidth={1.7} color={c.ink} />
            </View>
            <T kind="head" style={{ textAlign: "center" }}>
              {!live
                ? "Your matches start here"
                : !choosing
                  ? "Choose your jobs by swiping"
                  : narrowed
                    ? "No matches with these filters"
                    : !ran
                      ? "Looking for your first matches"
                      : "You're all caught up"}
            </T>
            <T kind="small" style={{ textAlign: "center" }}>
              {!live
                ? "Set up your search and we look for jobs that fit, every day."
                : !choosing
                  ? "Right now we apply to every job that fits. Turn this on and we only apply to the ones you swipe right on."
                  : narrowed
                    ? "Clear the filters to see everything that is waiting."
                    : !ran
                      ? "This takes a few minutes. They show up here to swipe."
                      : "We look for new jobs every day and put the ones that fit here."}
            </T>
          </View>
          {!live ? (
            <Button label="Set up my search" onPress={() => router.push("/setup/details")} />
          ) : !choosing ? (
            <>
              <Fail error={turnOn.error} />
              <Button
                label="Turn on swiping"
                busy={turnOn.isPending}
                onPress={() => turnOn.mutate(true)}
              />
            </>
          ) : narrowed ? (
            <Button kind="soft" label="Clear filters" onPress={() => setFilters(NO_FILTERS)} />
          ) : (
            <Button
              kind="soft"
              label="See what Auto-Apply is doing"
              onPress={() => router.push("/jobs")}
            />
          )}
        </Card>
      )}
    </View>
  );
}

/** The one most useful thing to do now, when there is one. */
function useNext() {
  const on = !!useMe().data?.autoapply;
  const d = useDashboard(on).data;
  const gaps = useGaps(on).data;
  const toCheck = useChecks(on).data;
  const checks = toCheck?.items.length ?? 0;
  const byHand = toCheck?.by_hand?.length ?? 0;
  const notes = useNotes();
  const camp = d?.campaign;
  const locked = useBilling().data?.share_locked;
  const waiting = d?.needs_input.length ?? 0;
  const must = useMustShare();
  if (must) return null; // Start here, at the top, says it in full
  if (notes.isSuccess && !notes.data.content.trim())
    return { to: "/cv", title: "Add your CV", line: "Everything starts from it." };
  if (locked)
    return {
      to: "/share",
      title: "Unlock your free applications",
      line: "Share RoleQuiver in 3 places. It takes a minute.",
    };
  if (checks)
    return {
      to: "/checks",
      title: `${checksLine(checks)} to send ${checks === 1 ? "it" : "them"}`,
      line: "Employers want to see it's you. We do the rest.",
    };
  if (byHand) return { to: "/checks", title: BY_HAND.card(byHand), line: BY_HAND.line };
  if (waiting > 0)
    return {
      to: "/notifications",
      title: `${waiting} waiting for you`,
      line: "A quick answer unlocks them.",
    };
  if (gaps?.questions.length)
    return {
      to: "/questions",
      title: asksLine(gaps),
      line: "Answer once. We use it on every form.",
    };
  if (camp?.state === "none")
    return {
      to: "/setup/details",
      title: "Set up my search",
      line: "We look for jobs that fit, every day, and apply.",
    };
  if (camp?.state === "ended")
    return {
      to: "/setup/details",
      title: "Start another 30 days",
      line: "Your last search has finished.",
    };
  if (camp?.state === "paused")
    return { to: "/jobs", title: "Auto-Apply is paused", line: "Resume it to keep applying." };
  return null;
}

/** `quiet` is for under the cards: white, and far enough down to clear the tab bar. */
function NextStep({ quiet = false }: { quiet?: boolean }) {
  const router = useRouter();
  const next = useNext();
  if (!next) return null;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(next.to as never)}
      style={({ pressed }) => [
        s.card,
        {
          backgroundColor: quiet ? c.surface : c.ink,
          marginTop: quiet ? 80 : 0,
          flexDirection: "row",
          alignItems: "center",
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <View style={{ flex: 1 }}>
        <T kind="head" style={{ color: quiet ? c.ink : c.surface }}>
          {next.title}
        </T>
        <T kind="small" style={{ color: quiet ? c.muted : "#C4C4CA" }}>
          {next.line}
        </T>
      </View>
      <View style={[s.round, quiet && { backgroundColor: c.soft }]}>
        <ArrowRight color={c.ink} size={20} />
      </View>
    </Pressable>
  );
}

/** How much of today is used, as a line around the person's circle. The words beside it say the same. */
function DayRing({ part }: { part: number }) {
  const size = s.round.width + 10;
  const r = size / 2 - 1.5;
  const around = 2 * Math.PI * r;
  const ring = { cx: size / 2, cy: size / 2, r, fill: "none", strokeWidth: 3 };
  return (
    <Svg
      width={size}
      height={size}
      style={{ position: "absolute", transform: [{ rotate: "-90deg" }] }}
    >
      <Circle {...ring} stroke={c.press} />
      {part > 0 ? (
        <Circle
          {...ring}
          stroke={c.brand}
          strokeLinecap="round"
          strokeDasharray={[around * Math.min(1, part), around]}
        />
      ) : null}
    </Svg>
  );
}

export default function Home() {
  const router = useRouter();
  const me = useMe().data;
  const on = !!me?.autoapply;
  const d = useDashboard(on).data;
  const filters = useFilters();
  const applied = useApplied(filters);
  const [view, setView] = useState<"new" | "all">("all");
  // a job's progress only means something among all the jobs
  const showing = filters.status ? "all" : view;
  const choosing = !!useSearchProfile(on).data?.pick_first;
  const waiting = useDeck(filters, on && choosing).data?.total ?? 0;
  // with cards to swipe, the next step goes under them: the buttons must fit above the tab bar
  const swiping = showing === "new" && choosing && waiting > 0;
  const first = me?.full_name?.split(" ")[0];
  const used = d?.usage?.applications_used ?? 0;
  // known to have arrived; one still being checked uses up a place but is not said to be sent
  const sent = d?.daily?.at(-1)?.sent ?? 0;
  const left = Math.max(0, (d?.usage?.applications_cap ?? 0) - used);
  // once it is running, the day's count takes the headline's place, which leaves room for the jobs
  const running = d?.campaign.state === "active" && !!d.usage;
  const [black, grey] = running
    ? [
        `${sent} sent today.`,
        left ? `${left} left` : d.usage?.applications_cap ? "Done for today" : "",
      ]
    : ["Ready?", "Apply Fast"];

  return (
    <JobList
      few
      look={filters}
      enabled={on && showing === "all"}
      empty={
        on && showing === "new" ? (
          <ForYou filters={filters} narrowed={applied.length > 0} />
        ) : applied.length ? (
          "No jobs match that."
        ) : d?.campaign.state === "active" ? (
          "We are looking. Jobs show up here as we find them."
        ) : (
          "The jobs we find for you show up here."
        )
      }
      header={
        <View style={{ paddingHorizontal: 20, paddingBottom: 16, gap: 16 }}>
          <View style={s.row}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Your profile"
              onPress={() => router.push("/account")}
              style={[s.round, { backgroundColor: c.brandSoft }]}
            >
              <Text style={{ color: c.brandDeep, fontFamily: f.semi, fontSize: 19 }}>
                {(first?.[0] ?? me?.email?.[0] ?? "?").toUpperCase()}
              </Text>
              {running ? (
                <DayRing part={used / Math.max(1, d?.usage?.applications_cap ?? 1)} />
              ) : null}
            </Pressable>
            <View style={{ flex: 1 }}>
              <T style={{ fontSize: 19, lineHeight: 25, fontFamily: f.medium }} numberOfLines={1}>
                {first ? `Hi, ${first}` : "Hi"}
              </T>
              <T kind="small" numberOfLines={1}>
                {running ? `${black} ${grey}` : "Discover your next opportunity"}
              </T>
            </View>
            <Bell />
          </View>
          {on ? <StartHere /> : null}
          {on ? <Offer /> : null}
          {running ? null : (
            <T kind="hero">
              {black} <Text style={{ color: "#85858D" }}>{grey}</Text>
            </T>
          )}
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
              dot={applied.length > 0}
              label={applied.length ? `Filters, ${applied.length} on` : "Filters"}
              onPress={() => router.push("/filter")}
            />
          </View>
          {on ? (
            <View style={[s.row, { gap: 20 }]}>
              {(
                [
                  ["all", "All jobs", 0],
                  ["new", "For you", waiting],
                ] as const
              ).map(([k, label, n]) => (
                <Pressable
                  key={k}
                  accessibilityRole="tab"
                  accessibilityLabel={n ? `${label} · ${n}` : label}
                  accessibilityState={{ selected: showing === k }}
                  onPress={() => {
                    tap();
                    setView(k);
                    if (k === "new" && filters.status) setFilters({ status: "" });
                  }}
                  style={[s.row, { minHeight: 44, gap: 8 }]}
                >
                  <Text
                    style={{
                      fontSize: 22,
                      letterSpacing: -0.4,
                      fontFamily: f.semi,
                      color: showing === k ? c.ink : c.faint,
                    }}
                  >
                    {label}
                  </Text>
                  {n ? (
                    <View
                      style={{
                        minWidth: 24,
                        height: 24,
                        borderRadius: 12,
                        paddingHorizontal: 6,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: c.brand,
                      }}
                    >
                      <Text
                        style={{ color: c.ink, fontSize: 12, fontFamily: f.bold }}
                        maxFontSizeMultiplier={1.1}
                      >
                        {n > 99 ? "99+" : n}
                      </Text>
                    </View>
                  ) : null}
                </Pressable>
              ))}
              <View style={{ flex: 1 }} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Saved jobs"
                onPress={() => router.push("/saved" as never)}
                style={({ pressed }) => ({
                  width: 44,
                  height: 44,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: pressed ? 0.5 : 1,
                })}
              >
                <Bookmark size={21} strokeWidth={1.7} color={c.ink} />
              </Pressable>
            </View>
          ) : null}
          {applied.length || showing === "all" ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginHorizontal: -20 }}
              contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}
            >
              {applied.length
                ? applied.map((x) => (
                    <Chip key={x.label} on label={`${x.label}  ✕`} onPress={x.off} />
                  ))
                : PLACES.map(([k, label]) => (
                    <Chip
                      key={label}
                      label={label}
                      on={k === filters.arrangement}
                      onPress={() => setFilters({ arrangement: k })}
                    />
                  ))}
            </ScrollView>
          ) : null}
          {swiping || (showing === "new" && d?.campaign.state === "none") ? null : <NextStep />}
        </View>
      }
    />
  );
}
