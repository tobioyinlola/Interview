import { useState } from "react";
import { View } from "react-native";

import { COUNTRIES } from "@web/data/countries";

import { Sheet } from "./Sheet";
import { Field, List, Row, T } from "./kit";
import { c } from "./theme";

/** One country, found by typing part of its name. */
export function CountryPicker({
  label = "Country",
  value,
  onChange,
  problem = null,
}: {
  label?: string;
  value: string;
  onChange: (country: string) => void;
  problem?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const typed = text.trim().toLowerCase();
  const found = COUNTRIES.filter((name) => name.toLowerCase().includes(typed)).slice(0, 60);
  const close = () => {
    setOpen(false);
    setText("");
  };
  return (
    <>
      <View style={{ marginHorizontal: -20 }}>
        <Row last label={label} detail={value || "Choose"} onPress={() => setOpen(true)} />
      </View>
      {problem ? (
        <T kind="small" accessibilityLiveRegion="polite" style={{ color: c.bad }}>
          {problem}
        </T>
      ) : null}
      <Sheet title={label} open={open} close={close}>
        <Field label="Type a country" autoCorrect={false} value={text} onChangeText={setText} />
        {found.length ? (
          <List>
            {found.map((name, i) => (
              <Row
                key={name}
                last={i === found.length - 1}
                label={name}
                onPress={() => {
                  onChange(name);
                  close();
                }}
              />
            ))}
          </List>
        ) : (
          <T kind="small">Nothing matches that.</T>
        )}
      </Sheet>
    </>
  );
}
