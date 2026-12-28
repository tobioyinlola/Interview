import { type KeyboardEvent, type Ref, useId, useState } from "react";

import { COUNTRIES } from "../data/countries";
import { ROLES } from "../data/roles";

/** Choose a country from the list. */
export function CountrySelect({
  id,
  label,
  value,
  onChange,
  regions = [],
  field,
  problem,
  countries = COUNTRIES,
  prompt = "Select a country",
}: {
  countries?: string[];
  prompt?: string;
  field?: Ref<HTMLSelectElement>;
  problem?: string | null;
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** Wider areas to offer above the countries (Africa, Worldwide...). */
  regions?: string[];
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <select
        id={id}
        ref={field}
        className="input mt-1 w-full"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="country-name"
        aria-invalid={problem ? true : undefined}
      >
        <option value="">{prompt}</option>
        {regions.length > 0 && (
          <optgroup label="Regions">
            {regions.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </optgroup>
        )}
        <optgroup label="Countries">
          {countries.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </optgroup>
      </select>
      {problem && <p className="mt-1 text-sm text-red-700">{problem}</p>}
    </div>
  );
}

/** Several countries (or wider areas), each chosen from the list: choosing one adds it. */
export function CountriesPick({
  id,
  label,
  values,
  onChange,
  regions = [],
  mine,
}: {
  id: string;
  label: string;
  values: string[];
  onChange: (v: string[]) => void;
  regions?: string[];
  /** Their own country, offered as one tap. */
  mine?: string | null;
}) {
  const add = (v: string) => {
    if (v && !values.includes(v)) onChange([...values, v]);
  };
  const left = (list: string[]) => list.filter((x) => !values.includes(x));
  return (
    <div className="min-w-0 space-y-3">
      <CountrySelect
        id={id}
        label={label}
        value=""
        onChange={add}
        regions={left(regions)}
        countries={left(COUNTRIES)}
        prompt={values.length ? "Add another country" : "Select a country"}
      />
      <div className="flex flex-wrap gap-2">
        {values.map((v) => (
          <button
            key={v}
            type="button"
            aria-label={`Remove ${v}`}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-accent-soft px-3.5 text-sm font-medium text-ink"
            onClick={() => onChange(values.filter((x) => x !== v))}
          >
            {v} <span aria-hidden="true">×</span>
          </button>
        ))}
        {mine && !values.includes(mine) && (
          <button
            type="button"
            className="inline-flex min-h-[40px] items-center rounded-full border border-line px-3.5 text-sm"
            onClick={() => add(mine)}
          >
            + {mine}
          </button>
        )}
      </div>
    </div>
  );
}

/** One role, from a dropdown of common titles. Anything else can still be typed. */
export function RoleInput({
  id,
  label,
  value,
  onChange,
  placeholder,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: string;
}) {
  const list = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        className="input mt-1 w-full"
        list={list}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={120}
        placeholder={placeholder ?? "Start typing, or pick from the list"}
        autoComplete="off"
      />
      <datalist id={list}>
        {ROLES.map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

/** Several values, picked from suggestions (or typed), shown as removable chips. */
export function MultiPick({
  id,
  label,
  values,
  onChange,
  suggestions,
  placeholder,
  addLabel = "Add",
  hint,
}: {
  id: string;
  label: string;
  values: string[];
  onChange: (v: string[]) => void;
  suggestions: string[];
  placeholder?: string;
  addLabel?: string;
  hint?: string;
}) {
  const list = useId();
  const [draft, setDraft] = useState("");
  const add = () => {
    const v = draft.trim();
    if (!v) return;
    if (!values.some((x) => x.toLowerCase() === v.toLowerCase()))
      onChange([...values, v]);
    setDraft("");
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault(); // Enter adds; it does not submit the form
      add();
    }
  };
  return (
    <div className="min-w-0 space-y-2">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {values.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={`${label}: chosen`}>
          {values.map((v) => (
            <li
              key={v}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-accent-soft py-1 pl-3 pr-1 text-sm text-ink"
            >
              {v}
              <button
                type="button"
                aria-label={`Remove ${v}`}
                className="tap flex h-8 w-8 items-center justify-center rounded-full hover:bg-accent/15"
                onClick={() => onChange(values.filter((x) => x !== v))}
              >
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <input
          id={id}
          className="input min-w-0 flex-1"
          list={list}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          placeholder={placeholder ?? "Start typing, or pick from the list"}
          autoComplete="off"
        />
        <button
          type="button"
          className="btn-secondary shrink-0"
          onClick={add}
          disabled={!draft.trim()}
        >
          {addLabel}
        </button>
      </div>
      <datalist id={list}>
        {suggestions
          .filter((s) => !values.includes(s))
          .map((s) => (
            <option key={s} value={s} />
          ))}
      </datalist>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}
