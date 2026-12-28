import { cameFrom, countPage, resetVisit } from "./visit";

beforeEach(() => resetVisit());
afterEach(() => vi.unstubAllGlobals());

describe("the website's plain totals", () => {
  it("names the site that sent them, and nothing more of the address", () => {
    expect(cameFrom("", "https://www.google.com.ng/search?q=x")).toBe("google");
    expect(cameFrom("", "https://t.co/abc")).toBe("x");
    expect(cameFrom("", "https://notlinkedin.example/")).toBe("other");
    expect(cameFrom("", "")).toBe("direct");
    expect(cameFrom("?utm_source=WhatsApp", "")).toBe("whatsapp");
    expect(cameFrom("?utm_source=ada%40example.com", "")).toBe("other");
  });

  it("counts one visit and then pages, with no id and no sign-in", () => {
    const f = vi.fn<typeof fetch>(
      async () => new Response(null, { status: 204 }),
    );
    vi.stubGlobal("fetch", f);
    countPage("/");
    countPage("/auto-apply/applications/1234567");
    const sent = f.mock.calls.map((c) => c[1] as RequestInit);
    expect(sent.map((i) => JSON.parse(String(i.body)).first)).toEqual([
      true,
      false,
    ]);
    expect(Object.keys(JSON.parse(String(sent[1]!.body))).sort()).toEqual([
      "first",
      "route",
      "source",
      "zone",
    ]);
    expect(JSON.parse(String(sent[1]!.body)).route).toBe(
      "/auto-apply/applications/:id",
    );
    expect(sent[0]!.credentials).toBe("omit");
  });
});
