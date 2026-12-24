import type { ReactElement } from "react";
import { ActivityIndicator, FlatList, RefreshControl, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { type Look, client, useJobs } from "@/lib/data";
import { JobCard } from "./JobCard";
import { Button, Fail, T } from "./kit";
import { c } from "./theme";

/** Every place that lists jobs: loads more at the end and pulls down to refresh. */
export function JobList({
  look,
  enabled = true,
  header,
  empty,
  tab = true,
}: {
  look: Look;
  enabled?: boolean;
  header?: ReactElement;
  empty: string | ReactElement; // words, or something of its own to show
  tab?: boolean;
}) {
  const inset = useSafeAreaInsets();
  const q = useJobs(look, enabled);
  return (
    <FlatList
      style={{ backgroundColor: c.canvas }}
      contentInsetAdjustmentBehavior="never"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={{
        paddingTop: tab ? inset.top + 12 : 16,
        paddingBottom: inset.bottom + (tab ? 120 : 32),
        width: "100%",
        maxWidth: 680,
        alignSelf: "center",
      }}
      data={enabled ? (q.data?.pages.flatMap((p) => p.items) ?? []) : []}
      keyExtractor={(a) => a.id}
      renderItem={({ item }) => <JobCard a={item} />}
      onEndReached={() => {
        if (q.hasNextPage && !q.isFetchingNextPage) void q.fetchNextPage();
      }}
      refreshControl={
        <RefreshControl
          refreshing={q.isRefetching && !q.isFetchingNextPage && !q.isPlaceholderData}
          onRefresh={() => void client.invalidateQueries()}
          tintColor={c.ink}
          colors={[c.ink]}
        />
      }
      ListHeaderComponent={header}
      ListEmptyComponent={
        q.error ? (
          <View style={{ padding: 20, gap: 12 }}>
            <Fail error={q.error} />
            <Button kind="soft" label="Try again" onPress={() => void q.refetch()} />
          </View>
        ) : enabled && q.isPending ? (
          <ActivityIndicator style={{ padding: 32 }} color={c.ink} accessibilityLabel="Loading" />
        ) : typeof empty !== "string" ? (
          empty
        ) : (
          <T kind="small" style={{ textAlign: "center", padding: 32 }}>
            {empty}
          </T>
        )
      }
      ListFooterComponent={
        q.isFetchingNextPage ? (
          <ActivityIndicator style={{ padding: 20 }} color={c.ink} />
        ) : undefined
      }
    />
  );
}
