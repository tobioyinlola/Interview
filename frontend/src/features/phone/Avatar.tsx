import { initialsOf } from "./initials";

/** A round badge with the person's initials. */
export function Avatar({
  name,
  email,
  size = "md",
}: {
  name?: string | null;
  email?: string;
  size?: "md" | "lg";
}) {
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-accent to-accent-dark font-semibold text-surface ${
        size === "lg" ? "h-16 w-16 text-xl" : "h-11 w-11 text-sm"
      }`}
    >
      {initialsOf(name, email)}
    </span>
  );
}
