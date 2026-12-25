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
    <span className="-mb-[0.16em] block overflow-hidden pb-[0.16em]">
      <m.span
        className={`block ${className}`}
        initial={still ? false : { y: "110%" }}
        whileInView={{ y: 0 }}
        viewport={{ once: true }}
        transition={{ duration: 0.9, delay, ease: EASE }}
      >
        {children}
      </m.span>
    </span>
  );
}
