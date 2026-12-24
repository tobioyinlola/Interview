import * as DocumentPicker from "expo-document-picker";

import { uploadCv, useChange, useNotes } from "@/lib/data";
import { day } from "@/lib/format";
import { Button, Card, Fail, Note, T, Waiting } from "./kit";

const TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
];

/** The CV on file, and choosing one with the phone's own file picker. */
export function CvCard() {
  const notes = useNotes();
  const upload = useChange(uploadCv, ["notes", "aa", "intro"]);
  if (!notes.data) return <Waiting error={notes.error} retry={() => void notes.refetch()} />;
  const has = !!notes.data.content.trim();
  const pick = async () => {
    const r = await DocumentPicker.getDocumentAsync({
      type: TYPES,
      copyToCacheDirectory: true,
    });
    if (!r.canceled) upload.mutate(r.assets[0]);
  };
  return (
    <Card title={has ? (notes.data.cv_filename ?? "Your CV") : "Add your CV"}>
      <T kind="small">
        {has
          ? `Added ${day(notes.data.cv_uploaded_at)}. Employers receive this exact file.`
          : "A PDF, Word or text file. Employers receive it exactly as it is."}
      </T>
      <Fail error={upload.error} />
      {upload.data?.truncated ? (
        <Note tone="warn">It is very long, so only the first part was read.</Note>
      ) : null}
      <Button
        kind={has ? "soft" : "primary"}
        label={has ? "Replace it" : "Choose a file"}
        busy={upload.isPending}
        onPress={() => void pick()}
      />
    </Card>
  );
}

/** The file, and the words we read from it. */
export function CvPanel() {
  const text = useNotes().data?.content.trim();
  return (
    <>
      <CvCard />
      {text ? (
        <Card title="What we read">
          <T kind="small" selectable>
            {text}
          </T>
        </Card>
      ) : null}
    </>
  );
}
