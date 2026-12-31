import { useRouter } from "expo-router";
import { Image } from "react-native";

import { useShares } from "@/lib/shares";
import { Button, Screen, T, Waiting } from "@/ui/kit";
import { PlaceCard, SharedBar } from "@/ui/Places";
import { c } from "@/ui/theme";

/** New people share RoleQuiver in a few places, and their free applications start. */
export default function Share() {
  const router = useRouter();
  const q = useShares();
  if (!q.data) return <Waiting error={q.error} retry={() => void q.refetch()} />;
  const d = q.data;
  return (
    <Screen>
      <T kind="hero">
        {d.locked
          ? `Share in ${d.needed} places, apply for free`
          : "Your free applications are open"}
      </T>
      <T style={{ color: c.muted }}>
        {d.locked
          ? "Post your link and leave it up. We tick each one when your post shows it."
          : "Thank you. You can still share: friends join with your code."}
      </T>
      {d.locked ? (
        <SharedBar d={d} />
      ) : (
        <Button label="Go to jobs" onPress={() => router.replace("/jobs")} />
      )}
      <Image
        source={{ uri: d.image }}
        accessibilityLabel="The picture shown with your link: stop filling in job forms, we do it for you"
        style={{ width: "100%", aspectRatio: 1200 / 630, borderRadius: 24 }}
      />
      {d.places.map((p) => (
        <PlaceCard key={p.key} p={p} />
      ))}
      {d.locked ? (
        <Button
          kind="plain"
          label="Shared but no tick? Tell us"
          onPress={() => router.push("/support")}
        />
      ) : null}
    </Screen>
  );
}
