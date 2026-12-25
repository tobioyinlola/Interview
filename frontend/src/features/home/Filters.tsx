import { type ReactNode, useEffect, useRef, useState } from "react";

import { PLACES, STATES, words } from "../autoapply/jobs";
import { CONTRACTS, SENIORITY } from "../autoapply/setup/options";

import { type Filters, NO_FILTERS, chip } from "./look";

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-3 font-semibold">{title}</legend>
      <div className="flex flex-wrap gap-2">{children}</div>
    </fieldset>
  );
}

/** Narrow the jobs on Home. Nothing changes until "Show jobs", so closing it cancels. */
export function FilterSheet({
  value,
  choosing,
  onShow,
  onClose,
}: {
  value: Filters;
  choosing: boolean;
  onShow: (f: Filters) => void;
  onClose: () => void;
}) {
  const [v, setV] = useState(value);
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = box.current;
    d?.showModal?.(); // the browser keeps the focus inside, and gives it back afterwards
    return () => d?.close?.();
  }, []);
  const several = (
    key: "arrangement" | "contract" | "seniority",
    options: string[],
  ) => {
    const on = v[key] ? v[key].split(",") : [];
    return options.map((o) => (
      <button
        key={o}
        type="button"
        aria-pressed={on.includes(o)}
        className={chip(on.includes(o), "bg-canvas")}
        onClick={() =>
          setV({
            ...v,
            [key]: (on.includes(o)
              ? on.filter((x) => x !== o)
              : [...on, o]
            ).join(","),
          })
        }
      >
        {words(o)}
      </button>
    ));
  };
  return (
    <dialog
      ref={box}
      aria-labelledby="filters-h"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      className="mx-auto mb-0 mt-auto max-h-[88dvh] w-full max-w-lg overflow-auto rounded-t-[2rem] bg-surface p-0 text-ink shadow-lift backdrop:bg-ink/45 sm:my-auto sm:rounded-[2rem]"
    >
      <div className="space-y-7 p-6">
        <h2 id="filters-h" className="text-2xl font-semibold tracking-tight">
          Filters
        </h2>
        <Group title="Where you work">{several("arrangement", PLACES)}</Group>
        <Group title="Type of work">{several("contract", CONTRACTS)}</Group>
        <Group title="Level">{several("seniority", SENIORITY)}</Group>
        <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-4 font-medium">
          Only jobs that show the pay
          <input
            type="checkbox"
            className="h-6 w-6 shrink-0 accent-accent"
            checked={v.paid}
            onChange={(e) => setV({ ...v, paid: e.target.checked })}
          />
        </label>
        <div className="space-y-3">
          <Group title="Progress">
            {STATES.map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={v.status === k}
                className={chip(v.status === k, "bg-canvas")}
                onClick={() => setV({ ...v, status: v.status === k ? "" : k })}
              >
                {label}
              </button>
            ))}
          </Group>
          {choosing && (
            <p className="text-sm text-muted">
              Progress applies to All jobs, not to new matches.
            </p>
          )}
        </div>
      </div>
      <div className="sticky bottom-0 flex gap-3 bg-surface p-6 pt-3">
        <button
          type="button"
          className="btn-secondary btn-lg"
          onClick={() => setV(NO_FILTERS)}
        >
          Clear
        </button>
        <button
          type="button"
          className="btn-primary btn-lg flex-1"
          onClick={() => onShow(v)}
        >
          Show jobs
        </button>
      </div>
    </dialog>
  );
}
