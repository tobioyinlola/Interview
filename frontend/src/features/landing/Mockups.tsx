/** Small pieces the page's drawings share. The drawings are not data: every one says "Example", and
 *  the companies and people in them are made up. */

export function ExampleTag({ dark = false }: { dark?: boolean }) {
  return (
    <span
      className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium ${
        dark ? "bg-surface/15 text-surface/80" : "bg-accent-soft text-muted"
      }`}
    >
      Example
    </span>
  );
}

export interface Job {
  role: string;
  at: string;
  place: string;
  tint: string;
}

export const JOBS: Job[] = [
  {
    role: "Product Designer",
    at: "Northwind",
    place: "Remote",
    tint: "bg-gradient-to-br from-amber-400 to-orange-600",
  },
  {
    role: "UX Designer",
    at: "Lumen Health",
    place: "Lagos",
    tint: "bg-gradient-to-br from-sky-400 to-blue-600",
  },
  {
    role: "Senior Designer",
    at: "Farmlane",
    place: "Nairobi",
    tint: "bg-gradient-to-br from-emerald-400 to-teal-600",
  },
  {
    role: "Design Lead",
    at: "Orbit Pay",
    place: "London",
    tint: "bg-gradient-to-br from-fuchsia-400 to-violet-600",
  },
];

export const Mark = ({
  name,
  tint,
  small = false,
}: {
  name: string;
  tint: string;
  small?: boolean;
}) => (
  <span
    className={`flex shrink-0 items-center justify-center font-semibold text-white ${tint} ${
      small ? "h-9 w-9 rounded-xl text-sm" : "h-12 w-12 rounded-2xl text-lg"
    }`}
  >
    {name[0]}
  </span>
);
