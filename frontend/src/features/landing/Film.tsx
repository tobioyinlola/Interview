import { Pause, Play, RotateCcw } from "lucide-react";
import { useInView } from "motion/react";
import * as m from "motion/react-m";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import tallPoster from "./media/film-tall.jpg";
import tall from "./media/film-tall.mp4";
import widePoster from "./media/film-wide.jpg";
import wide from "./media/film-wide.mp4";
import { EASE, useStill } from "./motion";

/** What the film says, for someone who cannot see it. It has no sound. */
const SAYS =
  "A short film without sound. Job hunting is a job: give it to us. Add your CV. Say what you want. We search every day and apply for you. You hear back. Support in the interview, wherever AI help is allowed.";

/** The whole product in under half a minute, and at the end the way in. Made with film/make.sh. */
export function Film() {
  const still = useStill();
  const video = useRef<HTMLVideoElement>(null);
  const seen = useInView(video, { amount: 0.35 });
  // drawn twice: words made for a computer are too small to read on a phone
  const [narrow] = useState(
    () => window.matchMedia?.("(max-width: 639px)").matches ?? false,
  );
  const [asked, setAsked] = useState<boolean | null>(null); // what they pressed, if they did
  const [ended, setEnded] = useState(false);
  const [done, setDone] = useState(0);
  const play = seen && !ended && (asked ?? !still);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (play) void v.play()?.catch(() => undefined);
    else v.pause();
  }, [play]);

  const again = () => {
    if (video.current) video.current.currentTime = 0;
    setEnded(false);
    setAsked(true);
  };
  return (
    <div className="relative">
      <video
        ref={video}
        src={narrow ? tall : wide}
        poster={narrow ? tallPoster : widePoster}
        muted
        playsInline
        preload="metadata"
        aria-label={SAYS}
        className="block aspect-[4/5] w-full sm:aspect-[16/10]"
        onTimeUpdate={(e) =>
          setDone(e.currentTarget.currentTime / (e.currentTarget.duration || 1))
        }
        onEnded={() => setEnded(true)}
      />
      {ended && (
        <m.div
          className="absolute inset-x-0 bottom-[14%] flex justify-center"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: EASE }}
        >
          <Link to="/signup" className="btn-primary btn-lg !px-8">
            Get started for free
          </Link>
        </m.div>
      )}
      <button
        type="button"
        onClick={ended ? again : () => setAsked(!play)}
        aria-label={
          ended
            ? "Play the film again"
            : play
              ? "Pause the film"
              : "Play the film"
        }
        className="absolute bottom-4 right-4 flex h-11 w-11 items-center justify-center rounded-full bg-surface/15 text-surface backdrop-blur hover:bg-surface/25 sm:bottom-6 sm:right-6"
      >
        {ended ? (
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
        ) : play ? (
          <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
        ) : (
          <Play className="h-4 w-4 fill-current" aria-hidden="true" />
        )}
      </button>
      <span
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-1 origin-left bg-accent"
        style={{ transform: `scaleX(${done})` }}
      />
    </div>
  );
}
