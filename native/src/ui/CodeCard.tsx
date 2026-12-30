import { useState } from "react";

import type { AAApplicationDetail } from "@web/api/types";

import { Button, Card, Field, T } from "./kit";

/** An employer that emails a code before it takes the application: they press once, we fill in the
 *  form, the code comes, and it goes. */
export function CodeCard({
  a,
  act,
  busy,
}: {
  a: AAApplicationDetail;
  act: (what: string, body?: unknown) => void;
  busy: boolean;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const step = a.code;
  if (!step && !a.needs_input.some((n) => n.kind === "code")) return null;
  const code = typed ?? step?.code ?? "";
  const box = step?.state === "waiting" || step?.state === "found";
  return (
    <Card
      outline
      title={
        step?.state === "found" ? "We found the code" : `${a.posting.company} emails you a code`
      }
    >
      {!step ? (
        <>
          <T kind="small">
            They only take the application with it. Start when you can check your email.
          </T>
          <Button
            label="I'm here. Send it now"
            busy={busy}
            onPress={() => {
              setTyped(null);
              act("send-with-code");
            }}
          />
        </>
      ) : null}
      {step && !box ? (
        <T accessibilityLiveRegion="polite">
          {step.state === "opening"
            ? "Filling in the form. The code comes in a minute or two. Stay on this page."
            : "Sending your application…"}
        </T>
      ) : null}
      {box ? (
        <>
          <Field
            label="The code from your email"
            hint={step.state === "found" ? "Send it to finish." : "You have 4 minutes."}
            value={code}
            onChangeText={setTyped}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            maxLength={16}
          />
          <Button
            label="Send my application"
            busy={busy}
            disabled={code.trim().length < 3}
            onPress={() => act("code", { code })}
          />
        </>
      ) : null}
    </Card>
  );
}
