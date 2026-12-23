import { screen, waitFor, within } from "@testing-library/react";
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
afterEach(() => vi.restoreAllMocks());

const billing = (over: Record<string, unknown> = {}) => ({
  ...BILLING,
  ...over,
});
const open = (b: object, extra: Record<string, () => object> = {}) => {
  const calls = mockApi({
    "GET /api/me": () => ({ json: { ...ME, onboarded: true } }),
    "GET /api/billing": () => ({ json: b }),
    ...extra,
  });
  renderApp(<App />, "/referrals");
  return calls;
};
const clipboard = (writeText: () => Promise<void>) =>
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });

describe("ReferralPage", () => {
  it("shows the code and what five friends earn, and no link", async () => {
    open(billing());
    expect(await screen.findByText("ABC23XYZ")).toBeInTheDocument();
    expect(
      screen.getByText(/Invite 5 friends and get 7 days of Pro free/),
    ).toHaveTextContent("up to 20 applications a day instead of 3");
    expect(screen.queryByText(/signup\?ref=/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Claim/ })).toBeNull();
  });

  it("shows progress, and who has signed up but not started", async () => {
    open(billing({ referrals_qualified: 2, referrals_pending: 1 }));
    const bar = await screen.findByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "2");
    expect(bar).toHaveAttribute("aria-valuemax", "5");
    expect(screen.getByText(/1 friend signed up but/)).toHaveTextContent(
      "They count when they do",
    );
  });

  it("starts the bar over once the reward has been claimed", async () => {
    open(billing({ referrals_qualified: 5, rewards_earned: 1 }));
    expect(await screen.findByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "0",
    );
  });

  it("tells the inviter, kindly, when sign-ups did not count", async () => {
    open(billing({ referrals_held: 3 }));
    const note = await screen.findByRole("note");
    expect(note).toHaveTextContent(
      "3 sign-ups didn't count because they looked like you",
    );
    expect(note).toHaveTextContent("contact support");
  });

  it("copies the code", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    clipboard(writeText);
    open(billing());
    await userEvent.click(
      await screen.findByRole("button", { name: "Copy code" }),
    );
    expect(writeText).toHaveBeenCalledWith("ABC23XYZ");
    expect(await screen.findByText("Code copied.")).toBeInTheDocument();
  });

  it("says so when it cannot copy", async () => {
    clipboard(vi.fn().mockRejectedValue(new Error("no")));
    open(billing());
    await userEvent.click(
      await screen.findByRole("button", { name: "Copy code" }),
    );
    expect(await screen.findByText(/Couldn't copy/)).toBeInTheDocument();
  });

  it("claims an earned week of Pro", async () => {
    let state = billing({
      referrals_qualified: 5,
      rewards_earned: 1,
      rewards_redeemable: 1,
    });
    open(state, {
      "GET /api/billing": () => ({ json: state }),
      "POST /api/billing/redeem": () => {
        state = billing({
          referrals_qualified: 5,
          rewards_earned: 1,
          plan: "pro",
          free_days: 7,
        });
        return { json: state };
      },
    });
    expect(await screen.findByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "5",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Claim 7 days of Pro" }),
    );
    expect(await screen.findByText(/Added to your wallet/)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /Claim/ })).toBeNull(),
    );
  });

  it("shows the server's message if claiming fails", async () => {
    open(billing({ rewards_redeemable: 1, referrals_qualified: 5 }), {
      "POST /api/billing/redeem": () => ({
        status: 409,
        json: {
          error: {
            code: "nothing_to_redeem",
            message: "You have no invite reward to claim yet.",
            request_id: "r",
          },
        },
      }),
    });
    await userEvent.click(await screen.findByRole("button", { name: /Claim/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "no invite reward to claim",
    );
  });

  it("is in the sidebar", async () => {
    open(billing());
    const nav = within(await screen.findByRole("navigation", { name: "Main" }));
    expect(nav.getByRole("link", { name: "Invite friends" })).toHaveAttribute(
      "href",
      "/referrals",
    );
  });
});
