import { Check } from "lucide-react";
import { useState } from "react";

import { CountrySelect } from "../../ui/Pickers";
import {
  type Ask,
  choicesOf,
  joinDetails,
  oneTap,
  pickLine,
  picksOf,
  splitDetails,
  togglePick,
} from "./ask";
import { DateAnswer } from "./DateAnswer";

const SEARCH_FROM = 13; // a longer list gets a box to narrow it

/** What the employer says beside the question, and the earlier answers it leans on. */
export function Beside({ q }: { q: Ask }) {
  return (
    <>
      {(q.after ?? []).map((e) => (
        <p key={e.question} className="text-sm text-muted">
          {e.question}{" "}
          <strong className="font-semibold text-ink">
            {e.answer
              ? `You said: ${e.answer.replace(/;/g, ", ")}`
              : "Not answered yet"}
          </strong>
        </p>
      ))}
      {q.note && (
        <div className="rounded-2xl bg-canvas px-4 py-3 text-sm">
          <p className="font-semibold">From the employer</p>
          <p className="mt-0.5 break-words">{q.note}</p>
        </div>
      )}
    </>
  );
}

/** The control for one question: every choice in sight, several where several may be picked, and a
 *  box for words. `onPick` is called when one tap is the whole answer. */
export function AnswerBox({
  q,
  id,
  labelledBy,
  value,
  onChange,
  onPick,
  disabled,
}: {
  q: Ask;
  id: string;
  labelledBy: string;
  value: string;
  onChange: (v: string) => void;
  onPick?: (v: string) => void;
  disabled?: boolean;
}) {
  const [find, setFind] = useState("");
  const [write, setWrite] = useState(false);
  const choices = choicesOf(q);
  const [said, more] = q.details ? splitDetails(value) : [value, ""];
  const on = q.multi ? picksOf(value) : [said];
  const max = q.limit ?? 1500;

  if (choices) {
    const w = find.trim().toLowerCase();
    const seen = choices.filter((o) => o.toLowerCase().includes(w));
    const full = !!q.pick_max && on.length >= q.pick_max;
    const pick = (o: string) => {
      if (q.multi) onChange(togglePick(q, value, o));
      else if (q.details) onChange(joinDetails(o, more));
      else if (onPick && oneTap(q)) onPick(o);
      else onChange(o);
    };
    return (
      <div className="space-y-3">
        {q.multi && (
          <p className="text-sm font-medium" aria-live="polite">
            {pickLine(q)}
            {on.length > 0 && ` · ${on.length} chosen`}
          </p>
        )}
        {choices.length >= SEARCH_FROM && (
          <input
            type="search"
            className="input w-full"
            aria-label="Search the choices"
            placeholder={`Search ${choices.length} choices`}
            value={find}
            onChange={(e) => setFind(e.target.value)}
          />
        )}
        <div role="group" aria-labelledby={labelledBy} className="grid gap-2">
          {seen.map((o) => {
            const chosen = on.includes(o);
            return (
              <button
                key={o}
                type="button"
                aria-pressed={chosen}
                disabled={disabled || (!!q.multi && full && !chosen)}
                onClick={() => pick(o)}
                className={`flex min-h-[52px] items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left font-medium transition-colors disabled:opacity-50 ${
                  chosen ? "bg-ink text-surface" : "bg-canvas hover:bg-line"
                }`}
              >
                {o}
                {chosen && <Check size={18} aria-hidden className="shrink-0" />}
              </button>
            );
          })}
          {seen.length === 0 && (
            <p className="text-sm text-muted">No choice says that.</p>
          )}
        </div>
        {q.details && said && (
          <div>
            <label htmlFor={id} className="text-sm font-medium">
              Say a little more
            </label>
            <textarea
              id={id}
              className="input mt-1 w-full"
              rows={3}
              maxLength={max - 5}
              value={more}
              onChange={(e) => onChange(joinDetails(said, e.target.value))}
            />
          </div>
        )}
      </div>
    );
  }

  if (q.control === "country")
    return (
      <CountrySelect
        id={id}
        label="Country"
        value={value}
        onChange={onChange}
      />
    );
  if (q.date && !write)
    return (
      <div className="space-y-2">
        <DateAnswer
          q={q}
          id={id}
          labelledBy={labelledBy}
          value={value}
          onChange={onChange}
        />
        {q.soon && (
          <button
            type="button"
            className="text-sm text-muted underline"
            onClick={() => setWrite(true)}
          >
            Write it instead
          </button>
        )}
        {q.may_not_apply && (
          <button
            type="button"
            className="btn-secondary"
            disabled={disabled}
            onClick={() => (onPick ?? onChange)("N/A")}
          >
            Does not apply to me
          </button>
        )}
      </div>
    );
  const same = {
    id,
    "aria-labelledby": labelledBy,
    value,
    maxLength: max,
    className: "input w-full",
  };
  return (
    <div className="space-y-2">
      {q.typed && (
        <p className="text-sm text-muted">
          The form has a list we could not read. Write your choice the way they
          would.
        </p>
      )}
      {q.control === "long" ? (
        <textarea
          {...same}
          rows={4}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          {...same}
          inputMode={q.control === "number" ? "decimal" : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {q.limit && (
        <p className="text-xs text-muted">
          {value.length} of {q.limit} letters
        </p>
      )}
      {q.may_not_apply && (
        <button
          type="button"
          className="btn-secondary"
          disabled={disabled}
          onClick={() => (onPick ?? onChange)("N/A")}
        >
          Does not apply to me
        </button>
      )}
    </div>
  );
}
