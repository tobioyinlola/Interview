import { useEffect, useMemo, useState } from "react";

import type { BuilderField, MarketingBuilder, Rules } from "../../../api/types";
import { Badge, num } from "../ui";
import { type SegmentDraft, usePreview, useSaveSegment } from "./api";

type Cond = Rules["conditions"][number];

/** Ready-made starting points: one tap fills the builder, then it can be changed. */
export const STARTERS: { name: string; description: string; rules: Rules }[] = [
  {
    name: "Joined this week",
    description: "Signed up in the last 7 days.",
    rules: {
      match: "all",
      conditions: [{ field: "signed_up_days", op: "<=", value: 7 }],
    },
  },
  {
    name: "Not practised yet",
    description: "Joined a few days ago and have not run an interview.",
    rules: {
      match: "all",
      conditions: [
        { field: "signed_up_days", op: ">=", value: 3 },
        { field: "practice_sessions", op: "=", value: 0 },
      ],
    },
  },
  {
    name: "Gone quiet",
    description: "Not seen for two weeks or more.",
    rules: {
      match: "all",
      conditions: [{ field: "days_inactive", op: ">=", value: 14 }],
    },
  },
  {
    name: "Has a CV, not using Auto-Apply",
    description: "Ready to apply automatically but have not switched it on.",
    rules: {
      match: "all",
      conditions: [
        { field: "has_cv", op: "is", value: true },
        { field: "autoapply_on", op: "is", value: false },
      ],
    },
  },
  {
    name: "Android users",
    description: "Opened the Android app in the last 30 days.",
    rules: {
      match: "all",
      conditions: [{ field: "platform", op: "is", value: "android" }],
    },
  },
];

const fresh = (f: BuilderField, tags: MarketingBuilder["tags"]): Cond => {
  const op = f.ops[0]?.value ?? "is";
  switch (f.kind) {
    case "number":
      return { field: f.key, op: ">=", value: 7 };
    case "bool":
      return { field: f.key, op: "is", value: true };
    case "choice":
      return { field: f.key, op, value: f.options[0]?.value ?? "" };
    case "tag":
      return { field: f.key, op, value: tags[0]?.tag ?? "" };
    default:
      return { field: f.key, op, value: "" };
  }
};

const complete = (r: Rules) =>
  r.conditions.every((c) => c.value !== "" && c.value !== undefined);

