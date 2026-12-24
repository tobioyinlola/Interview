import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { useMe } from "../../api/hooks";
import { RoleInput } from "../../ui/Pickers";
import { Wordmark } from "../landing/Logo";
import { REGIONS } from "../startups/outreach";
import { useIntroPreview } from "./api";
import { saveStart, savedStart } from "./start";

const STEPS = [
  ["Add your CV", "And the role you want."],
  ["Read the message", "Written from your real experience. Change anything."],
  ["Send it", "From your own email. Replies come to you."],
];

/** The words typed, once they stop changing for a moment. */
function useSettled(value: string, ms = 400): string {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** The public page: say a role, see real startups that suit it, sign up to write to one. */
export function FoundersPage() {
  const { data: me } = useMe();
  const navigate = useNavigate();
  const [role, setRole] = useState(() => savedStart()?.role ?? "");
  const [region, setRegion] = useState(() => savedStart()?.region ?? "");
  const asked = useSettled(role.trim());
  const found = useIntroPreview(asked, region);
  const matches = asked.length >= 2 ? (found.data?.matches ?? []) : [];
  const mine = me?.founder_intro === true;
  const open = mine || found.data?.open === true;

  useEffect(() => {
    const before = document.title;
    document.title = "Reach a startup founder, free | InterviewMeet";
    return () => {
      document.title = before;
    };
  }, []);

  const go = () => {
    saveStart({ role: role.trim(), region });
    navigate(me ? "/founder" : "/signup");
    window.scrollTo(0, 0); // the next page starts at its top
  };

  return (
    <div className="min-h-screen bg-canvas text-ink [min-height:100dvh]">
      <header className="px-5 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6">
        <div className="mx-auto flex max-w-5xl items-center justify-between py-2">
          <Link to="/" aria-label="InterviewMeet home">
            <Wordmark />
          </Link>
          {!me && (
            <Link
              to="/login"
              onClick={() => saveStart({ role: role.trim(), region })}
              className="inline-flex min-h-[44px] items-center text-sm font-medium hover:text-accent-dark"
            >
              Sign in
            </Link>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-5 pb-20 pt-10 sm:px-6 sm:pt-16">
        <h1 className="text-4xl font-semibold leading-[1.08] tracking-tight sm:text-6xl">
          Reach a founder. <em className="text-accent">Free, every week.</em>
        </h1>
        <p className="mt-5 text-lg text-muted">
          Say the role. We find a startup that fits and write the message from
          your CV. You send it.
        </p>

        <form
          className="card mt-8 space-y-4 sm:p-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (open && role.trim().length >= 2) go();
          }}
        >
          <RoleInput
            id="founder-role"
            label="Role you want"
            value={role}
            onChange={setRole}
            placeholder="e.g. Product designer"
          />
          <Regions value={region} onChange={setRegion} />

          {matches.length > 0 && (
            <ul aria-label="Startups that fit" className="space-y-2">
              {matches.map((m) => (
                <li key={m.name} className="rounded-xl bg-canvas p-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 truncate font-semibold">{m.name}</p>
                    {(m.opening || m.hiring) && (
                      <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                        {m.opening ? "Open role" : "Hiring"}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-sm text-muted">{m.one_liner}</p>
                  {m.opening && <p className="mt-1 text-sm">{m.opening}</p>}
                </li>
              ))}
            </ul>
          )}
          {asked.length >= 2 && found.isSuccess && matches.length === 0 && (
            <p role="status" className="text-sm text-muted">
              No close match yet. Try a broader role.
            </p>
          )}
          {found.isError && (
            <p role="alert" className="notice-error">
              We couldn&apos;t load startups. Try again in a moment.
            </p>
          )}

          <button
            type="submit"
            className="btn-primary btn-lg w-full"
            disabled={!open || role.trim().length < 2}
          >
            {found.data && !open ? "Opening soon" : "Write my message"}
          </button>
          {found.data && (
            <p className="text-center text-sm text-muted">
              {found.data.label} startups. No card needed.
            </p>
          )}
        </form>

        <ol className="mt-12 grid gap-6 sm:grid-cols-3">
          {STEPS.map(([title, line], i) => (
            <li key={title}>
              <span
                aria-hidden="true"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-ink text-sm font-semibold text-surface"
              >
                {i + 1}
              </span>
              <p className="mt-3 font-semibold">{title}</p>
              <p className="mt-1 text-sm text-muted">{line}</p>
            </li>
          ))}
        </ol>
        <p className="mt-12 text-sm text-muted">
          Startups publish these addresses themselves. Each hears from one of us
          at a time, and a &ldquo;no thanks&rdquo; is final.{" "}
          <Link to="/privacy" className="underline">
            Privacy
          </Link>
        </p>
      </main>
    </div>
  );
}

/** One place or anywhere: a short row of choices. */
export function Regions({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  const all = [
    { id: "", label: "Anywhere" },
    ...REGIONS.map((r) => ({ id: r.id, label: r.label.split(" (")[0] })),
  ];
  return (
    <fieldset>
      <legend className="text-sm font-medium">Where</legend>
      <div className="mt-1.5 flex flex-wrap gap-2">
        {all.map((r) => (
          <label
            key={r.id}
            className={`flex min-h-[44px] cursor-pointer items-center rounded-full px-4 text-sm font-medium transition-colors focus-within:ring-2 focus-within:ring-accent ${
              value === r.id
                ? "bg-ink text-surface"
                : "bg-accent-soft text-accent-dark hover:bg-accent/15"
            }`}
          >
            <input
              type="radio"
              name="founder-region"
              value={r.id}
              checked={value === r.id}
              onChange={() => onChange(r.id)}
              className="sr-only"
            />
            {r.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
