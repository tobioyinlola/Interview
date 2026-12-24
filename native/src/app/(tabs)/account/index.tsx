import { useRouter } from "expo-router";

import { API_URL } from "@/lib/api";
import { openPage } from "@/lib/browser";
import { signOut, useMe } from "@/lib/data";
import { Button, Card, List, Row, Screen, T, useConfirm } from "@/ui/kit";

export default function Account() {
  const router = useRouter();
  const me = useMe().data;
  const { ask, dialog } = useConfirm();
  return (
    <Screen>
      <Card>
        <T kind="head">{me?.full_name || "Your account"}</T>
        <T kind="small">{me?.email}</T>
      </Card>
      <List>
        <Row
          icon={{ ios: "person", android: "person", web: "person" }}
          label="Your details"
          onPress={() => router.push("/details")}
        />
        <Row
          icon={{ ios: "doc.text", android: "description", web: "description" }}
          label="Your CV"
          onPress={() => router.push("/cv")}
        />
        <Row
          icon={{
            ios: "creditcard",
            android: "account_balance_wallet",
            web: "account_balance_wallet",
          }}
          label="Plan and wallet"
          onPress={() => router.push("/plan")}
        />
        <Row
          last
          icon={{ ios: "gift", android: "redeem", web: "redeem" }}
          label="Invite friends"
          onPress={() => router.push("/invite")}
        />
      </List>
      <List>
        <Row
          label="Privacy"
          onPress={() => void openPage(`${API_URL}/privacy`)}
        />
        <Row
          last
          label="Terms"
          onPress={() => void openPage(`${API_URL}/terms`)}
        />
      </List>
      <Button
        kind="danger"
        label="Sign out"
        onPress={() =>
          ask(
            "Sign out?",
            "You will need to sign in again on this phone.",
            "Sign out",
            () => void signOut(),
          )
        }
      />
      {dialog}
    </Screen>
  );
}
