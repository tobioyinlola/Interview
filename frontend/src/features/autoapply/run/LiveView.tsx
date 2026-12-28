import { useEffect, useRef, useState } from "react";

import { apiPicture } from "../../../api/client";

const EVERY_MS = 1500;

/** The employer's page as the application is being filled in: a new picture every second or two.
 *  Asking for it is what makes the server take it, so nothing is taken while nobody looks. */
export function LiveView({ company }: { company: string }) {
  const [url, setUrl] = useState("");
  const shown = useRef("");
  useEffect(() => {
    let stop = false;
    let after = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const next = async () => {
      if (document.visibilityState === "visible") {
        try {
          const got = await apiPicture(
            `/api/autoapply/run/live.jpg?after=${after}`,
          );
          if (stop) return;
          if (got) {
            after = got.at;
            const fresh = URL.createObjectURL(got.blob);
            URL.revokeObjectURL(shown.current);
            shown.current = fresh;
            setUrl(fresh);
          }
        } catch {
          /* offline or restarting: try again */
        }
      }
      if (!stop) timer = setTimeout(() => void next(), EVERY_MS);
    };
    void next();
    return () => {
      stop = true;
      clearTimeout(timer);
      URL.revokeObjectURL(shown.current);
      shown.current = "";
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
      {url ? (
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
