import { useRouter } from "expo-router";
import { type ReactNode, useState } from "react";
import { View } from "react-native";

import { CONTRACTS, SENIORITY } from "@web/features/autoapply/setup/options";

import { type Filters, NO_FILTERS, setFilters, useDashboard, useFilters } from "@/lib/data";
import { words } from "@/lib/format";
import { PLACES, STATES } from "@/ui/filters";
import { Button, Chip, Screen, T, Toggle, s } from "@/ui/kit";

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <View style={{ gap: 12 }}>
    <T kind="head">{title}</T>
    <View style={s.wrap}>{children}</View>
  </View>
);

/** Narrow the jobs on Home. Nothing changes until "Show jobs", so closing the sheet cancels. */
export default function Filter() {
  const router = useRouter();
  const [v, setV] = useState<Filters>(useFilters());
  const choosing = !!useDashboard().data?.to_choose;
  const set = (p: Partial<Filters>) => setV({ ...v, ...p });
  const several = (key: "arrangement" | "contract" | "seniority", options: string[]) => {
    const on = v[key] ? v[key].split(",") : [];
    return options.map((o) => (
      <Chip
        key={o}
        label={words(o)}
        on={on.includes(o)}
        onPress={() =>
          set({ [key]: (on.includes(o) ? on.filter((x) => x !== o) : [...on, o]).join(",") })
        }
      />
    ));
  };
  return (
    <Screen
      sheet
      footer={
        <View style={[s.row, { gap: 12 }]}>
          <Button kind="soft" label="Clear" onPress={() => setV(NO_FILTERS)} />
          <View style={{ flex: 1 }}>
            <Button
              label="Show jobs"
              onPress={() => {
                setFilters(v);
                router.back();
              }}
            />
          </View>
        </View>
      }
    >
      <View style={{ gap: 28 }}>
        <T kind="title">Filters</T>
        <Group title="Where you work">{several("arrangement", PLACES)}</Group>
        <Group title="Type of work">{several("contract", CONTRACTS)}</Group>
        <Group title="Level">{several("seniority", SENIORITY)}</Group>
        <Toggle
          label="Only jobs that show the pay"
          value={v.paid}
          onChange={(paid) => set({ paid })}
        />
        <View style={{ gap: 4 }}>
          <Group title="Progress">
            {STATES.map(([k, label]) => (
              <Chip
                key={k}
                label={label}
                on={v.status === k}
                onPress={() => set({ status: v.status === k ? "" : k })}
              />
            ))}
          </Group>
          {choosing ? (
            <T kind="small" style={{ paddingTop: 8 }}>
              Progress applies to All jobs, not to new matches.
            </T>
          ) : null}
        </View>
      </View>
    </Screen>
  );
}
