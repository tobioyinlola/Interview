import { Bookmark, Check, X } from "lucide-react";

/** Pictures of the product. They are drawings, not data: every one says "Example", and the
 *  companies and people in them are made up. */

function ExampleTag() {
  return (
    <span className="shrink-0 rounded-full bg-accent-soft px-2.5 py-1 text-[11px] font-medium text-muted">
      Example
    </span>
  );
}

const Mark = ({ name, tint }: { name: string; tint: string }) => (
  <span
    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-base font-semibold text-white ${tint}`}
  >
    {name[0]}
  </span>
);

const TODAY = [
  {
    role: "Product Designer",
    at: "Northwind",
    tint: "bg-gradient-to-br from-amber-400 to-orange-600",
    state: "Interview",
    tone: "bg-emerald-50 text-emerald-800",
  },
  {
    role: "UX Designer",
    at: "Lumen Health",
    tint: "bg-gradient-to-br from-sky-400 to-blue-600",
    state: "Applied",
    tone: "bg-accent-soft text-ink",
  },
  {
    role: "Senior Designer",
    at: "Farmlane",
    tint: "bg-gradient-to-br from-emerald-400 to-teal-600",
    state: "Applied",
    tone: "bg-accent-soft text-ink",
  },
  {
    role: "Design Lead",
    at: "Orbit Pay",
    tint: "bg-gradient-to-br from-fuchsia-400 to-violet-600",
    state: "Your call",
    tone: "bg-amber-50 text-amber-900",
  },
];

/** The home page's main picture: a day of applications. */
export function ApplicationsMock() {
  return (
    <div
      aria-hidden="true"
      className="rounded-[2rem] bg-surface p-5 shadow-lift sm:p-7"
    >
      <div className="flex items-center justify-between">
        <p className="text-xl font-semibold tracking-tight">Today</p>
        <ExampleTag />
      </div>
      <div className="mt-5 h-2 overflow-hidden rounded-full bg-line">
        <div className="h-full w-2/3 rounded-full bg-glow" />
      </div>
      <p className="mt-2 text-sm text-muted">2 of 3 sent</p>
      <ul className="mt-4 divide-y divide-line">
        {TODAY.map((j) => (
          <li key={j.at} className="flex items-center gap-3 py-3.5">
            <Mark name={j.at} tint={j.tint} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{j.role}</span>
              <span className="block truncate text-sm text-muted">{j.at}</span>
            </span>
            <span
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${j.tone}`}
            >
              {j.state}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One match, as the phone app shows it. */
export function JobCardMock() {
  return (
    <div
      aria-hidden="true"
      className="mx-auto w-full max-w-sm rounded-[1.75rem] bg-surface p-5 text-ink shadow-lift"
    >
      <div className="flex items-start justify-between">
        <Mark
          name="Northwind"
          tint="bg-gradient-to-br from-amber-400 to-orange-600"
        />
        <ExampleTag />
      </div>
      <p className="mt-4 text-xl font-semibold tracking-tight">
        Product Designer
      </p>
      <p className="text-sm text-muted">Northwind · Remote</p>
      <ul className="mt-4 space-y-2 text-sm">
        {["Matches your role", "Remote, as you asked", "In your pay range"].map(
          (x) => (
            <li key={x} className="flex items-center gap-2">
              <Check className="h-4 w-4 text-emerald-700" />
              {x}
            </li>
          ),
        )}
      </ul>
      <div className="mt-5 flex items-center gap-3">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-accent-soft">
          <X className="h-5 w-5" />
        </span>
        <span className="flex h-12 flex-1 items-center justify-center rounded-full bg-ink text-sm font-semibold text-surface">
          Apply
        </span>
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-accent-soft">
          <Bookmark className="h-5 w-5" />
        </span>
      </div>
    </div>
  );
}

export function FounderNoteArt() {
  return (
    <div
      aria-hidden="true"
      className="mt-6 flex-1 rounded-2xl bg-canvas p-5 text-sm leading-relaxed"
    >
      <div className="mb-3 flex items-center justify-between">
        <span className="font-semibold">To Amara, co-founder</span>
        <ExampleTag />
      </div>
      Hi Amara, your team makes payments simpler for small shops. I redesigned a
      checkout for shops like those, and I would love to help.
    </div>
  );
}

export function AnswerArt() {
  return (
    <div
      aria-hidden="true"
      className="mt-6 flex-1 rounded-2xl bg-canvas p-5 text-sm leading-relaxed"
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <span className="font-semibold">Tell me about a hard deadline.</span>
        <ExampleTag />
      </div>
      I led a launch against a fixed date. I cut the scope to what mattered,
      checked in daily, and we shipped on time.
    </div>
  );
}
