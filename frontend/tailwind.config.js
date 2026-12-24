/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // The same quiet greys, white and black as the phone app (native/src/ui/theme.ts). Black marks
        // what is chosen and the one main action; the only colour is the gradient `glow`.
        canvas: "#F4F4F5",
        surface: "#FFFFFF",
        ink: "#1A1A1C",
        accent: { DEFAULT: "#1A1A1C", dark: "#333338", soft: "#EFEFF1" },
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
        glow: "linear-gradient(100deg, #FF5A3C, #C2458F 50%, #5B4BFF)",
      },
    },
  },
  plugins: [],
};
