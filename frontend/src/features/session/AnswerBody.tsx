import { useState } from "react";

/** An answer is plain text with fenced code (```lang … ```). While the model is still writing, the
 *  last fence may not be closed yet: what has arrived is shown as code. */
export type Segment =
  | { kind: "text"; text: string }
  | { kind: "code"; lang: string; code: string; open: boolean };

const FENCE = /```([A-Za-z0-9+#_-]*)[ \t]*\n?/;

export function splitAnswer(text: string): Segment[] {
  const out: Segment[] = [];
  let rest = text;
  for (;;) {
    const start = FENCE.exec(rest);
    if (!start) break;
    const before = rest.slice(0, start.index);
    if (before.trim())
      out.push({ kind: "text", text: before.replace(/\s+$/, "") });
    const after = rest.slice(start.index + start[0].length);
    const end = after.indexOf("```");
    if (end === -1) {
      out.push({ kind: "code", lang: start[1] ?? "", code: after, open: true });
      return out;
    }
    out.push({
      kind: "code",
      lang: start[1] ?? "",
      code: after.slice(0, end).replace(/\n$/, ""),
      open: false,
    });
    rest = after.slice(end + 3).replace(/^\n/, "");
  }
  if (rest.trim()) out.push({ kind: "text", text: rest.replace(/^\s+/, "") });
  return out;
}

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
