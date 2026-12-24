import { useState } from "react";

import { passwordOk } from "@web/features/auth/passwordRule";

import { changePassword, client, useChange, useMe } from "@/lib/data";
import { Button, Fail, Field, Note, Screen, T } from "@/ui/kit";

/** Changes the password, or sets a first one for someone who signs in by link or with Google. */
export default function Password() {
  const had = !!useMe().data?.has_password;
  const [now, setNow] = useState("");
  const [next, setNext] = useState("");
  const save = useChange(changePassword, []);
  return (
    <Screen>
      {had ? (
        <Field
          label="Current password"
          secureTextEntry
          autoComplete="current-password"
          textContentType="password"
          value={now}
          onChangeText={setNow}
        />
      ) : null}
      <Field
        label="New password"
        hint="At least 8 characters, with a symbol like ! or @."
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        value={next}
        onChangeText={setNext}
      />
      <Fail error={save.error} />
      {save.isSuccess ? <Note tone="good">Saved.</Note> : null}
      <Button
        label={had ? "Change password" : "Set password"}
        busy={save.isPending}
        disabled={!passwordOk(next) || (had && !now)}
        onPress={() =>
          save.mutate(
            { current_password: had ? now : undefined, new_password: next },
            {
              onSuccess: (me) => {
                client.setQueryData(["me"], me);
                setNow("");
                setNext("");
              },
            },
          )
        }
      />
      <T kind="small">Your other devices will be signed out.</T>
    </Screen>
  );
}
