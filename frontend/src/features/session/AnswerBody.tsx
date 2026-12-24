import { useState } from "react";

import { splitAnswer } from "./splitAnswer";

function CopyButton({ code }: { code: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  return (
    <button
      type="button"
      className="btn-secondary btn-sm"
      data-ev="live.copy_code"
      onClick={() => {
        void navigator.clipboard
          .writeText(code)
          .then(() => setState("done"))
          .catch(() => setState("failed"))
          .finally(() => setTimeout(() => setState("idle"), 1500));
      }}
    >
      {state === "done"
        ? "Copied"
        : state === "failed"
          ? "Could not copy"
          : "Copy"}
    </button>
  );
}

/** The answer's text and its code blocks: code in a monospace box that scrolls sideways, with a
 *  button to copy it. Plain answers render as before. */
export function AnswerBody({ text }: { text: string }) {
  const parts = splitAnswer(text);
  if (!parts.some((p) => p.kind === "code")) return <>{text}</>;
  return (
    <div className="space-y-3 whitespace-normal">
      {parts.map((p, i) =>
        p.kind === "text" ? (
          <p key={i} className="whitespace-pre-wrap">
            {p.text}
          </p>
        ) : (
          <div key={i} className="overflow-hidden rounded-xl bg-canvas">
            <div className="flex items-center justify-between px-3 py-1.5 text-xs text-muted">
              <span>{p.lang || "code"}</span>
              {!p.open && <CopyButton code={p.code} />}
            </div>
            <pre className="overflow-x-auto px-3 pb-3 text-sm leading-relaxed">
              <code>{p.code}</code>
            </pre>
          </div>
        ),
      )}
    </div>
  );
}
