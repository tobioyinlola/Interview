import { type MouseEvent, useEffect, useRef, useState } from "react";

import { apiFetch } from "../../../api/client";
import type { AALivePicture } from "../../../api/types";
import { livePath, WAIT_MS } from "./live";

const EVERY_MS = 1500;

/** The employer's page as the application is being filled in: a new picture every second or two.
 *  Asking for it is what makes the server take it, so nothing is taken while nobody looks. */
export function LiveView({
  company,
  onTap,
}: {
  company: string;
  /** The page shows a check: where they tapped the picture, and which picture it was. */
  onTap?: (t: { x: number; y: number; at: number }) => void;
}) {
  const [url, setUrl] = useState("");
  const [dot, setDot] = useState<{ x: number; y: number } | null>(null);
  const at = useRef(0);
  const often = useRef(EVERY_MS);
  useEffect(() => {
    often.current = onTap ? 500 : EVERY_MS;
  }, [onTap]);
  const press = (e: MouseEvent<HTMLButtonElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    // pressed with a key, there is no place on the picture
    if (!e.detail || !box.width || !box.height || !at.current) return;
    const x = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    const y = Math.min(1, Math.max(0, (e.clientY - box.top) / box.height));
    setDot({ x, y });
    onTap?.({ x, y, at: at.current });
  };
  useEffect(() => {
    let stop = false;
    let after = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let asking: AbortController | undefined;
    const next = async () => {
      if (document.visibilityState === "visible") {
        const ask = (asking = new AbortController());
        const late = setTimeout(() => ask.abort(), WAIT_MS);
        try {
          const got = await apiFetch<AALivePicture>(livePath(after), {
            signal: ask.signal,
          });
          if (stop) return;
          if (got.image) {
            after = got.at;
            at.current = got.at;
            setDot(null);
            setUrl(got.image);
          }
        } catch {
          /* offline or restarting: try again */
        } finally {
          clearTimeout(late);
        }
      }
      if (!stop) timer = setTimeout(() => void next(), often.current);
    };
    void next();
    return () => {
      stop = true;
      clearTimeout(timer);
      asking?.abort();
    };
  }, []);
  return (
    <figure className="overflow-hidden rounded-3xl border border-line bg-panel">
      <div className="flex items-center gap-1.5 bg-surface px-4 py-2.5">
        <span
          aria-hidden="true"
          className="h-2.5 w-2.5 animate-pulse rounded-full bg-accent motion-reduce:animate-none"
        />
        <figcaption className="text-xs font-medium">
          Live: {company}'s application page
        </figcaption>
      </div>
      {url && onTap ? (
        <button
          type="button"
          onClick={press}
          className="relative mx-auto block w-full max-w-md touch-manipulation"
        >
          <img
            src={url}
            alt={`The check on ${company}'s page. Tap the picture to pass it`}
            className="block w-full"
            draggable={false}
          />
          {dot && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent bg-accent/30"
              style={{ left: `${dot.x * 100}%`, top: `${dot.y * 100}%` }}
            />
          )}
        </button>
      ) : url ? (
        <img
          src={url}
          alt={`${company}'s application form being filled in`}
          className="block w-full"
        />
      ) : (
        <p className="grid aspect-[16/9] place-items-center p-6 text-sm text-muted">
          Opening the page…
        </p>
      )}
    </figure>
  );
}
