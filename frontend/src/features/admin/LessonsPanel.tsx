import { useLessons } from "./api";
import { Badge, Stat, Table, num, when } from "./ui";

const STATE: Record<string, [string, "good" | "bad" | "default"]> = {
  solved: ["Solved", "good"],
  testing: ["Testing a fix", "default"],
  waiting: ["Will try again", "default"],
  look: ["Needs a look", "bad"],
};
const rate = (sent: number, failed: number) =>
  sent + failed ? `${Math.round((100 * sent) / (sent + failed))}%` : "None yet";

/** What stopped applications, and what Auto-Apply did about it by itself. */
export function LessonsPanel() {
  const { data: d } = useLessons();
  if (!d) return null;
  return (
    <section aria-labelledby="learned-h" className="space-y-3">
      <h2 id="learned-h" className="text-base font-semibold tracking-tight">
        What it has learned
      </h2>
      <dl
        className="grid grid-cols-2 gap-3 md:grid-cols-4"
        aria-label="What it has learned"
      >
        <Stat
          label="Forms sent this week"
          value={rate(d.sent_week, d.failed_week)}
        />
        <Stat
          label="Week before"
          value={rate(d.sent_before, d.failed_before)}
        />
        <Stat label="Causes solved" value={num(d.solved)} />
        <Stat
          label="Need a look"
          value={num(d.lessons.filter((l) => l.state === "look").length)}
        />
      </dl>
      {d.lessons.length > 0 && (
        <Table
          label="What stopped applications"
          head={["Site", "Cause", "Times", "Sent again", "State", "Last seen"]}
        >
          {d.lessons.map((l) => {
            const [name, tone] = STATE[l.state] ?? [l.state, "default"];
            return (
              <tr key={`${l.system}-${l.sample}`}>
                <td className="px-4 py-3">{l.system}</td>
                <td className="px-4 py-3">{l.sample}</td>
                <td className="px-4 py-3">{num(l.times)}</td>
                <td className="px-4 py-3">{num(l.released)}</td>
                <td className="px-4 py-3">
                  <Badge tone={tone}>{name}</Badge>
                </td>
                <td className="px-4 py-3">{when(l.last_at)}</td>
              </tr>
            );
          })}
        </Table>
      )}
    </section>
  );
}
