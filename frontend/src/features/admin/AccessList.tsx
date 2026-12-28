import type { UseMutationResult, UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";

import type { AdminAccessList, AdminAccessPerson } from "./api";
import { Avatar, Badge, SearchField, when } from "./ui";

/** Who asked for something that is switched on per person, who has it, and a switch for each. */
export function AccessList({
  name,
  title,
  line,
  useList,
  useSet,
}: {
  name: string;
  title: string;
  line: string;
  useList: (q: string) => UseQueryResult<AdminAccessList>;
  useSet: () => UseMutationResult<
    AdminAccessPerson,
    Error,
    { id: string; access: "active" | "none" }
  >;
}) {
  const [q, setQ] = useState("");
  const [typed, setTyped] = useState("");
  const list = useList(q);
  const set = useSet();
  const d = list.data;
  return (
    <section
      className="overflow-hidden rounded-3xl bg-surface shadow-card"
      aria-label={name}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 p-5 pb-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight">{title}</h2>
          <p className="mt-0.5 text-sm text-muted">{line}</p>
        </div>
        {d && (
          <p className="flex gap-2 text-sm">
            <Badge tone={d.requested > 0 ? "warn" : "default"}>
              {d.requested} waiting
            </Badge>
            <Badge tone="good">{d.active} switched on</Badge>
          </p>
        )}
      </div>
      <form
        role="search"
        className="flex gap-2 px-5 pb-3"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(typed.trim());
        }}
      >
        <SearchField
          id={`access-q-${name.toLowerCase().replace(/\W+/g, "-")}`}
          label="Find a person by email"
          placeholder="Find a person by email"
          value={typed}
          onChange={setTyped}
        />
        <button type="submit" className="btn-secondary">
          Find
        </button>
      </form>
      {list.isPending ? (
        <p className="px-5 pb-5 text-sm text-muted">Loading…</p>
      ) : !d || d.items.length === 0 ? (
        <p className="px-5 pb-6 text-sm text-muted">
          {q ? "Nobody matches that." : "Nobody has asked for it yet."}
        </p>
      ) : (
        <ul className="pb-2">
          {d.items.map((p) => (
            <li
              key={p.id}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-accent-soft/40"
            >
              <span className="flex min-w-0 items-center gap-3">
                <Avatar name={p.name || p.email} />
                <span className="min-w-0">
                  <span className="block break-all font-medium">{p.email}</span>
                  <span className="block text-sm text-muted">
                    {p.name ? `${p.name} · ` : ""}
                    {p.access === "requested"
                      ? `asked ${p.requested_at ? when(p.requested_at) : "recently"}`
                      : p.access === "active"
                        ? "switched on"
                        : "not switched on"}
                  </span>
                </span>
              </span>
              <span className="flex items-center gap-2">
                {p.access === "requested" && <Badge tone="warn">Waiting</Badge>}
                {p.access === "active" && <Badge tone="good">On</Badge>}
                {p.access !== "active" && (
                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    disabled={set.isPending}
                    onClick={() => set.mutate({ id: p.id, access: "active" })}
                  >
                    Switch on
                  </button>
                )}
                {p.access !== "none" && (
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    disabled={set.isPending}
                    onClick={() => set.mutate({ id: p.id, access: "none" })}
                  >
                    {p.access === "requested" ? "Decline" : "Switch off"}
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {set.isError && (
        <p role="alert" className="notice-error">
          That did not save. Try again.
        </p>
      )}
    </section>
  );
}
