/** The RoleQuiver colours: quiet greys and white, Role Orange for the main action, what is chosen
 *  and how far along something is, and one warm-to-violet gradient kept for Auto-Apply. White words
 *  on orange are too faint to read, so words and icons on `brand` are always ink. */
export const c = {
  canvas: "#F4F4F5",
  surface: "#FFFFFF",
  soft: "#F2F2F3", // tags and quiet buttons on white
  press: "#E8E8EB", // quiet buttons: seen on white and on the canvas
  ink: "#1A1A1C",
  brand: "#FF4D1F",
  brandStrong: "#D93A10", // thin lines on white
  brandDeep: "#B02C09", // orange words on white
  brandSoft: "#FFF1EC",
  muted: "#66666E",
  faint: "#73737C", // placeholders and labels: still readable on white
  line: "#E9E9EC",
  good: "#0B6B4B",
  goodSoft: "#DDF5EA",
  warn: "#7A4100",
  warnSoft: "#FFF0D6",
  bad: "#B42318",
  badSoft: "#FDE7E4",
  glow: ["#FF4D1F", "#C2458F", "#5B4BFF"] as const,
};

/** One family per weight: phones pick a bundled font by its name, not by a number. */
export const f = {
  regular: "Jakarta-Regular",
  medium: "Jakarta-Medium",
  semi: "Jakarta-SemiBold",
  bold: "Jakarta-Bold",
};
