import { useState } from "react";
import { View } from "react-native";

import { Button, Chip, Field, T, s } from "./kit";

/** Choose several from a long list by typing part of a name. What was chosen stays on top. */
export function PickMany({
  label,
  values,
  onChange,
  options,
  own = false,
  first = null,
}: {
  label: string;
  values: string[];
  onChange: (v: string[]) => void;
  options: string[];
  own?: boolean; // their own words are allowed too
  first?: string | null; // offered as one tap before anything is typed
}) {
  const [text, setText] = useState("");
  const typed = text.trim().toLowerCase();
  const has = (v: string) => values.some((x) => x.toLowerCase() === v.toLowerCase());
  const found = typed
    ? options
        .filter((o) => o.toLowerCase().includes(typed) && !has(o))
        // names that start with what was typed come first
        .sort(
          (a, b) =>
            Number(!a.toLowerCase().startsWith(typed)) - Number(!b.toLowerCase().startsWith(typed)),
        )
        .slice(0, 8)
    : [];
  const add = (v: string) => {
    if (!has(v)) onChange([...values, v]);
    setText("");
  };
  return (
    <View style={{ gap: 10 }}>
      {values.length > 0 ? (
        <View style={s.wrap}>
          {values.map((v) => (
            <Chip
              key={v}
              on
              label={`${v}  ✕`}
              onPress={() => onChange(values.filter((x) => x !== v))}
            />
          ))}
        </View>
      ) : null}
      <Field
        label={label}
        value={text}
        onChangeText={setText}
        autoCorrect={false}
        returnKeyType="done"
        submitBehavior="submit"
        onSubmitEditing={() => {
          if (found[0]?.toLowerCase() === typed || (!own && found[0])) add(found[0]);
          else if (own && typed) add(text.trim());
        }}
      />
      {typed ? (
        <View style={s.wrap}>
          {found.map((o) => (
            <Chip key={o} on={false} label={o} onPress={() => add(o)} />
          ))}
          {own && !options.some((o) => o.toLowerCase() === typed) ? (
            <Button kind="plain" label={`Add “${text.trim()}”`} onPress={() => add(text.trim())} />
          ) : null}
          {!own && found.length === 0 ? <T kind="small">Nothing matches that.</T> : null}
        </View>
      ) : first && !has(first) ? (
        <View style={s.wrap}>
          <Chip on={false} label={`+ ${first}`} onPress={() => add(first)} />
        </View>
      ) : null}
    </View>
  );
}
