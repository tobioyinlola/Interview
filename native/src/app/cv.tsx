import { useNotes } from "@/lib/data";
import { CvCard } from "@/ui/CvCard";
import { Card, Screen, T } from "@/ui/kit";

export default function Cv() {
  const text = useNotes().data?.content.trim();
  return (
    <Screen>
      <CvCard />
      {text ? (
        <Card title="What we read">
          <T kind="small" selectable>
            {text}
          </T>
        </Card>
      ) : null}
    </Screen>
  );
}
