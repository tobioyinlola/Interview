import { useDigest } from "./api";
import { Section } from "./ui";

/** The last day in ten seconds. Nothing waits for approval, so this is where the person sees what
 * went out, what was skipped and the plain reason why. */
export function DigestCard() {
  const { data: d } = useDigest();
  const checking = d?.checking ?? 0;
  if (!d || d.sent + d.skipped + d.failed + checking === 0) return null;
  return (
    <Section
      id="digest-h"
      title="Last 24 hours"
      hint="What Auto-Apply did for you, without asking."
    >
      <p className="text-sm">
        <strong>{d.sent}</strong> sent · <strong>{d.skipped}</strong> skipped ·{" "}
        <strong>{d.failed}</strong> did not go through
      </p>
      {checking > 0 && (
        <p className="text-xs text-muted">
          {checking} more: checking {checking === 1 ? "it" : "they"} arrived.
        </p>
      )}
      {d.sent > 0 && (
        <p className="text-xs text-muted">
          {d.proven} of {d.sent} have proof of delivery (the employer&apos;s
          confirmation, or a copy in your Sent folder).
        </p>
      )}
      {d.skipped_items.length > 0 && (
        <div>
          <h3 className="text-sm font-medium">Skipped, and why</h3>
          <ul className="mt-1 space-y-1 text-sm text-muted">
            {d.skipped_items.slice(0, 5).map((i, n) => (
              <li key={n}>
                {i.title} at {i.company}: {i.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      {d.failed_items.length > 0 && (
        <div>
          <h3 className="text-sm font-medium">Did not go through</h3>
          <ul className="mt-1 space-y-1 text-sm text-muted">
            {d.failed_items.slice(0, 5).map((i, n) => (
              <li key={n}>
                {i.title} at {i.company}: {i.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}
