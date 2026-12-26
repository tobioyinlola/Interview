import { MIN_PASSWORD, hasSymbol, passwordOk } from "./passwordRule";

export { MIN_PASSWORD, hasSymbol, passwordOk };

/** Two plain rules, each ticked off as it is met. */
export function PasswordRules({
  password,
  id,
}: {
  password: string;
  id?: string;
}) {
  const rule = (met: boolean, text: string) => (
    <li
      className={`flex items-center gap-1.5 transition-colors ${met ? "text-green-700" : "text-muted"}`}
    >
      <span
        aria-hidden="true"
        className={`flex h-4 w-4 items-center justify-center rounded-full text-[0.6rem] font-bold transition-colors ${
          met ? "bg-emerald-100" : "bg-line-strong"
        }`}
      >
        {met ? "✓" : ""}
      </span>
      {met && <span className="sr-only">Done: </span>}
      {text}
    </li>
  );
  return (
    <ul
      id={id}
      className="-mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs"
      aria-label="Password rules"
    >
      {rule(password.length >= MIN_PASSWORD, `${MIN_PASSWORD} characters`)}
      {rule(hasSymbol(password), "A symbol, like ! or @")}
    </ul>
  );
}
