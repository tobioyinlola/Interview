import { useLocalSearchParams, useRouter } from "expo-router";
import { type ReactNode, useEffect, useState } from "react";
import { View } from "react-native";

import { isActive } from "@web/api/polling";
import { daysSince } from "@web/features/companies/status";
import {
  CODE_LANGUAGES,
  FRAMEWORK_GROUPS,
  type InterviewKind,
  type InterviewMode,
  MAX_STACK,
  TECH_LEVELS,
} from "@web/features/session/options";

import { useBilling, useChange, useNotes } from "@/lib/data";
import { type NewInterview, interviews, useCompanies, useInterviewAccess } from "@/lib/interviews";
import { hearsPhone } from "@/lib/listen";
import { AskInterviews } from "@/ui/AskInterviews";
import { Button, Chip, Fail, Field, Fold, Note, Screen, Segments, T, Toggle, s } from "@/ui/kit";

const NONE = "none";
const MODES: Record<InterviewMode, [string, string]> = {
  mock: ["Practice", "With someone who knows the assistant is on."],
  assisted: ["Allowed help", "A real interview where they said you may use live help."],
  standard: ["No help", "A real interview. Transcript and feedback only."],
};
const SOUND = {
  mic: ["Microphone", "Put this phone near the speaker of your call."],
  dual: ["This phone", "The call is on this phone. Some call apps block this."],
  device: ["Only them", "Hears the call on this phone, not you."],
} as const;
type Sound = keyof typeof SOUND;

const Part = ({ title, line, children }: { title: string; line?: string; children: ReactNode }) => (
  <View style={{ gap: 12 }}>
    <T kind="head">{title}</T>
    {children}
    {line ? <T kind="small">{line}</T> : null}
  </View>
);
const Chips = ({
  options,
  on,
  pick,
}: {
  options: { id: string; label: string }[];
  on: (id: string) => boolean;
  pick: (id: string) => void;
}) => (
  <View style={s.wrap}>
    {options.map((o) => (
      <Chip key={o.id} label={o.label} on={on(o.id)} onPress={() => pick(o.id)} />
    ))}
  </View>
);

export default function NewInterviewScreen() {
  return useInterviewAccess() === "active" ? <Start /> : <AskInterviews />;
}

