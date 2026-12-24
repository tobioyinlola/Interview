import { View } from "react-native";

import { deleteAccount, useBilling, useChange } from "@/lib/data";
import { days } from "@/lib/format";
import { Trash } from "@/ui/icons";
import { Button, Fail, Note, Screen, T, s, useConfirm } from "@/ui/kit";
import { c } from "@/ui/theme";

export default function DeleteAccount() {
  const plan = useBilling().data;
  const del = useChange(deleteAccount, []);
  const { ask, dialog } = useConfirm();
  return (
    <Screen
      footer={
        <Button
          kind="danger"
          label="Delete my account"
          busy={del.isPending}
          onPress={() =>
            ask("Delete everything?", "This cannot be undone.", "Delete", () =>
              del.mutate(undefined),
            )
          }
        />
      }
    >
      <View style={{ alignItems: "center", gap: 12, paddingVertical: 20 }}>
        <View style={[s.round, { width: 72, height: 72, borderRadius: 36 }]}>
          <Trash color={c.bad} size={28} strokeWidth={1.6} />
        </View>
        <T kind="title" style={{ textAlign: "center" }}>
          Delete your account
        </T>
        <T kind="small" style={{ textAlign: "center" }}>
          Your CV, applications, interviews, companies and emails go at once, and from our backups
          within 30 days. Auto-Apply stops.
        </T>
      </View>
      {plan?.plan === "pro" && plan.days_left ? (
        <Note tone="warn">You will lose {days(plan.days_left)} of Pro.</Note>
      ) : null}
      <Fail error={del.error} />
      {dialog}
    </Screen>
  );
}
