import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";

import {
  NO_FILTERS,
  aa,
  client,
  setFilters,
  useChange,
  useDashboard,
  useMe,
  useSearchProfile,
} from "@/lib/data";
import { day } from "@/lib/format";
import { useAppEmail } from "@/lib/outreach";
import {
  Bar,
  Button,
  Card,
  Fail,
  Field,
  Note,
  Pill,
  Screen,
  T,
  Toggle,
  Waiting,
  s,
} from "@/ui/kit";
import { useMustShare } from "@/lib/shares";
import { StartHere } from "@/ui/StartHere";
import { Offer } from "@/ui/Offer";

const STATE = {
  active: { tone: "good", label: "Running" },
  paused: { tone: "warn", label: "Paused" },
  ended: { tone: "muted", label: "Finished" },
  none: { tone: "muted", label: "Not started" },
} as const;

export default function Jobs() {
  const must = useMustShare();
  const router = useRouter();
  const me = useMe().data;
  const q = useDashboard(!!me?.autoapply);
  const campaign = useChange(aa.campaign);
  const search = useChange(aa.search);
  const add = useChange(aa.addJob);
  const profile = useSearchProfile().data;
  const email = useAppEmail(!!profile?.channels.email).data;
  const pick = useChange(aa.pickFirst);
  const [url, setUrl] = useState("");

  if (!me?.autoapply)
    return (
      <Screen tab>
        <Note>Auto-Apply isn&apos;t open for your account yet.</Note>
      </Screen>
    );
  if (!q.data) return <Waiting error={q.error} retry={() => void q.refetch()} />;
  const d = q.data;
  const camp = d.campaign;
  const live = camp.state === "active" || camp.state === "paused";
  const st = STATE[camp.state as keyof typeof STATE] ?? STATE.none;

  return (
    <Screen tab refresh={() => client.invalidateQueries({ queryKey: ["aa"] })}>
      <T kind="hero">Auto-Apply</T>
      {d.demo ? (
        <Note tone="warn">
          Demo mode: these are sample jobs and nothing is sent to a real employer.
        </Note>
      ) : null}
      {must && camp.state === "none" ? null : (
        <Card>
          <Pill tone={st.tone}>{st.label}</Pill>
          {live ? (
            <>
              <T kind="head">
                Day {camp.day} of {camp.days_total}
              </T>
              <Bar label="Days gone" value={(camp.day ?? 0) / (camp.days_total ?? 30)} />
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
                  onPress={() => campaign.mutate(camp.state === "active" ? "pause" : "resume")}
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
                Tell us once what you want. We search and apply every day for 30 days, and show you
                proof of each one.
              </T>
              <Button
                label={camp.state === "ended" ? "Start another 30 days" : "Set up Auto-Apply"}
                onPress={() => router.push("/setup/details")}
              />
            </>
          )}
          <Fail error={campaign.error ?? search.error} />
        </Card>
      )}
      <StartHere />

      {camp.state === "active" && d.missing_answers?.length ? (
        <Card title="A few answers are missing">
          <T kind="small">Most forms ask for them, so we have to skip those jobs.</T>
          <Button label="Answer now" onPress={() => router.push("/setup/answers")} />
        </Card>
      ) : null}

      {profile?.channels.email && email?.ready === false ? (
        <Card title="Write your first email">
          <T kind="small">Jobs that ask for an email are waiting for it.</T>
          <Button label="Write it" onPress={() => router.push("/application-email")} />
        </Card>
      ) : null}

      <Offer />

      {d.counts ? (
        <View style={{ flexDirection: "row", gap: 12 }}>
          {(
            [
              ["In queue", d.queue ?? 0, "queue"],
              [
                "Sent",
                (d.counts.submitted ?? 0) + (d.counts.sent_email ?? 0),
                "submitted,sent_email",
              ],
              ["Available", d.to_choose ?? 0, "available"],
            ] as const
          ).map(([label, n, status]) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={`${label}, ${n}`}
              onPress={() => {
                setFilters({ ...NO_FILTERS, status });
                router.navigate("/");
              }}
              style={({ pressed }) => [
                s.card,
                { flex: 1, gap: 2, padding: 16, opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <T kind="title">{n}</T>
              <T kind="small">{label}</T>
            </Pressable>
          ))}
        </View>
      ) : null}

      {live && profile ? (
        <Card>
          <Toggle
            label="I choose the jobs"
            hint={
              profile.pick_first
                ? "We only apply to jobs you swipe right on."
                : "We apply to every job that fits. Turn on to swipe through them first."
            }
            value={pick.isPending ? pick.variables : !!profile.pick_first}
            onChange={(on) => pick.mutate(on)}
          />
          <Fail error={pick.error} />
        </Card>
      ) : null}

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
          {add.isSuccess ? <Note tone="good">Added. We are checking it now.</Note> : null}
          <Button
            kind="soft"
            label="Add this job"
            busy={add.isPending}
            disabled={!url.trim()}
            onPress={() => add.mutate(url.trim(), { onSuccess: () => setUrl("") })}
          />
        </Card>
      ) : null}
    </Screen>
  );
}
