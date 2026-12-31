import { Check, Copy } from "lucide-react";
import { useState } from "react";

import type { Place, Shares } from "./shares";

const ON_PHONE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

/** What to do once the network has opened. */
const HOW: Record<string, string> = {
  whatsapp: "Choose My status, then send.",
  x: "Press Post.",
  linkedin: "Paste the words, then press Post.",
};

/** One place to share. `short` keeps the words folded away and says how to do it instead. */
export function PlaceRow({
  p,
  short,
  onShare,
}: {
  p: Place;
  short?: boolean;
  onShare?: () => void;
}) {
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
  const words = (
    <>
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
    </>
  );
  return (
    <li
      className={
        short
          ? "flex flex-col rounded-2xl bg-canvas p-4"
          : "rounded-3xl bg-surface p-5 shadow-card"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {short ? (
          <h3 className="font-semibold">{p.label}</h3>
        ) : (
          <h2 className="font-semibold">{p.label}</h2>
        )}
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
              onShare?.();
              if (p.paste) void copy();
            }}
          >
            Share
          </a>
        )}
      </div>
      {!short ? (
        words
      ) : p.seen ? null : (
        <>
          <p className="mt-1 text-sm text-muted">{HOW[p.key]}</p>
          <details className="text-sm">
            <summary className="flex min-h-[44px] cursor-pointer items-center text-muted hover:text-ink">
              See the words
            </summary>
            {words}
          </details>
        </>
      )}
      {pressed && !p.seen && (
        <p role="status" className="text-sm">
          {p.paste && copied ? "Words copied: paste them in your post. " : ""}
          {p.key === "whatsapp" && !short ? `${HOW.whatsapp} ` : ""}
          Waiting for your post…
        </p>
      )}
    </li>
  );
}

/** How many of the places are done, as pieces of a line. */
export function SharedBar({ d }: { d: Shares }) {
  const done = Math.min(d.done, d.needed);
  return (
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
  );
}
