import { Check, Send, Undo2, X } from "lucide-react";
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "motion/react";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";

import type { AAApplication } from "../../api/types";
import { type Choice, useChoose } from "../autoapply/api";
import { fitsLine } from "../autoapply/jobs";
import { Fail } from "../autoapply/ui";
import { PayAndPlace, Tag, Tile, tagsOf } from "./JobCard";

type Answer = "apply" | "pass";

const FACE =
  "flex h-[clamp(15.5rem,calc(100dvh-27rem),22rem)] flex-col gap-3.5 rounded-[1.75rem] bg-surface p-5 sm:p-6";

function Face({ a, open }: { a: AAApplication; open?: boolean }) {
  const p = a.posting;
  const fits = fitsLine(a.fits ?? []);
  return (
    <>
      <div className="flex items-center gap-3.5">
        <Tile company={p.company} big />
        <div className="min-w-0 flex-1">
          <h2 className="line-clamp-2 text-lg font-semibold leading-snug">
            {open ? (
              // the whole card opens the job
              <Link
                to={`/auto-apply/applications/${a.id}`}
                draggable={false}
                className="after:absolute after:inset-0 after:rounded-[1.75rem]"
              >
                {p.title}
              </Link>
            ) : (
              p.title
            )}
          </h2>
          <p className="truncate text-sm text-muted">{p.company}</p>
        </div>
      </div>
      <div className="flex max-h-[26px] flex-wrap gap-2 overflow-hidden">
        {a.fit ? <Tag>{a.fit}% fit</Tag> : null}
        {tagsOf(p)}
      </div>
      {p.summary && (
        <p className="line-clamp-4 text-sm text-muted [@media(max-height:740px)]:hidden">
          {p.summary}
        </p>
      )}
      <div className="mt-auto space-y-3.5">
        {fits && (
          <p className="flex items-center gap-2 text-sm">
            <Check
              aria-hidden="true"
              size={16}
              strokeWidth={2.4}
              className="shrink-0 text-emerald-700"
            />
            Fits your {fits}
          </p>
        )}
        <div className="border-t border-line pt-3.5">
          <PayAndPlace p={p} />
        </div>
      </div>
    </>
  );
}

/** The card on top: drag it, or press it to read more. */
function Top({
  a,
  leave,
  onGone,
}: {
  a: AAApplication;
  leave: { current: ((c: Answer) => void) | null };
  onGone: (c: Answer) => void;
}) {
  const still = useReducedMotion();
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-600, 600], [-14, 14]);
  const yes = useTransform(x, [12, 80], [0, 1]);
  const no = useTransform(x, [-80, -12], [1, 0]);
  const gone = useRef(false);
  const dragged = useRef(false);

  const go = (choice: Answer) => {
    if (gone.current) return; // one answer per card, however fast the buttons are pressed
    gone.current = true;
    if (still) return onGone(choice);
    const away = (choice === "apply" ? 1 : -1) * window.innerWidth;
    void animate(x, away, { duration: 0.24 }).then(() => onGone(choice));
  };
  leave.current = go;

  const stamp =
    "pointer-events-none absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full px-5 py-3 font-semibold text-surface";
  return (
    <motion.article
      style={{ x, rotate }}
      drag="x"
      dragSnapToOrigin
      dragMomentum={false}
      onPointerDown={() => (dragged.current = false)}
      onDragStart={() => (dragged.current = true)}
      onDragEnd={(_, { offset, velocity }) => {
        const flung = Math.abs(velocity.x) > 800 && velocity.x * offset.x > 0;
        if (Math.abs(offset.x) > 110 || (flung && Math.abs(offset.x) > 40))
          go(offset.x > 0 ? "apply" : "pass");
      }}
      // letting go of a dragged card is not a press on it
      onClickCapture={(e) => dragged.current && e.preventDefault()}
      className={`relative z-10 cursor-grab touch-pan-y select-none shadow-lift active:cursor-grabbing ${FACE}`}
    >
      <Face a={a} open />
      <motion.span
        aria-hidden="true"
        style={{ opacity: yes }}
        className={`${stamp} bg-emerald-800`}
      >
        <Send size={18} /> Apply
      </motion.span>
      <motion.span
        aria-hidden="true"
        style={{ opacity: no }}
        className={`${stamp} bg-ink`}
      >
        <X size={18} /> Pass
      </motion.span>
    </motion.article>
  );
}

/** Matches to go through one by one. Right gives the job to Auto-Apply, left passes on it. The
 *  buttons do the same for anyone who cannot, or would rather not, swipe. */
export function Deck({ items }: { items: AAApplication[] }) {
  const choose = useChoose();
  const [last, setLast] = useState<{
    a: AAApplication;
    choice: Choice;
  } | null>(null);
  const leave = useRef<((c: Answer) => void) | null>(null);
  const top = items[0];
  const decide = (a: AAApplication, choice: Choice) => {
    choose.mutate({ a, choice });
    setLast(choice === "undo" ? null : { a, choice });
  };
  if (!top && !last && !choose.error) return null;
  const said = !last
    ? "Swipe right to apply, left to pass."
    : last.choice === "apply"
      ? `${last.a.posting.company} is with Auto-Apply.`
      : `Passed on ${last.a.posting.company}.`;
  return (
    <section
      aria-label="New matches"
      className="mx-auto w-full max-w-xl space-y-4"
    >
      {top && (
        <div className="relative pb-5">
          {[2, 1].map((n) =>
            items[n] ? (
              <div
                key={items[n].id}
                aria-hidden="true"
                className={`absolute ${FACE} ${
                  n === 1
                    ? "inset-x-3 top-2.5 !bg-[#FAFAFB]"
                    : "inset-x-6 top-5 !bg-[#ECECEF]"
                }`}
              >
                {n === 1 && <Face a={items[1]} />}
              </div>
            ) : null,
          )}
          <Top
            key={top.id}
            a={top}
            leave={leave}
            onGone={(c) => decide(top, c)}
          />
        </div>
      )}
      <div className="flex items-center gap-3">
        {last && (
          <button
            type="button"
            aria-label={`Undo ${last.choice === "apply" ? "applying to" : "passing on"} ${last.a.posting.title}`}
            onClick={() => decide(last.a, "undo")}
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-surface hover:bg-line"
          >
            <Undo2 aria-hidden="true" size={20} />
          </button>
        )}
        {top && (
          <>
            <button
              type="button"
              onClick={() => leave.current?.("pass")}
              className="btn min-h-[56px] flex-1 bg-surface text-base hover:bg-line"
            >
              <X aria-hidden="true" size={19} /> Pass
            </button>
            <button
              type="button"
              onClick={() => leave.current?.("apply")}
              className="btn-primary min-h-[56px] flex-1 text-base"
            >
              <Send aria-hidden="true" size={19} /> Apply
            </button>
          </>
        )}
      </div>
      <Fail error={choose.error} />
      {!choose.error && (
        <p role="status" className="text-center text-sm text-muted">
          {said}
        </p>
      )}
    </section>
  );
}
