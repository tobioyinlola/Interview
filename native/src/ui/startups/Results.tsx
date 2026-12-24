import { useRouter } from "expo-router";
import { View } from "react-native";

import { useChange } from "@/lib/data";
import { hunt, useFunnel } from "@/lib/outreach";
import { Bar, Button, Card, Fail, Fold, Note, T, s } from "../kit";

const FIT: Record<string, string> = { best: "Best fits", good: "Good fits", low: "Loose fits" };
const VERSION: Record<string, string> = { written: "Written for you", template: "Your emails" };

/** How outreach is going, and a way back when sending stopped by itself. */
export function Results() {
  const router = useRouter();
  const f = useFunnel().data;
  const resume = useChange(hunt.resume, ["hunt"]);
  if (!f) return null;
  const split = [
    ...f.by_fit.map((x) => ({ ...x, name: FIT[x.band] })),
    ...f.by_version.map((x) => ({ ...x, name: VERSION[x.version] })),
  ].filter((x) => x.sent > 0);
  return (
    <>
      {f.paused_reason ? (
        <>
          <Note tone="bad">Sending stopped. {f.paused_reason}</Note>
          <Fail error={resume.error} />
          <Button
            label="Turn it back on"
            busy={resume.isPending}
            onPress={() => resume.mutate(undefined)}
          />
        </>
      ) : null}
      <Card>
        <View style={s.row}>
          {(
            [
              ["Found", f.with_contact],
              ["Written", f.written],
              ["Sent", f.sent],
              ["Replied", f.replied],
            ] as const
          ).map(([label, n]) => (
            <View key={label} accessible style={{ flex: 1 }}>
              <T kind="title">{n}</T>
              <T kind="small" style={{ fontSize: 13 }}>
                {label}
              </T>
            </View>
          ))}
        </View>
        <Bar value={f.daily_limit ? f.sent_today / f.daily_limit : 0} label="Sent today" />
        <T kind="small">
          {f.sent_today} of {f.daily_limit} today. The limit grows as your sending stays clean.
        </T>
        {f.positive ? (
          <Button
            kind="soft"
            label={`${f.positive} interested · Practice`}
            onPress={() => router.push("/interview/new")}
          />
        ) : null}
        {f.sent ? (
          <Fold title="Details" open={false}>
            <T kind="small">
              {[
                `${f.positive} interested`,
                `${f.negative} not hiring`,
                `${f.asked_to_stop} asked you to stop`,
                `${f.bounced} bounced`,
                `${f.follow_ups_sent} follow-ups sent`,
              ].join(" · ")}
            </T>
            {split.map((x) => (
              <View key={x.name} style={s.row}>
                <T kind="small" style={{ flex: 1 }}>
                  {x.name}
                </T>
                <T kind="small">
                  {x.replied} of {x.sent} replied ({Math.round((100 * x.replied) / x.sent)}%)
                </T>
              </View>
            ))}
          </Fold>
        ) : null}
      </Card>
    </>
  );
}
