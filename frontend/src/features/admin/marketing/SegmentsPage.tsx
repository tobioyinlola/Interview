import { useState } from "react";
import { Link } from "react-router-dom";

import type { Rules, SegmentOut } from "../../../api/types";
import { Badge, Empty, Failed, Loading, PageHead, Panel, num } from "../ui";
import {
  type SegmentDraft,
  useBuilder,
  useDeleteSegment,
  useSegments,
  useTagSegment,
} from "./api";
import { MarketingNav } from "./MarketingNav";
import { STARTERS, SegmentBuilder } from "./SegmentBuilder";

const BLANK: SegmentDraft = {
  name: "",
  description: "",
  rules: { match: "all", conditions: [] },
};

function Card({
  s,
  total,
  onEdit,
}: {
  s: SegmentOut;
  total: number;
  onEdit: () => void;
}) {
  const del = useDeleteSegment();
  const tag = useTagSegment();
  const [tagging, setTagging] = useState(false);
  const [label, setLabel] = useState("");
  const [msg, setMsg] = useState("");
  const share = total > 0 ? Math.round((s.people / total) * 100) : 0;
  return (
    <li className="rounded-3xl bg-surface p-5 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-semibold">{s.name}</h3>
          {s.description && (
            <p className="text-sm text-muted">{s.description}</p>
          )}
          <p className="mt-1 text-sm">{s.summary}</p>
        </div>
        <div className="text-right">
          <p className="text-2xl font-bold tabular-nums">{num(s.people)}</p>
          <p className="text-xs text-muted">
            {s.people === 1 ? "person" : "people"} · {share}%
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-secondary btn-sm" onClick={onEdit}>
          Edit
        </button>
        <button
          type="button"
          className="btn-secondary btn-sm"
          onClick={() => setTagging(!tagging)}
        >
          Tag everyone
        </button>
        <Link
          to="/admin/marketing/notifications"
          state={{ segmentId: s.id }}
          className="btn-secondary btn-sm"
        >
          Send a notification
        </Link>
        <button
          type="button"
          className="btn-danger-outline btn-sm"
          disabled={del.isPending}
          onClick={() => {
            const warn =
              s.used_by > 0
                ? ` ${s.used_by} notification${s.used_by === 1 ? "" : "s"} use it and will be paused.`
                : "";
            if (window.confirm(`Delete “${s.name}”?${warn}`)) del.mutate(s.id);
          }}
        >
          Delete
        </button>
        {s.used_by > 0 && (
          <Badge tone="accent">
            used by {s.used_by} notification{s.used_by === 1 ? "" : "s"}
          </Badge>
        )}
      </div>
      {tagging && (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          aria-label={`Tag everyone in ${s.name}`}
          onSubmit={(e) => {
            e.preventDefault();
            tag.mutate(
              { id: s.id, tag: label },
              {
                onSuccess: (r) => {
                  setMsg(
                    `Tagged ${num(r.newly_tagged)} ${r.newly_tagged === 1 ? "person" : "people"} “${r.tag}”.`,
                  );
                  setLabel("");
                  setTagging(false);
                },
              },
            );
          }}
        >
          <div>
            <label
              htmlFor={`tag-${s.id}`}
              className="block text-sm font-medium"
            >
              Tag
            </label>
            <input
              id={`tag-${s.id}`}
              value={label}
              maxLength={30}
              required
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. beta-testers"
              className="input mt-1"
            />
          </div>
          <button
            type="submit"
            className="btn-primary"
            disabled={tag.isPending}
          >
            Add tag
          </button>
        </form>
      )}
      {tag.isError && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {tag.error instanceof Error ? tag.error.message : "Could not tag."}
        </p>
      )}
      {msg && (
        <p role="status" className="mt-2 text-sm text-emerald-700">
          {msg}
        </p>
      )}
    </li>
  );
}

/** Saved groups of people, described in plain rules. Used to aim notifications and to find
 *  people; always current, never a list that goes stale. */
export function SegmentsPage() {
  const segs = useSegments();
  const builder = useBuilder();
  const [editing, setEditing] = useState<{
    id: string | null;
    draft: SegmentDraft;
  } | null>(null);

  if (segs.isPending || builder.isPending) return <Loading what="segments" />;
  if (segs.isError || builder.isError || !segs.data || !builder.data)
    return <Failed what="segments" />;
  const list = segs.data.segments;

  return (
    <div className="space-y-6">
      <PageHead
        title="Segments"
        intro="A segment is a group of people picked by simple rules, like “joined this week and has not practised”. It updates by itself as people change, and you can aim a notification at it."
        right={
          !editing && (
            <button
              type="button"
              className="btn-primary"
              onClick={() => setEditing({ id: null, draft: BLANK })}
            >
              + New segment
            </button>
          )
        }
      />
      <MarketingNav />

      {editing && (
        <Panel
          id="seg-builder"
          title={editing.id ? "Edit segment" : "New segment"}
          note="Pick who should be in it. The count updates as you go."
        >
          {!editing.id && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Start from an idea</p>
              <div className="flex flex-wrap gap-2">
                {STARTERS.map((s) => (
                  <button
                    key={s.name}
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() =>
                      setEditing({
                        id: null,
                        draft: {
                          name: s.name,
                          description: s.description,
                          rules: s.rules,
                        },
                      })
                    }
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          <SegmentBuilder
            key={`${editing.id}-${editing.draft.name}`}
            builder={builder.data}
            id={editing.id}
            initial={editing.draft}
            onDone={() => setEditing(null)}
          />
        </Panel>
      )}

      {list.length === 0 && !editing ? (
        <Empty>
          No segments yet. Create one to group people, for example everyone who
          joined this week, then aim a notification at them.
        </Empty>
      ) : (
        <ul className="space-y-3" aria-label="Segments">
          {list.map((s) => (
            <Card
              key={s.id}
              s={s}
              total={segs.data.total_people}
              onEdit={() =>
                setEditing({
                  id: s.id,
                  draft: {
                    name: s.name,
                    description: s.description,
                    rules: s.rules as unknown as Rules,
                  },
                })
              }
            />
          ))}
        </ul>
      )}
    </div>
  );
}
