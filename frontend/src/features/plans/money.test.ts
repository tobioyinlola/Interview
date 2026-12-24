import { firstCurrency, money } from "./money";

const prices = [
  { currency: "NGN" as const, offers: [] },
  { currency: "USD" as const, offers: [] },
];

describe("money", () => {
  it("writes naira and dollars the way people do", () => {
    expect(money(2_143_000, "NGN")).toBe("₦21,430");
    expect(money(500, "USD")).toBe("$5");
    expect(money(2150, "USD")).toBe("$21.50");
    expect(money(123_405, "USD")).toBe("$1,234.05");
  });

  it("shows naira in Nigeria and dollars elsewhere", () => {
    const b = { currency: null, prices };
    expect(firstCurrency(b, "Africa/Lagos")).toBe("NGN");
    expect(firstCurrency(b, "America/New_York")).toBe("USD");
  });

  it("keeps to what they paid in before, and to what is on offer", () => {
    expect(firstCurrency({ currency: "USD", prices }, "Africa/Lagos")).toBe(
      "USD",
    );
    expect(
      firstCurrency(
        { currency: "USD", prices: prices.slice(0, 1) },
        "America/New_York",
      ),
    ).toBe("NGN");
  });
});
