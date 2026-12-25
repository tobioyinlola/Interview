import { Pause, Play, X } from "lucide-react";
import { useInView } from "motion/react";
import { useEffect, useRef, useState } from "react";

import applyPoster from "./media/apply.jpg";
import apply from "./media/apply.mp4";
import founderPoster from "./media/founder.jpg";
import founder from "./media/founder.mp4";
import practicePoster from "./media/practice.jpg";
import practice from "./media/practice.mp4";
import tourPoster from "./media/tour.jpg";
import tourCaptions from "./media/tour.vtt?url&no-inline"; // the site only plays its own files
import tour from "./media/tour.mp4";
import { BIG, Rise, useStill } from "./motion";

/** Short films of the real app, made with a made-up person's account. `lines` are what is being
 *  shown, by the second at which each starts. */
const CLIPS = [
  {
    name: "Auto-Apply",
    src: apply,
    poster: applyPoster,
    lines: [
      [0, "Say what you want. Once."],
      [4.2, "We find the roles and apply."],
      [8.4, "See why each one fits."],
      [13.3, "Every reply in one place."],
    ],
  },
  {
    name: "Reach a founder",
    src: founder,
    poster: founderPoster,
    lines: [
      [0, "Go straight to a founder."],
      [3, "Written from your real CV. You send it."],
    ],
  },
  {
    name: "Interview practice",
    src: practice,
    poster: practicePoster,
    lines: [[0, "A score for every answer, and what to fix."]],
  },
] as const;

export function Clips({ onWatch }: { onWatch: () => void }) {
  const still = useStill();
  const [at, setAt] = useState(0);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(1);
  const [paused, setPaused] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const seen = useInView(video, { amount: 0.4 });
  const clip = CLIPS[at];
  const play = seen && !paused && !still;

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (play) void v.play()?.catch(() => undefined);
    else v.pause();
  }, [play, at]);

  const choose = (i: number) => {
    setAt(i);
    setTime(0);
  };
  const line = [...clip.lines].reverse().find(([t]) => time >= t)?.[1];
  return (
    <section
      id="tour"
      aria-labelledby="tour-h"
      className="mx-auto max-w-6xl scroll-mt-16 px-4 py-16 sm:px-6 sm:py-28"
    >
      <div className="flex flex-wrap items-end justify-between gap-5">
        <h2 id="tour-h" className={BIG}>
          <Rise>See it work.</Rise>
        </h2>
        <button type="button" onClick={onWatch} className="btn-primary btn-lg">
          <Play className="h-4 w-4 fill-current" aria-hidden="true" />
          Watch the full tour
        </button>
      </div>
      <div className="relative mt-8 overflow-hidden rounded-[1.5rem] bg-line shadow-lift sm:rounded-[2.25rem]">
        <video
          key={clip.src}
          ref={video}
          src={clip.src}
          poster={clip.poster}
          muted
          playsInline
          preload="none"
          aria-label={`${clip.name}: ${clip.lines.map((l) => l[1]).join(" ")}`}
          className="block aspect-[16/10] w-full"
          onLoadedMetadata={(e) => setLength(e.currentTarget.duration || 1)}
          onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
          onEnded={() => choose((at + 1) % CLIPS.length)}
        />
        {!still && (
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? "Play the clip" : "Pause the clip"}
            className="absolute bottom-4 right-4 flex h-11 w-11 items-center justify-center rounded-full bg-ink/85 text-surface hover:bg-ink"
          >
            {paused ? (
              <Play className="h-4 w-4 fill-current" />
            ) : (
              <Pause className="h-4 w-4 fill-current" />
            )}
          </button>
        )}
      </div>
      <p className="mt-6 min-h-[2rem] text-center text-xl font-semibold tracking-tight sm:text-3xl">
        {line}
      </p>
      <div
        role="group"
        aria-label="Choose a clip"
        className="mt-5 grid grid-cols-3 items-start gap-2 sm:gap-4"
      >
        {CLIPS.map((c, i) => (
          <button
            key={c.name}
            type="button"
            aria-pressed={i === at}
            onClick={() => choose(i)}
            className={`min-h-[44px] pt-3 text-left text-sm font-semibold sm:text-base ${i === at ? "text-ink" : "text-muted hover:text-ink"}`}
          >
            <span className="mb-3 block h-1 overflow-hidden rounded-full bg-line-strong">
              <span
                className="block h-full origin-left bg-accent"
                style={{
                  transform: `scaleX(${i === at ? Math.min(time / length, 1) : i < at ? 1 : 0})`,
                }}
              />
            </span>
            {c.name}
          </button>
        ))}
      </div>
      <p className="mt-6 text-center text-sm text-muted">
        Filmed in the real app, with an example account.
      </p>
    </section>
  );
}

/** The whole walkthrough, over the page. */
export function Tour({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (!d || !open) return;
    d.showModal?.();
    return () => d.close?.();
  }, [open]);
  if (!open) return null;
  return (
    <dialog
      ref={dialog}
      aria-label="The RoleQuiver tour"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="m-auto w-[min(94vw,1200px,130svh)] overflow-visible bg-transparent p-0 backdrop:bg-ink/85"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close the tour"
        className="mb-3 ml-auto flex h-11 w-11 items-center justify-center rounded-full bg-surface text-ink"
      >
        <X className="h-5 w-5" />
      </button>
      <video
        src={tour}
        poster={tourPoster}
        controls
        autoPlay
        muted
        playsInline
        className="block aspect-[16/10] w-full rounded-2xl bg-ink"
      >
        <track
          default
          kind="captions"
          srcLang="en"
          label="English"
          src={tourCaptions}
        />
      </video>
    </dialog>
  );
}
