import { useState } from "react";
import { Platform, Pressable, View } from "react-native";

import {
  type Ask,
  choicesOf,
  joinDetails,
  oneTap,
  pickLine,
  picksOf,
  splitDetails,
  togglePick,
} from "@web/features/autoapply/ask";

import { CountryPicker } from "./CountryPicker";
import { DateAnswer } from "./DateAnswer";
import { Check } from "./icons";
import { Button, Field, T, s } from "./kit";
import { c } from "./theme";

const SEARCH_FROM = 13; // a longer list gets a box to narrow it

/** What the employer says beside the question, and the earlier answers it leans on. */
export function Beside({ q }: { q: Ask }) {
  return (
    <>
      {(q.after ?? []).map((e) => (
        <T key={e.question} kind="small">
          {e.question}{" "}
          <T kind="strong" style={{ fontSize: 14 }}>
            {e.answer ? `You said: ${e.answer.replace(/;/g, ", ")}` : "Not answered yet"}
          </T>
        </T>
      ))}
      {q.note ? (
        <View style={{ backgroundColor: c.soft, borderRadius: 20, padding: 16, gap: 2 }}>
          <T kind="strong" style={{ fontSize: 14 }}>
            From the employer
          </T>
          <T>{q.note}</T>
        </View>
      ) : null}
    </>
  );
}

/** The control for one question: every choice in sight, several where several may be picked, and a
 *  box for words. `onPick` is called when one tap is the whole answer. */
export function AnswerBox({
  q,
  value,
  onChange,
  onPick,
  disabled = false,
}: {
  q: Ask;
  value: string;
  onChange: (v: string) => void;
  onPick?: (v: string) => void;
  disabled?: boolean;
}) {
  const [find, setFind] = useState("");
  const [write, setWrite] = useState(false);
  const choices = choicesOf(q);
  const [said, more] = q.details ? splitDetails(value) : [value, ""];
  const on = q.multi ? picksOf(value) : [said];
  const max = q.limit ?? 1500;

  if (choices) {
    const w = find.trim().toLowerCase();
    const seen = choices.filter((o) => o.toLowerCase().includes(w));
    const full = !!q.pick_max && on.length >= q.pick_max;
    const pick = (o: string) => {
      if (q.multi) onChange(togglePick(q, value, o));
      else if (q.details) onChange(joinDetails(o, more));
      else if (onPick && oneTap(q)) onPick(o);
      else onChange(o);
    };
    return (
      <View style={{ gap: 12 }}>
        {q.multi ? (
          <T kind="strong" accessibilityLiveRegion="polite">
            {pickLine(q) + (on.length ? ` · ${on.length} chosen` : "")}
          </T>
        ) : null}
        {choices.length >= SEARCH_FROM ? (
          <Field
            label={`Search ${choices.length} choices`}
            value={find}
            onChangeText={setFind}
            autoCorrect={false}
          />
        ) : null}
        <View style={s.list}>
          {seen.map((o, i) => {
            const chosen = on.includes(o);
            const off = disabled || (!!q.multi && full && !chosen);
            return (
              <Pressable
                key={o}
                accessibilityRole={q.multi ? "checkbox" : "button"}
                accessibilityState={
                  q.multi ? { checked: chosen, disabled: off } : { selected: chosen, disabled: off }
                }
                disabled={off}
                onPress={() => pick(o)}
                android_ripple={{ color: c.soft }}
                style={({ pressed }) => [
                  s.listRow,
                  i < seen.length - 1 && s.divider,
                  off && !disabled && { opacity: 0.45 },
                  pressed && Platform.OS === "ios" && { backgroundColor: c.canvas },
                ]}
              >
                <T kind={chosen ? "strong" : "body"} style={{ flex: 1 }}>
                  {o}
                </T>
                {chosen ? <Check color={c.ink} size={20} /> : null}
              </Pressable>
            );
          })}
        </View>
        {seen.length === 0 ? <T kind="small">No choice says that.</T> : null}
        {q.details && said ? (
          <Field
            label="Say a little more"
            value={more}
            onChangeText={(v) => onChange(joinDetails(said, v))}
            multiline
            maxLength={max - 5}
          />
        ) : null}
      </View>
    );
  }

  if (q.control === "country") return <CountryPicker value={value} onChange={onChange} />;
  if (q.date && !write)
    return (
      <View style={{ gap: 12 }}>
        <DateAnswer q={q} value={value} onChange={onChange} />
        {q.soon ? (
          <Button kind="plain" label="Write it instead" onPress={() => setWrite(true)} />
        ) : null}
        {q.may_not_apply ? (
          <Button
            kind="soft"
            label="Does not apply to me"
            disabled={disabled}
            onPress={() => (onPick ?? onChange)("N/A")}
          />
        ) : null}
      </View>
    );
  return (
    <View style={{ gap: 12 }}>
      {q.typed ? (
        <T kind="small">
          The form has a list we could not read. Write your choice the way they would.
        </T>
      ) : null}
      <Field
        label="Your answer"
        value={value}
        onChangeText={onChange}
        multiline={q.control === "long"}
        keyboardType={q.control === "number" ? "decimal-pad" : "default"}
        maxLength={max}
        hint={q.limit ? `${value.length} of ${q.limit} letters` : undefined}
      />
      {q.may_not_apply ? (
        <Button
          kind="soft"
          label="Does not apply to me"
          disabled={disabled}
          onPress={() => (onPick ?? onChange)("N/A")}
        />
      ) : null}
    </View>
  );
}
