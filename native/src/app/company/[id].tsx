import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { isActive } from "@web/api/polling";
import type { BriefEdit, BriefFact, BriefSection, Source } from "@web/api/types";
import {
  KIND,
  LABELS,
  STATUS_TEXT,
  STEPS,
  isWebUrl,
  statusText,
} from "@web/features/companies/status";

import { openPage } from "@/lib/browser";
import { client, useChange } from "@/lib/data";
import { companies, useCompany } from "@/lib/interviews";
import { Tag, Tile } from "@/ui/JobCard";
import { Sheet } from "@/ui/Sheet";
import { PenLine, Pin, Plus } from "@/ui/icons";
import {
  Bar,
  Button,
  Fail,
  Field,
  Fold,
  Note,
  Round,
  Screen,
  T,
  Toggle,
  Waiting,
  s,
  useConfirm,
} from "@/ui/kit";
import { c } from "@/ui/theme";

/** The fact being changed or added, with the section it belongs to. */
type Editing = { section: BriefSection; fact?: BriefFact };

function FactSheet({ e, id, close }: { e: Editing; id: string; close: () => void }) {
  const [text, setText] = useState(e.fact?.text ?? "");
  const [pinned, setPinned] = useState(!!e.fact?.pinned);
  const save = useChange((b: BriefEdit) => companies.facts(id, [b]), ["companies"]);
  const send = (b: Partial<BriefEdit>) =>
    save.mutate(
      { id: e.fact?.id, section_key: e.section.key, text: text.trim(), pinned, ...b },
      { onSuccess: close },
    );
  return (
    <Sheet open title={e.section.title} close={close}>
      <Field
        label={e.fact ? "Fact" : "Something you know"}
        multiline
        maxLength={500}
        value={text}
        onChangeText={setText}
      />
      <Toggle label="Pin" hint="Used first in your answers" value={pinned} onChange={setPinned} />
      <Fail error={save.error} />
      <Button label="Save" busy={save.isPending} disabled={!text.trim()} onPress={() => send({})} />
      {e.fact ? (
        <Button
          kind="danger"
          label="Delete"
          disabled={save.isPending}
          onPress={() => send({ delete: true, text: e.fact!.text })}
        />
      ) : null}
    </Sheet>
  );
}

function PasteSheet({ id, title: first, close }: { id: string; title: string; close: () => void }) {
  const [title, setTitle] = useState(first);
  const [text, setText] = useState("");
  const save = useChange(
    () => companies.paste(id, { title: title.trim(), text: text.trim() }),
    ["companies"],
  );
  return (
    <Sheet open title="Paste text" close={close}>
      <Field label="Name" maxLength={200} value={title} onChangeText={setTitle} />
      <Field label="Text" multiline maxLength={50_000} value={text} onChangeText={setText} />
      <Fail error={save.error} />
      <Button
        label="Add"
        busy={save.isPending}
        disabled={!text.trim() || !title.trim()}
        onPress={() => save.mutate(undefined, { onSuccess: close })}
      />
    </Sheet>
  );
}

const nameOf = (x: Source) => x.title || x.url || KIND[x.kind] || "Source";

