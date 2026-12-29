import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";

import type { AAGap } from "@web/api/types";

import { aa, client, useChange, useGaps } from "@/lib/data";
import { count } from "@/lib/format";
import { CountryPicker } from "@/ui/CountryPicker";
import { Bar, Button, Fail, Field, List, Row, Screen, T, Waiting } from "@/ui/kit";

const YES_NO = ["Yes", "No"];

/** The questions that stop most applications, one at a time. Answered once, used on every form. */
export default function Questions() {
  const gaps = useGaps();
  // the ones it opened with, while the list behind changes
  const [asked, setAsked] = useState<AAGap[] | null>(null);
  if (!asked && gaps.data) setAsked(gaps.data.questions);
  if (!asked) return <Waiting error={gaps.error} retry={() => void gaps.refetch()} />;
  return <Ask questions={asked} />;
}

function Ask({ questions }: { questions: AAGap[] }) {
  const router = useRouter();
  const [at, setAt] = useState(0);
  const [given, setGiven] = useState<Record<string, string>>({});
  const save = useChange(aa.answerGaps);
  const unsent = useRef<Record<string, string>>({});
  useEffect(
    () => () => {
      // left half way: what was answered is kept all the same
      const answers = list(unsent.current);
      if (answers.length)
        void aa
          .answerGaps(answers)
          .then(() => client.invalidateQueries({ queryKey: ["aa"] }))
          .catch(() => {});
    },
    [],
  );
  const back = () => router.back();

  if (save.isSuccess || questions.length === 0) {
    const free = save.data?.queued ?? 0;
    return (
      <Screen footer={<Button label="Done" onPress={back} />}>
        <T kind="title">
          {free ? `${count(free, "job")} unlocked` : save.isSuccess ? "Saved" : "All answered"}
        </T>
        <T>
          {free
            ? "We are applying to them now."
            : save.isSuccess
              ? "We will use this on every form that asks."
              : "Nothing is waiting for an answer."}
        </T>
      </Screen>
    );
  }

  const q = questions[at];
  const last = at === questions.length - 1;
  const value = given[q.key] ?? "";
  const next = (v: string) => {
    const all = { ...given, [q.key]: v.trim() };
    setGiven(all);
    unsent.current = all;
    if (!last) return setAt(at + 1);
    const answers = list(all);
    if (!answers.length) return back();
    save.mutate(answers, {
      onSuccess: () => {
        unsent.current = {};
      },
    });
  };
  const type = (v: string) => setGiven({ ...given, [q.key]: v });
  const options = q.control === "yesno" ? YES_NO : q.control === "choice" ? q.options : null;

  return (
    <Screen
      footer={
        <View style={{ flexDirection: "row", gap: 12 }}>
          <Button kind="soft" label="Skip" disabled={save.isPending} onPress={() => next("")} />
          {options ? null : (
            <View style={{ flex: 1 }}>
              <Button
                label={last ? "Save" : "Next"}
                busy={save.isPending}
                disabled={!value.trim()}
                onPress={() => next(value)}
              />
            </View>
          )}
        </View>
      }
    >
      <Bar
        value={(at + 1) / questions.length}
        label={`Question ${at + 1} of ${questions.length}`}
      />
      <View style={{ gap: 6 }}>
        <T kind="title">{q.question}</T>
        <T kind="small">{q.help || `Asked by ${count(q.jobs, "job")}.`}</T>
      </View>
      {options ? (
        <List>
          {options.map((o, i) => (
            <Row
              key={o}
              last={i === options.length - 1}
              label={o}
              onPress={() => {
                if (!save.isPending) next(o);
              }}
            />
          ))}
        </List>
      ) : q.control === "country" ? (
        <CountryPicker value={value} onChange={type} />
      ) : (
        <Field
          key={q.key}
          label="Your answer"
          value={value}
          onChangeText={type}
          multiline={q.control === "long"}
          keyboardType={q.control === "number" ? "decimal-pad" : "default"}
          maxLength={1500}
        />
      )}
      <Fail error={save.error} />
    </Screen>
  );
}

const list = (given: Record<string, string>) =>
  Object.entries(given)
    .map(([key, value]) => ({ key, value }))
    .filter((a) => a.value);
