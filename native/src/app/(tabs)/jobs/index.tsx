import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { openPage } from "@/lib/browser";
import { aa, client, useChange, useDashboard, useMe } from "@/lib/data";
import { day, when } from "@/lib/format";
import { AppRow } from "@/ui/AppRow";
import {
  Bar,
  Button,
  Card,
  Fail,
  Field,
  List,
  Note,
  Pill,
  Screen,
  T,
  Waiting,
  s,
} from "@/ui/kit";

const STATE = {
  active: { tone: "good", label: "Running" },
  paused: { tone: "warn", label: "Paused" },
  ended: { tone: "muted", label: "Finished" },
  none: { tone: "muted", label: "Not started" },
} as const;

export default function Jobs() {
  const router = useRouter();
  const me = useMe().data;
  const q = useDashboard(!!me?.autoapply);
  const campaign = useChange(aa.campaign);
  const search = useChange(aa.search);
  const add = useChange(aa.addJob);
  const [url, setUrl] = useState("");

  if (!me?.autoapply)
    return (
      <Screen>
        <Note>Auto-Apply isn&apos;t open for your account yet.</Note>
      </Screen>
    );
  if (!q.data)
    return <Waiting error={q.error} retry={() => void q.refetch()} />;
  const d = q.data;
  const camp = d.campaign;
  const live = camp.state === "active" || camp.state === "paused";
  const st = STATE[camp.state as keyof typeof STATE] ?? STATE.none;

  return (
    <Screen refresh={() => client.invalidateQueries({ queryKey: ["aa"] })}>
      {d.demo ? (
        <Note tone="warn">
          Demo mode: these are sample jobs and nothing is sent to a real
          employer.
        </Note>
      ) : null}
      <Card>
        <Pill tone={st.tone}>{st.label}</Pill>
        {live ? (
          <>
            <T kind="head">
              Day {camp.day} of {camp.days_total}
            </T>
            <Bar
              label="Days gone"
              value={(camp.day ?? 0) / (camp.days_total ?? 30)}
            />
            <T kind="small">
              {d.usage
                ? `${d.usage.applications_used} of ${d.usage.applications_cap} applications today. `
                : ""}
              Ends {day(camp.ends_at)}.
            </T>
            <View style={s.wrap}>
              <Button
                kind="soft"
                label={camp.state === "active" ? "Pause" : "Resume"}
                busy={campaign.isPending}
                onPress={() =>
                  campaign.mutate(camp.state === "active" ? "pause" : "resume")
                }
              />
              <Button
                kind="soft"
                label="Search now"
                busy={search.isPending}
                onPress={() => search.mutate(undefined)}
              />
              <Button
                kind="plain"
                label="Edit search"
                onPress={() => router.push("/setup/role")}
              />
            </View>
          </>
        ) : (
          <>
            <T kind="head">We find roles and apply for you</T>
            <T kind="small">
              Tell us once what you want. We search and apply every day for 30
              days, and show you proof of each one.
            </T>
            <Button
              label={
                camp.state === "ended"
                  ? "Start another 30 days"
                  : "Set up Auto-Apply"
              }
              onPress={() => router.push("/setup/details")}
            />
          </>
        )}
        <Fail error={campaign.error ?? search.error} />
      </Card>

      {d.next_interview ? (
        <Card title="Your next interview">
          <T>
            {d.next_interview.title} at {d.next_interview.company}
          </T>
          <T kind="small">
            {d.next_interview.time_zone_unclear
              ? "The email did not say which time zone. Check it with the employer."
              : when(d.next_interview.scheduled_at)}
          </T>
          {d.next_interview.meeting_url ? (
            <Button
              kind="soft"
              label="Open the meeting link"
              onPress={() => void openPage(d.next_interview!.meeting_url!)}
            />
          ) : null}
        </Card>
      ) : null}

      {d.open_invites.map((iv) => (
        <Card key={iv.id} title="Interview invitation">
          <T>
            {iv.title} at {iv.company}
          </T>
          {iv.scheduling_url ? (
            <Button
              label="Book a time"
              onPress={() => void openPage(iv.scheduling_url!)}
            />
          ) : null}
        </Card>
      ))}

      <T kind="head">Needs you</T>
      {d.needs_input.length > 0 ? (
        <List>
          {d.needs_input.map((a, i) => (
            <AppRow key={a.id} a={a} last={i === d.needs_input.length - 1} />
          ))}
        </List>
      ) : (
        <T kind="small">Nothing right now.</T>
      )}

      {live ? (
        <Card title="Add a job yourself">
          <Field
            label="Job link"
            value={url}
            onChangeText={setUrl}
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="https://"
          />
          <Fail error={add.error} />
          {add.isSuccess ? (
            <Note tone="good">Added. We are checking it now.</Note>
          ) : null}
          <Button
            kind="soft"
            label="Add this job"
            busy={add.isPending}
            disabled={!url.trim()}
            onPress={() =>
              add.mutate(url.trim(), { onSuccess: () => setUrl("") })
            }
          />
        </Card>
      ) : null}
    </Screen>
  );
}
