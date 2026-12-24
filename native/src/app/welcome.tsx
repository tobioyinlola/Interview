import type { LucideIcon } from "lucide-react-native";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { BackHandler, Pressable, Text, View } from "react-native";
import Animated, { FadeInRight } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  ARRANGEMENTS,
  type Arrangement,
  type Choice,
  FOCUS,
  type Focus,
  GOALS,
  type Goal,
  HELPS,
  type Help,
  LEVELS,
  type Level,
  MAX_FOCUS,
  PLAN,
  SEARCHES,
  STEPS,
  type Search,
  TIMELINES,
  type Timeline,
  entries,
} from "@web/features/onboarding/content";

import { useMe, useOnboard } from "@/lib/data";
import * as I from "@/ui/icons";
import { Bar, Button, Card, Fail, Field, Round, Screen, T, s, tap } from "@/ui/kit";
import { c, f } from "@/ui/theme";

const GLYPH: Record<string, LucideIcon> = {
  new_job: I.Briefcase,
  promotion: I.Rocket,
  career_change: I.Refresh,
  practice: I.Target,
  entry: I.Sprout,
  mid: I.Leaf,
  senior: I.Tree,
  lead: I.Crown,
  this_week: I.Zap,
  few_weeks: I.CalendarDays,
  few_months: I.CalendarRange,
  not_scheduled: I.Coffee,
  structure: I.Blocks,
  results: I.TrendingUp,
  confidence: I.Smile,
  technical: I.Wrench,
  company: I.Building,
  curveballs: I.Shuffle,
  interviews: I.Mic,
  auto_apply: I.Send,
  startups: I.Handshake,
  now: I.Flame,
  soon: I.CalendarClock,
  later: I.Telescope,
  remote: I.House,
  hybrid: I.Swap,
  onsite: I.Building,
};

function Option({
  id,
  choice,
  on,
  many,
  disabled = false,
  onPress,
}: {
  id: string;
  choice: Choice;
  on: boolean;
  many: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const Glyph = GLYPH[id];
  return (
    <Pressable
      accessibilityRole={many ? "checkbox" : "radio"}
      accessibilityLabel={`${choice.label}. ${choice.hint}`}
      accessibilityState={{ checked: on, disabled }}
      disabled={disabled}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        minHeight: 76,
        paddingHorizontal: 16,
        paddingVertical: 14,
        borderRadius: 24,
        backgroundColor: c.surface,
        borderWidth: 2,
        borderColor: on ? c.ink : c.surface,
        opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
      })}
    >
      <View
        style={{
          width: 44,
          height: 44,
          borderRadius: 22,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: on ? c.ink : c.soft,
        }}
      >
        <Glyph size={20} strokeWidth={1.8} color={on ? c.surface : c.ink} />
      </View>
      <View style={{ flex: 1 }}>
        <T kind="strong">{choice.label}</T>
        <T kind="small">{choice.hint}</T>
      </View>
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: many ? 8 : 12,
          borderWidth: on ? 0 : 1.5,
          borderColor: "#C9C9CF",
          backgroundColor: on ? c.ink : "transparent",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {on ? <I.Check size={15} strokeWidth={3} color={c.surface} /> : null}
      </View>
    </Pressable>
  );
}

const flip = <V,>(list: V[], v: V) =>
  list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

/** The website asks these mainly about interviews; here finding a job comes first. */
const SAY: Record<number, [string, string]> = {
  0: ["What are you here for?", "So everything we do fits what you're after."],
  1: ["Tell us about your role", "We look for jobs like this, at your level."],
  4: ["How can we help?", "Pick everything that applies. You can change this any time."],
  3: ["What do you want to get better at?", `Pick up to ${MAX_FOCUS}.`],
};

const { auto_apply, ...others } = HELPS;
const JOBS_FIRST = { auto_apply, ...others };

const NEXT = [
  [I.FileText, "Add your CV", "We read it once and you check it"],
  [I.Target, "Say what you want", "Roles, places, pay and the rest"],
  [I.Sparkles, "Swipe your matches", "Right to apply, left to pass"],
] as const;

