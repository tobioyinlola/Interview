import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";

import type { AAGap } from "@web/api/types";
import { answered, jobLine, oneTap } from "@web/features/autoapply/ask";

import { aa, client, useChange, useGaps } from "@/lib/data";
import { count, salary } from "@/lib/format";
import { AnswerBox, Beside } from "@/ui/AnswerBox";
import { Bar, Button, Fail, Fold, Screen, T, Waiting } from "@/ui/kit";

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
            ? "They are next in line."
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
  const tap = oneTap(q);
  const [first] = q.asked_by ?? [];
  const pay = first && salary(first.posting);

  return (
    <Screen
      footer={
        <View style={{ flexDirection: "row", gap: 12 }}>
          <Button kind="soft" label="Skip" disabled={save.isPending} onPress={() => next("")} />
          {at > 0 ? (
            <Button
              kind="soft"
              label="Back"
              disabled={save.isPending}
              onPress={() => setAt(at - 1)}
            />
          ) : null}
          {tap ? null : (
            <View style={{ flex: 1 }}>
              <Button
                label={last ? "Save" : "Next"}
                busy={save.isPending}
                disabled={!answered(q, value)}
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
      <View style={{ gap: 10 }}>
        <T kind="small">
          {`${at + 1} of ${questions.length} · ${jobLine(q)}${pay ? ` · ${pay[0]}` : ""}`}
        </T>
        <T kind="title">{q.question}</T>
        {q.help ? <T kind="small">{q.help}</T> : null}
        <Beside q={q} />
      </View>
      <AnswerBox
        key={q.key}
        q={q}
        value={value}
        onChange={type}
        onPick={next}
        disabled={save.isPending}
      />
      {q.about ? (
        <Fold key={`about-${q.key}`} title="About this job" open={false}>
          <T>{q.about}</T>
        </Fold>
      ) : null}
      <Fail error={save.error} />
    </Screen>
  );
}

const list = (given: Record<string, string>) =>
  Object.entries(given)
    .map(([key, value]) => ({ key, value }))
    .filter((a) => a.value);
