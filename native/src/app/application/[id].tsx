import * as Clipboard from "expo-clipboard";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { openPage } from "@/lib/browser";
import { aa, useApplication, useChange } from "@/lib/data";
import { STAGE, STATUS, when } from "@/lib/format";
import {
  Button,
  Card,
  Chip,
  Fail,
  Field,
  Note,
  Pill,
  Screen,
  T,
  Toggle,
  type Tone,
  Waiting,
  s,
  useConfirm,
} from "@/ui/kit";

type Need = {
  kind: string;
  field: string;
  question: string;
  reason: string;
  options?: string[];
};
type Rule = {
  key: string;
  label: string;
  required: boolean;
  status: string;
  evidence: string;
};
type Pack = {
  cv: { submitted_text: string };
  cover_text: string;
  answers: Record<string, { value: string; source: string }>;
  destination: { channel: string; to?: string };
};
type Proof = {
  summary: string;
  evidence?: string;
  reference?: string | null;
  at?: string | null;
};
type Act = (what: string, body?: unknown) => void;

function Question({
  need,
  act,
  busy,
}: {
  need: Need;
  act: Act;
  busy: boolean;
}) {
  const [value, setValue] = useState("");
  const [reuse, setReuse] = useState(false);
  const asks = need.kind === "answer" || need.kind === "declaration";
  return (
    <View style={{ gap: 10 }}>
      <T kind="strong">{need.question}</T>
      <T kind="small">{need.reason}</T>
      {asks ? (
        <>
          {need.options?.length ? (
            <View style={s.wrap}>
              {need.options.map((o) => (
                <Chip
                  key={o}
                  label={o}
                  on={value === o}
                  onPress={() => setValue(o)}
                />
              ))}
            </View>
          ) : (
            <Field
              label="Your answer"
              value={value}
              onChangeText={setValue}
              maxLength={2000}
            />
          )}
          {need.kind === "answer" ? (
            <Toggle
              label="Use this answer next time"
              value={reuse}
              onChange={setReuse}
            />
          ) : null}
          <Button
            label="Save and continue"
            busy={busy}
            disabled={!value.trim()}
            onPress={() =>
              act("answer", {
                field: need.field,
                value: value.trim(),
                save_for_reuse: reuse,
              })
            }
          />
        </>
      ) : null}
      {need.kind === "rule" || need.kind === "duplicate" ? (
        <Button
          kind="soft"
          busy={busy}
          label={
            need.kind === "duplicate"
              ? "It is a different job. Go ahead"
              : "I have checked. Go ahead"
          }
          onPress={() => act("approve", { rule: need.field })}
        />
      ) : null}
      {need.kind === "confirm" ? (
        <>
          <Button
            kind="soft"
            busy={busy}
            label="Yes, it went through"
            onPress={() => act("resolve", { sent: true })}
          />
          <Button
            kind="soft"
            busy={busy}
            label="No, send it again"
            onPress={() => act("resolve", { sent: false })}
          />
        </>
      ) : null}
    </View>
  );
}

function More({ title, text }: { title: string; text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Button
        kind="plain"
        label={open ? `Hide ${title}` : `Show ${title}`}
        onPress={() => setOpen(!open)}
      />
      {open ? (
        <T kind="small" selectable>
          {text}
        </T>
      ) : null}
    </View>
  );
}

