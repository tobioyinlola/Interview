import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";

import type { Company, CompanyInput } from "@web/api/types";

import { useChange, useNotes } from "@/lib/data";
import { companies, useCompany, useInterviewAccess } from "@/lib/interviews";
import { AskInterviews } from "@/ui/AskInterviews";
import { Button, Fail, Field, Fold, Screen, Waiting } from "@/ui/kit";

const LINKS = 3;
const web = {
  keyboardType: "url",
  autoCapitalize: "none",
  autoCorrect: false,
  placeholder: "https://",
} as const;

function Form({ old, role, from }: { old?: Company; role: string; from?: string }) {
  const router = useRouter();
  const [d, setD] = useState({
    name: old?.name ?? "",
    website_url: old?.website_url ?? "",
    job_posting_url: old?.job_posting_url ?? "",
    role: old?.role ?? role,
    known_text: old?.known_text ?? "",
  });
  const [links, setLinks] = useState(() =>
    Array.from({ length: LINKS }, (_, i) => old?.extra_links[i] ?? ""),
  );
  const save = useChange<CompanyInput, Company>(
    (b) => (old ? companies.save(old.id, b) : companies.add(b)),
    ["companies"],
  );
  const field = (k: keyof typeof d) => ({
    value: d[k],
    onChangeText: (v: string) => setD((x) => ({ ...x, [k]: v })),
  });
  return (
    <Screen
      footer={
        <Button
          label={old ? "Save" : "Add and research"}
          busy={save.isPending}
          disabled={!d.name.trim()}
          onPress={() =>
            save.mutate(
              {
                name: d.name.trim(),
                website_url: d.website_url.trim() || null,
                job_posting_url: d.job_posting_url.trim() || null,
                extra_links: links.map((x) => x.trim()).filter(Boolean),
                role: d.role.trim(),
                known_text: d.known_text.trim(),
              },
              {
                onSuccess: (x) =>
                  old
                    ? router.back()
                    : from === "interview"
                      ? router.dismissTo({ pathname: "/interview/new", params: { company: x.id } })
                      : router.replace(`/company/${x.id}`),
              },
            )
          }
        />
      }
    >
      <Stack.Screen options={{ title: old ? "Edit company" : "Add company" }} />
      <Field label="Who is interviewing you" maxLength={120} {...field("name")} />
      <Field label="Website" {...web} {...field("website_url")} />
      <Field label="Job posting" {...web} {...field("job_posting_url")} />
      <Field label="Role" maxLength={200} {...field("role")} />
      <Fold title="More" open={!!old && (links.some(Boolean) || !!d.known_text)}>
        {links.map((v, i) => (
          <Field
            key={i}
            label={`Another page ${i + 1}`}
            {...web}
            value={v}
            onChangeText={(t) => setLinks(links.map((x, j) => (j === i ? t : x)))}
          />
        ))}
        <Field label="What you already know" multiline maxLength={2000} {...field("known_text")} />
      </Fold>
      <Fail error={save.error} />
    </Screen>
  );
}

/** Add a company, or edit one when given its id. */
export default function CompanyForm() {
  const { id = "", from } = useLocalSearchParams<{ id?: string; from?: string }>();
  const notes = useNotes();
  const old = useCompany(id);
  const open = useInterviewAccess() === "active";
  if (!open && !id) return <AskInterviews />;
  if (id ? !old.data : notes.isPending)
    return <Waiting error={old.error} retry={() => void old.refetch()} />;
  return <Form old={old.data?.company} role={notes.data?.role ?? ""} from={from} />;
}
