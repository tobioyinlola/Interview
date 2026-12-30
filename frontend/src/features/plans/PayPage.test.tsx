import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import { PayPage } from "./PayPage";

const heard: Record<string, (e: object) => void> = {};
const confirmPayment = vi.fn();
const elements = vi.fn(() => ({
  create: () => ({
    on: (event: string, f: (e: object) => void) => (heard[event] = f),
    mount: () => {},
  }),
}));

async function open(hash: string, search = "") {
  window.location.hash = hash;
  render(
    <MemoryRouter initialEntries={[`/pay${search}`]}>
      <PayPage />
    </MemoryRouter>,
  );
  const script =
    document.querySelector<HTMLScriptElement>("script[src*=bachs]");
  window.Bachs = () => ({ elements, confirmPayment }) as never;
  await act(async () => void script?.onload?.(new Event("load")));
  return script;
}

afterEach(() => {
  document.querySelectorAll("script").forEach((s) => s.remove());
  window.location.hash = "";
  vi.clearAllMocks();
});

it("takes the payment on our own page and thanks them itself", async () => {
  const script = await open("#live.s3cret");
  expect(script?.src).toBe("https://checkout.bachs.io/v1/bachs.js");
  expect(elements).toHaveBeenCalledWith(
    expect.objectContaining({ clientSecret: "s3cret" }),
  );
  act(() => heard.ready({}));
  const card = { method: "NGN_CARD", amount: "5075.00", amountCurrency: "NGN" };
  act(() => heard.change(card));
  confirmPayment.mockResolvedValueOnce({ error: { message: "Card declined" } });
  await userEvent.click(screen.getByRole("button", { name: /Pay ₦5,075/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Card declined");
  // a bank transfer finishes by itself: no button of ours
  act(() => heard.change({ ...card, method: "NGN_BANK_TRANSFER" }));
  expect(screen.queryByRole("button")).toBeNull();
  act(() => heard.change({ ...card, status: "succeeded" }));
  expect(
    screen.getByRole("heading", { name: "Payment received" }),
  ).toBeInTheDocument();
});

it("loads nothing for an address it did not make", async () => {
  expect(await open("#evil.example.com")).toBeNull();
  expect(screen.getByRole("alert")).toBeInTheDocument();
});

it("says how it went after the bank sent them back", async () => {
  await open("", "?redirect_status=succeeded");
  expect(screen.getByText(/credits are on their way/)).toBeInTheDocument();
});
