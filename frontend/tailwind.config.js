/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // The RoleQuiver colours, the same as the phone app (native/src/ui/theme.ts). Role Orange marks
        // the main action, what is chosen and how far along something is. White words on it are too
        // faint to read, so words and icons on `accent` are always ink; orange words on a light
        // page use `accent-dark`.
        canvas: "#F4F4F5",
        surface: "#FFFFFF",
        ink: "#1A1A1C",
        accent: {
          DEFAULT: "#FF4D1F",
          light: "#FF714A",
          strong: "#D93A10",
          dark: "#B02C09",
          soft: "#FFF1EC",
        },
        graphite: "#333338",
        // Secondary text and hairlines, derived from the ink so the palette stays one family.
        muted: "#66666E",
        // The back office: a cool grey backdrop with white panels floating on it.
        shell: "#ECECEE",
        panel: "#F4F4F5",
        line: "#E9E9EC",
        "line-strong": "#CFCFD5",
      },
      fontFamily: {
        sans: [
          '"Plus Jakarta Sans Variable"',
          "Plus Jakarta Sans",
          "system-ui",
          "sans-serif",
        ],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      borderColor: { DEFAULT: "#E9E9EC" },
      boxShadow: {
        card: "0 1px 2px rgba(26,26,28,.03)",
        lift: "0 2px 4px rgba(26,26,28,.05), 0 18px 40px rgba(26,26,28,.12)",
      },
      // The home page's drifting roles and its sound bars.
      keyframes: {
        lane: { to: { transform: "translateX(-50%)" } },
        wave: { "50%": { transform: "scaleY(.18)" } },
      },
      animation: {
        lane: "lane 60s linear infinite",
        wave: "wave 1.3s ease-in-out infinite",
      },
      backgroundImage: {
        glow: "linear-gradient(100deg, #FF4D1F, #C2458F 50%, #5B4BFF)",
      },
    },
  },
  plugins: [],
};
