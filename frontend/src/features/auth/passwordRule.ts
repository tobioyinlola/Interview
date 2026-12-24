export const MIN_PASSWORD = 8;

/** A symbol is anything that is not a letter, a digit or a space: ! @ # $ and the like. */
export const hasSymbol = (p: string) => /[^\p{L}\p{N}\s]/u.test(p);
export const passwordOk = (p: string) =>
  p.length >= MIN_PASSWORD && hasSymbol(p);
