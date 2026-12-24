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
    <li className={met ? "text-green-700" : "text-muted"}>
      {met ? "✓ " : ""}
      {text}
    </li>
  );
  return (
    <ul
      id={id}
      className="-mt-2 space-y-0.5 text-xs"
      aria-label="Password rules"
    >
      {rule(
        password.length >= MIN_PASSWORD,
        `At least ${MIN_PASSWORD} characters.`,
      )}
      {rule(hasSymbol(password), "A symbol, like ! or @ or #.")}
    </ul>
  );
}
