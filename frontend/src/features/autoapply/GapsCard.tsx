import { type FormEvent, useEffect, useRef, useState } from "react";

import type { AAGap } from "../../api/types";
import { CountrySelect } from "../../ui/Pickers";
import { useAnswerGaps, useGaps } from "./api";
import { Fail } from "./ui";

const many = (n: number, one: string, more = `${one}s`) =>
  `${n} ${n === 1 ? one : more}`;

/** One quiet card: the few answers that free the most waiting jobs. Nothing when none wait. */
export function GapsCard() {
  const { data: d } = useGaps();
  const [open, setOpen] = useState(false);
  // the sheet keeps the questions it was opened with, while the list behind it changes
  const [asked, setAsked] = useState<AAGap[]>([]);
  const n = d?.questions.length ?? 0;
  if (!d || (n === 0 && !open)) return null;
  const jobs = d.unlocks || d.waiting;
  return (
    <>
      {n > 0 && (
        <section
          aria-label="Questions from employers"
          className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-accent-soft p-5"
        >
          <div className="min-w-0 flex-1 basis-60">
            <h2 className="text-lg font-semibold tracking-tight">
              Answer {many(n, "question")}, unlock {many(jobs, "job")}
            </h2>
            <p className="mt-0.5 text-sm text-muted">
              Answer once. We use it on every form.
            </p>
          </div>
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              setAsked(d.questions);
              setOpen(true);
            }}
          >
            Answer
          </button>
        </section>
      )}
      {open && <GapSheet questions={asked} onClose={() => setOpen(false)} />}
    </>
  );
}

/** One question at a time. Everything answered is kept, also when the sheet is closed early. */
export function GapSheet({
  questions,
  onClose,
}: {
  questions: AAGap[];
  onClose: () => void;
}) {
  const [at, setAt] = useState(0);
  const [given, setGiven] = useState<Record<string, string>>({});
  const save = useAnswerGaps();
  const box = useRef<HTMLDialogElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const d = box.current;
    d?.showModal?.();
    return () => d?.close?.();
  }, []);
  useEffect(() => head.current?.focus(), [at, save.isSuccess]);

  const q = questions[at];
  const last = at === questions.length - 1;
  const value = given[q.key] ?? "";
  const finish = (all: Record<string, string>, then?: () => void) => {
    const answers = Object.entries(all)
      .map(([key, v]) => ({ key, value: v.trim() }))
      .filter((a) => a.value);
    if (answers.length === 0) return onClose();
    save.mutate(answers, { onSuccess: then });
  };
  const next = (v: string) => {
    const all = { ...given, [q.key]: v };
    setGiven(all);
    if (last) finish(all);
    else setAt(at + 1);
  };
  const close = () =>
    save.isSuccess || save.isError ? onClose() : finish(given, onClose);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value.trim()) next(value);
  };
  const free = save.data?.queued ?? 0;
  const pick = q.control === "yesno" ? ["Yes", "No"] : q.options;
  const buttons =
    q.control === "yesno" || (q.control === "choice" && pick.length <= 8);

  return (
    <dialog
      ref={box}
      aria-labelledby="gap-h"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onMouseDown={(e) => e.target === e.currentTarget && close()}
      className="mx-auto mb-0 mt-auto max-h-[88dvh] w-full max-w-lg overflow-auto rounded-t-[2rem] bg-surface p-0 text-ink shadow-lift backdrop:bg-ink/45 sm:my-auto sm:rounded-[2rem]"
    >
      {save.isSuccess ? (
        <div className="space-y-5 p-6 text-center" role="status">
          <h2
            id="gap-h"
            ref={head}
            tabIndex={-1}
            className="text-2xl font-semibold tracking-tight outline-none"
          >
            {free > 0 ? `${many(free, "job")} unlocked` : "Saved"}
          </h2>
          <p className="text-muted">
            {free > 0
              ? "We are applying to them now."
              : "We will use this on every form that asks."}
          </p>
          <button
            type="button"
            className="btn-primary btn-lg w-full"
            onClick={onClose}
          >
            Done
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-5 p-6">
          <div
            role="progressbar"
            aria-label="Questions"
            aria-valuemin={1}
            aria-valuenow={at + 1}
            aria-valuemax={questions.length}
            className="flex gap-1.5"
          >
            {questions.map((x, i) => (
              <span
                key={x.key}
                className={`h-1.5 flex-1 rounded-full ${i <= at ? "bg-accent" : "bg-line"}`}
              />
            ))}
          </div>
          <div>
            <h2
              id="gap-h"
              ref={head}
              tabIndex={-1}
              className="text-xl font-semibold tracking-tight outline-none"
            >
              {q.question}
            </h2>
            <p className="mt-1 text-sm text-muted">
              {q.help || `Asked by ${many(q.jobs, "job")}.`}
            </p>
          </div>

          {buttons ? (
            <div className="grid gap-2">
              {pick.map((o) => (
                <button
                  key={o}
                  type="button"
                  aria-pressed={value === o}
                  disabled={save.isPending}
                  onClick={() => next(o)}
                  className={`min-h-[52px] rounded-2xl px-4 py-3 text-left font-medium transition-colors ${
                    value === o
                      ? "bg-ink text-surface"
                      : "bg-canvas hover:bg-line"
                  }`}
                >
                  {o}
                </button>
              ))}
            </div>
          ) : (
            <Box
              q={q}
              value={value}
              onChange={(v) => setGiven({ ...given, [q.key]: v })}
            />
          )}

          <Fail error={save.error} />
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              className="btn-secondary btn-lg"
              disabled={save.isPending}
              onClick={() => next("")}
            >
              Skip
            </button>
            {!buttons && (
              <button
                type="submit"
                className="btn-primary btn-lg flex-1"
                disabled={!value.trim() || save.isPending}
              >
                {save.isPending ? "Saving" : last ? "Save" : "Next"}
              </button>
            )}
          </div>
        </form>
      )}
    </dialog>
  );
}

function Box({
  q,
  value,
  onChange,
}: {
  q: AAGap;
  value: string;
  onChange: (v: string) => void;
}) {
  if (q.control === "country")
    return (
      <CountrySelect
        id="gap-in"
        label="Country"
        value={value}
        onChange={onChange}
      />
    );
  const same = {
    id: "gap-in",
    "aria-labelledby": "gap-h",
    value,
    className: "input w-full",
  };
  if (q.control === "choice")
    return (
      <select {...same} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose one</option>
        {q.options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    );
  if (q.control === "long")
    return (
      <textarea
        {...same}
        rows={4}
        maxLength={1500}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  return (
    <input
      {...same}
      inputMode={q.control === "number" ? "decimal" : undefined}
      maxLength={1500}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
