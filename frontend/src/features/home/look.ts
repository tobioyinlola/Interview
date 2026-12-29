import { useSearchParams } from "react-router-dom";

export type Filters = {
  status: string;
  arrangement: string;
  contract: string;
  seniority: string;
  paid: boolean;
};
export const NO_FILTERS: Filters = {
  status: "",
  arrangement: "",
  contract: "",
  seniority: "",
  paid: false,
};

/** What Home is showing. It lives in the address, so opening a job and coming back changes nothing. */
export function useLook() {
  const [params, setParams] = useSearchParams();
  const get = (k: string) => params.get(k) ?? "";
  const narrow = {
    arrangement: get("arrangement"),
    contract: get("contract"),
    seniority: get("seniority"),
    paid: get("paid") === "true",
  };
  const filters: Filters = { status: get("status"), ...narrow };
  const set = (more: Partial<Filters> & { q?: string; view?: "new" | "all" }) =>
    setParams(
      (p) => {
        for (const [k, v] of Object.entries(more))
          if (v && v !== "all") p.set(k, String(v));
          else p.delete(k);
        return p;
      },
      { replace: true },
    );
  return {
    filters,
    narrow, // the part that new matches can be narrowed by
    q: get("q"),
    // a job's progress only means something among all the jobs
    view: !filters.status && get("view") === "new" ? "new" : "all",
    set,
  };
}

export const chip = (on: boolean, off = "bg-surface") =>
  `inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full px-4 text-sm font-medium transition-colors ${
    on ? "bg-ink text-surface" : `${off} text-muted hover:text-ink`
  }`;
