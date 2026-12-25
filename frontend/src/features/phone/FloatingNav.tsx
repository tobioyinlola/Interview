import {
  Bookmark,
  House,
  type LucideIcon,
  PenLine,
  Rocket,
} from "lucide-react";
import { NavLink } from "react-router-dom";

import { DISC, H, STAR, STEP, outline, width } from "./bar";

const TABS: { to: string; label: string; icon?: LucideIcon }[] = [
  { to: "/dashboard", label: "Home", icon: House },
  { to: "/startups", label: "Startups", icon: Rocket },
  { to: "/auto-apply", label: "Auto-Apply" }, // the gradient star
  { to: "/saved", label: "Saved", icon: Bookmark },
  { to: "/me", label: "Profile", icon: PenLine },
];

/** The phone's whole navigation, the same circles as in the phone app. Startup outreach has its place
 *  only where it is switched on. */
export function FloatingNav({ startups }: { startups: boolean }) {
  const tabs = TABS.filter((t) => startups || t.to !== "/startups");
  const W = width(tabs.length);
  return (
    <nav
      aria-label="Tabs"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center pb-[max(0.875rem,env(safe-area-inset-bottom))]"
    >
      <ul className="relative" style={{ width: W, height: H }}>
        <svg
          aria-hidden="true"
          width={W}
          height={H}
          className="absolute fill-ink"
        >
          <path d={outline(tabs.length)} />
        </svg>
        {tabs.map(({ to, label, icon: Glyph }, i) => (
          <li
            key={to}
            className="pointer-events-auto absolute"
            style={{ left: (H - DISC) / 2 + STEP * i, top: (H - DISC) / 2 }}
          >
            <NavLink
              to={to}
              aria-label={label}
              style={{ width: DISC, height: DISC }}
              className={({ isActive }) =>
                `relative flex items-center justify-center rounded-full transition-transform active:scale-95 ${
                  Glyph
                    ? isActive
                      ? "bg-accent text-ink"
                      : "bg-[#2B2B2E] text-[#A9A9B0]"
                    : `bg-glow text-surface ${isActive ? "ring-[3px] ring-surface" : ""}`
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {Glyph ? (
                    <Glyph
                      aria-hidden="true"
                      size={23}
                      strokeWidth={1.7}
                      fill={isActive && to !== "/me" ? "currentColor" : "none"}
                    />
                  ) : (
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 54 54"
                      className="h-full w-full fill-current"
                    >
                      <path d={STAR} />
                    </svg>
                  )}
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
