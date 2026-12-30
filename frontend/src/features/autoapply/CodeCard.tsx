import { type FormEvent, useState } from "react";

import type { AAApplicationDetail } from "../../api/types";
import { useSendWithCode } from "./api";
import { Fail, Section } from "./ui";

/** An employer that emails a code before it takes the application. It is sent together with the
 *  person: they press once, we fill in the form, the code comes, and it goes. */
export function CodeCard({ a }: { a: AAApplicationDetail }) {
  const act = useSendWithCode(a.id);
  const [typed, setTyped] = useState<string | null>(null);
  const step = a.code;
  const asks = a.needs_input.some((n) => n.kind === "code");
  if (!step && !asks) return null;
  const code = typed ?? step?.code ?? "";
  const submit = (e: FormEvent) => {
    e.preventDefault();
    act.give.mutate(code);
  };
  return (
    <Section
      id="code-h"
      title={
        step?.state === "found"
          ? "We found the code"
          : `${a.posting.company} emails you a code`
      }
      hint={
        !step
          ? "They only take the application with it. Start when you can check your email."
          : undefined
      }
    >
      {!step && (
        <button
          type="button"
          className="btn-primary"
          disabled={act.start.isPending}
          onClick={() => {
            setTyped(null);
            act.start.mutate();
          }}
        >
          I&apos;m here. Send it now
        </button>
      )}
      {(step?.state === "opening" || step?.state === "sending") && (
        <p role="status" className="text-sm">
          {step.state === "opening"
            ? "Filling in the form. The code comes in a minute or two. Stay on this page."
            : "Sending your application…"}
        </p>
      )}
      {(step?.state === "waiting" || step?.state === "found") && (
        <form onSubmit={submit} className="space-y-3">
          <label htmlFor="code" className="text-sm font-medium">
            {step.state === "found"
              ? "From your email. Send it to finish."
              : "Type the code from your email. You have 4 minutes."}
          </label>
          <input
            id="code"
            className="input w-full font-mono text-lg tracking-widest"
            autoComplete="one-time-code"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={16}
            value={code}
            onChange={(e) => setTyped(e.target.value)}
          />
          <button
            className="btn-primary"
            disabled={code.trim().length < 3 || act.give.isPending}
          >
            Send my application
          </button>
        </form>
      )}
      <Fail error={act.start.error ?? act.give.error} />
    </Section>
  );
}
