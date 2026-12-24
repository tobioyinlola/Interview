import { View } from "react-native";

import { useMe } from "@/lib/data";
import { JobList } from "@/ui/JobList";
import { T } from "@/ui/kit";

export default function Saved() {
  return (
    <JobList
      look={{ saved: true }}
      enabled={!!useMe().data?.autoapply}
      empty="Tap the bookmark on a job to keep it here."
      header={
        <View style={{ paddingHorizontal: 18, paddingBottom: 18 }}>
          <T kind="hero">Saved</T>
        </View>
      }
    />
  );
}
