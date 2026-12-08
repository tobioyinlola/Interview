import {
  exitStealth,
  isDesktopApp,
  setDesktopStealthMode,
} from "../../app/desktop";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation, useParams } from "react-router-dom";

import { TranscriptLink } from "./TranscriptLink";
import { endSessionApi, fetchAudioToken, sendFeedback } from "../../api/hooks";
import { FeatureBoundary } from "../../ui/FeatureBoundary";
import { AnswerBody } from "./AnswerBody";
import { answerOf } from "./answerText";
import { LiveSessionController } from "./controller";
import { privacy } from "../../app/privacy";
import { AnswersOff, AssistantStatus, useSessionMode } from "./modes";
import { StealthTerminalHud } from "./StealthTerminalHud";
import { useStealthHud } from "./useStealthHud";
import { type Line, type Outline, useLiveStore } from "./store";
import { useFloatingPanel } from "./useFloatingPanel";

const STATUS_TEXT = {
  idle: "Not started",
  starting: "Starting…",
  listening: "Listening",
  reconnecting: "Reconnecting",
  stopped: "Stopped",
  error: "Error",
  ended: "Session ended",
} as const;

const SPEAKER = {
  partner: "Partner",
  you: "You",
  typed: "Typed",
  gap: "",
} as const;

function CapturePanel({
  onShare,
  onEnd,
  onMic,
}: {
  onShare: () => void;
  onEnd: () => void;
  onMic: (on: boolean) => void;
}) {
  const { status, level, problem, notice, mic, micProblem, micLevel, mode } =
    useLiveStore();
  const active =
    status === "listening" ||
    status === "reconnecting" ||
    status === "starting";
  return (
    <section aria-labelledby="cap-h" className="card space-y-2">
      <h2 id="cap-h" className="text-lg font-semibold">
        Capture
      </h2>
      <p>
        <span
          role="status"
          className={`rounded px-2 py-1 text-sm ${
            status === "listening"
              ? "bg-green-100"
              : status === "error"
                ? "bg-red-100"
                : "bg-canvas"
          }`}
        >
          {STATUS_TEXT[status]}
        </span>
      </p>
      <div
        role="meter"
        aria-label="Tab audio level"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.round(level * 400))}
        className="h-2 w-full overflow-hidden rounded-full bg-line"
      >
        <div
          className="h-full bg-green-600 transition-[width]"
          style={{ width: `${Math.min(100, level * 400)}%` }}
        />
      </div>
      {problem && (
        <p role="alert" className="notice-error">
          {problem}
        </p>
      )}
      {notice && (
        <p role="status" className="notice-warn">
          {notice}
        </p>
      )}
      {mode === "segments" && (
        <p className="text-xs text-muted">
          Fallback mode: captions arrive after each pause.
        </p>
      )}
      {status !== "ended" && (
        <div className="space-y-1">
          <label className="flex min-h-[44px] items-center gap-3 text-sm">
            <input
              className="h-5 w-5 accent-accent"
              type="checkbox"
              checked={mic === "on" || mic === "starting"}
              disabled={status !== "listening" && status !== "reconnecting"}
              onChange={(e) => onMic(e.target.checked)}
            />
            Also transcribe my microphone
          </label>
          <p className="text-xs text-muted">
            Labelled &quot;You&quot; in the transcript and used for your review.
            Headphones work best, so the partner&apos;s voice is not picked up
            twice.
          </p>
          {mic === "on" && (
            <div
              role="meter"
              aria-label="Microphone level"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(100, Math.round(micLevel * 400))}
              className="h-2 w-full overflow-hidden rounded-full bg-line"
            >
              <div
                className="h-full bg-accent transition-[width]"
                style={{ width: `${Math.min(100, micLevel * 400)}%` }}
              />
            </div>
          )}
          {mic === "error" && micProblem && (
            <p role="alert" className="notice-error">
              {micProblem}
            </p>
          )}
        </div>
      )}
      <div className="flex gap-2">
        {status !== "ended" && !active && (
          <button
            className="btn-primary"
            data-ev="live.share_tab"
            onClick={onShare}
          >
            Share Meet tab
          </button>
        )}
        {status !== "ended" && (
          <button className="btn-secondary" data-ev="live.end" onClick={onEnd}>
            End session
          </button>
        )}
      </div>
      {status === "idle" &&
        (isDesktopApp() ? (
          <p className="text-xs text-muted">
            Press Share and we listen to the sound your computer plays, so the
            interviewer is heard from Meet, Zoom or Teams. Use headphones so
            your own voice is not picked up twice.
          </p>
        ) : (
          <p className="text-xs text-muted">
            In the share window, pick your Meet tab and tick{" "}
            <strong>Also share tab audio</strong>. Keep this tab visible, or
            Chrome may slow it down.
          </p>
        ))}
    </section>
  );
}

