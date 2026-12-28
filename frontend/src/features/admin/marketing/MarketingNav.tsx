import { NavLink } from "react-router-dom";

const TABS: [string, string, boolean][] = [
  ["/admin/marketing", "Acquisition", true],
  ["/admin/marketing/emails", "Email campaigns", false],
  ["/admin/marketing/segments", "Segments", false],
  ["/admin/marketing/notifications", "In-app notifications", false],
  ["/admin/marketing/tags", "Tags", false],
];

/** The parts of Marketing, one tap apart, on every page of it. */
export function MarketingNav() {
  return (
    <nav
      aria-label="Marketing sections"
      className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1"
    >
      {TABS.map(([to, label, end]) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            `inline-flex min-h-[40px] shrink-0 items-center rounded-full px-4 text-sm transition-colors ${
              isActive
                ? "bg-accent text-ink font-medium"
                : "bg-surface text-muted shadow-card hover:text-ink"
            }`
          }
        >
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
