import { LogoMark } from "../features/landing/Logo";

/** The RoleQuiver logo at work: the ring turns, and the orange square blinks out and lands back in
 *  its place. It is the one sign of loading everywhere: before the app starts (the same markup is in
 *  index.html), in the installed apps' opening, and while a page fetches what it needs. For people
 *  who ask for less motion it only fades gently. */
export function LogoLoader({
  className = "h-16 w-16",
}: {
  className?: string;
}) {
  return (
    <LogoMark
      className={`ql ${className}`}
      ringClass="ql-ring"
      blockClass="ql-block"
    />
  );
}

/** What a page shows while its data arrives. A quick answer never shows it: it waits a moment before
 *  it appears. `full` covers the whole window, for the time before there is a page at all; it is
 *  there at once, because it takes over from the one in index.html. The words are for screen
 *  readers. */
export function Loading({
  label = "Loading…",
  full = false,
}: {
  label?: string;
  full?: boolean;
}) {
  return (
    <main
      aria-busy="true"
      className={full ? "ql-full" : "ql-page"}
      data-testid="loading"
    >
      <span className="sr-only">{label}</span>
      <LogoLoader className={full ? "h-24 w-24" : undefined} />
    </main>
  );
}

/** A list inside a page that is still loading: the shape of its rows, so nothing jumps. */
export function LoadingRows({ label = "Loading…" }: { label?: string }) {
  return (
    <div aria-busy="true">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="animate-pulse space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-16 rounded-2xl bg-surface shadow-card" />
        ))}
      </div>
    </div>
  );
}
