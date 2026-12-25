import { openPage } from "@/lib/browser";
import { client, useDashboard, useMe } from "@/lib/data";
import { when } from "@/lib/format";
import { NoticeRow, useNotices } from "@/ui/Bell";
import { Button, Card, Note, Screen, T, Waiting } from "@/ui/kit";

/** Everything that is waiting for the person: questions, invitations, the next interview, startup
 *  emails to read and answers from our team. */
export default function Notifications() {
  const on = !!useMe().data?.autoapply;
  const q = useDashboard(on);
  // interviews have cards of their own here, with their buttons
  const rest = useNotices().filter((n) => n.kind !== "interview" && n.kind !== "invite");
  if (on && !q.data) return <Waiting error={q.error} retry={() => void q.refetch()} />;
  const d = q.data;
  const up = d?.next_interview;
  const none = !up && !d?.open_invites.length && !rest.length;
  return (
    <Screen
      refresh={() =>
        Promise.all([
          client.invalidateQueries({ queryKey: ["aa"] }),
          client.invalidateQueries({ queryKey: ["support"] }),
        ])
      }
    >
      {none ? (
        <Note>You are all caught up. We will tell you here when something needs you.</Note>
      ) : null}
      {up ? (
        <Card title="Your next interview">
          <T>
            {up.title} at {up.company}
          </T>
          <T kind="small">
            {up.time_zone_unclear
              ? "The email did not say which time zone. Check it with the employer."
              : when(up.scheduled_at)}
          </T>
          {up.meeting_url ? (
            <Button label="Open the meeting link" onPress={() => void openPage(up.meeting_url!)} />
          ) : null}
        </Card>
      ) : null}
      {d?.open_invites.map((iv) => (
        <Card key={iv.id} title="Interview invitation">
          <T>
            {iv.title} at {iv.company}
          </T>
          {iv.scheduling_url ? (
            <Button label="Book a time" onPress={() => void openPage(iv.scheduling_url!)} />
          ) : null}
        </Card>
      ))}
      {rest.length ? (
        <Card>
          {rest.map((n) => (
            <NoticeRow key={n.key} n={n} />
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}
