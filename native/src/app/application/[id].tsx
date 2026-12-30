import type { LucideIcon } from "lucide-react-native";
import * as Clipboard from "expo-clipboard";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Image, Text, View } from "react-native";

import { BY_HAND } from "@web/features/autoapply/checks";
import { type Ask, answered } from "@web/features/autoapply/ask";

import { API_URL } from "@/lib/api";
import { openPage } from "@/lib/browser";
import { aa, useApplication, useChange, useChoose, useDashboard, useSave } from "@/lib/data";
import { salary, when, words } from "@/lib/format";
import { token } from "@/lib/session";
import { AnswerBox, Beside } from "@/ui/AnswerBox";
import { CodeCard } from "@/ui/CodeCard";
import { Bookmark, Briefcase, Building, MapPin, Money } from "@/ui/icons";
import { Status, Tile } from "@/ui/JobCard";
import {
  Button,
  Card,
  Fail,
  Fold,
  Note,
  Round,
  Screen,
  T,
  Toggle,
  Waiting,
  s,
  useConfirm,
} from "@/ui/kit";
import { LockedLink } from "@/ui/Offer";
import { c, f } from "@/ui/theme";

type Need = Ask & {
  kind: string;
  field: string;
  question: string;
  reason: string;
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

function Question({ need, act, busy }: { need: Need; act: Act; busy: boolean }) {
  const [value, setValue] = useState("");
  const [reuse, setReuse] = useState(false);
  const asks = need.kind === "answer" || need.kind === "declaration";
  return (
    <View style={{ gap: 10 }}>
      <T kind="strong">{need.question}</T>
      <T kind="small">{need.reason}</T>
      {asks ? (
        <>
          <Beside q={need} />
          <AnswerBox q={need} value={value} onChange={setValue} />
          {need.kind === "answer" ? (
            <Toggle label="Use this answer next time" value={reuse} onChange={setReuse} />
          ) : null}
          <Button
            label="Save and continue"
            busy={busy}
            disabled={!answered(need, value)}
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

const Line = ({ icon: Glyph, name, value }: { icon: LucideIcon; name: string; value: string }) =>
  value ? (
    <View style={[s.row, { gap: 10 }]}>
      <Glyph size={19} strokeWidth={1.7} color={c.ink} />
      <T kind="small" style={{ flex: 1 }}>
        {name}: <Text style={{ color: c.ink, fontFamily: f.medium }}>{value}</Text>
      </T>
    </View>
  ) : null;

/** What the employer's page showed just after we pressed send. Loaded only when asked for. */
function PagePicture({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!open)
    return (
      <Button
        kind="soft"
        label="See the employer's page after sending"
        onPress={() => setOpen(true)}
      />
    );
  if (failed) return <Note tone="muted">The picture could not be loaded.</Note>;
  return (
    <Image
      accessibilityLabel="The employer's page just after we sent your application"
      source={{
        uri: `${API_URL}/api/autoapply/applications/${id}/page.jpg`,
        headers: { "x-client": "app", authorization: `Bearer ${token() ?? ""}` },
      }}
      onError={() => setFailed(true)}
      resizeMode="contain"
      style={{ width: "100%", height: 460, borderRadius: 16, backgroundColor: c.soft }}
    />
  );
}

export default function Application() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useApplication(id);
  const change = useChange((v: { what: string; body?: unknown }) =>
    aa.application(id, v.what, v.body),
  );
  const save = useSave();
  const choose = useChoose();
  const router = useRouter();
  const choosing = !!useDashboard().data?.to_choose;
  const { ask, dialog } = useConfirm();
  if (!q.data) return <Waiting error={q.error} retry={() => void q.refetch()} />;
  const a = q.data;
  const act: Act = (what, body) => change.mutate({ what, body });
  const pack = a.package as Pack | null;
  const rules = (a.match as { rules?: Rule[] }).rules ?? [];
  const proof = a.proof as Proof | null;
  const url = a.posting.application_url;
  const pay = salary(a.posting);
  const sent = ["submitted", "sent_email"].includes(a.status);
  const unsure = a.status === "confirmation_pending";
  const skip = () => ask("Skip this role?", "We will not apply to it.", "Skip", () => act("skip"));
  const decide = (choice: "apply" | "pass") =>
    choose.mutate({ a, choice }, { onSuccess: () => router.back() });
  return (
    <Screen
      sheet
      refresh={() => q.refetch()}
      footer={
        choosing && a.status === "eligible" && !a.picked ? (
          <View style={[s.row, { gap: 12 }]}>
            <Button
              kind="soft"
              label="Pass"
              disabled={choose.isPending}
              onPress={() => decide("pass")}
            />
            <View style={{ flex: 1 }}>
              <Button label="Apply" busy={choose.isPending} onPress={() => decide("apply")} />
            </View>
          </View>
        ) : null
      }
    >
      <View style={s.row}>
        <T kind="head" style={{ flex: 1 }}>
          Job details
        </T>
        <Round
          flat
          icon={Bookmark}
          filled={a.saved}
          label={a.saved ? "Remove from saved" : "Save this job"}
          onPress={() => save.mutate({ id: a.id, saved: !a.saved })}
        />
      </View>
      <View style={[s.row, { alignItems: "flex-start" }]}>
        <T kind="title" style={{ flex: 1 }}>
          {a.posting.title}
        </T>
        <Tile company={a.posting.company} size={52} />
      </View>
      <Status a={a} />
      <View style={{ gap: 8 }}>
        <Line icon={Building} name="Company" value={a.posting.company} />
        <Line
          icon={Briefcase}
          name="Employment"
          value={[a.posting.contract, a.posting.seniority]
            .filter((x): x is string => !!x)
            .map(words)
            .join(" · ")}
        />
        <Line
          icon={MapPin}
          name="Location"
          value={[a.posting.region, a.posting.arrangement && words(a.posting.arrangement)]
            .filter(Boolean)
            .join(" · ")}
        />
        <Line
          icon={Money}
          name="Salary"
          value={pay ? pay.filter(Boolean).join(" / ") : "Not listed"}
        />
      </View>
      {a.skip_reason ? <Note tone="muted">{a.skip_reason}</Note> : null}
      <Fail error={change.error ?? choose.error} />

      {proof ? (
        <Card outline title="Proof it was delivered">
          <T>{proof.summary}</T>
          {proof.evidence ? <T kind="small">“{proof.evidence}”</T> : null}
          <T kind="small">
            {[proof.reference && `Reference ${proof.reference}`, when(proof.at)]
              .filter(Boolean)
              .join(" · ")}
          </T>
        </Card>
      ) : null}

      {a.page_picture ? <PagePicture id={a.id} /> : null}

      <CodeCard a={a} act={act} busy={change.isPending} />

      {a.needs_input.some((n) => n.kind !== "code") ? (
        <Card outline title="Needs you">
          {(a.needs_input as Need[]).map((n) => (
            <Question key={`${n.kind}-${n.field}`} need={n} act={act} busy={change.isPending} />
          ))}
          {a.status === "needs_input" || a.status === "needs_answer" ? (
            <Button kind="plain" label="Skip this role" onPress={skip} />
          ) : null}
        </Card>
      ) : null}

      {a.locked ? <LockedLink why={a.locked} /> : null}

      {(a.status === "apply_yourself" || a.waits_for_check) && pack && url ? (
        <Card
          outline
          title={
            a.waits_for_check || a.can_finish_there
              ? "Needs you for a moment"
              : "Apply on the employer's site"
          }
        >
          <T kind="small">
            {a.waits_for_check
              ? "The employer's site wants a person to pass a quick check. We fill in the form, you tap the check, and it goes. Nothing has been sent yet."
              : a.by_hand
                ? BY_HAND.one
                : a.quick_check
                  ? "The employer's site wants a person to pass a quick check. We fill in the form, you tap the check, and it goes. Nothing has been sent yet."
                  : "We cannot fill in this site's form, so nothing has been sent. Everything is ready for you to paste."}
          </T>
          {a.quick_check ? (
            <Button
              label="Do the quick check"
              onPress={() => router.push(`/checks?job=${a.id}` as never)}
            />
          ) : null}
          {a.can_finish_there ? (
            <Button
              kind="soft"
              label="Finish on my computer"
              busy={change.isPending}
              onPress={() => act("computer")}
            />
          ) : null}
          <Button
            kind={a.quick_check ? "soft" : undefined}
            label="Open the application"
            onPress={() => void openPage(url)}
          />
          <Button
            kind="soft"
            label="Copy my CV text"
            onPress={() => void Clipboard.setStringAsync(pack.cv.submitted_text)}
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
        <Button kind="soft" label="Open the job" onPress={() => void openPage(url)} />
      ) : null}

      {a.status === "failed" || a.status === "skipped" ? (
        <Button
          label={a.status === "failed" ? "Try again" : "Check this role again"}
          busy={change.isPending}
          onPress={() => act("retry")}
        />
      ) : null}

      {a.description ? (
        <Fold title="About the role">
          <T kind="small" selectable style={{ lineHeight: 23 }}>
            {a.description}
          </T>
        </Fold>
      ) : null}

      {rules.length > 0 ? (
        <Fold title={a.status === "skipped" ? "How it compared" : "Why it matched"}>
          {rules.map((r) => (
            <T key={r.key} kind="small">
              {r.status === "pass" ? "Met" : r.status === "fail" ? "Not met" : "Not clear"}
              {" · "}
              {r.label}
              {r.required ? " (must)" : ""}: {r.evidence}
            </T>
          ))}
        </Fold>
      ) : null}

      {pack ? (
        <Fold title={sent ? "What was sent" : unsure ? "What we filled in" : "What is ready"}>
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
        </Fold>
      ) : null}

      <Fold open={false} title="History">
        {a.history.map((h, i) => (
          <T key={i} kind="small">
            {when(h.created_at)} · {h.kind.replace(/_/g, " ")}
          </T>
        ))}
      </Fold>
      {dialog}
    </Screen>
  );
}