function Start() {
  const router = useRouter();
  // from Auto-Apply: that interview brings its own company, CV and job
  const { interview, company: chosen } = useLocalSearchParams<{
    interview?: string;
    company?: string;
  }>();
  const notes = useNotes();
  const list = useCompanies().data;
  const billing = useBilling().data;
  const [company, setCompany] = useState(chosen ?? "");
  useEffect(() => {
    if (chosen) setCompany(chosen); // back from adding one
  }, [chosen]);
  const [kind, setKind] = useState<InterviewKind>("general");
  const [mode, setMode] = useState<InterviewMode>("mock");
  const [sound, setSound] = useState<Sound>("mic");
  const [language, setLanguage] = useState("python");
  const [level, setLevel] = useState("");
  const [stack, setStack] = useState<string[]>([]);
  const [allowed, setAllowed] = useState(false);
  const [by, setBy] = useState("");
  const start = useChange((v: NewInterview) => interviews.start(v), ["sessions", "billing"]);

  const picked = list?.find((x) => x.id === company);
  const age = daysSince(picked?.last_researched_at);
  const about = !picked
    ? undefined
    : isActive(picked.job_status)
      ? "Still being researched. Answers use only your CV until it is done."
      : age === null
        ? "Not researched yet. Answers use only your CV."
        : age > 7
          ? `Researched ${age} days ago. Consider researching it again.`
          : undefined;
  const noCv = !interview && !!notes.data && !notes.data.content.trim();
  // only a loaded "none left" blocks; otherwise the server decides
  const noneLeft = !!billing && !billing.sessions_free && billing.sessions_available < 1;
  const ready =
    (!!interview || (!!company && !!notes.data?.content.trim())) &&
    !noneLeft &&
    (mode !== "assisted" || (allowed && !!by.trim()));

  const go = () =>
    start.mutate(
      {
        company: company === NONE ? null : company,
        interview,
        role: notes.data?.role || undefined,
        mode,
        kind,
        language,
        stack,
        level,
        authorizedBy: by.trim(),
      },
      {
        onSuccess: (r) =>
          router.replace({
            pathname: "/live/[id]",
            params: {
              id: r.session_id,
              rate: String(r.sample_rate),
              mode,
              sound,
              ...(mode === "assisted" ? { by: by.trim() } : {}),
            },
          }),
      },
    );

  return (
    <Screen
      footer={
        <>
          <T kind="small" style={{ textAlign: "center", paddingBottom: 8, fontSize: 13 }}>
            Everyone on the call must know it is listening. Sound is not kept, only the text. OpenAI
            processes both.
          </T>
          <Button label="Start" busy={start.isPending} disabled={!ready} onPress={go} />
        </>
      }
    >
      <View style={{ gap: 28 }}>
        {interview ? null : (
          <Part title="Who with?" line={about}>
            <View style={s.wrap}>
              <Chip label="Just practice" on={company === NONE} onPress={() => setCompany(NONE)} />
              {list?.map((x) => (
                <Chip
                  key={x.id}
                  label={x.name}
                  on={company === x.id}
                  onPress={() => setCompany(x.id)}
                />
              ))}
              <Chip
                label="+ Company"
                on={false}
                onPress={() =>
                  router.push({ pathname: "/company/new", params: { from: "interview" } })
                }
              />
            </View>
          </Part>
        )}

        <Part title="Questions">
          <Segments
            options={
              [
                ["general", "Conversation"],
                ["technical", "Technical"],
              ] as const
            }
            value={kind}
            onChange={setKind}
          />
          {kind === "technical" ? (
            <>
              <Fold
                title={`Code in ${CODE_LANGUAGES.find((l) => l.id === language)?.label}`}
                open={false}
              >
                <Chips options={CODE_LANGUAGES} on={(id) => id === language} pick={setLanguage} />
              </Fold>
              <Fold title={`Level: ${TECH_LEVELS.find((l) => l.id === level)?.label}`} open={false}>
                <Chips options={TECH_LEVELS} on={(id) => id === level} pick={setLevel} />
              </Fold>
              <Fold
                title={stack.length ? `Tools: ${stack.length} of ${MAX_STACK}` : "Tools"}
                open={false}
              >
                {FRAMEWORK_GROUPS.map((g) => (
                  <View key={g.group} style={{ gap: 8, paddingBottom: 8 }}>
                    <T kind="small">{g.group}</T>
                    <Chips
                      options={g.items}
                      on={(id) => stack.includes(id)}
                      pick={(id) =>
                        setStack(
                          stack.includes(id)
                            ? stack.filter((x) => x !== id)
                            : stack.length < MAX_STACK
                              ? [...stack, id]
                              : stack,
                        )
                      }
                    />
                  </View>
                ))}
              </Fold>
            </>
          ) : null}
        </Part>

        <Part title="Live answers" line={MODES[mode][1]}>
          <Segments
            options={(Object.keys(MODES) as InterviewMode[]).map((m) => [m, MODES[m][0]] as const)}
            value={mode}
            onChange={setMode}
          />
          {mode === "assisted" ? (
            <>
              <Toggle label="They told me I may use it" value={allowed} onChange={setAllowed} />
              <Field
                label="Who said so, and how?"
                placeholder="e.g. Jo Smith at Acme, by email"
                maxLength={200}
                value={by}
                onChangeText={setBy}
              />
            </>
          ) : null}
        </Part>

        {hearsPhone() ? (
          <Part title="Listen through" line={SOUND[sound][1]}>
            <Segments
              options={(Object.keys(SOUND) as Sound[]).map((x) => [x, SOUND[x][0]] as const)}
              value={sound}
              onChange={setSound}
            />
          </Part>
        ) : null}

        {noCv ? (
          <Button kind="soft" label="Add your CV first" onPress={() => router.push("/cv")} />
        ) : null}
        {noneLeft ? <Note tone="warn">You have used your free interview.</Note> : null}
        {billing && !billing.sessions_free && !noneLeft ? (
          <T kind="small">
            {billing.sessions_available === 1
              ? "This uses your free interview."
              : `This uses 1 of your ${billing.sessions_available} interviews.`}
          </T>
        ) : null}
        <Fail error={start.error ?? notes.error} />
      </View>
    </Screen>
  );
}