function Fact({ fact, sources, edit }: { fact: BriefFact; sources: Source[]; edit: () => void }) {
  const from = fact.source_ids.flatMap((sid) => {
    const n = sources.findIndex((x) => x.id === sid);
    return n < 0 ? [] : [{ n: n + 1, x: sources[n] }];
  });
  const tags = [
    fact.date,
    fact.label && LABELS[fact.label],
    fact.edited_by_user && fact.label !== "from_you" && "Edited",
  ].filter(Boolean) as string[];
  return (
    <View style={{ gap: 8, paddingVertical: 6 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityHint="Edit, pin or delete"
        onPress={edit}
        style={({ pressed }) => [s.row, { alignItems: "flex-start" }, pressed && { opacity: 0.6 }]}
      >
        <T style={{ flex: 1 }}>{fact.text}</T>
        {fact.pinned ? (
          <Pin size={17} color={c.ink} fill={c.ink} accessibilityLabel="Pinned" />
        ) : null}
      </Pressable>
      {tags.length || from.length ? (
        <View style={s.wrap}>
          {tags.map((t) => (
            <Tag key={t}>{t}</Tag>
          ))}
          {from.map(({ n, x }) =>
            isWebUrl(x.url) ? (
              <Pressable
                key={x.id}
                hitSlop={8}
                accessibilityRole="link"
                accessibilityLabel={`Source ${n}: ${nameOf(x)}`}
                onPress={() => void openPage(x.url!)}
              >
                <Tag>{`${n} ↗`}</Tag>
              </Pressable>
            ) : (
              <Tag key={x.id}>{String(n)}</Tag>
            ),
          )}
        </View>
      ) : null}
    </View>
  );
}

/** What we found out about one company, and where it came from. */
export default function CompanyScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const q = useCompany(id);
  const research = useChange(() => companies.research(id), ["companies"]);
  const drop = useChange((sid: string) => companies.removeSource(id, sid), ["companies"]);
  const remove = useChange(async () => {
    await companies.remove(id);
    client.removeQueries({ queryKey: ["companies", id] }); // or the open screen asks for it again
  }, ["companies"]);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [paste, setPaste] = useState<string | null>(null);
  const { ask, dialog } = useConfirm();
  if (!q.data) return <Waiting error={q.error} retry={() => void q.refetch()} />;
  const { company, brief, sources, job } = q.data;
  const active = isActive(job?.status);
  const step = STEPS.findIndex(([k]) => k === job?.status);
  return (
    <Screen
      refresh={() => client.invalidateQueries({ queryKey: ["companies", id] })}
      footer={
        <View style={[s.row, { gap: 8 }]}>
          <View style={{ flex: 1 }}>
            <Button
              label="Start interview"
              onPress={() =>
                router.push({ pathname: "/interview/new", params: { company: company.id } })
              }
            />
          </View>
          <Button
            kind="soft"
            label={job ? "Refresh" : "Research"}
            busy={research.isPending}
            disabled={active}
            onPress={() => research.mutate(undefined)}
          />
        </View>
      }
    >
      <Stack.Screen options={{ title: "" }} />
      <View style={[s.row, { gap: 16 }]}>
        <Tile company={company.name} size={60} />
        <View style={{ flex: 1 }}>
          <T kind="title" numberOfLines={2}>
            {company.name}
          </T>
          <T kind="small" numberOfLines={2}>
            {[
              company.role,
              !active &&
                job?.status !== "failed" &&
                statusText(job?.status ?? null, company.last_researched_at),
            ]
              .filter(Boolean)
              .join(" · ")}
          </T>
        </View>
        <Round
          icon={PenLine}
          label="Edit company"
          onPress={() => router.push({ pathname: "/company/new", params: { id } })}
        />
      </View>

      {active ? (
        <View style={{ gap: 8 }} accessibilityLiveRegion="polite">
          <Bar value={(step + 1) / (STEPS.length + 1)} label="Research" />
          <T kind="small">{job?.step_detail || STEPS[step]?.[1]}</T>
        </View>
      ) : null}
      {job?.status === "failed" ? (
        <Note tone="bad">{job.error ?? "Research did not finish."}</Note>
      ) : null}
      <Fail error={research.error ?? drop.error ?? remove.error} />

      {brief?.assumed_company ? (
        <Note tone="warn">
          We assumed you mean {brief.assumed_company}. If not, add the website and refresh.
        </Note>
      ) : null}
      {brief && !brief.web_search_done ? (
        <T kind="small">Only the pages you gave were read this time.</T>
      ) : null}
      {brief?.sections.map((sec) => (
        <View key={sec.key} style={s.card}>
          <View style={s.row}>
            <T kind="head" style={{ flex: 1 }}>
              {sec.title}
            </T>
            <Round
              flat
              icon={Plus}
              label={`Add to ${sec.title}`}
              onPress={() => setEditing({ section: sec })}
            />
          </View>
          {sec.not_found || !sec.facts.length ? <T kind="small">Nothing found</T> : null}
          {sec.facts.map((fact) => (
            <Fact
              key={fact.id}
              fact={fact}
              sources={sources}
              edit={() => setEditing({ section: sec, fact })}
            />
          ))}
        </View>
      ))}
      {!brief && !active ? (
        <T kind="small" style={{ textAlign: "center", padding: 16 }}>
          {job?.status === "failed"
            ? "Paste text for any page we could not read, then refresh."
            : "Not researched yet."}
        </T>
      ) : null}

      <View style={s.card}>
        <Fold title={`Sources (${sources.length})`} open={job?.status === "failed"}>
          {sources.map((x, i) => {
            const bad = x.status !== "ok";
            return (
              <View key={x.id} style={{ paddingVertical: 8, gap: 4 }}>
                <T
                  numberOfLines={2}
                  accessibilityRole={isWebUrl(x.url) ? "link" : undefined}
                  onPress={isWebUrl(x.url) ? () => void openPage(x.url!) : undefined}
                >
                  {i + 1}. {nameOf(x)}
                </T>
                <T kind="small" style={bad && { color: c.bad }}>
                  {[KIND[x.kind] ?? x.kind, STATUS_TEXT[x.status] ?? x.status, bad && x.reason]
                    .filter(Boolean)
                    .join(" · ")}
                </T>
                <View style={s.row}>
                  {bad ? (
                    <Button
                      kind="soft"
                      label="Paste its text"
                      onPress={() => setPaste(nameOf(x))}
                    />
                  ) : null}
                  <Button
                    kind="plain"
                    label="Remove"
                    disabled={drop.isPending}
                    onPress={() => drop.mutate(x.id)}
                  />
                </View>
              </View>
            );
          })}
          <Button kind="soft" label="Paste text" onPress={() => setPaste("")} />
        </Fold>
      </View>

      <Button
        kind="danger"
        label="Delete company"
        busy={remove.isPending}
        onPress={() =>
          ask(
            `Delete ${company.name}?`,
            "Its research goes too. Interviews are kept.",
            "Delete",
            () => remove.mutate(undefined, { onSuccess: () => router.back() }),
          )
        }
      />
      {editing ? <FactSheet e={editing} id={id} close={() => setEditing(null)} /> : null}
      {paste !== null ? <PasteSheet id={id} title={paste} close={() => setPaste(null)} /> : null}
      {dialog}
    </Screen>
  );
}
