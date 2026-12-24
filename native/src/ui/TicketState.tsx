import { STATUS_LABEL } from "@web/features/support/options";

import { Pill, type Tone } from "./kit";

const TONE: Record<string, Tone> = { open: "warn", answered: "good", resolved: "muted" };

export const TicketState = ({ status }: { status: string }) => (
  <Pill tone={TONE[status] ?? "muted"}>{STATUS_LABEL[status] ?? STATUS_LABEL.open}</Pill>
);
