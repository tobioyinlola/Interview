import { useRouter } from "expo-router";
import { View } from "react-native";

import { statusText } from "@web/features/companies/status";

import { client } from "@/lib/data";
import { useCompanies } from "@/lib/interviews";
import { Tile } from "@/ui/JobCard";
import { ChevronRight } from "@/ui/icons";
import { Button, List, Screen, T, Waiting, s } from "@/ui/kit";
import { c } from "@/ui/theme";
import { Pressable } from "react-native";

export default function Companies() {
  const router = useRouter();
  const q = useCompanies();
  if (!q.data) return <Waiting error={q.error} retry={() => void q.refetch()} />;
  return (
    <Screen
      refresh={() => client.invalidateQueries({ queryKey: ["companies"] })}
      footer={<Button label="Add company" onPress={() => router.push("/company/new")} />}
    >
      {q.data.length ? (
        <List>
          {q.data.map((x, i) => (
            <Pressable
              key={x.id}
              accessibilityRole="button"
              onPress={() => router.push(`/company/${x.id}`)}
              android_ripple={{ color: c.soft }}
              style={[s.listRow, i < q.data.length - 1 && s.divider]}
            >
              <Tile company={x.name} size={42} />
              <View style={{ flex: 1 }}>
                <T kind="strong" numberOfLines={1}>
                  {x.name}
                </T>
                <T kind="small">{statusText(x.job_status, x.last_researched_at)}</T>
              </View>
              <ChevronRight color={c.faint} size={18} />
            </Pressable>
          ))}
        </List>
      ) : (
        <T kind="small" style={{ textAlign: "center", padding: 32 }}>
          Add who you are interviewing with. We read up on them, so your answers fit.
        </T>
      )}
    </Screen>
  );
}