function FeedbackButtons({ outline }: { outline: Outline }) {
  const patchOutline = useLiveStore((st) => st.patchOutline);
  const [failed, setFailed] = useState(false);
  const rate = (value: "up" | "down") => {
    const id = outline.suggestionId;
    if (!id) return;
    setFailed(false);
    patchOutline({ feedback: value }); // show the choice at once
    sendFeedback(id, value).catch(() => {
      patchOutline({ feedback: undefined });
      setFailed(true);
    });
  };
  return (
    <span
      className="flex items-center gap-1 text-sm"
      role="group"
      aria-label="Rate this outline"
    >
      <button
        type="button"
        aria-pressed={outline.feedback === "up"}
        aria-label="Useful"
        className={`btn-secondary btn-sm ${outline.feedback === "up" ? "bg-green-100" : ""}`}
        onClick={() => rate("up")}
      >
        👍
      </button>
      <button
        type="button"
        aria-pressed={outline.feedback === "down"}
        aria-label="Not useful"
        className={`btn-secondary btn-sm ${outline.feedback === "down" ? "bg-red-100" : ""}`}
        onClick={() => rate("down")}
      >
        👎
      </button>
      {failed && (
        <span role="alert" className="text-red-800">
          Couldn&apos;t save that.
        </span>
      )}
    </span>
  );
}

/** What the floating panel shows: the question that was asked and the answer, nothing else. */
function QuestionAnswer({ outline }: { outline: Outline }) {
  const { blur, patchOutline } = useLiveStore();
  const hidden = blur && !outline.revealed && outline.state !== "error";
  const answer = answerOf(outline.text, outline.state === "streaming");
  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-muted">Question</h3>
        <p className="mt-1" data-testid="question">
          {outline.question}
        </p>
      </div>
      <div>
        <h3 className="text-sm font-semibold text-muted">Answer</h3>
        {/* aria-busy holds announcements until the answer is complete, so a screen reader is not
            interrupted on every token. */}
        <div
          aria-live="polite"
          aria-busy={outline.state === "streaming"}
          onClick={() => hidden && patchOutline({ revealed: true })}
          className={`mt-1 whitespace-pre-wrap card !p-4 ${hidden ? "cursor-pointer select-none blur-sm" : ""}`}
          data-testid="outline"
        >
          {answer ? (
            <AnswerBody text={answer} />
          ) : outline.state === "streaming" ? (
            <span className="text-muted">Thinking…</span>
          ) : (
            ""
          )}
        </div>
      </div>
      {hidden && (
        <button
          className="btn-secondary btn-sm"
          data-ev="live.reveal_answer"
          onClick={() => patchOutline({ revealed: true })}
        >
          Reveal
        </button>
      )}
      {outline.flags.length > 0 && (
        <div className="notice-warn">
          Check these points. They may not be in your CV or the brief:
          <ul className="list-disc pl-5">
            {outline.flags.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </div>
      )}
      {outline.state === "error" && outline.error && (
        <p role="alert" className="notice-error">
          {outline.error.message} {outline.error.next_step}
        </p>
      )}
    </div>
  );
}

/** Options for the answer. They stay on the page, outside the panel, so the panel stays clean. */
export function AnswerControls({ onRegenerate }: { onRegenerate: () => void }) {
  const outline = useLiveStore((s) => s.outline);
  const { blur, setBlur } = useLiveStore();
  return (
    <section aria-label="Answer options" className="space-y-1">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-h-[44px] items-center gap-3 text-sm">
          <input
            className="h-5 w-5 accent-accent"
            type="checkbox"
            checked={blur}
            onChange={(e) => setBlur(e.target.checked)}
          />
          Answer-first (blur answers)
        </label>
        {outline?.state === "done" && outline.suggestionId && (
          <FeedbackButtons outline={outline} />
        )}
        {outline && outline.state !== "streaming" && (
          <button
            className="btn-secondary btn-sm"
            data-ev="live.regenerate"
            onClick={onRegenerate}
          >
            Regenerate
          </button>
        )}
      </div>
      {outline?.firstWordsMs !== undefined && (
        <p className="text-xs text-muted">
          First words in {(outline.firstWordsMs / 1000).toFixed(1)} s
        </p>
      )}
    </section>
  );
}

