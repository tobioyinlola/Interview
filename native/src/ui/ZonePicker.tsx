import { useState } from "react";
import { View } from "react-native";

import { browserZone } from "@web/features/autoapply/setup/draft";

import { ZONES } from "@/lib/zones";
import { Sheet } from "./Sheet";
import { Field, List, Row, T } from "./kit";

const nice = (zone: string) => zone.split("/").at(-1)!.replace(/_/g, " ");
const ALL = Object.entries(ZONES).flatMap(([country, zones]) =>
  zones.split(" ").map((zone) => ({ zone, country, name: nice(zone) })),
);

/** The time zone, found by typing a city or a country. */
export function ZonePicker({ value, onChange }: { value: string; onChange: (z: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const typed = text.trim().toLowerCase();
  const here = browserZone();
  const found = typed
    ? ALL.filter((z) => `${z.name} ${z.country}`.toLowerCase().includes(typed)).slice(0, 40)
    : [{ zone: here, name: nice(here), country: "This phone" }];
  const close = () => {
    setOpen(false);
    setText("");
  };
  return (
    <>
      <View style={{ marginHorizontal: -20 }}>
        <Row last label="Time zone" detail={nice(value)} onPress={() => setOpen(true)} />
      </View>
      <Sheet title="Time zone" open={open} close={close}>
        <Field label="City or country" autoCorrect={false} value={text} onChangeText={setText} />
        {found.length ? (
          <List>
            {found.map((z, i) => (
              <Row
                key={z.zone}
                last={i === found.length - 1}
                label={z.name}
                detail={z.country}
                onPress={() => {
                  onChange(z.zone);
                  close();
                }}
              />
            ))}
          </List>
        ) : (
          <T kind="small">Nothing matches that. Try the nearest big city.</T>
        )}
      </Sheet>
    </>
  );
}
