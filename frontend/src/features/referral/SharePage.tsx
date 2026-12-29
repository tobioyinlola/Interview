import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { apiFetch } from "../../api/client";
import type { components } from "../../api/schema";
import { Loading } from "../../ui/Loading";
import { Fail } from "../autoapply/ui";

type Shares = components["schemas"]["SharesOut"];
type Place = components["schemas"]["SharePlaceOut"];

const useShares = () =>
  useQuery<Shares>({
    queryKey: ["shares"],
    queryFn: () => apiFetch("/api/shares"),
    // each share shows up a few seconds after it is posted
    refetchInterval: (q) => (q.state.data?.locked === false ? false : 4000),
  });

const ON_PHONE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

function PlaceRow({ p }: { p: Place }) {
  const [pressed, setPressed] = useState(false);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${p.words} ${p.link}`);
      setCopied(true);
    } catch {
      /* the words can still be selected and copied by hand */
    }
  };
  return (
    <li className="rounded-3xl bg-surface p-5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">{p.label}</h2>
        {p.seen ? (
          <span className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium">
            <span
              aria-hidden="true"
              className="flex h-6 w-6 items-center justify-center rounded-full bg-accent text-ink"
            >
              <Check size={14} strokeWidth={3} />
            </span>
            Shared
          </span>
        ) : (
          <a
            href={ON_PHONE ? p.compose : p.computer}
            target="_blank"
            rel="noreferrer"
            className="btn-primary"
            aria-label={`Share on ${p.label}`}
            onClick={() => {
              setPressed(true);
              if (p.paste) void copy();
            }}
          >
            Share
          </a>
        )}
      </div>
      <p className="mt-3 whitespace-pre-line text-sm text-muted">
        {p.words} <span className="break-all text-ink">{p.link}</span>
      </p>
      <button
        type="button"
        onClick={() => void copy()}
        className="mt-2 inline-flex min-h-[44px] items-center gap-2 text-sm font-medium"
        aria-label={`Copy the words for ${p.label}`}
      >
        <Copy size={16} aria-hidden="true" />
        {copied ? "Copied" : "Copy"}
      </button>
      {pressed && !p.seen && (
        <p role="status" className="text-sm">
          {p.paste && copied ? "Words copied: paste them in your post. " : ""}
          {p.key === "whatsapp" ? "Choose My status, then send. " : ""}
          Waiting for your post…
        </p>
      )}
    </li>
  );
}

/** New people share RoleQuiver in a few places, and their free applications start. */
export function SharePage() {
  const q = useShares();
  const qc = useQueryClient();
  const locked = q.data?.locked;
  useEffect(() => {
    // the rest of the app stops saying that they wait
    if (locked === false) void qc.invalidateQueries({ queryKey: ["billing"] });
  }, [locked, qc]);
  if (q.isError) return <Fail error={q.error} />;
  if (!q.data) return <Loading label="Loading" />;
  const d = q.data;
  const done = Math.min(d.done, d.needed);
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
            {d.locked && (
              <div
                role="progressbar"
                aria-label="Places shared"
                aria-valuemin={0}
                aria-valuemax={d.needed}
                aria-valuenow={done}
                aria-valuetext={`${done} of ${d.needed}`}
                className="flex gap-2"
              >
                {Array.from({ length: d.needed }, (_, i) => (
                  <span
                    key={i}
                    className={`h-2 flex-1 rounded-full ${i < done ? "bg-accent" : "bg-line"}`}
                  />
                ))}
              </div>
            )}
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
