import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { ROLES } from "@web/data/roles";
import { type Intro, type IntroDraft, SENT_STATE, day } from "@web/features/founder/words";
import { REGIONS } from "@web/features/startups/outreach";

import { ApiError } from "@/lib/api";
import { openPage } from "@/lib/browser";
import { client, useChange } from "@/lib/data";
import { intro, useIntro } from "@/lib/outreach";
import { CvCard } from "@/ui/CvCard";
import { Tile } from "@/ui/JobCard";
import { Links } from "@/ui/Links";
import { PickMany } from "@/ui/PickMany";
import { Button, Card, Chip, Fail, Field, Fold, Note, Pill, Screen, T, Waiting, s } from "@/ui/kit";

const PLACES = [
  { id: "", label: "Anywhere" },
  ...REGIONS.map((r) => ({ id: r.id, label: r.label.split(" (")[0] })),
];
const keep = (now: Intro) => client.setQueryData(["intro"], now);

/** Say the role; a startup that fits is found and the message written. */
function Choose({ now, done }: { now: Intro; done: () => void }) {
  const [role, setRole] = useState(now.role);
  const [place, setPlace] = useState("");
  const draft = useChange(intro.draft);
  return (
    <>
      {now.has_cv ? null : <CvCard />}
      <Card>
        <PickMany
          own
          label="Role you want"
          values={role ? [role] : []}
          options={ROLES}
          onChange={(v) => setRole(v.at(-1) ?? "")}
        />
        <View style={s.wrap}>
          {PLACES.map((p) => (
            <Chip key={p.id} label={p.label} on={p.id === place} onPress={() => setPlace(p.id)} />
          ))}
        </View>
      </Card>
      <Fail error={draft.error} />
      {now.drafts_left < 1 ? <Note>That is all the matches for this week.</Note> : null}
      <Button
        label={draft.isPending ? "Writing your message" : "Write my message"}
        busy={draft.isPending}
        disabled={!now.has_cv || role.trim().length < 2 || now.drafts_left < 1}
        onPress={() =>
          draft.mutate(
            { role: role.trim(), regions: place ? [place] : [], another: !!now.draft },
            {
              onSuccess: (next) => {
                keep(next);
                done();
              },
            },
          )
        }
      />
      {now.draft ? <Button kind="soft" label="Keep this one" onPress={done} /> : null}
    </>
  );
}

function Draft({
  now,
  d,
  change,
  gone,
}: {
  now: Intro;
  d: IntroDraft;
  change: () => void;
  gone: (why: string) => void; // that startup can no longer be written to
}) {
  const router = useRouter();
  const [subject, setSubject] = useState(d.subject);
  const [body, setBody] = useState(d.body);
  const edit = { subject, body };
  const send = useChange(() => intro.send(d.id, edit), ["intro"]);
  const save = useChange(() => intro.save(d.id, edit), []);
  const ready = !!subject.trim() && !!body.trim();
  return (
    <>
      <Card>
        <View style={s.row}>
          <Tile company={d.startup} />
          <View style={{ flex: 1 }}>
            <T
              kind="head"
              accessibilityRole="link"
              numberOfLines={1}
              onPress={() => void openPage(d.website)}
            >
              {d.startup}
            </T>
            <T kind="small" numberOfLines={3}>
              {d.one_liner}
            </T>
          </View>
        </View>
        <T kind="small">{d.opening ? `Open role: ${d.opening}` : (d.why[0] ?? d.country)}</T>
        <Button kind="soft" label="Someone else" disabled={send.isPending} onPress={change} />
      </Card>
      <T kind="small">To {d.to}</T>
      <Field label="Subject" maxLength={300} value={subject} onChangeText={setSubject} />
      <Field label="Message" multiline maxLength={4000} value={body} onChangeText={setBody} />
      <Fail error={send.error ?? save.error} />
      {d.reason && !send.error ? <Note tone="warn">{d.reason}</Note> : null}
      {now.mailbox ? (
        <>
          <Button
            label="Send"
            busy={send.isPending}
            disabled={!ready}
            onPress={() =>
              send.mutate(undefined, {
                onSuccess: keep,
                onError: (e) => {
                  if (e instanceof ApiError && e.code === "resting") gone(e.message);
                },
              })
            }
          />
          <T kind="small" style={{ textAlign: "center" }}>
            From {now.mailbox}, with your CV
          </T>
        </>
      ) : (
        // connecting is a trip to another screen: their wording is saved first
        <Button
          label="Connect your email to send"
          busy={save.isPending}
          disabled={!ready}
          onPress={() =>
            save.mutate(undefined, {
              onSuccess: (next) => {
                keep(next);
                router.push("/email");
              },
            })
          }
        />
      )}
    </>
  );
}

/** Reach a founder: one free introduction a week, read and sent by the person. */
export default function Founder() {
  const q = useIntro();
  const [choosing, setChoosing] = useState(false);
  const [lost, setLost] = useState("");
  if (q.error instanceof ApiError && [403, 404].includes(q.error.status))
    return (
      <Screen>
        <Note>This is not open yet. Check back soon.</Note>
      </Screen>
    );
  if (!q.data) return <Waiting error={q.error} retry={() => void q.refetch()} />;
  const now = q.data;
  const d = now.draft;
  return (
    <Screen refresh={() => client.invalidateQueries({ queryKey: ["intro"] })}>
      {d?.status === "sending" ? (
        <Note>Your message to {d.startup} is on its way.</Note>
      ) : d && !choosing ? (
        <Draft
          key={d.id}
          now={now}
          d={d}
          change={() => setChoosing(true)}
          gone={(why) => {
            setLost(why);
            void client.invalidateQueries({ queryKey: ["intro"] });
          }}
        />
      ) : now.next_at ? (
        <Note tone="good">Your next one opens {day(now.next_at)}.</Note>
      ) : (
        <>
          {lost && !d ? <Note tone="warn">{lost}</Note> : null}
          <Choose now={now} done={() => setChoosing(false)} />
        </>
      )}
      {now.sent.map((t) => (
        <Card key={t.id}>
          <View style={s.row}>
            <Tile company={t.startup} />
            <View style={{ flex: 1 }}>
              <T kind="strong" numberOfLines={1}>
                {t.startup}
              </T>
              <T kind="small" numberOfLines={1}>
                {t.to}
              </T>
            </View>
            <Pill tone={t.state === "replied" ? "good" : "muted"}>
              {SENT_STATE[t.state] ?? t.state}
            </Pill>
          </View>
          <Fold title={t.subject}>
            <T kind="small">
              {t.address}, {day(t.sent_at)}
            </T>
            <Links>{t.body}</Links>
          </Fold>
        </Card>
      ))}
    </Screen>
  );
}
