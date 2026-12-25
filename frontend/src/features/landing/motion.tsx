import { createContext, useContext, type ReactNode } from "react";
import * as m from "motion/react-m";

/** The page's largest section headings. */
export const BIG =
  "text-4xl font-semibold leading-[1.05] tracking-tight sm:text-6xl";

/** True when the page should hold still: the person asked their device for less motion, or pressed
 *  pause. Everything that moves by itself reads this. */
export const Still = createContext(false);
export const useStill = () => useContext(Still);

export const EASE = [0.16, 1, 0.3, 1] as const;

/** A line of type that rises into place from behind its own baseline, once. */
export function Rise({
  children,
  delay = 0,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const still = useStill();
  return (
    // the outer line is what is watched: the words themselves start out of sight, so watching them
    // would never see a heading that wraps onto a second line
    <m.span
      className="-mb-[0.16em] block overflow-hidden pb-[0.16em]"
      initial={still ? false : "down"}
      whileInView="up"
      viewport={{ once: true }}
    >
      <m.span
        className={`block ${className}`}
        variants={{ down: { y: "120%" }, up: { y: 0 } }}
        transition={{ duration: 0.9, delay, ease: EASE }}
      >
        {children}
      </m.span>
    </m.span>
  );
}
