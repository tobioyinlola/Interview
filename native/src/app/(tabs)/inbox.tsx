import { View } from "react-native";

import { openPage } from "@/lib/browser";
import { client, useDashboard, useMe } from "@/lib/data";
import { when } from "@/lib/format";
import { JobCard } from "@/ui/JobCard";
import { Button, Card, Note, Screen, T, Waiting } from "@/ui/kit";

/** Everything that is waiting for the person: questions, invitations, the next interview. */
export default function Inbox() {
  const on = !!useMe().data?.autoapply;
  const q = useDashboard(on);
  if (on && !q.data) return <Waiting error={q.error} retry={() => void q.refetch()} />;
  const d = q.data;
  const up = d?.next_interview;
  const none = !d || (!up && !d.open_invites.length && !d.needs_input.length);
  return (
    <Screen tab refresh={() => client.invalidateQueries({ queryKey: ["aa"] })}>
      <T kind="hero">Needs you</T>
      {none ? (
        <Note>Nothing right now. We will show it here when a job needs an answer.</Note>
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
      <View style={{ marginHorizontal: -14 }}>
        {d?.needs_input.map((a) => (
          <JobCard key={a.id} a={a} />
        ))}
      </View>
    </Screen>
  );
}
