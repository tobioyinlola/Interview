import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { AuthLayout, AuthTitle } from "../../ui/AuthLayout";
import { type Currency, money } from "./money";

type Change = {
  method?: string;
  status?: string;
  amount?: string | null;
  amountCurrency?: string;
};
type Box = {
  on: (event: string, heard: (e: Change) => void) => unknown;
  mount: (where: HTMLElement) => unknown;
  destroy?: () => void;
};
type Company = {
  elements: (o: object) => { create: (kind: string, o: object) => Box };
  confirmPayment: (o: object) => Promise<{ error?: { message?: string } }>;
};
declare global {
  interface Window {
    Bachs?: () => Company;
  }
}

const HOSTS: Record<string, string> = {
  live: "https://checkout.bachs.io",
  test: "https://sandbox-checkout.bachs.io",
};
const LOOK = {
  variables: {
    colorPrimary: "#1A1A1C",
    colorBackground: "transparent",
    colorText: "#1A1A1C",
    borderRadius: "12px",
    fontSizeBase: "16px",
  },
};
// these show their own instructions and finish by themselves
const OWN_WAY = /TRANSFER|CRYPTO|_(SOL|ETH|BASE|BEP20|ERC20|TRC20|CELO)$/;

function load(src: string): Promise<void> {
  return new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => ok();
    s.onerror = () => no(new Error("not loaded"));
    document.head.append(s);
  });
}

/** Where credits are paid for, in any browser: the installed apps open it too, so it asks for no
 *  sign-in. The part after the "#" lets this browser pay this one checkout and nothing else.
 *  Card details are typed into the payment company's own frame. What is paid is decided by our
 *  server asking the company, never by this page. */
export function PayPage() {
  const [params] = useSearchParams();
  const [key] = useState(() => window.location.hash.slice(1));
  const back = params.get("redirect_status");
  const box = useRef<HTMLDivElement>(null);
  const pay = useRef<(() => Promise<{ error?: { message?: string } }>) | null>(
    null,
  );
  const [state, setState] = useState<"loading" | "open" | "done" | "failed">(
    key ? "loading" : back === "succeeded" ? "done" : "failed",
  );
  const [now, setNow] = useState<Change>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const [where, secret] = key.split(".");
    if (!key || !box.current) return;
    if (!HOSTS[where] || !secret) return setState("failed");
    let gone = false;
    let form: Box | undefined;
    load(`${HOSTS[where]}/v1/bachs.js`)
      .then(() => {
        if (gone || !window.Bachs || !box.current) return;
        const company = window.Bachs();
        const elements = company.elements({
          clientSecret: secret,
          appearance: LOOK,
        });
        form = elements.create("payment", {
          layout: "accordion",
          branding: "never",
        });
        form.on("ready", () => setState((s) => (s === "loading" ? "open" : s)));
        form.on("change", (e) => {
          setNow(e);
          if (e.status === "succeeded") setState("done");
        });
        form.mount(box.current);
        pay.current = () => company.confirmPayment({ elements });
      })
      .catch(() => !gone && setState("failed"));
    return () => {
      gone = true;
      form?.destroy?.();
    };
  }, [key]);

  const total =
    now.amount && now.amountCurrency
      ? money(
          Math.round(Number(now.amount) * 100),
          now.amountCurrency as Currency,
        )
      : "";
  if (state === "done")
    return (
      <AuthLayout>
        <AuthTitle>Payment received</AuthTitle>
        <div className="mt-5">
          <p role="status" className="text-center text-sm text-muted">
            Your credits are on their way. You can close this page and go back
            to RoleQuiver.
          </p>
          <a
            href="/plans?paid=1"
            className="btn-primary mt-4 w-full justify-center"
          >
            Open my wallet
          </a>
        </div>
      </AuthLayout>
    );
  if (state === "failed")
    return (
      <AuthLayout>
        <AuthTitle>This payment is not open</AuthTitle>
        <div className="mt-5">
          <p role="alert" className="text-center text-sm text-muted">
            {back
              ? "The payment did not finish. If money left your account, your credits will still arrive."
              : "It may have ended, or the page could not load. Start again from your wallet."}
          </p>
          <a href="/plans" className="btn-primary mt-4 w-full justify-center">
            Open my wallet
          </a>
        </div>
      </AuthLayout>
    );
  return (
    <AuthLayout>
      <AuthTitle>Pay RoleQuiver</AuthTitle>
      <div className="mt-5">
        {state === "loading" && (
          <p role="status" className="text-center text-sm text-muted">
            Opening the payment…
          </p>
        )}
        {total && (
          <p className="mb-3 flex justify-between text-sm">
            <span className="text-muted">Total, fees included</span>
            <strong>{total}</strong>
          </p>
        )}
        <div ref={box} />
        {state === "open" && now.method && !OWN_WAY.test(now.method) && (
          <button
            type="button"
            className="btn-primary mt-4 w-full justify-center"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const r = await pay.current?.();
                if (r?.error)
                  setError(r.error.message ?? "That did not work. Try again.");
              } catch {
                setError("That did not work. Try again.");
              }
              setBusy(false);
            }}
          >
            {busy ? "Paying…" : total ? `Pay ${total}` : "Pay"}
          </button>
        )}
        {error && (
          <p role="alert" className="notice-error mt-3">
            {error}
          </p>
        )}
      </div>
    </AuthLayout>
  );
}
