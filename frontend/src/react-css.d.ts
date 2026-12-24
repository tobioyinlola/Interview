// Lets a style mark where the desktop window can be dragged. Kept apart from desktop.ts because the
// phone app shares that file and has its own React.
import "react";

declare module "react" {
  interface CSSProperties {
    WebkitAppRegion?: "drag" | "no-drag";
  }
}
