import { useRouter } from "expo-router";
import { useState } from "react";

import type { AAEmail } from "@web/api/types";

import { useChange } from "@/lib/data";
import { appEmail, useAppEmail } from "@/lib/outreach";
import { Details, type Mail, Names, Write, asRows, filled } from "@/ui/Mail";
import { Button, Card, Fail, Fold, Screen, T, Waiting } from "@/ui/kit";

function Editor({ t }: { t: AAEmail }) {
  const router = useRouter();
  const [mail, setMail] = useState<Mail>({ subject: t.subject, body: t.body });
  const [rows, setRows] = useState(asRows(t.variables ?? {}));
  const save = useChange(
    () => appEmail.save({ ...mail, variables: filled(rows) }),
    ["aa", "hunt"], // startup outreach shares this email
  );
  return (
    <Screen>
      <T kind="small">
        Sent with your CV when a job asks for an email. Your own words, with each job filled in.
      </T>
      {!mail.body.trim() ? (
        <Button
          kind="soft"
          label="Start from an example"
          onPress={() =>
            setMail({ subject: t.starter?.subject ?? "", body: t.starter?.body ?? "" })
          }
        />
      ) : null}
      <Write
        title="Your email"
        mail={mail}
        set={setMail}
        preview={(m) => appEmail.preview({ ...m, variables: filled(rows) })}
      />
      <Card>
        <Fold title="Filled in for you" open={false}>
          <Names of={{ ...t.job_builtin, company: "", role: "", sender_name: "" }} />
        </Fold>
        <Fold title="Your details" open={rows.length > 0}>
          <Details rows={rows} set={setRows} />
        </Fold>
      </Card>
      <Fail error={save.error} />
      <Button
        label="Save"
        busy={save.isPending}
        disabled={!mail.body.trim()}
        onPress={() => save.mutate(undefined, { onSuccess: () => router.back() })}
      />
    </Screen>
  );
}

/** The email Auto-Apply sends when a job is applied for by email. We never write one for them. */
export default function ApplicationEmail() {
  const q = useAppEmail();
  if (!q.data) return <Waiting error={q.error} retry={() => void q.refetch()} />;
  return <Editor t={q.data} />;
}
