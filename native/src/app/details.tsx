import { useState } from "react";

import { put } from "@/lib/api";
import { type Me, client, useChange, useMe } from "@/lib/data";
import { Button, Fail, Field, Note, Screen } from "@/ui/kit";

export default function Details() {
  const me = useMe().data;
  const [d, setD] = useState({
    full_name: me?.full_name ?? "",
    phone: me?.phone ?? "",
    location: me?.location ?? "",
    headline: me?.headline ?? "",
    linkedin_url: me?.linkedin_url ?? "",
  });
  const save = useChange((b: typeof d) => put<Me>("/api/profile", b), []);
  const field = (k: keyof typeof d) => ({
    value: d[k],
    onChangeText: (v: string) => setD((old) => ({ ...old, [k]: v })),
  });
  return (
    <Screen>
      <Field label="Full name" autoComplete="name" {...field("full_name")} />
      <Field
        label="Phone number"
        keyboardType="phone-pad"
        autoComplete="tel"
        {...field("phone")}
      />
      <Field label="Where you live" {...field("location")} />
      <Field
        label="What you do"
        placeholder="e.g. Product designer"
        {...field("headline")}
      />
      <Field
        label="LinkedIn address"
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        {...field("linkedin_url")}
      />
      <Fail error={save.error} />
      {save.isSuccess ? <Note tone="good">Saved.</Note> : null}
      <Button
        label="Save"
        busy={save.isPending}
        disabled={!d.full_name.trim()}
        onPress={() =>
          save.mutate(d, {
            onSuccess: (next) => client.setQueryData(["me"], next),
          })
        }
      />
    </Screen>
  );
}
