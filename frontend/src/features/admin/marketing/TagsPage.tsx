import { useState } from "react";

import type { TagInfo } from "../../../api/types";
import { Badge, Empty, Failed, Loading, PageHead, Panel, num } from "../ui";
import { useDeleteTag, useRefreshTags, useTags } from "./api";
import { MarketingNav } from "./MarketingNav";

const GROUPS: [string, string][] = [
  ["Experience", "Where they are in their journey"],
  ["Interaction", "What they do with the product"],
  ["Platform", "Where and how they use it"],
  ["Yours", "Tags you added yourself"],
];

function TagList({ tags }: { tags: TagInfo[] }) {
  const del = useDeleteTag();
  return (
    <ul className="divide-y divide-panel">
      {tags.map((t) => (
        <li key={t.tag} className="flex flex-wrap items-center gap-3 px-6 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">
              {t.label}{" "}
              {t.source === "auto" && <Badge tone="accent">automatic</Badge>}
            </p>
            <p className="text-xs text-muted">{t.description}</p>
          </div>
          <p className="text-sm tabular-nums">
            <span className="font-semibold">{num(t.people)}</span>{" "}
            <span className="text-muted">
              {t.people === 1 ? "person" : "people"}
            </span>
          </p>
          {t.source === "manual" && (
            <button
              type="button"
              className="btn-danger-outline btn-sm"
              disabled={del.isPending}
              onClick={() => {
                if (window.confirm(`Take “${t.tag}” off ${t.people} people?`))
                  del.mutate(t.tag);
              }}
            >
              Remove from everyone
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Every tag on the platform and how many people have it. Automatic tags follow what people do;
 *  your own tags stay until you remove them. */
export function TagsPage() {
  const q = useTags();
  const refresh = useRefreshTags();
  const [done, setDone] = useState(false);
  if (q.isPending) return <Loading what="tags" />;
  if (q.isError || !q.data) return <Failed what="tags" />;
  const tags = q.data.tags;
  return (
    <div className="space-y-6">
      <PageHead
        title="Tags"
        intro="Short labels on people, across their whole time here. Automatic tags are worked out from what people do and refresh every few minutes. Add your own on a person's page or to a whole segment."
        right={
          <button
            type="button"
            className="btn-secondary"
            disabled={refresh.isPending}
            onClick={() =>
              refresh.mutate(undefined, { onSuccess: () => setDone(true) })
            }
          >
            {refresh.isPending ? "Refreshing…" : "Refresh now"}
          </button>
        }
      />
      <MarketingNav />
      {done && (
        <p role="status" className="text-sm text-emerald-700">
          Tags are up to date.
        </p>
      )}
      <p className="text-sm text-muted">
        {num(q.data.people_tagged)}{" "}
        {q.data.people_tagged === 1 ? "person has" : "people have"} at least one
        tag. Use any tag as a condition in a segment.
      </p>
      {tags.length === 0 ? (
        <Empty>No tags yet.</Empty>
      ) : (
        GROUPS.map(([g, note]) => {
          const rows = tags.filter((t) => t.group === g);
          if (rows.length === 0) return null;
          return (
            <Panel key={g} id={`tags-${g}`} title={g} note={note} flush>
              <TagList tags={rows} />
            </Panel>
          );
        })
      )}
    </div>
  );
}
