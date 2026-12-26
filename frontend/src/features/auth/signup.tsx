import { Check } from "lucide-react";
import { type InputHTMLAttributes, type RefObject, useState } from "react";

import { emailOk, suggestEmail } from "./emailRule";

/** The tick that appears inside a field once it is right. */
export const Tick = () => (
  <span
    aria-hidden="true"
    className="pointer-events-none absolute right-4 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-emerald-100 text-emerald-800 motion-safe:animate-[pop_.22s_ease-out]"
  >
    <Check size={14} strokeWidth={3} />
  </span>
);

/** A field that answers as you type: a tick when it is right, and what to fix once you have left it. */
export function LiveField({
  label,
  note,
  ok,
  problem,
  field,
  children,
  ...input
}: {
  label: string;
  note?: string;
  ok: boolean;
  problem?: string | null; // shown under the field
  field?: RefObject<HTMLInputElement>;
  children?: React.ReactNode;
} & InputHTMLAttributes<HTMLInputElement> & { id: string }) {
  return (
    <div>
      <label className="block text-sm font-medium" htmlFor={input.id}>
        {label}
        {note && <span className="font-normal text-muted"> {note}</span>}
      </label>
      <div className="relative mt-1">
        <input
          {...input}
          ref={field}
          aria-invalid={!!problem || undefined}
          aria-describedby={problem ? `${input.id}-problem` : undefined}
          className={`input w-full pr-12 ${problem ? "!border-red-600" : ""} ${input.className ?? ""}`}
        />
        {ok && <Tick />}
      </div>
      {problem && (
        <p id={`${input.id}-problem`} className="mt-1.5 text-sm text-red-700">
          {problem}
        </p>
      )}
      {children}
    </div>
  );
}

/** The email field of the sign-up form, which also catches "gmial.com". */
export function LiveEmail({
  value,
  onChange,
  field,
  asked,
}: {
  value: string;
  onChange: (v: string) => void;
  field: RefObject<HTMLInputElement>;
  asked: boolean; // they pressed Create account, so say what is missing
}) {
  const [left, setLeft] = useState(false);
  const better = suggestEmail(value);
  const ok = emailOk(value);
  return (
    <LiveField
      id="email"
      label="Email address"
      field={field}
      type="email"
      required
      autoComplete="email"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      inputMode="email"
      enterKeyHint="next"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={() => setLeft(true)}
      ok={ok && !better}
      problem={
        !ok && (asked || (left && value.trim()))
          ? "Enter an email like you@example.com."
          : null
      }
    >
      {better && (
        <button
          type="button"
          onClick={() => onChange(better)}
          className="mt-1 inline-flex min-h-[44px] items-center text-left text-sm text-muted"
        >
          <span>
            Did you mean{" "}
            <span className="font-semibold text-ink underline">{better}</span>?
          </span>
        </button>
      )}
    </LiveField>
  );
}

/** How much of the form is done, filling as each part is right. */
export const Progress = ({ done, of }: { done: number; of: number }) => (
  <div
    role="progressbar"
    aria-label="Sign-up form"
    aria-valuemin={0}
    aria-valuemax={of}
    aria-valuenow={done}
    className="flex gap-1.5"
  >
    {Array.from({ length: of }, (_, i) => (
      <span
        key={i}
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-line-strong"
      >
        <span
          className={`block h-full origin-left rounded-full bg-accent transition-transform duration-300 motion-reduce:transition-none ${
            i < done ? "scale-x-100" : "scale-x-0"
          }`}
        />
      </span>
    ))}
  </div>
);
