import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "../../app/App";
import {
  BILLING,
  ME,
  mockApi,
  renderApp,
  stubSupportedBrowser,
} from "../../test-utils";

beforeEach(() => stubSupportedBrowser());
afterEach(() => {
  vi.restoreAllMocks();
  delete window.Capacitor;
});

const PRO = {
  ...BILLING,
  plan: "pro",
  daily_applications: 20,
  wallet_kobo: 500_000,
  days_left: 7,
};
const open = (
  b: object,
  path = "/plans",
  extra: Record<string, () => object> = {},
) => {
  const calls = mockApi({
    "GET /api/me": () => ({ json: { ...ME, onboarded: true } }),
    "GET /api/billing": () => ({ json: b }),
    "GET /api/billing/history": () => ({
      json: [
        {
          at: "2026-12-20T09:00:00Z",
          kind: "day",
          amount_kobo: -71_428,
          days: 0,
        },
        {
          at: "2026-12-19T09:00:00Z",
          kind: "topup",
          amount_kobo: 500_000,
          days: 0,
        },
      ],
    }),
    ...extra,
  });
  renderApp(<App />, path);
  return calls;
};

describe("PlansPage", () => {
  it("shows the plan, the price of each length, and where money went", async () => {
    open(BILLING);
    expect(await screen.findByText(/You're on Free/)).toBeInTheDocument();
    for (const [name, price] of [
      ["7 days", "₦5,000"],
      ["14 days", "₦10,000"],
      ["30 days", "₦21,430"],
    ])
      expect(
        screen.getByRole("radio", { name: new RegExp(name) }).parentElement,
      ).toHaveTextContent(price);
    expect(await screen.findByText("One day of Pro")).toBeInTheDocument();
    expect(screen.getByText("−₦714")).toBeInTheDocument();
    expect(screen.getByText("+₦5,000")).toBeInTheDocument();
  });

  it("starts paying for the chosen days and goes to the payment page", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    const calls = open(BILLING, "/plans", {
      "POST /api/billing/topup": () => ({
        status: 201,
        json: { reference: "im-1", pay_url: "https://pay.example.com/1" },
      }),
      "POST /api/billing/topup/im-1/check": () => ({
        json: { status: "pending", billing: BILLING },
      }),
    });
    await userEvent.click(await screen.findByRole("radio", { name: /14/ }));
    await userEvent.click(
      screen.getByRole("button", { name: "Top up 14 days" }),
    );
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith("https://pay.example.com/1"),
    );
    expect(
      calls.find((c) => c.key === "POST /api/billing/topup")!.body,
    ).toEqual({ days: 14 });
    vi.unstubAllGlobals();
  });

  it("checks the payment on the way back and shows Pro", async () => {
    open(BILLING, "/plans?trxref=im-1&reference=im-1", {
      "POST /api/billing/topup/im-1/check": () => ({
        json: { status: "paid", billing: PRO },
      }),
    });
    expect(await screen.findByText(/Payment received/)).toBeInTheDocument();
    expect(screen.getByText(/You're on Pro/)).toBeInTheDocument();
  });

  it("says a failed payment added nothing", async () => {
    open(BILLING, "/plans?reference=im-1", {
      "POST /api/billing/topup/im-1/check": () => ({
        json: { status: "failed", billing: BILLING },
      }),
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "nothing was added",
    );
  });

  it("offers no pay button before payments are open", async () => {
    open({ ...BILLING, payments_enabled: false });
    expect(await screen.findByText(/Payments open soon/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Top up/ })).toBeNull();
  });

  it("does not offer paying inside the iPhone app", async () => {
    window.Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => "ios",
    };
    open(PRO);
    expect(await screen.findByText(/You're on Pro/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Top up/ })).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
  });
});
