import { useState } from "react";

import type { TagOut } from "../../../api/types";
import { Badge } from "../ui";
import { useTagUser } from "./api";

/** A person's tags: automatic ones in purple, yours in grey with a way to remove them. */
export function TagChips({ tags, max }: { tags: TagOut[]; max?: number }) {
  const shown = max ? tags.slice(0, max) : tags;
  return (
    <span className="mt-1 flex flex-wrap gap-1" aria-label="Tags">
      {shown.map((t) => (
        <Badge key={t.tag} tone={t.source === "auto" ? "accent" : "default"}>
          {t.label}
        </Badge>
      ))}
      {max && tags.length > max && (
        <span className="text-[11px] text-muted">+{tags.length - max}</span>
      )}
    </span>
  );
}

/** The tags on one person's page, with a box to add your own and a × to take yours off. */
export function TagEditor({
  userId,
  tags,
}: {
  userId: string;
  tags: TagOut[];
}) {
  const { add, remove } = useTagUser(userId);
  const [draft, setDraft] = useState("");
  return (
    <section aria-label="Tags" className="space-y-2">
      <h2 className="text-base font-semibold tracking-tight">Tags</h2>
      <p className="text-sm text-muted">
        Purple tags are worked out automatically from what they do. Grey tags
        are yours.
      </p>
      <ul className="flex flex-wrap gap-2">
        {tags.length === 0 && (
          <li className="text-sm text-muted">No tags yet.</li>
        )}
        {tags.map((t) => (
          <li key={t.tag} className="inline-flex items-center gap-1">
            <Badge tone={t.source === "auto" ? "accent" : "default"}>
              {t.label}
            </Badge>
            {t.source === "manual" && (
              <button
                type="button"
                aria-label={`Remove tag ${t.label}`}
                className="min-h-[28px] min-w-[28px] rounded-full text-muted hover:text-ink"
                disabled={remove.isPending}
                onClick={() => remove.mutate(t.tag)}
              >
                ×
              </button>
            )}
          </li>
        ))}
      </ul>
      <form
        className="flex flex-wrap items-end gap-2"
        aria-label="Add a tag"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate(draft, { onSuccess: () => setDraft("") });
        }}
      >
        <div>
          <label htmlFor="add-tag" className="block text-sm font-medium">
            Add a tag
          </label>
          <input
            id="add-tag"
            value={draft}
            maxLength={30}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="e.g. beta-tester"
            className="input mt-1"
          />
        </div>
        <button
          type="submit"
          className="btn-secondary"
          disabled={add.isPending || !draft.trim()}
        >
          Add
        </button>
      </form>
      {add.isError && (
        <p role="alert" className="text-sm text-red-700">
          {add.error instanceof Error ? add.error.message : "Could not add it."}
        </p>
      )}
    </section>
  );
}