/** The question being asked right now, as it is transcribed: finished sentences, then the words still
 *  being spoken. Shown while no answer is up. */
export function ListeningNow() {
  const lines = useLiveStore((s) => s.lines);
  const turnStart = useLiveStore((s) => s.turnStart);
  const partial = useLiveStore((s) => s.partial);
  const said = lines
    .slice(turnStart)
    .filter((l) => l.speaker === "partner" || l.speaker === "typed")
    .map((l) => l.text)
    .join(" ");
  return (
    <div className="space-y-1" aria-live="polite">
      <h3 className="text-sm font-semibold text-muted">Question</h3>
      {said || partial ? (
        <p data-testid="question">
          {said}
          {partial && (
            <span className="italic text-muted">
              {said ? " " : ""}
              {partial}…
            </span>
          )}
        </p>
      ) : (
        <p className="text-muted">Listening for the interviewer's question…</p>
      )}
    </div>
  );
}

export function AnswerPanel({ onDone }: { onDone: () => void }) {
  const outline = useLiveStore((s) => s.outline);
  return (
    <section aria-labelledby="ans-h" className="card space-y-3">
      <h2 id="ans-h" className="text-lg font-semibold">
        Question and answer
      </h2>
      {outline ? (
        <>
          <QuestionAnswer outline={outline} />
          <div className="space-y-1">
            <button className="btn-primary w-full" onClick={onDone}>
              Done, next question
            </button>
            <p className="text-xs text-muted">
              This answer stays until you press Done.
            </p>
          </div>
        </>
      ) : (
        <ListeningNow />
      )}
    </section>
  );
}

export function TranscriptList() {
  const lines = useLiveStore((s) => s.lines);
  const partial = useLiveStore((s) => s.partial);
  return (
    <section aria-labelledby="tr-h" className="card space-y-2">
      <h2 id="tr-h" className="text-lg font-semibold">
        Transcript
      </h2>
      {lines.length === 0 && !partial && (
        <p className="text-muted">Nothing heard yet.</p>
      )}
      <ol className="space-y-1 text-sm">
        {lines.map((l: Line) =>
          l.speaker === "gap" ? (
            <li key={l.key} className="text-muted">
              {l.text}
            </li>
          ) : (
            <li key={l.key}>
              <strong>{SPEAKER[l.speaker]}:</strong> {l.text}
            </li>
          ),
        )}
        {partial && (
          <li className="italic text-muted">
            <strong>Partner:</strong> {partial}…
          </li>
        )}
      </ol>
    </section>
  );
}

export function ManualQuestion({
  onSubmit,
}: {
  onSubmit: (q: string) => void;
}) {
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(text);
    setText("");
  };
  return (
    <form
      onSubmit={submit}
      className="flex items-end gap-2"
      aria-label="Question entry"
    >
      <label htmlFor="manual" className="sr-only">
        Type a question
      </label>
      <textarea
        id="manual"
        value={text}
        maxLength={6000}
        rows={text.includes("\n") || text.length > 80 ? 4 : 1}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // Enter asks; Shift+Enter starts a new line (a pasted problem keeps its code and lines)
          if (e.key === "Enter" && !e.shiftKey && text.trim()) {
            e.preventDefault();
            submit(e as unknown as FormEvent);
          }
        }}
        placeholder="Type or paste a question or a coding problem, then press Enter"
        className="input w-full resize-y font-[inherit]"
      />
      <button type="submit" className="btn-secondary" disabled={!text.trim()}>
        Ask
      </button>
    </form>
  );
}

