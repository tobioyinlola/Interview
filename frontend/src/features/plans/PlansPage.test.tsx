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

const TOPPED_UP = { ...BILLING, daily_applications: 20, credits: 53 };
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
          kind: "topup",
          amount: 1000,
          currency: "USD",
          credits: 110,
        },
        {
          at: "2026-12-19T09:00:00Z",
          kind: "used",
          amount: 0,
          currency: "",
          credits: -7,
        },
      ],
    }),
    ...extra,
  });
  renderApp(<App />, path);
  return calls;
};

describe("PlansPage", () => {
  it("shows the credits, the price of each pack, and where credits went", async () => {
    open({ ...BILLING, currency: "NGN" });
    expect(await screen.findByText("0")).toBeInTheDocument();
    expect(
      screen.getByText(/3 applications a day are free/),
    ).toBeInTheDocument();
    for (const [name, price] of [
      ["50 credits", "₦5,000"],
      ["110 credits", "₦10,000"],
      ["250 credits", "₦21,000"],
    ])
      expect(
        screen.getByRole("radio", { name: new RegExp(`^${name}`) })
          .parentElement,
      ).toHaveTextContent(price);
    expect(screen.getByText("₦91 an application")).toBeInTheDocument();
    expect(await screen.findByText("+110")).toBeInTheDocument();
    expect(screen.getByText(/· \$10$/)).toBeInTheDocument();
    expect(screen.getByText("7 applications")).toBeInTheDocument();
    expect(screen.getByText("−7")).toBeInTheDocument();
  });

  it("starts paying for the chosen pack and currency and goes to the payment page", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    const calls = open({ ...BILLING, currency: "NGN" }, "/plans", {
      "POST /api/billing/topup": () => ({
        status: 201,
        json: { reference: "im-1", pay_url: "https://pay.example.com/1" },
      }),
      "POST /api/billing/topup/im-1/check": () => ({
        json: { status: "pending", billing: BILLING },
      }),
    });
    await userEvent.click(
      await screen.findByRole("radio", { name: "US dollars" }),
    );
    await userEvent.click(screen.getByRole("radio", { name: /^250/ }));
    await userEvent.click(screen.getByRole("button", { name: "Pay $21" }));
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith("https://pay.example.com/1"),
    );
    expect(
      calls.find((c) => c.key === "POST /api/billing/topup")!.body,
    ).toEqual({ credits: 250, currency: "USD" });
    vi.unstubAllGlobals();
  });

  it("checks the payment on the way back and shows the credits", async () => {
    let b: object = BILLING;
    open(BILLING, "/plans?trxref=im-1&reference=im-1", {
      "GET /api/billing": () => ({ json: b }),
      "POST /api/billing/topup/im-1/check": () => {
        b = TOPPED_UP;
        return { json: { status: "paid", billing: TOPPED_UP } };
      },
    });
    expect(await screen.findByText(/Your credits are in/)).toBeInTheDocument();
    expect(await screen.findByText("53")).toBeInTheDocument();
  });

  it("says a failed payment added nothing", async () => {
    open(BILLING, "/plans?reference=im-1", {
      "POST /api/billing/topup/im-1/check": () => ({
        json: { status: "failed", billing: BILLING },
      }),
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Nothing was added",
    );
  });

  it("cannot be paid before payments are open", async () => {
    open({ ...BILLING, payments_enabled: false });
    expect(
      await screen.findByRole("button", { name: "Opening soon" }),
    ).toBeDisabled();
  });

  it("does not offer paying inside the iPhone app", async () => {
    window.Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => "ios",
    };
    open(TOPPED_UP);
    expect(await screen.findByText("53")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Pay/ })).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
  });
});
