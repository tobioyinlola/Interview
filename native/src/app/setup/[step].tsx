import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { type ReactNode, useState } from "react";
import { ScrollView, View } from "react-native";

import { ALL_COUNTRIES, COUNTRIES, REGIONS } from "@web/data/countries";
import { ROLES } from "@web/data/roles";
import { CURRENCIES, PERIODS, stepProblem } from "@web/features/autoapply/setup/draft";
import { CONTRACTS, INDUSTRIES, SENIORITY } from "@web/features/autoapply/setup/options";
import { BASICS_FIRST, QUICK, shown, stillMissing } from "@web/features/autoapply/setup/quick";
import { credits, freeLine, mostADay } from "@web/features/plans/money";

import {
  aa,
  useAnswers,
  useBilling,
  useChange,
  useDashboard,
  useDisclosure,
  useFacts,
  useMe,
  useNotes,
} from "@/lib/data";
import { type Draft, saveDraft, useDraft } from "@/lib/draft";
import { words } from "@/lib/format";
import { useMustShare } from "@/lib/shares";
import { useAppEmail, useMailbox } from "@/lib/outreach";
import { CvCard } from "@/ui/CvCard";
import { Facts } from "@/ui/Facts";
import { PickMany } from "@/ui/PickMany";
import { StartHere } from "@/ui/StartHere";
import { Stepper, range } from "@/ui/Stepper";
import { ZonePicker } from "@/ui/ZonePicker";
import {
  Bar,
  Button,
  Card,
  Chip,
  Fail,
  Field,
  Note,
  Screen,
  T,
  Toggle,
  Waiting,
  s,
} from "@/ui/kit";

export const STEPS = ["details", "role", "preferences", "schedule", "answers", "review"] as const;
type Step = (typeof STEPS)[number];
const TITLE: Record<Step, string> = {
  details: "Your details",
  role: "What you want",
  preferences: "Your preferences",
  schedule: "How we apply",
  answers: "Quick answers",
  review: "Check and start",
};
const PLACES = [ALL_COUNTRIES, ...REGIONS, ...COUNTRIES];
const STYLES: [string, string][] = [
  ["remote", "Remote"],
  ["hybrid", "Hybrid"],
  ["onsite", "On-site"],
];

type Props = { d: Draft; set: (p: Partial<Draft>) => void; next: () => void };

function DetailsStep({ next }: Props) {
  const has = !!useNotes().data?.content.trim();
  const facts = useFacts().data;
  const ok = has && !!facts?.verified_at && !facts.cv_changed;
  return (
    <>
      <CvCard />
      {has ? <Facts /> : null}
      <Button label="Next" disabled={!ok} onPress={next} />
      {has && !ok ? <T kind="small">Confirm your details to carry on.</T> : null}
    </>
  );
}

/** Next, for steps that edit the search: saves it first, and stays here if that fails. */
function SaveAndGo({
  also,
  next,
  problem,
}: {
  also?: Partial<Draft>;
  next: () => void;
  problem?: string | null;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <>
      <Fail error={error} />
      <Button
        label="Next"
        busy={busy}
        disabled={!!problem}
        onPress={async () => {
          setBusy(true);
          setError(null);
          try {
            await saveDraft(also);
            next();
          } catch (e) {
            setError(e);
          }
          setBusy(false);
        }}
      />
      {problem ? <T kind="small">{problem}</T> : null}
    </>
  );
}

function RoleStep({ d, set, next }: Props) {
  const me = useMe().data;
  return (
    <>
      <Card title="Which roles?">
        <PickMany
          own
          label="Type a job title"
          values={d.roles}
          onChange={(roles) => set({ roles })}
          options={ROLES}
        />
        <Toggle
          label="Only these roles"
          hint="Off means close matches are fine too."
          value={d.rolesReq}
          onChange={(rolesReq) => set({ rolesReq })}
        />
      </Card>
      <Card title="Where can you work?">
        <PickMany
          label="Type a country or region"
          values={d.locations}
          onChange={(v) =>
            // "All countries" stands alone: it already includes every other choice
            set({
              locations:
                v.includes(ALL_COUNTRIES) && v.length > 1
                  ? v.at(-1) === ALL_COUNTRIES
                    ? [ALL_COUNTRIES]
                    : v.filter((x) => x !== ALL_COUNTRIES)
                  : v,
            })
          }
          options={PLACES}
          first={me?.country}
        />
        <Toggle
          label="Only these places"
          value={d.locationsReq}
          onChange={(locationsReq) => set({ locationsReq })}
        />
      </Card>
      <Want
        title="How do you like to work?"
        chosen={d.arrangement.length > 0}
        must={d.arrangementReq}
        setMust={(arrangementReq) => set({ arrangementReq })}
      >
        <View style={s.wrap}>
          {STYLES.map(([id, label]) => (
            <Chip
              key={id}
              label={label}
              on={d.arrangement.includes(id)}
              onPress={() =>
                set({
                  arrangement: d.arrangement.includes(id)
                    ? d.arrangement.filter((x) => x !== id)
                    : [...d.arrangement, id],
                })
              }
            />
          ))}
        </View>
      </Want>
      <SaveAndGo
        next={next}
        problem={
          !d.roles.length
            ? "Add at least one role."
            : !d.locations.length
              ? "Add a place you can work in."
              : null
        }
      />
    </>
  );
}

