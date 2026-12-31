import { Link } from "react-router-dom";

import { Loading } from "../../ui/Loading";
import { Fail } from "../autoapply/ui";
import { PlaceRow, SharedBar } from "./places";
import { useShares } from "./shares";

/** New people share RoleQuiver in a few places, and their free applications start. */
export function SharePage() {
  const q = useShares();
  if (q.isError) return <Fail error={q.error} />;
  if (!q.data) return <Loading label="Loading" />;
  const d = q.data;
  return (
    <main className="page-wide">
      <div className="grid items-start gap-6 lg:grid-cols-2 lg:gap-10">
        <div className="space-y-6 lg:sticky lg:top-24">
          <header className="space-y-3">
            <h1 className="text-3xl font-semibold tracking-tight">
              {d.locked
                ? `Share in ${d.needed} places, apply for free`
                : "Your free applications are open"}
            </h1>
            <p className="text-muted">
              {d.locked
                ? "Post your link and leave it up. We tick each one when your post shows it."
                : "Thank you. You can still share: friends join with your code."}
            </p>
            {d.locked && <SharedBar d={d} />}
            {!d.locked && (
              <Link to="/auto-apply" className="btn-primary">
                Go to Auto-Apply
              </Link>
            )}
          </header>
          <figure>
            <img
              src="/share.png?v=2"
              width={1200}
              height={630}
              alt="RoleQuiver. Stop filling in job forms. We do it for you."
              className="h-auto w-full rounded-3xl shadow-card"
            />
            <figcaption className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
              This picture shows with your link.
              <a
                href="/share.png"
                download="RoleQuiver.png"
                className="inline-flex min-h-[44px] items-center text-ink underline"
              >
                Save picture
              </a>
            </figcaption>
          </figure>
        </div>
        <div className="space-y-6">
          <ul className="space-y-3">
            {d.places.map((p) => (
              <PlaceRow key={p.key} p={p} />
            ))}
          </ul>
          {d.locked && (
            <p className="text-sm text-muted">
              Shared but no tick?{" "}
              <Link to="/support" className="text-ink underline">
                Tell us
              </Link>
              .
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