/** The questions after signing up, one at a time: the website's questions and answers. What to
 *  practise is asked of those who want interview help, and the job questions of those who want jobs. */
export default function Welcome() {
  const router = useRouter();
  const inset = useSafeAreaInsets();
  const me = useMe().data;
  const save = useOnboard();
  const was = me?.onboarding;
  const [needsName] = useState(!me?.full_name);
  const [at, setAt] = useState(0);
  const [done, setDone] = useState(false);
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [goal, setGoal] = useState<Goal | null>(was?.goal ?? null);
  const [level, setLevel] = useState<Level | null>(was?.level ?? null);
  const [timeline, setTimeline] = useState<Timeline | null>(was?.timeline ?? null);
  const [focus, setFocus] = useState<Focus[]>(was?.focus ?? []);
  const [help, setHelp] = useState<Help[]>(
    was?.help?.length ? was.help : me?.autoapply ? ["auto_apply"] : [],
  );
  const [search, setSearch] = useState<Search | null>(was?.search ?? null);
  const [arrangement, setArrangement] = useState<Arrangement[]>(was?.arrangement ?? []);

  const jobs = help.includes("auto_apply") || help.includes("startups");
  const practising = help.includes("interviews");
  // numbers are places in the website's own list of questions
  const flow = [0, 1, 4, ...(jobs ? [5, 6] : []), ...(practising ? [2, 3] : [])];
  const step = flow[Math.min(at, flow.length - 1)];
  const last = at >= flow.length - 1;
  const ok = [
    !!goal && (!needsName || name.trim().length >= 2),
    !!level,
    !!timeline,
    focus.length > 0,
    help.length > 0,
    !!search,
    arrangement.length > 0,
  ][step];

  useEffect(() => {
    // Android's back button goes to the question before
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (done || at === 0) return false;
      setAt(at - 1);
      return true;
    });
    return () => sub.remove();
  }, [at, done]);

  const answers = (skipped: boolean) => ({
    skipped,
    goal: goal ?? undefined,
    level: level ?? undefined,
    timeline: practising ? (timeline ?? undefined) : undefined,
    focus: practising ? focus : [],
    help,
    search: jobs ? (search ?? undefined) : undefined,
    arrangement: jobs ? arrangement : [],
    role: role.trim() || undefined,
    full_name: needsName && name.trim().length >= 2 ? name.trim() : undefined,
  });
  const home = () => router.dismissTo("/");

  if (done) {
    const first = me?.full_name?.split(" ")[0];
    const setUp = !!me?.autoapply && help.includes("auto_apply");
    return (
      <Screen
        tab
        footer={
          setUp ? (
            <>
              <Button
                label="Set up my job search"
                onPress={() => {
                  home();
                  router.push("/setup/details");
                }}
              />
              <Button kind="plain" label="Do this later" onPress={home} />
            </>
          ) : (
            <Button label="Go to Home" onPress={home} />
          )
        }
      >
        <View style={{ gap: 8, paddingTop: 24, paddingBottom: 8 }}>
          <T kind="hero">Nice to meet you{first ? `, ${first}` : ""}.</T>
          <T style={{ color: c.muted }}>
            {setUp
              ? "Next we set up your job search. It takes about three minutes, once."
              : "Your answers are saved. You can change them from your profile."}
          </T>
        </View>
        {setUp ? (
          <Card>
            {NEXT.map(([Glyph, title, line], i) => (
              <View key={title} style={[s.row, { gap: 14, paddingVertical: 6 }]}>
                <View style={[s.round, { backgroundColor: i === 2 ? c.ink : c.soft }]}>
                  <Glyph size={20} strokeWidth={1.8} color={i === 2 ? c.surface : c.ink} />
                </View>
                <View style={{ flex: 1 }}>
                  <T kind="strong">{title}</T>
                  <T kind="small">{line}</T>
                </View>
              </View>
            ))}
          </Card>
        ) : null}
        {practising && timeline ? (
          <Card title="Your interview plan">
            <T kind="small">{PLAN[timeline]}</T>
            {focus.length ? (
              <T kind="small">
                In view:{" "}
                <Text style={{ color: c.ink, fontFamily: f.medium }}>
                  {focus.map((x) => FOCUS[x].label).join(", ")}
                </Text>
              </T>
            ) : null}
          </Card>
        ) : null}
      </Screen>
    );
  }

  const one = <K extends string>(table: Record<K, Choice>, value: K | null, set: (v: K) => void) =>
    entries(table).map((o) => (
      <Option
        key={o.value}
        id={o.value}
        choice={o}
        many={false}
        on={value === o.value}
        onPress={() => set(o.value)}
      />
    ));
  const some = <K extends string>(
    table: Record<K, Choice>,
    values: K[],
    set: (v: K[]) => void,
    most = Infinity,
  ) =>
    entries(table).map((o) => (
      <Option
        key={o.value}
        id={o.value}
        choice={o}
        many
        on={values.includes(o.value)}
        disabled={values.length >= most && !values.includes(o.value)}
        onPress={() => set(flip(values, o.value))}
      />
    ));

  return (
    <View style={{ flex: 1, backgroundColor: c.canvas }}>
      <View
        style={[
          s.row,
          {
            gap: 16,
            minHeight: inset.top + 60, // the same with and without the back button
            paddingTop: inset.top + 12,
            paddingHorizontal: 20,
            width: "100%",
            maxWidth: 680,
            alignSelf: "center",
          },
        ]}
      >
        {at > 0 ? <Round icon={I.ChevronLeft} label="Back" onPress={() => setAt(at - 1)} /> : null}
        <View style={{ flex: 1 }}>
          <Bar label={`Question ${at + 1} of ${flow.length}`} value={(at + 1) / flow.length} />
        </View>
        <Pressable
          accessibilityRole="button"
          hitSlop={12}
          disabled={save.isPending}
          onPress={() => save.mutate(answers(true), { onSuccess: home })}
        >
          <Text style={{ fontSize: 15, fontFamily: f.medium, color: c.muted }}>Skip</Text>
        </Pressable>
      </View>
      <Screen
        key={step} // each question starts at its top
        footer={
          <>
            <Fail error={save.error} />
            <Button
              label="Continue"
              disabled={!ok}
              busy={save.isPending}
              onPress={() =>
                last
                  ? save.mutate(answers(false), { onSuccess: () => setDone(true) })
                  : setAt(at + 1)
              }
            />
          </>
        }
      >
        <Animated.View key={step} entering={FadeInRight.duration(220)} style={{ gap: 12 }}>
          <View style={{ gap: 8, paddingTop: 8, paddingBottom: 12 }}>
            <T kind="title">{SAY[step]?.[0] ?? STEPS[step].title}</T>
            <T style={{ color: c.muted }}>{SAY[step]?.[1] ?? STEPS[step].why}</T>
          </View>
          {step === 0 && needsName ? (
            <View style={{ paddingBottom: 8 }}>
              <Field
                label="What should we call you?"
                placeholder="Your full name"
                autoComplete="name"
                maxLength={120}
                value={name}
                onChangeText={setName}
              />
            </View>
          ) : null}
          {step === 1 ? (
            <View style={{ paddingBottom: 8 }}>
              <Field
                label="What role are you aiming for? (optional)"
                placeholder="e.g. Senior Product Manager"
                maxLength={200}
                value={role}
                onChangeText={setRole}
              />
            </View>
          ) : null}
          {step === 0 ? one(GOALS, goal, setGoal) : null}
          {step === 1 ? one(LEVELS, level, setLevel) : null}
          {step === 2 ? one(TIMELINES, timeline, setTimeline) : null}
          {step === 3 ? some(FOCUS, focus, setFocus, MAX_FOCUS) : null}
          {step === 4 ? some(JOBS_FIRST, help, setHelp) : null}
          {step === 5 ? one(SEARCHES, search, setSearch) : null}
          {step === 6 ? some(ARRANGEMENTS, arrangement, setArrangement) : null}
        </Animated.View>
      </Screen>
    </View>
  );
}
