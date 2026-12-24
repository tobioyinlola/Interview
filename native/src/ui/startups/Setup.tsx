import { useState } from "react";
import { View } from "react-native";

import { ROLES } from "@web/data/roles";
import { REGIONS } from "@web/features/startups/outreach";

import { useChange } from "@/lib/data";
import { type HuntSettings, type SettingsIn, hunt } from "@/lib/outreach";
import { PickMany } from "../PickMany";
import { Stepper, range } from "../Stepper";
import { Button, Card, Chip, Fail, Field, Segments, T, Toggle, s } from "../kit";

const REACH = {
  best: ["Best fits", "Only strong fits, or a matching role."],
  most: ["Most", "Fair fits too, best first."],
  everyone: ["Everyone", "Every startup we can write to. Fewer reply."],
} as const;
type Reach = keyof typeof REACH;
const CAP = [...range(1, 10), ...range(3, 20).map((n) => n * 5)];

/** What to look for and how to send. Saved together, at the end. */
export function Setup({ now, done }: { now: HuntSettings; done: () => void }) {
  const [v, setV] = useState<SettingsIn>({
    enabled: now.enabled || now.ready.length === 0,
    regions: now.regions,
    roles: now.roles,
    pitch: now.pitch,
    daily_cap: now.daily_cap,
    auto_send: now.auto_send,
    sender_name: now.sender_name,
    postal_address: now.postal_address,
    reach: now.reach ?? "most",
  });
  const set = (p: Partial<SettingsIn>) => setV({ ...v, ...p });
  const save = useChange(() => hunt.save({ ...v, enabled: !!now.mailbox && v.enabled }), ["hunt"]);
  const reach = v.reach as Reach;
  return (
    <>
      <Card title="Looking for">
        <PickMany
          own
          label="Roles, up to 5"
          values={v.roles}
          options={ROLES}
          onChange={(roles) => set({ roles: roles.slice(0, 5) })}
        />
        <View style={s.wrap}>
          {REGIONS.map((r) => (
            <Chip
              key={r.id}
              label={r.label.split(" (")[0]}
              on={v.regions.includes(r.id)}
              onPress={() =>
                set({
                  regions: v.regions.includes(r.id)
                    ? v.regions.filter((x) => x !== r.id)
                    : [...v.regions, r.id],
                })
              }
            />
          ))}
        </View>
      </Card>
      <Card title="You">
        <Field
          label="What you offer"
          multiline
          maxLength={1200}
          placeholder="I turn messy payments problems into clear roadmaps."
          value={v.pitch}
          onChangeText={(pitch) => set({ pitch })}
        />
        <Field
          label="Name to sign with"
          maxLength={120}
          value={v.sender_name}
          onChangeText={(sender_name) => set({ sender_name })}
        />
        <Field
          label="Postal address (optional)"
          maxLength={300}
          value={v.postal_address}
          onChangeText={(postal_address) => set({ postal_address })}
        />
      </Card>
      <Card title="Sending">
        <Segments
          options={(Object.keys(REACH) as Reach[]).map((k) => [k, REACH[k][0]] as const)}
          value={reach}
          onChange={(k) => set({ reach: k })}
        />
        <T kind="small">{REACH[reach][1]}</T>
        <Stepper
          label="Most a day"
          value={v.daily_cap}
          values={CAP}
          onChange={(daily_cap) => set({ daily_cap })}
        />
        <Toggle
          label="Send without asking me"
          hint={v.auto_send ? undefined : "You approve each one first"}
          value={v.auto_send}
          onChange={(auto_send) => set({ auto_send })}
        />
        <Toggle
          label="Startup outreach"
          value={v.enabled}
          onChange={(enabled) => set({ enabled })}
        />
      </Card>
      <Fail error={save.error} />
      <Button
        label="Save"
        busy={save.isPending}
        disabled={!v.roles.length || !v.regions.length || !v.sender_name.trim()}
        onPress={() => save.mutate(undefined, { onSuccess: done })}
      />
    </>
  );
}
