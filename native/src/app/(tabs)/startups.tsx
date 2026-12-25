import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { outreaches } from "@web/features/startups/outreach";

import { client, useChange, useMe } from "@/lib/data";
import {
  hunt,
  useDelivery,
  useHunt,
  useMailbox,
  useReach,
  useTargets,
  useTemplate,
} from "@/lib/outreach";
import { Bell } from "@/ui/Bell";
import { Rocket } from "@/ui/icons";
import { Button, Fail, Note, Screen, Segments, T, Toggle, Waiting, s } from "@/ui/kit";
import { Emails } from "@/ui/startups/Emails";
import { PitchCard, SentCard } from "@/ui/startups/Pitch";
import { Results } from "@/ui/startups/Results";
import { Setup } from "@/ui/startups/Setup";
import { c } from "@/ui/theme";

const Top = () => (
  <View style={s.row}>
    <T kind="hero" style={{ flex: 1 }}>
      Startups
    </T>
    <Bell />
  </View>
);

/** What this does, with one thing to press: before being let in, or before an email is connected. */
function Intro({
  line,
  label,
  busy,
  error,
  press,
}: {
  line: string;
  label?: string;
  busy?: boolean;
  error?: unknown;
  press?: () => void;
}) {
  const reach = useReach().data;
  return (
    <Screen tab>
      <Top />
      <View style={{ alignItems: "center", gap: 14, paddingTop: 40, paddingBottom: 16 }}>
        <View style={[s.round, { width: 84, height: 84, borderRadius: 42 }]}>
          <Rocket color={c.ink} size={34} strokeWidth={1.5} />
        </View>
        <T kind="title" style={{ textAlign: "center" }}>
          {reach && reach.companies >= 10
            ? `Reach ${reach.label} startups`
            : "Reach startups that need you"}
        </T>
        <T kind="small" style={{ textAlign: "center" }}>
          {line}
        </T>
        <Fail error={error} />
      </View>
      {label && press ? <Button label={label} busy={busy} onPress={press} /> : null}
    </Screen>
  );
}

type Tab = "review" | "sent" | "emails" | "setup";

function Board() {
  const router = useRouter();
  const q = useHunt();
  const targets = useTargets();
  const template = useTemplate();
  const waiting = useDelivery().data;
  const pause = useChange(hunt.pause, ["hunt"]);
  const reopen = useChange(hunt.reopen, ["hunt"]);
  const [picked, setPicked] = useState<Tab | null>(null);
  if (!q.data) return <Waiting error={q.error} retry={() => void q.refetch()} />;
  const now = q.data;
  const all = targets.data ?? [];
  const drafts = all.filter((t) => t.status === "drafted");
  const rest = all.filter((t) => t.status !== "drafted");
  const skipped = all.filter((t) => t.status === "skipped").length;
  const unfinished = !now.enabled || now.ready.length > 0;
  const tab = picked ?? (unfinished ? "setup" : "review");
  return (
    <Screen tab refresh={() => client.invalidateQueries({ queryKey: ["hunt"] })}>
      <Top />
      <Segments
        options={
          [
            ["review", drafts.length ? `Review ${drafts.length}` : "Review"],
            ["sent", "Sent"],
            ["emails", "Emails"],
            ["setup", "Set up"],
          ] as const
        }
        value={tab}
        onChange={setPicked}
      />
      {waiting && waiting.approved > 0 && waiting.blockers.length ? (
        <>
          <Note tone="warn">
            {waiting.approved} approved, not sent yet.{" "}
            {waiting.blockers.map((b) => b.text).join(" ")}
          </Note>
          {waiting.blockers.some((b) => b.where === "email") ? (
            <Button kind="soft" label="Your email" onPress={() => router.push("/email")} />
          ) : null}
        </>
      ) : null}
      <Fail error={pause.error ?? reopen.error ?? targets.error} />

      {tab === "review" ? (
        <>
          {!unfinished ? (
            <Toggle
              label={now.paused ? "Paused" : "On"}
              hint={now.paused ? "No emails to startups go out" : `From ${now.mailbox}`}
              value={!now.paused}
              onChange={(on) => pause.mutate(!on)}
            />
          ) : null}
          {drafts.map((t) => (
            <PitchCard key={t.id} t={t} />
          ))}
          {!drafts.length && !targets.isPending ? (
            <T kind="small" style={{ textAlign: "center", padding: 32 }}>
              {unfinished
                ? "Finish setting up, then startups that fit appear here."
                : "Nothing to review. New startups appear here as we find them."}
            </T>
          ) : null}
          {skipped ? (
            <Button
              kind="soft"
              label={`Bring back ${skipped} skipped`}
              busy={reopen.isPending}
              onPress={() => reopen.mutate(undefined)}
            />
          ) : null}
        </>
      ) : tab === "sent" ? (
        <>
          <Results />
          {outreaches(rest).map((o) => (
            <SentCard
              key={o.first.id}
              first={o.first}
              follow={o.follow}
              days={template.data?.follow_up_days ?? 5}
              followOn={template.data?.follow_up_enabled ?? true}
            />
          ))}
          {!rest.length ? (
            <T kind="small" style={{ textAlign: "center", padding: 32 }}>
              Emails you send are kept here.
            </T>
          ) : null}
        </>
      ) : tab === "emails" ? (
        template.data ? (
          <Emails t={template.data} settings={now} />
        ) : (
          <Waiting error={template.error} retry={() => void template.refetch()} />
        )
      ) : (
        <Setup now={now} done={() => setPicked("review")} />
      )}
    </Screen>
  );
}

/** Emails to startups that may need this person, from their own address. */
export default function Startups() {
  const router = useRouter();
  const access = useMe().data?.outreach_access;
  const active = access === "active";
  const box = useMailbox(active);
  const ask = useChange(hunt.ask, ["me"]);
  if (!active)
    return access === "requested" || ask.isSuccess ? (
      <Intro line="Your request is in. We will switch it on soon." />
    ) : (
      <Intro
        line="By invitation for now. Ask, and we will switch it on."
        label="Request access"
        busy={ask.isPending}
        error={ask.error}
        press={() => ask.mutate(undefined)}
      />
    );
  if (!box.data) return <Waiting error={box.error} retry={() => void box.refetch()} />;
  if (!box.data.connected)
    return (
      <Intro
        line="They go from your own address, and you approve each one."
        label="Connect your email"
        press={() => router.push("/email")}
      />
    );
  return <Board />;
}
