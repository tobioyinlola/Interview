/** A pretend server and pretend phone storage, shared by the tests. */
const mockSaved = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: async (k: string) => mockSaved.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void mockSaved.set(k, v),
  deleteItemAsync: async (k: string) => void mockSaved.delete(k),
}));
jest.mock("expo-crypto", () => {
  const { createHash, randomBytes } = require("node:crypto");
  return {
    CryptoDigestAlgorithm: { SHA256: "sha256" },
    CryptoEncoding: { BASE64: "base64" },
    randomUUID: () => require("node:crypto").randomUUID(),
    getRandomBytes: (n: number) => new Uint8Array(randomBytes(n)),
    digestStringAsync: async (_: string, v: string, o?: { encoding: "base64" }) =>
      createHash("sha256")
        .update(v)
        .digest(o?.encoding ?? "hex"),
  };
});
jest.mock("expo-web-browser", () => ({
  openBrowserAsync: jest.fn(async () => ({ type: "opened" })),
  openAuthSessionAsync: jest.fn(async () => ({ type: "cancel" })),
  dismissBrowser: jest.fn(),
}));
jest.mock(
  "react-native-safe-area-context",
  () => require("react-native-safe-area-context/jest/mock").default,
);
// animations finish at once
jest.mock("react-native-worklets", () => ({
  scheduleOnRN: (fn: (...a: unknown[]) => void, ...a: unknown[]) => fn(...a),
}));
jest.mock("react-native-reanimated", () => {
  const { useRef } = require("react");
  return {
    __esModule: true,
    default: { View: require("react-native").View, createAnimatedComponent: (x: unknown) => x },
    Extrapolation: {},
    FadeInRight: { duration: () => undefined },
    interpolate: () => 0,
    isSharedValue: () => false,
    useEvent: () => () => {},
    useHandler: () => ({ context: {}, doDependenciesDiffer: false }),
    useAnimatedStyle: () => ({}),
    useReducedMotion: () => true,
    useSharedValue: (first: number) => {
      const at = useRef(first);
      return { get: () => at.current, set: (v: number) => (at.current = v) };
    },
    withSpring: (v: number) => v,
    withTiming: (v: number, _: unknown, then?: () => void) => {
      then?.();
      return v;
    },
  };
});

jest.mock("expo-haptics", () => ({
  ImpactFeedbackStyle: { Light: "light" },
  impactAsync: async () => {},
  selectionAsync: async () => {},
}));

/** A pretend microphone: tests decide whether it is allowed and what it hears. */
const mockMic = {
  granted: true,
  on: false,
  heard: undefined as undefined | ((b: { data: ArrayBuffer; sampleRate: number }) => void),
  state: undefined as undefined | ((s: { isStreaming: boolean }) => void),
};
jest.mock("expo-audio", () => ({
  requestRecordingPermissionsAsync: async () => ({ granted: mockMic.granted, canAskAgain: true }),
}));
jest.mock("expo-audio/build/AudioModule", () => ({
  __esModule: true,
  default: {
    AudioStream: class {
      addListener(name: string, fn: never) {
        if (name === "audioStreamBuffer") mockMic.heard = fn;
        else mockMic.state = fn;
        return { remove: () => {} };
      }
      start = async () => void (mockMic.on = true);
      stop = () => void (mockMic.on = false);
      release = () => {};
    },
  },
}));
jest.mock("expo-keep-awake", () => ({ useKeepAwake: () => {} }));

export const mic = mockMic;

export type Call = {
  key: string;
  body: unknown;
  headers: Record<string, string>;
};
type Answer = {
  status?: number;
  json?: unknown;
  headers?: Record<string, string>;
  stream?: string[]; // sent piece by piece, as an answer is
};

export const storage = mockSaved;
export function server(routes: Record<string, (c: Call) => Answer>): Call[] {
  const calls: Call[] = [];
  global.fetch = jest.fn(async (url: string, init: RequestInit) => {
    const path = String(url).replace(/^https?:\/\/[^/]+/, "");
    const call: Call = {
      key: `${init.method ?? "GET"} ${path}`,
      body: typeof init.body === "string" ? JSON.parse(init.body) : init.body,
      headers: init.headers as Record<string, string>,
    };
    calls.push(call);
    // a route may leave out what comes after the "?"
    const answer = routes[call.key] ?? routes[call.key.split("?")[0]];
    const a = answer?.(call) ?? {
      status: 404,
      json: { error: { code: "none", message: "Not found." } },
    };
    const status = a.status ?? 200;
    return {
      ok: status < 400,
      status,
      headers: new Map(Object.entries(a.headers ?? {})),
      json: async () => a.json,
      text: async () => String(a.json),
      body: a.stream && {
        getReader: () => {
          const left = a.stream!.map((x) => new TextEncoder().encode(x));
          return {
            read: async () => ({ done: !left.length, value: left.shift() }),
            cancel: async () => {},
          };
        },
      },
    };
  }) as never;
  return calls;
}
