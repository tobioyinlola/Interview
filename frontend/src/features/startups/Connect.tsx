import type { ReactNode } from "react";

import { useReach } from "./api";

/** The top of the Startups screens: how many startups there are to reach, and whatever goes with it. */
export function StartupHero({
  line,
  right,
  children,
}: {
  line: ReactNode;
  right?: ReactNode;
  children?: ReactNode;
}) {
  const reach = useReach();
  const label =
    reach.data && reach.data.companies >= 10 ? reach.data.label : null;
  return (
    <header className="space-y-6 rounded-[1.75rem] bg-ink p-5 text-surface shadow-lift sm:p-7">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[1.75rem] font-semibold leading-[1.1] tracking-tight sm:text-4xl">
            Reach {label ? `${label} startups` : "startups that need you"}
          </h1>
          <div className="mt-2 text-sm text-[#C4C4CA]">{line}</div>
        </div>
        {right}
      </div>
      {children}
    </header>
  );
}
