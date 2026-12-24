import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import { client, useBilling, useDashboard, useMe, useNotes } from "@/lib/data";
import { days } from "@/lib/format";
import { AppRow } from "@/ui/AppRow";
import { Bar, Card, Fail, Icon, List, Row, Screen, T } from "@/ui/kit";
import { c } from "@/ui/theme";

export default function Home() {
  const router = useRouter();
  const me = useMe().data;
  const on = !!me?.autoapply;
  const aa = useDashboard(on);
  const notes = useNotes();
  const plan = useBilling().data;
  const d = aa.data;
  const camp = d?.campaign;
  const live = camp?.state === "active" || camp?.state === "paused";
  const waiting = d?.needs_input.length ?? 0;
  const sent =
    (d?.counts.submitted ?? 0) +
    (d?.counts.sent_email ?? 0) +
    (d?.startups?.sent ?? 0);

  // the one most useful thing to do now
  const next =
    notes.isSuccess && !notes.data.content.trim()
      ? { to: "/cv", title: "Add your CV", line: "Everything starts from it." }
      : waiting > 0
        ? {
            to: "/jobs",
            title: `${waiting} waiting for you`,
            line: "A quick answer unlocks them.",
          }
        : camp && !live
          ? {
              to: "/setup/details",
              title:
                camp.state === "ended"
                  ? "Start another 30 days"
                  : "Set up Auto-Apply",
              line: "A few questions, then we apply for you.",
            }
          : live
            ? {
                to: "/jobs",
                title:
                  camp?.state === "paused"
                    ? "Auto-Apply is paused"
                    : "Auto-Apply is working",
                line: `Day ${camp?.day} of ${camp?.days_total}.`,
              }
            : null;

  return (
    <Screen refresh={() => client.invalidateQueries()}>
      <T kind="small">
        {me?.full_name ? `Hello, ${me.full_name.split(" ")[0]}` : "Hello"}
      </T>
      <Fail error={aa.data ? null : aa.error} />
      {next ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push(next.to as never)}
          style={({ pressed }) => ({
            backgroundColor: c.ink,
            borderRadius: 22,
            padding: 20,
            flexDirection: "row",
            alignItems: "center",
            gap: 14,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <T kind="small" style={{ color: "#B9B6D3" }}>
              Next step
            </T>
            <T kind="head" style={{ color: c.surface }}>
              {next.title}
            </T>
            <T kind="small" style={{ color: "#D9D6EA" }}>
              {next.line}
            </T>
          </View>
          <Icon
            name={{
              ios: "arrow.right.circle.fill",
              android: "arrow_circle_right",
              web: "arrow_circle_right",
            }}
            color={c.surface}
            size={30}
          />
        </Pressable>
      ) : null}

      {on && d ? (
        <Card>
          <T kind="small">Applications sent</T>
          <T style={{ fontSize: 44, lineHeight: 50, fontWeight: "700" }}>
            {sent}
          </T>
          {d.usage ? (
            <>
              <Bar
                label="Today's applications"
                value={
                  d.usage.applications_used /
                  Math.max(1, d.usage.applications_cap)
                }
              />
              <T kind="small">
                {d.usage.applications_used} of {d.usage.applications_cap} today
              </T>
            </>
          ) : null}
        </Card>
      ) : null}

      <List>
        {plan?.plans_enabled ? (
          <Row
            icon={{
              ios: "creditcard",
              android: "account_balance_wallet",
              web: "account_balance_wallet",
            }}
            label={
              plan.plan === "pro"
                ? `Pro: ${days(plan.days_left)} left`
                : "You're on Free"
            }
            detail={`Up to ${plan.daily_applications} applications a day`}
            onPress={() => router.push("/plan")}
          />
        ) : null}
        <Row
          last
          icon={{ ios: "gift", android: "redeem", web: "redeem" }}
          label="Invite friends"
          detail={
            plan
              ? `${plan.referrals_per_reward} friends earn you ${plan.referral_reward_days} days of Pro`
              : undefined
          }
          onPress={() => router.push("/invite")}
        />
      </List>

      {d && d.recent.length > 0 ? (
        <>
          <T kind="head">Recent</T>
          <List>
            {d.recent.slice(0, 5).map((a, i, all) => (
              <AppRow key={a.id} a={a} last={i === all.length - 1} />
            ))}
          </List>
        </>
      ) : null}
    </Screen>
  );
}
