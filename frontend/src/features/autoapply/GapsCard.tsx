import { type FormEvent, useEffect, useRef, useState } from "react";

import type { AAGap } from "../../api/types";
import { AnswerBox, Beside } from "./AnswerBox";
import { answered, asksLine, jobLine, oneTap } from "./ask";
import { salary } from "./jobs";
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
  // answers that could not be saved, kept for the next try
  const [unsaved, setUnsaved] = useState<Record<string, string>>({});
  const n = d?.questions.length ?? 0;
  if (!d || (n === 0 && !open)) return null;
  return (
    <>
      {n > 0 && (
        <section
          aria-label="Questions from employers"
          className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-accent-soft p-5"
        >
          <div className="min-w-0 flex-1 basis-60">
            <h2 className="text-lg font-semibold tracking-tight">
              {asksLine(d)}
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
      {open && (
        <GapSheet
          questions={asked}
          before={unsaved}
          onClose={(left = {}) => {
            setUnsaved(left);
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

/** One question at a time. Everything answered is kept, also when the sheet is closed early. */
export function GapSheet({
  questions,
  before = {},
  onClose,
}: {
  questions: AAGap[];
  before?: Record<string, string>;
  onClose: (unsaved?: Record<string, string>) => void;
}) {
  const [at, setAt] = useState(() => {
    if (!Object.keys(before).length) return 0;
    const open = questions.findIndex((x) => !before[x.key]);
    return open < 0 ? questions.length - 1 : open;
  });
  const [given, setGiven] = useState(before);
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
    save.isSuccess
      ? onClose()
      : save.isError
        ? onClose(given)
        : finish(given, () => onClose());
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (answered(q, value)) next(value);
  };
  const free = save.data?.queued ?? 0;
  const tap = oneTap(q);
  const [first] = q.asked_by ?? [];
  const pay = first && salary(first.posting);

  return (
    <dialog
      ref={box}
      aria-labelledby="gap-h"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onMouseDown={(e) => e.target === e.currentTarget && close()}
      className="mx-auto !mb-0 !mt-auto max-h-[88dvh] w-full max-w-lg overflow-auto rounded-t-[2rem] bg-surface p-0 text-ink shadow-lift backdrop:bg-ink/45 sm:!my-auto sm:rounded-[2rem]"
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
              ? "They are next in line."
              : "We will use this on every form that asks."}
          </p>
          <button
            type="button"
            className="btn-primary btn-lg w-full"
            onClick={() => onClose()}
          >
            Done
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-5 p-6">
          <div className="flex items-center gap-3">
            <div
              role="progressbar"
              aria-label="Questions"
              aria-valuemin={1}
              aria-valuenow={at + 1}
              aria-valuemax={questions.length}
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-line"
            >
              <div
                className="h-full rounded-full bg-accent"
                style={{ width: `${((at + 1) / questions.length) * 100}%` }}
              />
            </div>
            <span className="text-sm text-muted">
              {at + 1} of {questions.length}
            </span>
          </div>
          <div className="space-y-3">
            <p className="text-sm text-muted">
              {jobLine(q)}
              {pay && ` · ${pay[0]}${pay[1] ? ` a ${pay[1]}` : ""}`}
            </p>
            <h2
              id="gap-h"
              ref={head}
              tabIndex={-1}
              className="break-words text-xl font-semibold tracking-tight outline-none"
            >
              {q.question}
            </h2>
            {q.help && <p className="text-sm text-muted">{q.help}</p>}
            <Beside q={q} />
          </div>

          <AnswerBox
            key={q.key}
            q={q}
            id="gap-in"
            labelledBy="gap-h"
            value={value}
            disabled={save.isPending}
            onChange={(v) => setGiven({ ...given, [q.key]: v })}
            onPick={next}
          />

          {q.about && (
            <details className="rounded-2xl bg-canvas px-4 py-3">
              <summary className="cursor-pointer font-medium">
                About this job
              </summary>
              <p className="mt-2 max-h-64 overflow-auto whitespace-pre-line break-words text-sm">
                {q.about}
              </p>
            </details>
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
            {at > 0 && (
              <button
                type="button"
                className="btn-secondary btn-lg"
                disabled={save.isPending}
                onClick={() => setAt(at - 1)}
              >
                Back
              </button>
            )}
            {!tap && (
              <button
                type="submit"
                className="btn-primary btn-lg flex-1"
                disabled={!answered(q, value) || save.isPending}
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
