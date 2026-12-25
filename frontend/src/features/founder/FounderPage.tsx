import { type FormEvent, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { ApiError } from "../../api/client";
import { useUploadCv } from "../../api/hooks";
import { LoadingRows } from "../../ui/Loading";
import { RoleInput } from "../../ui/Pickers";
import { AppPasswordForm } from "../autoapply/AppPasswordForm";
import { useMailbox, useMailboxActions } from "../autoapply/api";
import { checkCvFile } from "../notes/NotesPage";
import { useIntro, useIntroActions } from "./api";
import { Regions } from "./FoundersPage";
import { arrived, savedStart } from "./start";
import {
  SENT_STATE,
  day,
  type Intro,
  type IntroDraft,
  type IntroSent,
} from "./words";

/** On a computer: what you choose on the left, the message on the right. */
const COLUMNS =
  "grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[380px_minmax(0,1fr)]";

type Actions = ReturnType<typeof useIntroActions>;

/** Reach a founder: one free introduction a week. Say the role, read the message, send it. */
export function FounderPage() {
  const intro = useIntro();
  const actions = useIntroActions();
  const [choosing, setChoosing] = useState(false);
  useEffect(() => arrived(), []);

  const closed =
    intro.error instanceof ApiError && [403, 404].includes(intro.error.status);
  const now = intro.data;
  return (
    <main className="page-wide">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">
          Reach a founder
        </h1>
        <p className="mt-1 text-muted">One free introduction a week.</p>
      </div>
      {closed ? (
        <p className="card">This isn&apos;t open yet. Check back soon.</p>
      ) : intro.isError ? (
        <p role="alert" className="notice-error">
          We couldn&apos;t load this. Try again in a moment.
        </p>
      ) : !now ? (
        <LoadingRows label="Loading" />
      ) : (
        <>
          {now.draft?.status === "sending" ? (
            <p role="status" className="card">
              Your message to {now.draft.startup} is on its way.
            </p>
          ) : now.draft && !choosing ? (
            <Draft
              key={now.draft.id}
              now={now}
              draft={now.draft}
              actions={actions}
              change={() => setChoosing(true)}
            />
          ) : now.next_at ? (
            <p role="status" className="card font-medium">
              Your next one opens {day(now.next_at)}.
            </p>
          ) : (
            <div className={COLUMNS}>
              <Choose
                now={now}
                actions={actions}
                done={() => setChoosing(false)}
                cancel={now.draft ? () => setChoosing(false) : undefined}
              />
              <p className="hidden min-h-[24rem] items-center justify-center rounded-3xl border-2 border-dashed border-line p-8 text-center text-muted lg:flex">
                Your message appears here. Nothing is sent until you say so.
              </p>
            </div>
          )}
          {actions.send.isError && !now.draft && (
            <p role="alert" className="notice-warn">
              {actions.send.error.message}
            </p>
          )}
          {now.sent.length > 0 && <Sent items={now.sent} />}
        </>
      )}
    </main>
  );
}

function Choose({
  now,
  actions,
  done,
  cancel,
}: {
  now: Intro;
  actions: Actions;
  done: () => void;
  cancel?: () => void;
}) {
  const start = useRef(savedStart()).current;
  const [role, setRole] = useState(start?.role || now.role);
  const [region, setRegion] = useState(start?.region ?? "");
  const { draft } = actions;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    draft.mutate(
      {
        role: role.trim(),
        regions: region ? [region] : [],
        another: Boolean(now.draft),
      },
      { onSuccess: done },
    );
  };
  return (
    <form className="card space-y-5" onSubmit={submit}>
      <Cv has={now.has_cv} onAdded={actions.refresh} />
      <RoleInput
        id="intro-role"
        label="Role you want"
        value={role}
        onChange={setRole}
        placeholder="e.g. Product designer"
      />
      <Regions value={region} onChange={setRegion} />
      {draft.isError && (
        <p role="alert" className="notice-error">
          {draft.error.message}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          className="btn-primary btn-lg"
          disabled={
            draft.isPending ||
            !now.has_cv ||
            role.trim().length < 2 ||
            now.drafts_left < 1
          }
        >
          {draft.isPending ? "Writing your message…" : "Write my message"}
        </button>
        {cancel && (
          <button type="button" className="btn-secondary" onClick={cancel}>
            Keep this one
          </button>
        )}
      </div>
      {now.drafts_left < 1 && (
        <p className="text-sm text-muted">
          That&apos;s all the matches for this week.
        </p>
      )}
    </form>
  );
}

function Cv({ has, onAdded }: { has: boolean; onAdded: () => void }) {
  const upload = useUploadCv();
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const send = (file?: File) => {
    if (!file) return;
    const bad = checkCvFile(file);
    setProblem(bad);
    if (!bad) upload.mutate(file, { onSuccess: onAdded });
  };
  const error = problem ?? upload.error?.message;
  return (
    <div>
      <p className="text-sm font-medium">Your CV</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={has ? "btn-secondary" : "btn-primary"}
          disabled={upload.isPending}
          onClick={() => input.current?.click()}
        >
          {upload.isPending ? "Reading…" : has ? "Replace CV" : "Add your CV"}
        </button>
        <span className="text-sm text-muted">
          {has ? "Added" : "PDF or Word, up to 5 MB"}
        </span>
      </div>
      <input
        ref={input}
        type="file"
        accept=".pdf,.docx,.txt"
        aria-label="CV file"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          send(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {error && (
        <p role="alert" className="notice-error mt-2">
          {error}
        </p>
      )}
    </div>
  );
}

function Draft({
  now,
  draft: d,
  actions,
  change,
}: {
  now: Intro;
  draft: IntroDraft;
  actions: Actions;
  change: () => void;
}) {
  const [subject, setSubject] = useState(d.subject);
  const [body, setBody] = useState(d.body);
  const { send, save } = actions;
  const ready = Boolean(subject.trim() && body.trim());
  const edit = { id: d.id, subject, body };
  return (
    <section aria-label="Your message" className={COLUMNS}>
      <div className="card">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-xl font-semibold">
            <a
              href={d.website}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline"
            >
              {d.startup}
            </a>
          </h2>
          {d.country && <span className="text-sm text-muted">{d.country}</span>}
        </div>
        <p className="mt-1 text-muted">{d.one_liner}</p>
        {d.opening ? (
          <p className="mt-3 text-sm font-medium">
            Open role:{" "}
            {d.opening_url ? (
              <a
                href={d.opening_url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-accent-dark underline"
              >
                {d.opening}
              </a>
            ) : (
              d.opening
            )}
          </p>
        ) : (
          d.why[0] && <p className="mt-3 text-sm">{d.why[0]}</p>
        )}
        <button
          type="button"
          className="btn-secondary mt-4"
          onClick={change}
          disabled={send.isPending}
        >
          Someone else
        </button>
      </div>

      <div className="space-y-4">
        <form
          className="card space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (now.mailbox && ready) send.mutate(edit);
          }}
        >
          <p className="text-sm">
            <span className="text-muted">To</span>{" "}
            <span className="font-medium">{d.to}</span>
          </p>
          <label className="block text-sm font-medium">
            Subject
            <input
              className="input mt-1 w-full font-normal"
              maxLength={300}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </label>
          <label className="block text-sm font-medium">
            Message
            <textarea
              className="input mt-1 min-h-[16rem] w-full font-normal leading-relaxed [field-sizing:content]"
              rows={Math.min(20, Math.max(12, body.split("\n").length + 5))}
              maxLength={4000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </label>
          {(send.isError || d.reason) && (
            <p role="alert" className="notice-warn">
              {send.error?.message ?? d.reason}
            </p>
          )}
          {now.mailbox && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                className="btn-primary btn-lg"
                disabled={!ready || send.isPending}
              >
                {send.isPending ? "Sending…" : "Send"}
              </button>
              <p className="min-w-0 break-words text-sm text-muted">
                From {now.mailbox}, with your CV
              </p>
            </div>
          )}
        </form>
        {!now.mailbox && (
          <Connect
            busy={save.isPending}
            error={save.error?.message}
            // Google is a trip away from this page: their wording is saved first
            before={(then) => save.mutate(edit, { onSuccess: then })}
            done={actions.refresh}
          />
        )}
      </div>
    </section>
  );
}

function Connect({
  busy,
  error,
  before,
  done,
}: {
  busy: boolean;
  error?: string;
  before: (then: () => void) => void;
  done: () => void;
}) {
  const box = useMailbox();
  const { connect } = useMailboxActions();
  const [params] = useSearchParams();
  const google = box.data?.can_connect !== false;
  const other = (box.data?.smtp_providers?.length ?? 0) > 0;
  const failed =
    error ??
    connect.error?.message ??
    (params.get("mailbox") === "failed"
      ? "Gmail wasn't connected. Try again."
      : null);
  return (
    <div className="card space-y-3">
      {google && (
        <>
          <button
            type="button"
            className="btn-primary btn-lg"
            disabled={busy || connect.isPending}
            onClick={() =>
              before(() => connect.mutate("founder", { onSuccess: done }))
            }
          >
            Connect Gmail to send
          </button>
          <p className="text-sm text-muted">
            It goes from your address, with your CV. We look only for replies.
          </p>
        </>
      )}
      {failed && (
        <p role="alert" className="notice-error">
          {failed}
        </p>
      )}
      {other && (
        <details open={!google}>
          <summary className="cursor-pointer py-2 text-sm font-medium text-accent-dark">
            Use another email
          </summary>
          <AppPasswordForm onDone={done} />
        </details>
      )}
    </div>
  );
}

function Sent({ items }: { items: IntroSent[] }) {
  return (
    <section aria-labelledby="sent-h">
      <h2 id="sent-h" className="text-lg font-semibold">
        Sent
      </h2>
      <ul className="list-card mt-3 divide-y divide-line">
        {items.map((t) => (
          <li key={t.id}>
            <details>
              <summary className="flex cursor-pointer items-center justify-between gap-4 p-4">
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {t.startup}
                  </span>
                  <span className="block truncate text-sm text-muted">
                    {t.to}
                  </span>
                </span>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    t.state === "replied"
                      ? "bg-emerald-50 text-emerald-800"
                      : "bg-accent-soft text-accent-dark"
                  }`}
                >
                  {SENT_STATE[t.state] ?? t.state}
                </span>
              </summary>
              <div className="space-y-2 px-4 pb-4 text-sm">
                <p className="break-words text-muted">
                  {t.address}, {day(t.sent_at)}
                </p>
                <p className="font-medium">{t.subject}</p>
                <p className="whitespace-pre-line break-words">{t.body}</p>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
