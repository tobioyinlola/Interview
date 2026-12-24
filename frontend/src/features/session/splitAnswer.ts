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
