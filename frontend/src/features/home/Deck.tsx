import { Bookmark, Check, MapPin, Send, Undo2, X } from "lucide-react";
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
import {
  type Choice,
  useChoose,
  useDashboard,
  useSave,
} from "../autoapply/api";
import { fitsLine, salary, tileOf, words } from "../autoapply/jobs";
import { Fail } from "../autoapply/ui";
import { Tile } from "./JobCard";
import { queueLine } from "./queue";

type Answer = "apply" | "pass";

// as tall as the room between the header and the tab bar, so nothing under the card is cut off
const FACE =
  "flex h-[clamp(12.25rem,calc(100dvh-28.25rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)),29rem)] flex-col rounded-[2rem] bg-surface p-2.5";

/** The top half in the company's own colour with the job's name, then the pay and what it is like. */
function Face({ a, open }: { a: AAApplication; open?: boolean }) {
  const p = a.posting;
  const fits = fitsLine(a.fits ?? []);
  const pay = salary(p);
  const [from, to] = tileOf(p.company);
  return (
    <>
      <div
        className="relative flex min-h-0 flex-1 flex-col justify-between gap-3 overflow-hidden rounded-[1.5rem] p-4 sm:p-5"
        style={{ background: `linear-gradient(150deg, ${from}26, ${to}47)` }}
      >
        <div className="flex items-center gap-3">
          <Tile company={p.company} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{p.company}</p>
            {p.region && (
              <p className="flex items-center gap-1 text-sm text-[#55555D]">
                <MapPin aria-hidden="true" size={14} className="shrink-0" />
                <span className="truncate">{p.region}</span>
              </p>
            )}
          </div>
          {a.fit ? (
            <span className="shrink-0 rounded-full bg-surface px-3 py-1.5 text-sm font-semibold">
              {a.fit}% fit
            </span>
          ) : null}
        </div>
        <div className="space-y-2.5">
          <div className="flex max-h-[26px] flex-wrap gap-1.5 overflow-hidden [@media(max-height:700px)]:hidden">
            {[p.arrangement, p.contract, p.seniority].map(
              (t) =>
                t && (
                  <span
                    key={t}
                    className="rounded-full bg-surface/75 px-2.5 py-1 text-xs font-medium"
                  >
                    {words(t)}
                  </span>
                ),
            )}
          </div>
          <h2 className="line-clamp-3 pb-1 text-[1.75rem] font-semibold leading-[1.12] tracking-tight [@media(max-height:740px)]:line-clamp-2 [@media(max-height:660px)]:line-clamp-1 [@media(max-height:740px)]:text-2xl">
            {open ? (
              <Link
                to={`/auto-apply/applications/${a.id}`}
                draggable={false}
                className="after:absolute after:-inset-[100vh]"
              >
                {p.title}
              </Link>
            ) : (
              p.title
            )}
          </h2>
        </div>
      </div>
      <div className="space-y-3 px-3 pb-2.5 pt-4 sm:px-4">
        <div>
          <p className="truncate text-xl font-semibold tracking-tight">
            {pay ? (
              <>
                {pay[0]}
                {pay[1] && (
                  <span className="text-sm font-normal tracking-normal text-muted">
                    {" "}
                    / {pay[1]}
                  </span>
                )}
              </>
            ) : (
              <span className="text-sm font-normal tracking-normal text-muted">
                Salary not listed
              </span>
            )}
          </p>
        </div>
        {p.summary && (
          <p className="line-clamp-2 text-sm text-muted [@media(max-height:740px)]:hidden">
            {p.summary}
          </p>
        )}
        {fits && (
          <p className="flex items-center gap-2 text-sm [@media(max-height:700px)]:hidden">
            <Check
              aria-hidden="true"
              size={16}
              strokeWidth={2.4}
              className="shrink-0 text-emerald-700"
            />
            <span className="truncate">Fits your {fits}</span>
          </p>
        )}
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
      className={`relative z-10 cursor-grab touch-pan-y overflow-hidden select-none shadow-lift active:cursor-grabbing ${FACE}`}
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

const SIDE =
  "flex h-[60px] w-[60px] shrink-0 items-center justify-center rounded-full bg-surface shadow-card transition-transform active:scale-95";

/** Matches to go through one by one. Right gives the job to Auto-Apply, left passes on it. The
 *  buttons do the same for anyone who cannot, or would rather not, swipe. */
export function Deck({ items }: { items: AAApplication[] }) {
  const choose = useChoose();
  const save = useSave();
  const dash = useDashboard();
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
      ? `Added. ${queueLine(dash.data)}`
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
      {top && (
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Pass"
            onClick={() => leave.current?.("pass")}
            className={SIDE}
          >
            <X aria-hidden="true" size={24} strokeWidth={2} />
          </button>
          <button
            type="button"
            onClick={() => leave.current?.("apply")}
            className="btn-primary min-h-[60px] flex-1 text-lg"
          >
            <Send aria-hidden="true" size={20} /> Apply
          </button>
          <button
            type="button"
            aria-pressed={!!top.saved}
            aria-label={`Save ${top.posting.title}`}
            onClick={() => save.mutate({ id: top.id, saved: !top.saved })}
            className={SIDE}
          >
            <Bookmark
              aria-hidden="true"
              size={22}
              strokeWidth={1.8}
              fill={top.saved ? "currentColor" : "none"}
            />
          </button>
        </div>
      )}
      <Fail error={choose.error ?? save.error} />
      {!choose.error && (
        <div className="flex min-h-[24px] items-center justify-center gap-1.5 text-sm text-muted">
          <p role="status" className="truncate">
            {said}
          </p>
          {last && (
            <button
              type="button"
              aria-label={`Undo ${last.choice === "apply" ? "applying to" : "passing on"} ${last.a.posting.title}`}
              onClick={() => decide(last.a, "undo")}
              className="-my-3 inline-flex min-h-[44px] shrink-0 items-center gap-1 px-2 font-semibold text-ink"
            >
              <Undo2 aria-hidden="true" size={15} /> Undo
            </button>
          )}
        </div>
      )}
    </section>
  );
}
