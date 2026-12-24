import { useRouter } from "expo-router";
import { ActivityIndicator, FlatList, RefreshControl, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { AAInterview } from "@web/api/types";
import { formatDuration, formatWhen } from "@web/features/review/format";

import { openPage } from "@/lib/browser";
import { client, useChange, useMe } from "@/lib/data";
import { when } from "@/lib/format";
import { interviews, useSessions, useUpcoming } from "@/lib/interviews";
import { Tile } from "@/ui/JobCard";
import { Button, Card, Fail, List, Row, T, s } from "@/ui/kit";
import { c } from "@/ui/theme";

/** One an employer offered through Auto-Apply. */
function Upcoming({ iv }: { iv: AAInterview }) {
  const router = useRouter();
  const prepare = useChange(() => interviews.prepare(iv.id), ["aa", "companies"]);
  const link = iv.meeting_url
    ? { label: "Join", url: iv.meeting_url }
    : iv.scheduling_url && iv.status === "invited"
      ? { label: "Book", url: iv.scheduling_url }
      : null;
  return (
    <Card>
      <View style={s.row}>
        <Tile company={iv.company} />
        <View style={{ flex: 1 }}>
          <T kind="head" numberOfLines={1}>
            {iv.company}
          </T>
          <T kind="small" numberOfLines={1}>
            {iv.title}
          </T>
          <T kind="small">
            {iv.time_zone_unclear
              ? `${when(iv.scheduled_at)} · check the time zone`
              : iv.scheduled_at
                ? when(iv.scheduled_at)
                : "No time yet"}
          </T>
        </View>
      </View>
      <Fail error={prepare.error} />
      <View style={[s.row, { gap: 8 }]}>
        <View style={{ flex: 1 }}>
          <Button
            label="Prepare"
            busy={prepare.isPending}
            onPress={() =>
              prepare.mutate(undefined, {
                onSuccess: () =>
                  router.push({ pathname: "/interview/new", params: { interview: iv.id } }),
              })
            }
          />
        </View>
        {link ? (
          <Button kind="soft" label={link.label} onPress={() => void openPage(link.url)} />
        ) : null}
      </View>
    </Card>
  );
}

/** Interviews to come, the ones already done, and the way to start one. */
export default function Interviews() {
  const router = useRouter();
  const inset = useSafeAreaInsets();
  const upcoming = useUpcoming(!!useMe().data?.autoapply);
  const past = useSessions();
  const soon = (upcoming.data ?? []).filter(
    (iv) => iv.status === "invited" || iv.status === "scheduled",
  );
  const done = past.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={done}
        keyExtractor={(x) => x.id}
        contentContainerStyle={[s.screen, { gap: 0 }]}
        refreshControl={
          <RefreshControl
            refreshing={past.isRefetching && !past.isFetchingNextPage}
            onRefresh={() => {
              void client.invalidateQueries({ queryKey: ["sessions"] });
              void client.invalidateQueries({ queryKey: ["aa", "interviews"] });
            }}
            tintColor={c.ink}
            colors={[c.ink]}
          />
        }
        ListHeaderComponent={
          <View style={{ gap: 16, paddingBottom: 12 }}>
            {soon.length ? <T kind="head">Coming up</T> : null}
            {soon.map((iv) => (
              <Upcoming key={iv.id} iv={iv} />
            ))}
            {done.length ? (
              <T kind="head" style={{ paddingTop: soon.length ? 8 : 0 }}>
                History
              </T>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <View style={{ paddingBottom: 10 }}>
            <List>
              <Row
                last
                label={item.company_name ?? "Practice"}
                detail={[
                  formatWhen(item.started_at),
                  formatDuration(item.duration_seconds),
                  `${item.question_count} ${item.question_count === 1 ? "question" : "questions"}`,
                ].join(" · ")}
                onPress={() =>
                  router.push(item.status === "active" ? `/live/${item.id}` : `/session/${item.id}`)
                }
              />
            </List>
          </View>
        )}
        ListEmptyComponent={
          past.error ? (
            <View style={{ gap: 12 }}>
              <Fail error={past.error} />
              <Button kind="soft" label="Try again" onPress={() => void past.refetch()} />
            </View>
          ) : past.isPending ? (
            <ActivityIndicator color={c.ink} accessibilityLabel="Loading" style={{ padding: 32 }} />
          ) : (
            <T kind="small" style={{ textAlign: "center", padding: 32 }}>
              Practice once, and it is kept here with your scores.
            </T>
          )
        }
        ListFooterComponent={
          past.isFetchingNextPage ? <ActivityIndicator color={c.ink} /> : undefined
        }
        onEndReached={() => {
          if (past.hasNextPage && !past.isFetchingNextPage) void past.fetchNextPage();
        }}
      />
      <View style={[s.footer, { paddingBottom: Math.max(inset.bottom, 16) }]}>
        <Button label="Start interview" onPress={() => router.push("/interview/new")} />
      </View>
    </View>
  );
}
