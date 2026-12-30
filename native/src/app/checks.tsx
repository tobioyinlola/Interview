import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";

import {
  BY_HAND,
  SAYS,
  TOMORROW,
  checksLine,
  inOrder,
  stepOf,
} from "@web/features/autoapply/checks";

import { type AAApplication, aa, useApplication, useChange, useChecks } from "@/lib/data";
import { CodeCard } from "@/ui/CodeCard";
import { Button, Card, Fail, Note, Screen, T, Waiting } from "@/ui/kit";
import { LiveCheck } from "@/ui/LiveCheck";

/** Applications that wait for a check or an emailed code, finished one after another. */
export default function Checks() {
  const router = useRouter();
  const { job } = useLocalSearchParams<{ job?: string }>();
  const checks = useChecks();
  const start = useChange((id: string) => aa.application(id, "send-with-code"));
  // the ones it opened with, while the list behind changes
  const [list, setList] = useState<AAApplication[] | null>(null);
  const [at, setAt] = useState(-1); // which one is going
  if (!list && checks.data) setList(inOrder(checks.data.items, job));
  if (!list) return <Waiting error={checks.error} retry={() => void checks.refetch()} />;

  const go = (i: number) => {
    const one = list[i];
    if (one) start.mutate(one.id, { onSuccess: () => setAt(i) });
  };
  const now = list[at];
  if (now)
    return (
      <Going
        key={`${now.id}-${start.submittedAt}`}
        job={now}
        place={list.length > 1 ? `${at + 1} of ${list.length}` : ""}
        busy={start.isPending}
        failed={start.error}
        again={() => go(at)}
        next={at + 1 < list.length ? () => go(at + 1) : undefined}
      />
    );
  const theirs = checks.data?.by_hand ?? [];
  const own = theirs.length ? (
    <Card>
      <T kind="strong">{BY_HAND.title}</T>
      <T kind="small">{BY_HAND.line}</T>
      {theirs.map((a) => (
        <View key={a.id} style={{ paddingVertical: 6 }}>
          <T kind="strong">{a.posting.title}</T>
          <T kind="small">{a.posting.company}</T>
          <Button
            kind="soft"
            label={`Open ${a.posting.company}`}
            onPress={() => router.push(`/application/${a.id}` as never)}
          />
        </View>
      ))}
    </Card>
  ) : null;
  if (!list.length)
    return (
      <Screen footer={<Button label="Done" onPress={() => router.back()} />}>
        {own ?? <T>Nothing is waiting for a check.</T>}
      </Screen>
    );
  return (
    <Screen
      footer={
        checks.data?.blocked ? undefined : (
          <Button label="Start" busy={start.isPending} onPress={() => go(0)} />
        )
      }
    >
      <T kind="title">{checksLine(list.length)}</T>
      <T>We fill in each form, you pass the check, and it goes.</T>
      {checks.data?.uses_tomorrow ? <T kind="small">{TOMORROW}</T> : null}
      {checks.data?.blocked ? <Note>{checks.data.blocked}</Note> : null}
      <Card>
        {list.map((a) => (
          <View key={a.id} style={{ paddingVertical: 6 }}>
            <T kind="strong">{a.posting.title}</T>
            <T kind="small">{a.posting.company}</T>
          </View>
        ))}
      </Card>
      {own}
      <Fail error={start.error} />
    </Screen>
  );
}

const NEXT_MS = 2500;

function Going({
  job,
  place,
  busy,
  failed,
  again,
  next,
}: {
  job: AAApplication;
  place: string;
  busy: boolean;
  failed: unknown;
  again: () => void;
  next?: () => void;
}) {
  const router = useRouter();
  const { data: a, isFetching, error } = useApplication(job.id);
  const give = useChange((v: { what: string; body?: unknown }) =>
    aa.application(job.id, v.what, v.body),
  );
  const [missed, setMissed] = useState<unknown>(null);
  const [moved, setMoved] = useState(false);
  const said = a ? stepOf(a) : "opening";
  // what was read before it was started says nothing yet
  const step = said === "back" && isFetching ? "opening" : said;
  const onward = step === "sent" && !!next && !moved;
  useEffect(() => {
    if (!onward) return;
    const t = setTimeout(() => {
      setMoved(true);
      next?.();
    }, NEXT_MS);
    return () => clearTimeout(t);
  }, [onward, next]);
  const over = step === "sent" || step === "unsure" || step === "back";
  return (
    <Screen>
      <Card>
        {place ? <T kind="small">{place}</T> : null}
        <T kind="strong">{job.posting.title}</T>
        <T kind="small">{job.posting.company}</T>
        <T accessibilityLiveRegion="polite">{SAYS[step]}</T>
      </Card>
      {step === "code" && a ? (
        <CodeCard a={a} busy={give.isPending} act={(what, body) => give.mutate({ what, body })} />
      ) : null}
      {!over && step !== "code" ? (
        <LiveCheck
          company={job.posting.company}
          onTap={
            step === "check"
              ? (t) => {
                  setMissed(null);
                  aa.application(job.id, "tap", t).catch(setMissed);
                }
              : undefined
          }
        />
      ) : null}
      {step === "back" && a?.quick_check ? (
        <Button label="Try again" busy={busy} onPress={again} />
      ) : null}
      {step === "back" ? (
        <Button
          kind="soft"
          label="Other ways to finish"
          onPress={() => router.push(`/application/${job.id}` as never)}
        />
      ) : null}
      {over && next ? (
        <Button
          kind="soft"
          label="Next one"
          busy={busy}
          onPress={() => {
            setMoved(true);
            next();
          }}
        />
      ) : null}
      {over && !next ? <Button kind="soft" label="Done" onPress={() => router.back()} /> : null}
      <Fail error={error ?? missed ?? give.error ?? failed} />
    </Screen>
  );
}