export default function Application() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useApplication(id);
  const change = useChange((v: { what: string; body?: unknown }) =>
    aa.application(id, v.what, v.body),
  );
  const { ask, dialog } = useConfirm();
  if (!q.data)
    return <Waiting error={q.error} retry={() => void q.refetch()} />;
  const a = q.data;
  const act: Act = (what, body) => change.mutate({ what, body });
  const st = STATUS[a.status] ?? { label: a.status, tone: "muted" };
  const pack = a.package as Pack | null;
  const rules = (a.match as { rules?: Rule[] }).rules ?? [];
  const proof = a.proof as Proof | null;
  const url = a.posting.application_url;
  const sent = ["submitted", "sent_email", "confirmation_pending"].includes(
    a.status,
  );
  const skip = () =>
    ask("Skip this role?", "We will not apply to it.", "Skip", () =>
      act("skip"),
    );
  return (
    <Screen refresh={() => q.refetch()}>
      <View style={{ gap: 6 }}>
        <T kind="title">{a.posting.title}</T>
        <T>
          {a.posting.company}
          {a.posting.region ? ` · ${a.posting.region}` : ""}
        </T>
        <View style={s.wrap}>
          <Pill tone={st.tone as Tone}>{st.label}</Pill>
          {a.recruiting_stage ? (
            <Pill tone="info">
              {STAGE[a.recruiting_stage] ?? a.recruiting_stage}
            </Pill>
          ) : null}
        </View>
      </View>
      {a.skip_reason ? <Note tone="muted">{a.skip_reason}</Note> : null}
      <Fail error={change.error} />

      {proof ? (
        <Card title="Proof it was delivered">
          <T>{proof.summary}</T>
          {proof.evidence ? <T kind="small">“{proof.evidence}”</T> : null}
          <T kind="small">
            {[proof.reference && `Reference ${proof.reference}`, when(proof.at)]
              .filter(Boolean)
              .join(" · ")}
          </T>
        </Card>
      ) : null}

      {a.needs_input.length > 0 ? (
        <Card title="Needs you">
          {(a.needs_input as Need[]).map((n) => (
            <Question
              key={`${n.kind}-${n.field}`}
              need={n}
              act={act}
              busy={change.isPending}
            />
          ))}
          {a.status === "needs_input" ? (
            <Button kind="plain" label="Skip this role" onPress={skip} />
          ) : null}
        </Card>
      ) : null}

      {a.status === "apply_yourself" && pack && url ? (
        <Card title="Apply on the employer's site">
          <T kind="small">
            We cannot fill in this site&apos;s form, so nothing has been sent.
            Everything is ready for you to paste.
          </T>
          <Button
            label="Open the application"
            onPress={() => void openPage(url)}
          />
          <Button
            kind="soft"
            label="Copy my CV text"
            onPress={() =>
              void Clipboard.setStringAsync(pack.cv.submitted_text)
            }
          />
          <Button
            kind="soft"
            label="Copy the note"
            onPress={() => void Clipboard.setStringAsync(pack.cover_text)}
          />
          <Button
            kind="soft"
            label="I've applied"
            busy={change.isPending}
            onPress={() => act("applied")}
          />
          <Button kind="plain" label="Skip this role" onPress={skip} />
        </Card>
      ) : url ? (
        <Button
          kind="soft"
          label="Open the job"
          onPress={() => void openPage(url)}
        />
      ) : null}

      {a.status === "failed" || a.status === "skipped" ? (
        <Button
          label={a.status === "failed" ? "Try again" : "Check this role again"}
          busy={change.isPending}
          onPress={() => act("retry")}
        />
      ) : null}

      {rules.length > 0 ? (
        <Card
          title={a.status === "skipped" ? "How it compared" : "Why it matched"}
        >
          {rules.map((r) => (
            <T key={r.key} kind="small">
              {r.status === "pass"
                ? "Met"
                : r.status === "fail"
                  ? "Not met"
                  : "Not clear"}
              {" · "}
              {r.label}
              {r.required ? " (must)" : ""}: {r.evidence}
            </T>
          ))}
        </Card>
      ) : null}

      {pack ? (
        <Card title={sent ? "What was sent" : "What is ready"}>
          <T kind="small">
            {pack.destination.channel === "form"
              ? "By the employer's form"
              : pack.destination.channel === "manual"
                ? "For you to submit"
                : `By email to ${pack.destination.to}`}
          </T>
          <More title="the CV" text={pack.cv.submitted_text} />
          <More title="the note" text={pack.cover_text} />
          {Object.keys(pack.answers).length > 0 ? (
            <More
              title="the answers"
              text={Object.entries(pack.answers)
                .map(([k, v]) => `${k.replace(/_/g, " ")}: ${v.value}`)
                .join("\n")}
            />
          ) : null}
        </Card>
      ) : null}

      <Card title="History">
        {a.history.map((h, i) => (
          <T key={i} kind="small">
            {when(h.created_at)} · {h.kind.replace(/_/g, " ")}
          </T>
        ))}
      </Card>
      {dialog}
    </Screen>
  );
}
