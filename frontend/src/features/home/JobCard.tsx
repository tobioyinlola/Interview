import { Bookmark, MapPin } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import type { AAApplication } from "../../api/types";
import { useSave } from "../autoapply/api";
import { salary, tileOf, words } from "../autoapply/jobs";
import { Pill, STAGE } from "../autoapply/ui";

/** A company's first letter on its own colour. We have no logos, and will not guess at one. */
export function Tile({
  company,
  big = false,
}: {
  company: string;
  big?: boolean;
}) {
  const [from, to] = tileOf(company);
  return (
    <span
      aria-hidden="true"
      style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
      className={`flex shrink-0 items-center justify-center font-bold text-surface ${
        big
          ? "h-14 w-14 rounded-[17px] text-2xl"
          : "h-12 w-12 rounded-2xl text-xl"
      }`}
    >
      {(company.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}

export const Tag = ({ children }: { children: ReactNode }) => (
  <span className="rounded-full bg-canvas px-2.5 py-1 text-xs font-medium text-muted">
    {children}
  </span>
);

export const tagsOf = (p: AAApplication["posting"]) =>
  [p.arrangement, p.contract, p.seniority]
    .filter((x): x is string => !!x)
    .map((t) => <Tag key={t}>{words(t)}</Tag>);

/** The pay on the left, the place on the right. */
export function PayAndPlace({ p }: { p: AAApplication["posting"] }) {
  const pay = salary(p);
  return (
    <span className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-sm text-muted">
      <span className="truncate">
        Salary:{" "}
        {pay ? (
          <>
            <span className="font-semibold text-ink">{pay[0]}</span>
            {pay[1] && ` / ${pay[1]}`}
          </>
        ) : (
          "not listed"
        )}
      </span>
      {p.region && (
        <span className="flex min-w-0 items-center gap-1">
          <MapPin aria-hidden="true" size={16} className="shrink-0" />
          <span className="truncate">{p.region}</span>
        </span>
      )}
    </span>
  );
}

/** One job in a list: opens the application, with a bookmark in the corner. */
export function JobCard({ a }: { a: AAApplication }) {
  const save = useSave();
  const p = a.posting;
  return (
    <li className="relative rounded-[1.75rem] bg-surface shadow-card transition-shadow hover:shadow-lift">
      <Link
        to={`/auto-apply/applications/${a.id}`}
        aria-label={`${p.title} at ${p.company}`}
        className="flex h-full flex-col gap-3.5 rounded-[1.75rem] p-5 active:opacity-70"
      >
        <span className="flex items-center gap-3 pr-12">
          <Tile company={p.company} />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 font-semibold">{p.title}</span>
            <span className="block truncate text-sm text-muted">
              {p.company}
            </span>
          </span>
        </span>
        {p.summary && (
          <span className="line-clamp-2 text-sm text-muted">{p.summary}</span>
        )}
        <span className="flex flex-wrap items-center gap-2">
          {a.recruiting_stage ? (
            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-900">
              {STAGE[a.recruiting_stage] ?? a.recruiting_stage}
            </span>
          ) : a.status === "eligible" && a.picked ? (
            <Tag>With Auto-Apply</Tag>
          ) : (
            <Pill status={a.status} />
          )}
          {tagsOf(p)}
        </span>
        <span className="mt-auto">
          <PayAndPlace p={p} />
        </span>
      </Link>
      <button
        type="button"
        aria-pressed={!!a.saved}
        aria-label={`Save ${p.title} at ${p.company}`}
        onClick={() => save.mutate({ id: a.id, saved: !a.saved })}
        className="absolute right-4 top-5 flex h-11 w-11 items-center justify-center rounded-full bg-canvas hover:bg-line"
      >
        <Bookmark
          aria-hidden="true"
          size={20}
          fill={a.saved ? "currentColor" : "none"}
        />
      </button>
    </li>
  );
}
