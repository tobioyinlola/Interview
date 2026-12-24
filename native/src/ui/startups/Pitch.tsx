import { useState } from "react";
import { View } from "react-native";

import { STATUS, followLine, stamp } from "@web/features/startups/outreach";

import { openPage } from "@/lib/browser";
import { useChange } from "@/lib/data";
import { type HuntTarget, hunt, useDelivery } from "@/lib/outreach";
import { Tile } from "../JobCard";
import { Links } from "../Links";
import { Button, Card, Fail, Field, Fold, Pill, T, type Tone, s } from "../kit";
import { c } from "../theme";

/** "Sending soon" only while nothing is in the way; otherwise it says so instead of promising. */
export function State({ t }: { t: HuntTarget }) {
  const held = t.status === "approved" && !!useDelivery().data?.blockers.length;
  return (
    <Pill tone={held ? "warn" : t.status === "replied" ? "good" : "muted"}>
      {held ? "Held back" : (STATUS[t.status] ?? t.status)}
    </Pill>
  );
}

function Openings({ t }: { t: HuntTarget }) {
  const add = useChange(hunt.addJob);
  const [added, setAdded] = useState<string[]>([]);
  if (!t.openings.length)
    return t.careers_url ? (
      <Button kind="soft" label="Careers page" onPress={() => void openPage(t.careers_url!)} />
    ) : null;
  return (
    <>
      {t.openings.map((o) => (
        <View key={o.url + o.title} style={[s.row, { gap: 8 }]}>
          <View style={{ flex: 1 }}>
            <T
              kind="strong"
              accessibilityRole="link"
              numberOfLines={2}
              onPress={() => void openPage(o.url)}
            >
              {o.title}
            </T>
            <T kind="small">Open role</T>
          </View>
          <Button
            kind="soft"
            label={added.includes(o.url) ? "Added" : "Auto-Apply"}
            disabled={added.includes(o.url)}
            busy={add.isPending && add.variables === o.url}
            onPress={() => add.mutate(o.url, { onSuccess: () => setAdded([...added, o.url]) })}
          />
        </View>
      ))}
      <Fail error={add.error} />
    </>
  );
}

const Note = ({ t }: { t: HuntTarget }) => (
  <View style={{ backgroundColor: c.soft, borderRadius: 20, padding: 16, gap: 6 }}>
    <T kind="strong">{t.subject}</T>
    <Links style={{ color: c.ink }}>{t.body.trim()}</Links>
  </View>
);

/** One startup waiting for a yes: who they are, their open roles, and the email that would go. */
export function PitchCard({ t }: { t: HuntTarget }) {
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState(t.subject);
  const [body, setBody] = useState(t.body);
  const act = useChange((what: "approve" | "skip") => hunt.act(t.id, what), ["hunt"]);
  const save = useChange(() => hunt.edit(t.id, { subject, body }), ["hunt"]);
  return (
    <Card>
      <View style={s.row}>
        <Tile company={t.startup} />
        <View style={{ flex: 1 }}>
          <T
            kind="head"
            accessibilityRole="link"
            numberOfLines={1}
            onPress={() => void openPage(t.website)}
          >
            {t.startup}
          </T>
          <T kind="small" numberOfLines={3}>
            {t.one_liner}
          </T>
        </View>
      </View>
      {t.reason ? <T kind="small">{t.reason}</T> : null}
      <Openings t={t} />
      {editing ? (
        <>
          <Field label="Subject" maxLength={300} value={subject} onChangeText={setSubject} />
          <Field label="Email" multiline maxLength={4000} value={body} onChangeText={setBody} />
          <Fail error={save.error} />
          <View style={[s.row, { gap: 8 }]}>
            <View style={{ flex: 1 }}>
              <Button
                label="Save"
                busy={save.isPending}
                disabled={!subject.trim() || !body.trim()}
                onPress={() => save.mutate(undefined, { onSuccess: () => setEditing(false) })}
              />
            </View>
            <Button kind="soft" label="Cancel" onPress={() => setEditing(false)} />
          </View>
        </>
      ) : (
        <>
          <Note t={t} />
          <T kind="small">
            To {t.contact}, with your CV.{" "}
            <T
              kind="small"
              accessibilityRole="link"
              style={{ textDecorationLine: "underline" }}
              onPress={() => void openPage(t.contact_source)}
            >
              Where we found it
            </T>
          </T>
          <Fail error={act.error} />
          <View style={[s.row, { gap: 8 }]}>
            <View style={{ flex: 1 }}>
              <Button
                label="Send"
                busy={act.isPending && act.variables === "approve"}
                disabled={act.isPending}
                onPress={() => act.mutate("approve")}
              />
            </View>
            <Button
              kind="soft"
              label="Edit"
              onPress={() => {
                // the note as it is now: it is written again when the emails change
                setSubject(t.subject);
                setBody(t.body);
                setEditing(true);
              }}
            />
            <Button
              kind="soft"
              label="Skip"
              disabled={act.isPending}
              onPress={() => act.mutate("skip")}
            />
          </View>
        </>
      )}
      {t.fit_reasons.length ? (
        <Fold title="Why it fits" open={false}>
          {t.fit_reasons.map((r) => (
            <T key={r} kind="small">
              • {r}
            </T>
          ))}
        </Fold>
      ) : null}
    </Card>
  );
}

const REPLY: Record<string, [string, Tone]> = {
  positive: ["Interested", "good"],
  neutral: ["Replied", "info"],
  negative: ["Not hiring", "muted"],
  optout: ["Asked you to stop", "bad"],
  bounce: ["Bounced", "bad"],
};

/** One startup already written to: both emails, when they went, and what came back. */
export function SentCard({
  first,
  follow,
  days,
  followOn,
}: {
  first: HuntTarget;
  follow?: HuntTarget;
  days: number;
  followOn: boolean;
}) {
  const answered = follow?.reply_kind ? follow : first;
  const reply = answered.reply_kind ? REPLY[answered.reply_kind] : null;
  return (
    <Card>
      <View style={s.row}>
        <Tile company={first.startup} size={42} />
        <View style={{ flex: 1 }}>
          <T kind="strong" numberOfLines={1}>
            {first.startup}
          </T>
          <T kind="small" numberOfLines={1}>
            {first.contact}
          </T>
        </View>
        {reply ? <Pill tone={reply[1]}>{reply[0]}</Pill> : <State t={follow ?? first} />}
      </View>
      <Fold title="Emails" open={false}>
        {first.reason ? <T kind="small">{first.reason}</T> : null}
        {reply && answered.replied_at ? (
          <T kind="small">
            {reply[0]} {stamp(answered.replied_at)}
          </T>
        ) : null}
        <T kind="small">First: {first.sent_at ? `sent ${stamp(first.sent_at)}` : "not sent yet"}</T>
        <Note t={first} />
        <T kind="small">Follow-up: {followLine(first, follow, days, followOn)}</T>
        {follow ? <Note t={follow} /> : null}
        <Openings t={first} />
      </Fold>
    </Card>
  );
}