const SPONSOR = [
  ["", "Does not matter"],
  ["needed", "I need it"],
  ["not_needed", "I don't need it"],
] as const;

/** One preference: the choices, and once something is chosen, how strict it is. */
const Want = ({
  title,
  chosen,
  must,
  setMust,
  children,
}: {
  title: string;
  chosen: boolean;
  must: boolean;
  setMust: (v: boolean) => void;
  children: ReactNode;
}) => (
  <Card title={title}>
    {children}
    {chosen ? (
      <Toggle
        label="Must have"
        hint={must ? "Jobs that don't match are left alone." : "Better matches come first."}
        value={must}
        onChange={setMust}
      />
    ) : null}
  </Card>
);

function PreferencesStep({ d, set, next }: Props) {
  const flip = (key: "seniority" | "contract", v: string) =>
    set({ [key]: d[key].includes(v) ? d[key].filter((x) => x !== v) : [...d[key], v] });
  return (
    <>
      <T kind="small">All optional. The more you say, the better your matches.</T>
      <Want
        title="Level"
        chosen={d.seniority.length > 0}
        must={d.seniorityReq}
        setMust={(seniorityReq) => set({ seniorityReq })}
      >
        <View style={s.wrap}>
          {SENIORITY.map((v) => (
            <Chip
              key={v}
              label={words(v)}
              on={d.seniority.includes(v)}
              onPress={() => flip("seniority", v)}
            />
          ))}
        </View>
      </Want>
      <Want
        title="Type of work"
        chosen={d.contract.length > 0}
        must={d.contractReq}
        setMust={(contractReq) => set({ contractReq })}
      >
        <View style={s.wrap}>
          {CONTRACTS.map((v) => (
            <Chip
              key={v}
              label={words(v)}
              on={d.contract.includes(v)}
              onPress={() => flip("contract", v)}
            />
          ))}
        </View>
      </Want>
      <Want
        title="Industries you like"
        chosen={d.industries.length > 0}
        must={d.industriesReq}
        setMust={(industriesReq) => set({ industriesReq })}
      >
        <PickMany
          label="Type an industry"
          values={d.industries}
          onChange={(industries) => set({ industries })}
          options={INDUSTRIES}
        />
      </Want>
      <Want
        title="Lowest pay you will take"
        chosen={Number(d.salaryFloor) > 0}
        must={d.salaryReq}
        setMust={(salaryReq) => set({ salaryReq })}
      >
        <Field
          label={`${d.currency} a ${d.period}`}
          keyboardType="decimal-pad"
          placeholder="90000"
          value={d.salaryFloor}
          onChangeText={(v) => set({ salaryFloor: v.replace(/[^\d.]/g, "") })}
        />
        <Slide>
          {CURRENCIES.map((v) => (
            <Chip key={v} label={v} on={d.currency === v} onPress={() => set({ currency: v })} />
          ))}
        </Slide>
        <View style={s.wrap}>
          {PERIODS.slice(2).map((v) => (
            <Chip
              key={v}
              label={v === "week" ? "Weekly" : v === "month" ? "Monthly" : "Yearly"}
              on={d.period === v}
              onPress={() => set({ period: v })}
            />
          ))}
        </View>
      </Want>
      <Want
        title="Visa sponsorship"
        chosen={!!d.need}
        must={d.sponsorReq}
        setMust={(sponsorReq) => set({ sponsorReq })}
      >
        <View style={s.wrap}>
          {SPONSOR.map(([k, label]) => (
            <Chip key={label} label={label} on={d.need === k} onPress={() => set({ need: k })} />
          ))}
        </View>
      </Want>
      <SaveAndGo next={next} />
    </>
  );
}

