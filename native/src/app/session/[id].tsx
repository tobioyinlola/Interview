import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Share as Sheet, View } from "react-native";

import type { Score, SuggestionRecord } from "@web/api/types";
import { formatDuration, formatWhen } from "@web/features/review/format";
import { savedAnswer } from "@web/features/session/answerText";

import { client, useChange } from "@/lib/data";
import { interviews, useSession } from "@/lib/interviews";
import { Answer } from "@/ui/Answer";
import { Tag } from "@/ui/JobCard";
import { ThumbsDown, ThumbsUp } from "@/ui/icons";
import { Bar, Button, Card, Fail, Fold, Note, Screen, T, Waiting, s, useConfirm } from "@/ui/kit";
import { c } from "@/ui/theme";

const PARTS = [
  ["structure", "Structure"],
  ["specificity", "Detail"],
  ["impact", "Impact"],
  ["relevance", "Relevance"],
  ["pace", "Pace"],
] as const;

const Scored = ({ x }: { x: Score }) => (
  <Card>
    <View style={[s.row, { alignItems: "flex-start" }]}>
      <T kind="strong" style={{ flex: 1 }}>
        {x.question_text}
      </T>
      <T kind="hero" accessibilityLabel={`${x.overall} out of 100`}>
        {x.overall}
      </T>
    </View>
    {PARTS.map(([k, label]) => (
      <View key={k} style={s.row}>
        <T kind="small" style={{ width: 78 }}>
          {label}
        </T>
        <View style={{ flex: 1 }}>
          <Bar value={x[k] / 100} label={label} />
        </View>
      </View>
    ))}
    {x.fixes.map((fix) => (
      <T key={fix} kind="small" style={{ color: c.ink }}>
        • {fix}
      </T>
    ))}
    <Fold title="What you said" open={false}>
      <T kind="small" selectable>
        {x.answer_text}
      </T>
    </Fold>
  </Card>
);

function Suggested({ x }: { x: SuggestionRecord }) {
  const { answer, sources } = savedAnswer(x.output_text);
  return (
    <View style={{ gap: 10, backgroundColor: c.soft, borderRadius: 20, padding: 16 }}>
      <Answer text={answer || "No answer was written for this."} />
      {sources.length || x.feedback ? (
        <View style={[s.wrap, { alignItems: "center" }]}>
          {sources.map((src) => (
            <Tag key={src}>{src}</Tag>
          ))}
          {x.feedback === "up" ? (
            <ThumbsUp size={17} color={c.muted} accessibilityLabel="You found this useful" />
          ) : x.feedback === "down" ? (
            <ThumbsDown
              size={17}
              color={c.muted}
              accessibilityLabel="You did not find this useful"
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** One finished interview: scores, what was missing, and everything that was said. */
export default function Review() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const q = useSession(id);
  const score = useChange(() => interviews.score(id), ["session"]);
  const share = useChange(
    async () => void (await Sheet.share({ message: await interviews.transcript(id) })),
    [],
  );
  const remove = useChange(() => interviews.remove(id), ["sessions"]);
  const { ask, dialog } = useConfirm();
  if (!q.data) return <Waiting error={q.error} retry={() => void q.refetch()} />;
  const d = q.data;
  const over = d.status !== "active";
  const scoring = d.scoring_status === "running";
  const answerTo = (utterance: string, text: string) =>
    d.suggestions.find((x) => x.utterance_id === utterance) ??
    d.suggestions.find((x) => x.utterance_id === null && x.question_text === text);
  const typed = d.suggestions.filter(
    (x) => x.utterance_id === null && !d.utterances.some((u) => u.text === x.question_text),
  );
  const seconds = d.ended_at
    ? Math.round((Date.parse(d.ended_at) - Date.parse(d.started_at)) / 1000)
    : null;
  return (
    <Screen refresh={() => client.invalidateQueries({ queryKey: ["session", id] })}>
      <Stack.Screen options={{ title: "Review" }} />
      <T kind="small">
        {formatWhen(d.started_at)} · {formatDuration(seconds)}
      </T>

      {!over ? (
        <Button label="Back to the interview" onPress={() => router.replace(`/live/${id}`)} />
      ) : d.scores.length === 0 ? (
        <Button
          label="Score my answers"
          busy={scoring || score.isPending}
          onPress={() => score.mutate(undefined)}
        />
      ) : null}
      {scoring ? <T kind="small">Scoring. You can leave and come back.</T> : null}
      {d.scoring_status === "failed" ? (
        <Note tone="bad">{d.scoring_error ?? "Scoring did not finish. Try again."}</Note>
      ) : null}
      {d.scoring_status === "ready" && !d.scores.length ? (
        <Note>Your own voice was not recorded separately, so there is nothing to score.</Note>
      ) : null}
      <Fail error={score.error ?? share.error ?? remove.error} />
      {d.scores.map((x) => (
        <Scored key={x.id} x={x} />
      ))}
      {d.scores.length ? (
        <Button
          kind="soft"
          label="Score again"
          busy={scoring || score.isPending}
          onPress={() => score.mutate(undefined)}
        />
      ) : null}

      {d.gaps.length ? <T kind="head">Worth adding</T> : null}
      {d.gaps.map((g) => (
        <Card key={g.kind + g.type}>
          <T kind="strong">
            {g.kind === "experience" ? `A story for ${g.type} questions` : "More about the company"}
          </T>
          {g.questions.map((question) => (
            <T key={question} kind="small">
              “{question}”
            </T>
          ))}
          <T kind="small" style={{ color: c.ink }}>
            {g.hint}
          </T>
          <Button
            kind="soft"
            label={g.kind === "experience" ? "Open your CV" : "Open companies"}
            onPress={() => router.push(g.kind === "experience" ? "/cv" : "/companies")}
          />
        </Card>
      ))}

      {d.utterances.length || typed.length ? <T kind="head">Transcript</T> : null}
      {d.utterances.map((u) => {
        const x = answerTo(u.id, u.text);
        return (
          <Card key={u.id}>
            <T kind="small">{u.speaker === "you" ? "You" : "Them"}</T>
            <T selectable>{u.text}</T>
            {x ? <Suggested x={x} /> : null}
          </Card>
        );
      })}
      {typed.map((x) => (
        <Card key={x.id}>
          <T kind="small">Typed</T>
          <T selectable>{x.question_text}</T>
          <Suggested x={x} />
        </Card>
      ))}
      {d.utterances.length || typed.length ? (
        <Button
          kind="soft"
          label="Share transcript"
          busy={share.isPending}
          onPress={() => share.mutate(undefined)}
        />
      ) : null}
      <Button
        kind="danger"
        label="Delete"
        busy={remove.isPending}
        onPress={() =>
          ask(
            "Delete this interview?",
            "The transcript, answers and scores go too.",
            "Delete",
            () => remove.mutate(undefined, { onSuccess: () => router.back() }),
          )
        }
      />
      {dialog}
    </Screen>
  );
}
