import type { ReactNode } from "react";

import { SitePage } from "../site/Site";

/** Change this whenever the wording of any of these pages changes. */
const UPDATED = "25 December 2026";

export type Section = [id: string, title: string, body: ReactNode];
export type Group = [title: string, sections: Section[]];

/** A small table that turns into stacked cards on a phone, so nothing scrolls sideways. */
export function Table({
  about,
  head,
  rows,
}: {
  about: string;
  head: string[];
  rows: ReactNode[][];
}) {
  return (
    <table className="w-full text-left text-[0.95rem] max-sm:block">
      <caption className="sr-only">{about}</caption>
      <thead className="max-sm:sr-only">
        <tr className="border-b border-line-strong">
          {head.map((h) => (
            <th key={h} scope="col" className="py-2.5 pr-4 font-semibold">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="max-sm:block">
        {rows.map((row, r) => (
          <tr
            key={r}
            className="border-b border-line-strong align-top max-sm:block max-sm:py-3"
          >
            {row.map((cell, i) =>
              i === 0 ? (
                <th
                  key={i}
                  scope="row"
                  className="py-3 pr-4 font-semibold max-sm:block max-sm:p-0"
                >
                  {cell}
                </th>
              ) : (
                <td
                  key={i}
                  className="py-3 pr-4 last:pr-0 max-sm:mt-1 max-sm:block max-sm:p-0"
                >
                  {row.length > 2 && (
                    <span aria-hidden="true" className="text-muted sm:hidden">
                      {head[i]}:{" "}
                    </span>
                  )}
                  {cell}
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A long page to read: what matters first, a list to jump around with, then the whole text. */
export function Legal({
  title,
  about,
  short,
  groups,
}: {
  title: string;
  about: string;
  short: string[];
  groups: Group[];
}) {
  const order = groups.flatMap(([, s]) => s.map(([id]) => id));
  const number = (id: string) => order.indexOf(id) + 1;
  const jump = (
    <ol className="space-y-5 text-sm text-muted">
      {groups.map(([name, sections]) => (
        <li key={name}>
          <span className="font-semibold text-ink">{name}</span>
          <ol className="mt-1">
            {sections.map(([id, heading]) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  className="flex min-h-[44px] items-center gap-2 hover:text-ink lg:min-h-0 lg:py-1"
                >
                  <span className="w-5 shrink-0 tabular-nums">
                    {number(id)}
                  </span>
                  {heading}
                </a>
              </li>
            ))}
          </ol>
        </li>
      ))}
    </ol>
  );
  return (
    <SitePage title={title} about={about}>
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6 sm:pt-16 lg:pb-24">
        <h1 className="max-w-3xl text-[2.6rem] font-semibold leading-none tracking-[-0.045em] sm:text-7xl">
          {title}
        </h1>
        <p className="mt-5 text-muted">Last updated {UPDATED}</p>
        <section aria-labelledby="short-h" className="mt-10 max-w-3xl">
          <h2 id="short-h" className="text-lg font-semibold">
            In short
          </h2>
          <ul className="mt-3 space-y-3 text-xl leading-snug tracking-tight sm:text-2xl">
            {short.map((s) => (
              <li key={s} className="flex gap-4">
                <span
                  aria-hidden="true"
                  className="mt-[0.45em] h-2.5 w-2.5 shrink-0 rounded-[0.2rem] bg-accent"
                />
                {s}
              </li>
            ))}
          </ul>
          <p className="mt-5 text-sm text-muted">
            This summary helps you find your way. The full text below is what
            counts.
          </p>
        </section>
        <div className="mt-14 grid gap-10 border-t border-line-strong pt-10 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-16">
          <nav aria-label="On this page" className="hidden lg:block">
            <div className="sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto pb-6">
              {jump}
            </div>
          </nav>
          <details className="group border-b border-line-strong pb-4 lg:hidden">
            <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between font-semibold [&::-webkit-details-marker]:hidden">
              On this page
              <span
                aria-hidden="true"
                className="text-2xl font-normal transition-transform group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <nav aria-label="On this page, short list" className="pt-2">
              {jump}
            </nav>
          </details>
          <div className="max-w-2xl space-y-20">
            {groups.map(([name, sections]) => (
              <div key={name} className="space-y-12">
                <p className="text-sm font-semibold text-accent-dark">{name}</p>
                {sections.map(([id, heading, body]) => (
                  <section
                    key={id}
                    id={id}
                    aria-labelledby={`${id}-h`}
                    className="scroll-mt-24"
                  >
                    <h2
                      id={`${id}-h`}
                      className="text-2xl font-semibold tracking-tight"
                    >
                      {number(id)}. {heading}
                    </h2>
                    <div className="mt-3 space-y-3 leading-relaxed text-ink/90 [&_a]:text-ink [&_a]:underline [&_h3]:pt-2 [&_h3]:font-semibold [&_h3]:text-ink [&_li]:pl-1 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
                      {body}
                    </div>
                  </section>
                ))}
              </div>
            ))}
          </div>
        </div>
      </main>
    </SitePage>
  );
}
