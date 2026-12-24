import { View } from "react-native";

import { useChange } from "@/lib/data";
import { Links } from "./Links";
import { X } from "./icons";
import { Button, Card, Fail, Field, Note, Round, T, s } from "./kit";
import { c } from "./theme";

export type Mail = { subject: string; body: string };
export type Detail = { name: string; value: string };

export const asRows = (of: Record<string, string>): Detail[] =>
  Object.entries(of).map(([name, value]) => ({ name, value }));
export const filled = (rows: Detail[]) =>
  Object.fromEntries(
    rows.filter((d) => d.name.trim() && d.value.trim()).map((d) => [d.name.trim(), d.value.trim()]),
  );

export const Names = ({ of }: { of: Record<string, string> }) => (
  <T kind="small" selectable>
    {Object.keys(of)
      .map((k) => `{{${k}}}`)
      .join("  ")}
  </T>
);

/** Writing one email: the subject, the words, and how it will look. */
export function Write({
  title,
  mail,
  set,
  preview,
}: {
  title: string;
  preview: (
    m: Mail,
  ) => Promise<{ subject: string; body: string; missing: string[]; company?: string }>;
  mail: Mail;
  set: (m: Mail) => void;
}) {
  const look = useChange(() => preview(mail), []);
  return (
    <Card title={title}>
      <Field
        label="Subject"
        maxLength={300}
        value={mail.subject}
        onChangeText={(subject) => set({ ...mail, subject })}
      />
      <Field
        label="Email"
        multiline
        maxLength={4000}
        value={mail.body}
        onChangeText={(body) => set({ ...mail, body })}
      />
      <Button
        kind="soft"
        label="Preview"
        busy={look.isPending}
        disabled={!mail.body.trim()}
        onPress={() => look.mutate(undefined)}
      />
      <Fail error={look.error} />
      {look.data ? (
        <View style={{ backgroundColor: c.soft, borderRadius: 20, padding: 16, gap: 6 }}>
          <T kind="small">For {look.data.company ?? "an example job"}</T>
          <T kind="strong">{look.data.subject}</T>
          <Links style={{ color: c.ink }}>{look.data.body}</Links>
        </View>
      ) : null}
      {look.data?.missing.length ? (
        <Note tone="warn">
          Add {look.data.missing.join(", ")} below, or emails that need it wait for you.
        </Note>
      ) : null}
    </Card>
  );
}

/** What stands behind the person's own {{names}}. */
export function Details({ rows, set }: { rows: Detail[]; set: (rows: Detail[]) => void }) {
  return (
    <>
      {rows.map((d, i) => {
        const change = (p: Partial<Detail>) =>
          set(rows.map((x, j) => (j === i ? { ...x, ...p } : x)));
        return (
          <View key={i} style={[s.row, { gap: 8, alignItems: "flex-end" }]}>
            <View style={{ flex: 1 }}>
              <Field
                label="Name"
                placeholder="phone"
                autoCapitalize="none"
                autoCorrect={false}
                value={d.name}
                onChangeText={(name) => change({ name })}
              />
            </View>
            <View style={{ flex: 1.4 }}>
              <Field
                label="Value"
                autoCapitalize="none"
                value={d.value}
                onChangeText={(value) => change({ value })}
              />
            </View>
            <Round
              flat
              icon={X}
              label={`Remove ${d.name || "detail"}`}
              onPress={() => set(rows.filter((_, j) => j !== i))}
            />
          </View>
        );
      })}
      <Button
        kind="soft"
        label="Add a detail"
        onPress={() => set([...rows, { name: "", value: "" }])}
      />
    </>
  );
}
