import { useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";

import { useApplications, useMe } from "@/lib/data";
import { AppRow } from "@/ui/AppRow";
import { Chip, T, Waiting } from "@/ui/kit";
import { c } from "@/ui/theme";

const SHOW: [string, string][] = [
  ["", "All"],
  ["submitted,sent_email,confirmation_pending", "Sent"],
  ["queued,sending", "Next up"],
  ["needs_input", "Needs you"],
  ["apply_yourself,applied_by_you", "Apply yourself"],
  ["skipped", "Skipped"],
  ["failed", "Failed"],
];

export default function Applications() {
  const [show, setShow] = useState("");
  const me = useMe().data;
  const q = useApplications(show);
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <FlatList
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: c.canvas }}
      contentContainerStyle={{
        paddingBottom: 40,
        width: "100%",
        maxWidth: 680,
        alignSelf: "center",
      }}
      data={items}
      keyExtractor={(a) => a.id}
      renderItem={({ item }) => (
        <View style={{ backgroundColor: c.surface }}>
          <AppRow a={item} />
        </View>
      )}
      onEndReached={() => {
        if (q.hasNextPage && !q.isFetchingNextPage) void q.fetchNextPage();
      }}
      refreshControl={
        <RefreshControl
          refreshing={q.isRefetching && !q.isFetchingNextPage}
          onRefresh={() => void q.refetch()}
          tintColor={c.accent}
          colors={[c.accent]}
        />
      }
      ListHeaderComponent={
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, padding: 16 }}
        >
          {SHOW.map(([value, label]) => (
            <Chip
              key={label}
              label={label}
              on={show === value}
              onPress={() => setShow(value)}
            />
          ))}
        </ScrollView>
      }
      ListEmptyComponent={
        q.data || !me?.autoapply ? (
          <T kind="small" style={{ textAlign: "center", padding: 32 }}>
            Nothing here yet.
          </T>
        ) : (
          <Waiting error={q.error} retry={() => void q.refetch()} />
        )
      }
      ListFooterComponent={
        q.isFetchingNextPage ? (
          <ActivityIndicator style={{ padding: 20 }} color={c.accent} />
        ) : undefined
      }
    />
  );
}