/** Chips in one line that slides sideways, out to the edges of the card. */
const Slide = ({ children }: { children: ReactNode }) => (
  <ScrollView
    horizontal
    showsHorizontalScrollIndicator={false}
    style={{ marginHorizontal: -20 }}
    contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}
  >
    {children}
  </ScrollView>
);

const hour = (h: number) =>
  h % 24 === 0 ? "midnight" : h === 12 ? "noon" : h < 12 ? `${h} am` : `${h - 12} pm`;

function ScheduleStep({ d, set, next }: Props) {
  const router = useRouter();
  const plan = useBilling().data;
  const most = mostADay(plan);
  const cap = Math.min(d.cap, most);
  const mails = d.channels.email || d.channels.outreach;
  const box = useMailbox(mails).data;
  const email = useAppEmail(d.channels.email).data;
  // not known yet is not a problem: only a clear no holds them up
  const ctx = {
    factsConfirmed: true,
    hasCv: true,
    mailbox: box?.connected ?? true,
    firstEmail: email?.ready ?? true,
  };
  return (
    <>
      <Card title="Who picks the jobs?">
        <View style={s.wrap}>
          <Chip label="I swipe" on={d.pickFirst} onPress={() => set({ pickFirst: true })} />
          <Chip
            label="Apply to every match"
            on={!d.pickFirst}
            onPress={() => set({ pickFirst: false })}
          />
        </View>
        <T kind="small">
          {d.pickFirst
            ? "We show you new matches every day. Swipe right and we apply, swipe left to pass."
            : "We apply to every job that fits, without asking."}
        </T>
      </Card>
      <Card title="Applications a day">
        <Stepper
          label="At most"
          value={cap}
          values={range(1, most)}
          onChange={(v) => set({ cap: v })}
        />
        {plan?.plans_enabled &&
        (plan.free_application_days || cap > plan.free_daily_applications) ? (
          <>
            <Note>
              {freeLine(plan)} {plan.free_daily_applications ? "After that, 1 credit each. " : ""}
              You have {credits(plan.credits)}.
            </Note>
            <Button kind="plain" label="Add credits" onPress={() => router.push("/plan")} />
          </>
        ) : null}
        <T kind="small">We only apply to jobs that fit, so some days will have fewer.</T>
      </Card>
      <Card title="Time of day">
        <Toggle label="Any time" value={d.anyHours} onChange={(anyHours) => set({ anyHours })} />
        {d.anyHours ? null : (
          <>
            <Stepper
              label="From"
              value={d.start}
              values={range(0, 23)}
              show={hour}
              onChange={(start) => set({ start })}
            />
            <Stepper
              label="Until"
              value={d.end}
              values={range(0, 24)}
              show={hour}
              onChange={(end) => set({ end })}
            />
          </>
        )}
        <ZonePicker value={d.timezone} onChange={(timezone) => set({ timezone })} />
      </Card>
      <Card title="How we apply">
        <Toggle
          label="Employers' application forms"
          hint="We fill them in with your confirmed details and CV."
          value={d.channels.form}
          onChange={(form) => set({ channels: { ...d.channels, form } })}
        />
        <Toggle
          label="By email, from your address"
          hint="When a job asks for one."
          value={d.channels.email}
          onChange={(email) => set({ channels: { ...d.channels, email } })}
        />
        <Toggle
          label="A note to the hiring contact"
          hint="One short note, when the job names someone."
          value={d.channels.outreach}
          onChange={(outreach) => set({ channels: { ...d.channels, outreach } })}
        />
        {d.channels.outreach ? (
          <Stepper
            label="Notes a day"
            value={d.outreachCap}
            values={range(1, 10)}
            onChange={(outreachCap) => set({ outreachCap })}
          />
        ) : null}
        {mails && box && !box.connected ? (
          <Button
            kind="soft"
            label={
              box.status === "reauth_needed" ? "Connect your email again" : "Connect your email"
            }
            onPress={() => router.push("/email")}
          />
        ) : null}
        {d.channels.email && email ? (
          <Button
            kind="soft"
            label={email.ready ? "Change your email" : "Write your email"}
            onPress={() => router.push("/application-email")}
          />
        ) : null}
      </Card>
      <SaveAndGo
        also={{ cap }}
        next={next}
        problem={stepProblem("schedule", d, ctx) ?? stepProblem("apply", d, ctx)}
      />
    </>
  );
}

