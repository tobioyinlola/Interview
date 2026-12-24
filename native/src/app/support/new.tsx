import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { CATEGORIES } from "@web/features/support/options";

import { useChange } from "@/lib/data";
import { type Category, support } from "@/lib/support";
import { Button, Chip, Fail, Field, Screen, s } from "@/ui/kit";

export default function NewMessage() {
  const router = useRouter();
  const [category, setCategory] = useState<Category>("question");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const send = useChange(support.open, ["support"]);
  return (
    <Screen>
      <View style={s.wrap}>
        {CATEGORIES.map(([id, label]) => (
          <Chip
            key={id}
            label={label}
            on={category === id}
            onPress={() => setCategory(id as Category)}
          />
        ))}
      </View>
      <Field label="Subject" maxLength={160} value={subject} onChangeText={setSubject} />
      <Field
        label="Message"
        hint="Please leave out passwords."
        multiline
        maxLength={4000}
        value={body}
        onChangeText={setBody}
      />
      <Fail error={send.error} />
      <Button
        label="Send"
        busy={send.isPending}
        disabled={subject.trim().length < 3 || body.trim().length < 3}
        onPress={() =>
          send.mutate(
            { subject: subject.trim(), category, body: body.trim() },
            { onSuccess: (t) => router.replace(`/support/${t.id}`) },
          )
        }
      />
    </Screen>
  );
}