export function LiveSessionPage() {
  const { id = "" } = useParams();
  const location = useLocation();
  const sampleRate =
    (location.state as { sampleRate?: number } | null)?.sampleRate ?? 24000;
  const status = useLiveStore((s) => s.status);
  const float = useFloatingPanel();
  const stealth = useStealthHud();

  const session = useSessionMode(id);
  const controller = useMemo(
    () =>
      new LiveSessionController({
        sessionId: id,
        sampleRate,
        fetchToken: async () => (await fetchAudioToken(id)).audio_token,
        endSession: () => endSessionApi(id),
        answersOff: session.answersOff,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- answersOff reads the latest mode
    [id, sampleRate],
  );

  useEffect(() => {
    // a live session is never hidden from a screen share: protection stays off while it is open
    privacy.setLive(true);
    return () => privacy.setLive(false);
  }, []);
  useEffect(() => {
    void setDesktopStealthMode(true);
    return () => {
      void setDesktopStealthMode(false);
    };
  }, []);

  useEffect(() => {
    useLiveStore.getState().reset();
    return () => {
      controller.dispose(); // leaving the page stops capture; the session is ended explicitly
      if (isDesktopApp()) {
        void exitStealth();
      }
    };
  }, [controller]);

  // The desktop app answers the capture request itself (the computer's sound, no picker and no
  // click), and the session opens straight into the floating HUD, which has no Share button. So
  // listening starts here, as soon as the session opens, the way the phone starts on its own.
  useEffect(() => {
    if (isDesktopApp()) void controller.share();
  }, [controller]);

  const off = session.mode === "standard";

  // Toggle body styling for true frameless transparency when in stealth mode
  useEffect(() => {
    if (stealth.state.active) {
      document.body.classList.add("stealth-active");
    } else {
      document.body.classList.remove("stealth-active");
    }
    return () => {
      document.body.classList.remove("stealth-active");
    };
  }, [stealth.state.active]);

  // Dynamic Single-Window Morphing:
  // If in desktop app and stealth mode is active, render ONLY the floating Terminal HUD
  if (isDesktopApp() && stealth.state.active) {
    return (
      <StealthTerminalHud
        controller={controller}
        onEnd={() => void controller.end()}
        onExitStealth={() => void stealth.exit()}
      />
    );
  }

  const answer = <AnswerPanel onDone={() => controller.markDone()} />;

  return (
    <main className="mx-auto grid max-w-5xl gap-4 p-6 md:grid-cols-2">
      <div className="md:col-span-2">
        <AssistantStatus
          mode={session.mode}
          authorizedBy={session.authorizedBy}
        />
      </div>
      <div className="space-y-4">
        {/* Stealth HUD launcher: only visible in the Electron desktop app */}
        {isDesktopApp() && (
          <FeatureBoundary name="stealth hud">
            <div className="flex items-center justify-between gap-4 rounded-xl border border-accent/25 bg-accent-soft p-4 shadow-sm">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.6)]" />
                  <h3 className="text-sm font-semibold text-accent-dark">
                    Stealth Mode Ready
                  </h3>
                </div>
                <p className="text-xs text-muted">
                  Morph into a compact floating terminal HUD, completely hidden
                  from screen sharing, Meet, Zoom, Teams, and proctoring tools.
                </p>
              </div>
              <button
                type="button"
                className="btn-primary whitespace-nowrap shadow-sm"
                onClick={() => void setDesktopStealthMode(true)}
                disabled={status === "ended"}
              >
                Launch Stealth HUD
              </button>
            </div>
          </FeatureBoundary>
        )}
        <FeatureBoundary name="capture panel">
          <CapturePanel
            onShare={() => void controller.share()}
            onEnd={() => void controller.end()}
            onMic={(on) => void controller.setMic(on)}
          />
        </FeatureBoundary>
        <FeatureBoundary name="answer panel">
          {off ? (
            <AnswersOff />
          ) : float.win ? (
            <section className="card space-y-2">
              <p>The answer panel is in its own window, on top of Meet.</p>
              <button className="btn-secondary" onClick={float.close}>
                Bring it back here
              </button>
              {createPortal(
                <div className="p-3">{answer}</div>,
                float.win.document.body,
              )}
            </section>
          ) : (
            <>
              {answer}
              {float.supported && (
                <button
                  className="btn-secondary text-sm"
                  onClick={() => void float.open()}
                >
                  Float the answer panel
                </button>
              )}
              {float.problem && (
                <p role="alert" className="notice-warn text-sm">
                  {float.problem}
                </p>
              )}
            </>
          )}
        </FeatureBoundary>
        {!off && (
          <FeatureBoundary name="answer options">
            <AnswerControls onRegenerate={() => controller.regenerate()} />
          </FeatureBoundary>
        )}
        {status !== "ended" && !off && (
          <ManualQuestion onSubmit={(q) => controller.submitManual(q)} />
        )}
      </div>
      <div className="space-y-4">
        <FeatureBoundary name="transcript">
          <TranscriptList />
        </FeatureBoundary>
        {status === "ended" && (
          <p className="space-x-3 card !p-4">
            <span>Session saved.</span>
            <Link to={`/sessions/${id}`} className="text-accent-dark underline">
              Review it
            </Link>
            <TranscriptLink id={id} className="text-accent-dark underline" />
          </p>
        )}
      </div>
    </main>
  );
}
