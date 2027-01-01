import { useEffect, useState } from "react";

/** What was typed, once it stops changing for a moment. */
export function useSettled(value: string, ms = 400): string {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
