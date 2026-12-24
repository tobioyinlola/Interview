import { useEffect } from "react";

import { useAnswers } from "../api";
import { Switch } from "./controls";
import { QUICK } from "./quick";

export type AnswerDraft = Record<string, { value: string; reusable: boolean }>;

/** Step 6: the questions every employer asks, answered once. */
export function StepAnswers({
  drafts,
  setDrafts,
}: {
  drafts: AnswerDraft;
  setDrafts: (d: AnswerDraft) => void;
}) {
  const saved = useAnswers();
  // start from what was saved before, once
  useEffect(() => {
    if (!saved.data) return;
    setDrafts(
      Object.fromEntries(
        QUICK.map((q) => {
          const old = saved.data.find((a) => a.field === q.field);
          return [
            q.field,
            drafts[q.field] ?? {
              value: old?.value ?? "",
              reusable: old?.reusable ?? true,
            },
          ];
        }),
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved.data]);
  const set = (
    field: string,
    patch: Partial<{ value: string; reusable: boolean }>,
  ) =>
    setDrafts({
      ...drafts,
      [field]: {
        ...(drafts[field] ?? { value: "", reusable: true }),
        ...patch,
      },
    });
  return (
    <div className="space-y-4">
      <p className="rounded-2xl bg-accent-soft p-4 text-sm">
        Answer once and we use it on every application form, with no need to
        approve each job. A blank answer is not a blocker: when a form asks
        something your answers do not cover, we answer from your CV only if it
        clearly supports the answer, and otherwise skip that role and tell you
        why in your daily summary. Answering these here means fewer roles are
        skipped.
      </p>
      {QUICK.map((q) => {
        const a = drafts[q.field] ?? { value: "", reusable: true };
        return (
          <div key={q.field} className="rounded-2xl bg-canvas p-4">
            <label htmlFor={`qa-${q.field}`} className="block font-medium">
              {q.question}
            </label>
            <input
              id={`qa-${q.field}`}
              className="input mt-2 w-full !bg-surface"
              value={a.value}
              onChange={(e) => set(q.field, { value: e.target.value })}
              placeholder={q.placeholder}
              maxLength={300}
            />
            <div className="mt-1 flex items-center gap-3">
              <Switch
                checked={a.reusable}
                onChange={(v) => set(q.field, { reusable: v })}
                label={`Reuse my answer to: ${q.question}`}
              />
              <span className="text-sm text-muted">Reuse this answer</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
