import { ArrowDown, ArrowUp, X } from "lucide-react";
import { type MouseEvent, useEffect, useRef } from "react";
import { Link } from "react-router-dom";

import type { AAApplication } from "../../api/types";
import { ApplicationView } from "./ApplicationPage";
import { statusOf } from "./status";
import { Pill, STAGE, day } from "./ui";

/** A column title that sorts the whole list, not only the rows on screen. */
function SortBy({
  by,
  sort,
  onSort,
  children,
}: {
  by: string;
  sort: string;
  onSort: (s: string) => void;
  children: string;
}) {
  const on = sort.replace("-", "") === by;
  const down = sort.startsWith("-");
  // dates start with the newest, names with A
  const next = on ? (down ? by : `-${by}`) : by === "date" ? "-date" : by;
  const Arrow = down ? ArrowDown : ArrowUp;
  return (
    <th
      scope="col"
      aria-sort={on ? (down ? "descending" : "ascending") : "none"}
      className={`px-4 font-medium ${by === "title" ? "w-[34%]" : by === "date" ? "w-36" : ""}`}
    >
      <button
        type="button"
        className="inline-flex min-h-[44px] items-center gap-1 hover:text-ink"
        onClick={() => onSort(next)}
      >
        {children}
        {on && <Arrow aria-hidden="true" size={14} />}
      </button>
    </th>
  );
}

export function ApplicationTable({
  items,
  sort,
  onSort,
  open,
  onOpen,
  picked,
  onPick,
}: {
  items: AAApplication[];
  sort: string;
  onSort: (s: string) => void;
  open: string | null;
  onOpen: (id: string) => void;
  picked: Set<string> | null; // null: this list has nothing to select
  onPick: (id: string) => void;
}) {
  // opening in a new tab still works, as with any link
  const click = (e: MouseEvent, id: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    e.stopPropagation();
    onOpen(id);
  };
  return (
    <div className="list-card">
      <table className="w-full table-fixed text-left text-sm">
        <thead className="border-b border-line text-muted">
          <tr>
            {picked && (
              <th scope="col" className="w-12">
                <span className="sr-only">Select</span>
              </th>
            )}
            <SortBy by="title" sort={sort} onSort={onSort}>
              Role
            </SortBy>
            <SortBy by="company" sort={sort} onSort={onSort}>
              Company
            </SortBy>
            {!open && (
              <th scope="col" className="px-4 font-medium">
                Place
              </th>
            )}
            <th scope="col" className="w-48 px-4 font-medium">
              Status
            </th>
            {!open && (
              <SortBy by="date" sort={sort} onSort={onSort}>
                Date
              </SortBy>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {items.map((a) => (
            <tr
              key={a.id}
              onClick={(e) => click(e, a.id)}
              className={`cursor-pointer ${open === a.id ? "bg-accent-soft" : "hover:bg-canvas"}`}
            >
              {picked && (
                <td className="pl-4" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    aria-label={`Select ${a.posting.title} at ${a.posting.company}`}
                    className="h-5 w-5 accent-accent"
                    checked={picked.has(a.id)}
                    onChange={() => onPick(a.id)}
                  />
                </td>
              )}
              <td className="px-4 py-3.5">
                <Link
                  id={`row-${a.id}`}
                  to={`/auto-apply/applications/${a.id}`}
                  aria-current={open === a.id ? "true" : undefined}
                  className="font-medium hover:underline"
                  onClick={(e) => click(e, a.id)}
                >
                  {a.posting.title}
                </Link>
                {a.skip_reason && (
                  <p className="mt-0.5 text-xs text-muted">{a.skip_reason}</p>
                )}
              </td>
              <td className="truncate px-4">{a.posting.company}</td>
              {!open && (
                <td className="truncate px-4 text-muted">
                  {a.posting.region ?? "Not given"}
                </td>
              )}
              <td className="px-4 py-2">
                <Pill status={statusOf(a)} />
                {a.recruiting_stage && (
                  <span className="mt-1 block text-xs font-medium">
                    {STAGE[a.recruiting_stage] ?? a.recruiting_stage}
                  </span>
                )}
              </td>
              {!open && (
                <td className="px-4 text-muted">{day(a.created_at)}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The open application, beside the list. Escape or the cross puts the person back on its row. */
export function ApplicationPanel({
  id,
  close,
}: {
  id: string;
  close: () => void;
}) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  const leave = () => {
    close();
    document.getElementById(`row-${id}`)?.focus();
  };
  return (
    <aside
      ref={box}
      tabIndex={-1}
      aria-label="Application details"
      onKeyDown={(e) => e.key === "Escape" && leave()}
      className="sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto rounded-3xl bg-surface p-5 shadow-card outline-none [&_.card]:p-0 [&_.card]:shadow-none"
    >
      <button
        type="button"
        aria-label="Close details"
        onClick={leave}
        className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full hover:bg-canvas"
      >
        <X aria-hidden="true" size={20} />
      </button>
      <ApplicationView id={id} panel />
    </aside>
  );
}
