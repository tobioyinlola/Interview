import { useRouter } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";

import { client, useChange } from "@/lib/data";
import { interviews, useInterviewAccess } from "@/lib/interviews";
import { Mic } from "@/ui/icons";
import { Button, Fail, Screen, T, s } from "@/ui/kit";
import { c } from "@/ui/theme";

/** Interviews are not switched on for this person yet: say so in a line and let them ask. */
export function AskInterviews() {
  const router = useRouter();
  const ask = useChange(interviews.ask, ["me"]);
  const waiting = useInterviewAccess() === "requested" || ask.isSuccess;
  // the page opens by itself once we switch it on
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void client.invalidateQueries({ queryKey: ["me"] }), 30_000);
    return () => clearInterval(t);
  }, [waiting]);
  return (
    <Screen
      footer={
        waiting ? (
          <Button label="Back to jobs" onPress={() => router.dismissTo("/")} />
        ) : (
          <Button
            label="Request an interview"
            busy={ask.isPending}
            onPress={() => ask.mutate(undefined)}
          />
        )
      }
    >
      <View style={{ alignItems: "center", gap: 14, paddingTop: 64 }}>
        <View style={[s.round, { width: 84, height: 84, borderRadius: 42 }]}>
          <Mic color={c.ink} size={34} strokeWidth={1.5} />
        </View>
        <T kind="title" style={{ textAlign: "center" }}>
          {waiting ? "Your request is in" : "Interviews, on request"}
        </T>
        <T kind="small" style={{ textAlign: "center" }}>
          {waiting
            ? "We will email you when it is on."
            : "Answers from your CV, up to 45 minutes. Got one coming up? Ask."}
        </T>
        <Fail error={ask.error} />
      </View>
    </Screen>
  );
}