function Row({
  cond,
  builder,
  onChange,
  onRemove,
  index,
}: {
  cond: Cond;
  builder: MarketingBuilder;
  onChange: (c: Cond) => void;
  onRemove: () => void;
  index: number;
}) {
  const field = builder.fields.find((f) => f.key === cond.field);
  if (!field) return null;
  const groups = [...new Set(builder.fields.map((f) => f.group))];
  const n = index + 1;
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-2xl bg-panel/60 p-3">
      <select
        aria-label={`Condition ${n}: what to look at`}
        value={cond.field}
        onChange={(e) => {
          const f = builder.fields.find((x) => x.key === e.target.value);
          if (f) onChange(fresh(f, builder.tags));
        }}
        className="input min-w-[12rem] flex-1"
      >
        {groups.map((g) => (
          <optgroup key={g} label={g}>
            {builder.fields
              .filter((f) => f.group === g)
              .map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
      {field.kind !== "bool" && (
        <select
          aria-label={`Condition ${n}: how to compare`}
          value={cond.op}
          onChange={(e) => onChange({ ...cond, op: e.target.value })}
          className="input"
        >
          {field.ops.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
      {field.kind === "number" && (
        <span className="inline-flex items-center gap-2">
          <input
            type="number"
            min={0}
            aria-label={`Condition ${n}: number`}
            value={String(cond.value)}
            onChange={(e) =>
              onChange({
                ...cond,
                value: e.target.value === "" ? "" : Number(e.target.value),
              })
            }
            className="input w-24"
          />
          <span className="text-sm text-muted">{field.unit}</span>
        </span>
      )}
      {field.kind === "bool" && (
        <select
          aria-label={`Condition ${n}: yes or no`}
          value={cond.value ? "yes" : "no"}
          onChange={(e) =>
            onChange({ ...cond, value: e.target.value === "yes" })
          }
          className="input"
        >
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      )}
      {field.kind === "choice" && (
        <select
          aria-label={`Condition ${n}: choice`}
          value={String(cond.value)}
          onChange={(e) => onChange({ ...cond, value: e.target.value })}
          className="input"
        >
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
      {field.kind === "tag" && (
        <select
          aria-label={`Condition ${n}: tag`}
          value={String(cond.value)}
          onChange={(e) => onChange({ ...cond, value: e.target.value })}
          className="input"
        >
          {builder.tags.map((t) => (
            <option key={t.tag} value={t.tag}>
              {t.label}
            </option>
          ))}
        </select>
      )}
      {field.kind === "text" && (
        <input
          aria-label={`Condition ${n}: text`}
          value={String(cond.value)}
          maxLength={60}
          onChange={(e) => onChange({ ...cond, value: e.target.value })}
          className="input min-w-[8rem] flex-1"
        />
      )}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove condition ${n}`}
        className="btn-secondary btn-sm"
      >
        Remove
      </button>
      {field.hint && <p className="w-full text-xs text-muted">{field.hint}</p>}
    </li>
  );
}

/** Build a segment in plain words, and see who it picks as you go. */
export function SegmentBuilder({
  builder,
  id,
  initial,
  onDone,
}: {
  builder: MarketingBuilder;
  id: string | null;
  initial: SegmentDraft;
  onDone: (saved: boolean) => void;
}) {
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [rules, setRules] = useState<Rules>(initial.rules);
  const save = useSaveSegment(id);
  const preview = usePreview();
  const run = preview.mutate;
  const ok = complete(rules);

  // look again shortly after each change, not on every keystroke
  const key = useMemo(() => JSON.stringify(rules), [rules]);
  useEffect(() => {
    if (!ok) return;
    const t = setTimeout(() => run(JSON.parse(key) as Rules), 350);
    return () => clearTimeout(t);
  }, [key, ok, run]);

  const set = (i: number, c: Cond) =>
    setRules({
      ...rules,
      conditions: rules.conditions.map((x, j) => (j === i ? c : x)),
    });
  const add = () => {
    const f = builder.fields[0];
    if (f)
      setRules({
        ...rules,
        conditions: [...rules.conditions, fresh(f, builder.tags)],
      });
  };
  const p = preview.data;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    save.mutate(
      { name, description, rules },
      { onSuccess: () => onDone(true) },
    );
  };

  return (
    <form
      onSubmit={submit}
      aria-label={id ? "Edit segment" : "New segment"}
      className="space-y-5"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="seg-name" className="block text-sm font-medium">
            Name
          </label>
          <input
            id="seg-name"
            value={name}
            maxLength={80}
            required
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Joined this week"
            className="input mt-1 w-full"
          />
        </div>
        <div>
          <label htmlFor="seg-desc" className="block text-sm font-medium">
            What it is for{" "}
            <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id="seg-desc"
            value={description}
            maxLength={300}
            onChange={(e) => setDescription(e.target.value)}
            className="input mt-1 w-full"
          />
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">People who match</span>
          <select
            aria-label="Match all or any"
            value={rules.match}
            onChange={(e) =>
              setRules({ ...rules, match: e.target.value as "all" | "any" })
            }
            className="input"
          >
            <option value="all">all of these</option>
            <option value="any">any of these</option>
          </select>
        </div>
        {rules.conditions.length === 0 ? (
          <p className="rounded-2xl bg-panel/60 p-3 text-sm text-muted">
            No conditions yet, so this is everyone. Add one to narrow it down.
          </p>
        ) : (
          <ul className="space-y-2" aria-label="Conditions">
            {rules.conditions.map((c, i) => (
              <Row
                key={i}
                index={i}
                cond={c}
                builder={builder}
                onChange={(x) => set(i, x)}
                onRemove={() =>
                  setRules({
                    ...rules,
                    conditions: rules.conditions.filter((_, j) => j !== i),
                  })
                }
              />
            ))}
          </ul>
        )}
        <button
          type="button"
          className="btn-secondary"
          onClick={add}
          disabled={rules.conditions.length >= 8}
        >
          + Add a condition
        </button>
      </div>

      <div
        role="status"
        aria-live="polite"
        className="rounded-2xl bg-accent-soft p-4 text-sm"
      >
        {!ok ? (
          <span>Fill in every condition to see who matches.</span>
        ) : preview.isPending || !p ? (
          <span className="text-muted">Counting…</span>
        ) : (
          <>
            <p className="font-semibold text-accent-dark">
              {num(p.count)} {p.count === 1 ? "person" : "people"} match
              {p.total > 0 && (
                <span className="font-normal">
                  {" "}
                  ({Math.round((p.count / p.total) * 100)}% of {num(p.total)})
                </span>
              )}
            </p>
            <p className="mt-0.5 text-muted">{p.summary}</p>
            {p.sample.length > 0 && (
              <p className="mt-2 text-muted">
                For example: {p.sample.map((s) => s.name || s.email).join(", ")}
              </p>
            )}
          </>
        )}
      </div>

      {save.isError && (
        <p role="alert" className="text-sm text-red-700">
          {save.error instanceof Error
            ? save.error.message
            : "Could not save the segment."}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          className="btn-primary"
          disabled={save.isPending || !name.trim() || !ok}
        >
          {save.isPending ? "Saving…" : id ? "Save changes" : "Create segment"}
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => onDone(false)}
        >
          Cancel
        </button>
        <Badge>Segments update on their own as people change</Badge>
      </div>
    </form>
  );
}
