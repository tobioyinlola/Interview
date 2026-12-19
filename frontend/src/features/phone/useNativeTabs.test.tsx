import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";

import { tabFor, useNativeTabs, type PhoneTab } from "./useNativeTabs";

const tabs: PhoneTab[] = [
  { id: "home", label: "Home", icon: "home", to: "/dashboard" },
  { id: "apply", label: "Auto-Apply", icon: "apply", to: "/auto-apply" },
  { id: "send", label: "Startups", icon: "send", to: "/startups" },
];

type Handler = (e: never) => void;

function fakePlugin() {
  const handlers: Record<string, Handler> = {};
  const plugin = {
    show: vi.fn().mockResolvedValue(undefined),
    select: vi.fn().mockResolvedValue(undefined),
    hide: vi.fn().mockResolvedValue(undefined),
    addListener: vi.fn((event: string, fn: Handler) => {
      handlers[event] = fn;
      return { remove: vi.fn() };
    }),
  };
  return { plugin, handlers };
}

function wrap(at: string) {
  return ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[at]}>{children}</MemoryRouter>
  );
}

afterEach(() => {
  delete window.Capacitor;
  document.documentElement.style.removeProperty("--native-tab-padding");
});

describe("tabFor", () => {
  it("picks the tab whose address the route starts with", () => {
    expect(tabFor(tabs, "/auto-apply")).toBe("apply");
    expect(tabFor(tabs, "/auto-apply/setup")).toBe("apply");
    expect(tabFor(tabs, "/startups")).toBe("send");
    expect(tabFor(tabs, "/me")).toBe("");
    // a lookalike prefix is not the same place
    expect(tabFor(tabs, "/dashboards")).toBe("");
  });
});

describe("useNativeTabs", () => {
  it("does nothing without the native plugin (website, older app)", () => {
    window.Capacitor = { isNativePlatform: () => true, Plugins: {} };
    const { result } = renderHook(() => useNativeTabs(tabs, "/dashboard"), {
      wrapper: wrap("/dashboard"),
    });
    expect(result.current).toBe(false);
  });

  it("shows the system bar with the selected tab and reports it is up", async () => {
    const { plugin } = fakePlugin();
    window.Capacitor = {
      isNativePlatform: () => true,
      Plugins: { NativeChrome: plugin },
    };
    const { result } = renderHook(() => useNativeTabs(tabs, "/auto-apply"), {
      wrapper: wrap("/auto-apply"),
    });
    await waitFor(() => expect(result.current).toBe(true));
    expect(plugin.show).toHaveBeenCalledWith({
      tabs: [
        { id: "home", label: "Home", icon: "home" },
        { id: "apply", label: "Auto-Apply", icon: "apply" },
        { id: "send", label: "Startups", icon: "send" },
      ],
      selected: "apply",
    });
  });

  it("goes to the tapped tab's page and keeps the highlight in step with the route", async () => {
    const { plugin, handlers } = fakePlugin();
    window.Capacitor = {
      isNativePlatform: () => true,
      Plugins: { NativeChrome: plugin },
    };
    const { result } = renderHook(
      () => ({
        up: useNativeTabs(tabs, useLocation().pathname),
        at: useLocation().pathname,
      }),
      { wrapper: wrap("/dashboard") },
    );
    await waitFor(() => expect(result.current.up).toBe(true));
    act(() =>
      (handlers.tabSelected as (e: { id: string }) => void)({ id: "send" }),
    );
    await waitFor(() => expect(result.current.at).toBe("/startups"));
    await waitFor(() =>
      expect(plugin.select).toHaveBeenLastCalledWith({ id: "send" }),
    );
  });

  it("makes room for the bar the system reports, and gives it back on the way out", async () => {
    const { plugin, handlers } = fakePlugin();
    window.Capacitor = {
      isNativePlatform: () => true,
      Plugins: { NativeChrome: plugin },
    };
    const { result, unmount } = renderHook(
      () => useNativeTabs(tabs, "/dashboard"),
      { wrapper: wrap("/dashboard") },
    );
    await waitFor(() => expect(result.current).toBe(true));
    act(() =>
      (handlers.layout as (e: { padding: number }) => void)({ padding: 56 }),
    );
    expect(
      document.documentElement.style.getPropertyValue("--native-tab-padding"),
    ).toBe("56px");
    unmount();
    expect(plugin.hide).toHaveBeenCalled();
    expect(
      document.documentElement.style.getPropertyValue("--native-tab-padding"),
    ).toBe("");
  });
});
