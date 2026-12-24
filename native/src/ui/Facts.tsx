import { useState } from "react";
import { View } from "react-native";

import { aa, useChange, useFacts } from "@/lib/data";
import { day } from "@/lib/format";
import { Button, Card, Fail, Field, Note, T, Waiting } from "./kit";

type Job = {
  title: string;
  company: string;
  start: string;
  end: string;
  summary: string;
};
type Data = {
  contact: Record<string, string>;
  links: string[];
  skills: string[];
  history: Job[];
  education: string[];
};

const split = (text: string, by: RegExp) =>
  text
    .split(by)
    .map((x) => x.trim())
    .filter(Boolean);

function Editor({
  initial,
  partial,
  done,
}: {
  initial: Data;
  partial: boolean;
  done: () => void;
}) {
  const save = useChange(aa.saveFacts);
  const [d, setD] = useState(initial);
  // lists are typed as text and only split when saved, so a comma or a new line can be typed
  const [text, setText] = useState({
    skills: initial.skills.join(", "),
    links: initial.links.join("\n"),
    education: initial.education.join("\n"),
  });
  const job = (i: number, patch: Partial<Job>) =>
    setD({
      ...d,
      history: d.history.map((j, n) => (n === i ? { ...j, ...patch } : j)),
    });
  return (
    <>
      {partial ? (
        <Note tone="warn">
          Our reader is busy, so we read only part of your CV. Add your work
          history yourself, or read it again in a few minutes.
        </Note>
      ) : null}
      <Card title="About you">
        {(
          [
            ["name", "Full name"],
            ["email", "Email address"],
            ["phone", "Phone number"],
            ["location", "Where you live"],
          ] as const
        ).map(([k, label]) => (
          <Field
            key={k}
            label={label}
            value={d.contact[k] ?? ""}
            autoCapitalize={k === "email" ? "none" : undefined}
            keyboardType={
              k === "email"
                ? "email-address"
                : k === "phone"
                  ? "phone-pad"
                  : undefined
            }
            onChangeText={(v) =>
              setD({ ...d, contact: { ...d.contact, [k]: v } })
            }
          />
        ))}
      </Card>
      <Card title="Work history">
        {d.history.map((j, i) => (
          <View key={i} style={{ gap: 10, paddingBottom: 12 }}>
            <Field
              label="Job title"
              value={j.title}
              onChangeText={(v) => job(i, { title: v })}
            />
            <Field
              label="Company"
              value={j.company}
              onChangeText={(v) => job(i, { company: v })}
            />
            <Field
              label="Started"
              value={j.start}
              onChangeText={(v) => job(i, { start: v })}
            />
            <Field
              label="Finished"
              value={j.end}
              onChangeText={(v) => job(i, { end: v })}
            />
            <Button
              kind="plain"
              label={`Remove ${j.title || "this job"}`}
              onPress={() =>
                setD({ ...d, history: d.history.filter((_, n) => n !== i) })
              }
            />
          </View>
        ))}
        <Button
          kind="soft"
          label="Add a job"
          onPress={() =>
            setD({
              ...d,
              history: [
                ...d.history,
                { title: "", company: "", start: "", end: "", summary: "" },
              ],
            })
          }
        />
      </Card>
      <Card title="The rest">
        <Field
          label="Skills, separated by commas"
          multiline
          value={text.skills}
          onChangeText={(v) => setText({ ...text, skills: v })}
        />
        <Field
          label="Education, one per line"
          multiline
          value={text.education}
          onChangeText={(v) => setText({ ...text, education: v })}
        />
        <Field
          label="Links, one per line"
          multiline
          autoCapitalize="none"
          value={text.links}
          onChangeText={(v) => setText({ ...text, links: v })}
        />
      </Card>
      <Fail error={save.error} />
      <Button
        label="These are right"
        busy={save.isPending}
        onPress={() =>
          save.mutate(
            {
              ...d,
              history: d.history.filter(
                (j) => j.title.trim() || j.company.trim(),
              ),
              skills: split(text.skills, /[\n,]/),
              education: split(text.education, /\n/),
              links: split(text.links, /[\n,]/),
            },
            { onSuccess: done },
          )
        }
      />
    </>
  );
}

/** What we read from the CV, checked by the person. Only confirmed details reach an employer. */
export function Facts() {
  const q = useFacts();
  const read = useChange(aa.readCv, []);
  const [editing, setEditing] = useState(false);
  if (q.data === undefined)
    return <Waiting error={q.error} retry={() => void q.refetch()} />;
  const saved = q.data;
  const shown = read.data ?? saved;
  if (saved?.verified_at && !saved.cv_changed && !editing && !read.data) {
    const d = saved.data as unknown as Data;
    return (
      <Card title="Your details are confirmed">
        <T>{d.contact.name}</T>
        <T kind="small">
          {d.history.length} {d.history.length === 1 ? "job" : "jobs"},{" "}
          {d.skills.length} skills. Confirmed {day(saved.verified_at)}.
        </T>
        <Button
          kind="soft"
          label="Edit them"
          onPress={() => setEditing(true)}
        />
      </Card>
    );
  }
  return (
    <>
      {saved?.cv_changed && !read.data ? (
        <Note tone="warn">
          Your CV has changed since you confirmed these. Read it again.
        </Note>
      ) : null}
      <Fail error={read.error} />
      {!read.data ? (
        <Button
          kind={shown ? "soft" : "primary"}
          label={
            read.isPending
              ? "Reading your CV…"
              : shown
                ? "Read my CV again"
                : "Read my CV"
          }
          busy={read.isPending}
          onPress={() => read.mutate(undefined)}
        />
      ) : null}
      {shown ? (
        <Editor
          key={read.data ? "read" : `v${saved?.version}`}
          initial={shown.data as unknown as Data}
          partial={shown.from_model === false}
          done={() => {
            read.reset();
            setEditing(false);
          }}
        />
      ) : null}
    </>
  );
}
