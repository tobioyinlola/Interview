import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { Loading } from "../../ui/Loading";
import { useAppEmail, usePreviewAppEmail, useSaveAppEmail } from "./api";
import { Fail } from "./ui";

type Row = { name: string; value: string };

/** Write the email Auto-Apply sends when a job is applied for by email. Your own words, once; the
 *  job's name and details are filled in each time. We never write one for you. */
export function ApplicationEmailPage() {
  const q = useAppEmail();
  const save = useSaveAppEmail();
  const preview = usePreviewAppEmail();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [saved, setSaved] = useState(false);

  // start from what is saved, once
  useEffect(() => {
    if (q.data && !loaded) {
      setSubject(q.data.subject);
      setBody(q.data.body);
      setRows(
        Object.entries(q.data.variables ?? {}).map(([name, value]) => ({
          name,
          value,
        })),
      );
      setLoaded(true);
    }
  }, [q.data, loaded]);

  const variables = Object.fromEntries(
    rows
      .filter((r) => r.name.trim() && r.value.trim())
      .map((r) => [r.name.trim(), r.value.trim()]),
  );
  // a fresh look at the email a moment after each change, not on every keystroke
  const { mutate: look } = preview;
  const vars = JSON.stringify(variables);
  useEffect(() => {
    if (!loaded || !body.trim()) return;
    const t = setTimeout(
      () => look({ subject, body, variables: JSON.parse(vars) }),
      400,
    );
    return () => clearTimeout(t);
  }, [loaded, subject, body, vars, look]);

  if (q.isPending) return <Loading />;
  if (q.isError || !q.data) return <Fail error={q.error} />;
  const t = q.data;
  const next = params.get("next");
  const back =
    next && next.startsWith("/") && !next.startsWith("//")
      ? next
      : "/auto-apply";
  const p = preview.data;
  const submit = () => {
    setSaved(false);
    save.mutate(
      { subject, body, variables },
      {
        onSuccess: () => {
          setSaved(true);
          if (next) navigate(back);
        },
      },
    );
  };

  return (
    <main className="page-narrow space-y-5">
      <Link to={back} className="text-sm text-muted underline">
        ← Back
      </Link>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          Your application email
        </h1>
        <p className="text-sm text-muted">
          When a job says to apply by email, this is what goes to the employer,
          from your own address, with your CV attached. Write it once in your
          own words: the job&apos;s name and details are filled in each time. We
          never write one for you, and nothing goes out until you have.
        </p>
      </div>

      {!body.trim() && (
        <button
          type="button"
          className="btn-secondary"
          onClick={() => {
            setSubject(t.starter?.subject ?? "");
            setBody(t.starter?.body ?? "");
          }}
        >
          Start from an example
        </button>
      )}

      <div>
        <label htmlFor="ae-subject" className="block text-sm font-medium">
          Subject{" "}
          <span className="font-normal text-muted">
            (a listing that says what the subject must be wins)
          </span>
        </label>
        <input
          id="ae-subject"
          className="input mt-1 w-full"
          value={subject}
          maxLength={300}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Application: {{job_title}}"
        />
      </div>
      <div>
        <label htmlFor="ae-body" className="block text-sm font-medium">
          Email
        </label>
        <textarea
          id="ae-body"
          className="input mt-1 w-full"
          rows={10}
          value={body}
          maxLength={4000}
          onChange={(e) => setBody(e.target.value)}
        />
      </div>

      <p className="text-sm text-muted">
        Put a detail in double curly brackets. Filled in for each job:{" "}
        {[
          ...Object.keys(t.job_builtin ?? {}),
          "company",
          "role",
          "sender_name",
        ].map((k, i) => (
          <span key={k}>
            {i > 0 && ", "}
            <code>{`{{${k}}}`}</code>
          </span>
        ))}
        . A link or reference number is left out when a listing has none.
      </p>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Your details</legend>
        <p className="text-sm text-muted">
          Anything else you use in curly brackets, such as{" "}
          <code>{"{{portfolio_link}}"}</code> or <code>{"{{phone}}"}</code>.
        </p>
        {rows.map((r, i) => (
          <div key={i} className="flex flex-wrap gap-2">
            <input
              className="input w-40"
              aria-label="Detail name"
              placeholder="portfolio_link"
              value={r.name}
              onChange={(e) =>
                setRows(
                  rows.map((x, j) =>
                    j === i ? { ...x, name: e.target.value } : x,
                  ),
                )
              }
            />
            <input
              className="input min-w-[12rem] flex-1"
              aria-label="Detail value"
              placeholder="https://…"
              value={r.value}
              onChange={(e) =>
                setRows(
                  rows.map((x, j) =>
                    j === i ? { ...x, value: e.target.value } : x,
                  ),
                )
              }
            />
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setRows(rows.filter((_, j) => j !== i))}
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn-secondary btn-sm"
          onClick={() => setRows([...rows, { name: "", value: "" }])}
        >
          + Add a detail
        </button>
      </fieldset>

      {p && body.trim() && (
        <section
          aria-label="Preview"
          className="space-y-1 rounded-2xl bg-canvas p-4"
        >
          <p className="text-xs uppercase tracking-wide text-muted">
            Preview, for an example job
          </p>
          <p className="font-medium">{p.subject || "(no subject)"}</p>
          <p className="whitespace-pre-wrap text-sm">{p.body}</p>
          {p.missing.length > 0 && (
            <p role="status" className="text-sm text-amber-900">
              Not filled in yet: {p.missing.map((m) => `{{${m}}}`).join(", ")}.
              Add {p.missing.length === 1 ? "it" : "them"} under your details,
              or you will be asked when an application needs it.
            </p>
          )}
        </section>
      )}

      <Fail error={save.error} />
      {saved && (
        <p role="status" className="text-sm text-emerald-700">
          Saved. Email applications that were waiting for it are going out now.
        </p>
      )}
      <button
        type="button"
        className="btn-primary btn-lg"
        disabled={save.isPending || !body.trim()}
        onClick={submit}
      >
        {save.isPending ? "Saving…" : "Save my email"}
      </button>
    </main>
  );
}