function AnswersStep({ d, next }: Props) {
  const saved = useAnswers();
  const missing = useDashboard().data?.missing_answers ?? [];
  const [typed, setTyped] = useState<Record<string, string>>({});
  const save = useChange(async () => {
    for (const q of QUICK) {
      const value = typed[q.field]?.trim();
      const old = saved.data?.find((x) => x.field === q.field);
      if (value && value !== old?.value)
        await aa.saveAnswer({
          field: q.field,
          question: q.question,
          value,
          reusable: true,
        });
    }
  });
  if (!saved.data) return <Waiting error={saved.error} retry={() => void saved.refetch()} />;
  const open = d.channels.form ? stillMissing(missing, typed) : [];
  return (
    <>
      <Note>
        Answer once and we use it on every form. The ones marked Needed come up on almost all of
        them. Leave the rest blank if you like: we never make up an answer.
      </Note>
      <Card>
        {shown(
          missing,
          saved.data.map((x) => x.field),
        ).map((q) => (
          <Field
            key={q.field}
            label={open.includes(q.field) ? `${q.question} (Needed)` : q.question}
            placeholder={q.placeholder}
            maxLength={300}
            value={typed[q.field] ?? saved.data.find((x) => x.field === q.field)?.value ?? ""}
            onChangeText={(v) => setTyped({ ...typed, [q.field]: v })}
          />
        ))}
      </Card>
      <Fail error={save.error} />
      <Button
        label="Next"
        busy={save.isPending}
        disabled={open.length > 0}
        onPress={() => save.mutate(undefined, { onSuccess: next })}
      />
      {open.length > 0 ? <T kind="small">{BASICS_FIRST}</T> : null}
    </>
  );
}

function ReviewStep({ d }: Props) {
  const router = useRouter();
  const disc = useDisclosure();
  const state = useDashboard().data?.campaign.state;
  const enable = useChange(aa.enable, ["aa", "billing"]);
  const [agree, setAgree] = useState(false);
  if (!disc.data) return <Waiting error={disc.error} retry={() => void disc.refetch()} />;
  const x = disc.data;
  if (state === "active" || state === "paused")
    return (
      <>
        <Note tone="good">Your changes are saved. Auto-Apply is already set up.</Note>
        <Button label="Done" onPress={() => router.dismissTo("/jobs")} />
      </>
    );
  return (
    <>
      <Card title="Your search">
        <T>{d.roles.join(", ")}</T>
        <T kind="small">{d.locations.join(", ")}</T>
        <T kind="small">Up to {x.daily_application_cap} applications a day, for 30 days.</T>
      </Card>
      <Card title="What employers will see">
        {x.shared.map((v) => (
          <T key={v} kind="small">
            • {v}
          </T>
        ))}
      </Card>
      {x.problems.map((p) => (
        <Note key={p} tone="warn">
          {p}
        </Note>
      ))}
      <Card>
        <Toggle
          label="I agree that RoleQuiver may apply to jobs for me"
          hint="Using only details I confirmed. I can pause or stop at any time."
          value={agree}
          onChange={setAgree}
        />
      </Card>
      <Fail error={enable.error} />
      <Button
        label="Start Auto-Apply"
        busy={enable.isPending}
        disabled={!agree || x.problems.length > 0}
        onPress={() =>
          enable.mutate(x.policy_version, {
            onSuccess: () => router.dismissTo("/"),
          })
        }
      />
    </>
  );
}

const BODY = {
  details: DetailsStep,
  role: RoleStep,
  preferences: PreferencesStep,
  schedule: ScheduleStep,
  answers: AnswersStep,
  review: ReviewStep,
};

/** Setting up Auto-Apply. Each step is a screen of its own, so swiping back or Android's back button
 *  goes to the step before. */
export default function Setup() {
  const { step } = useLocalSearchParams<{ step: string }>();
  const router = useRouter();
  const { d, error, retry, set } = useDraft();
  // sharing comes before a first search; one already set up can always be changed
  const must = useMustShare();
  const first = useDashboard().data?.campaign.state === "none";
  const at = Math.max(0, STEPS.indexOf(step as Step));
  const id = STEPS[at];
  const Body = BODY[id];
  if (must && first)
    return (
      <Screen>
        <StartHere />
      </Screen>
    );
  return (
    <>
      <Stack.Screen options={{ title: TITLE[id] }} />
      {d ? (
        <Screen>
          <Bar label={`Step ${at + 1} of ${STEPS.length}`} value={(at + 1) / STEPS.length} />
          <Body d={d} set={set} next={() => router.push(`/setup/${STEPS[at + 1]}` as never)} />
        </Screen>
      ) : (
        <Waiting error={error} retry={retry} />
      )}
    </>
  );
}
