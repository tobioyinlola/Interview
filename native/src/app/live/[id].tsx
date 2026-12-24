import { useKeepAwake } from "expo-keep-awake";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, Pressable, Text, TextInput, View } from "react-native";

import { CaptureError } from "@web/audio/captureTab";
import { answerOf } from "@web/features/session/answerText";
import { LiveSessionController } from "@web/features/session/controller";
import type { InterviewMode } from "@web/features/session/options";
import { type Outline, useLiveStore } from "@web/features/session/store";

import { client } from "@/lib/data";
import { interviews, useSession } from "@/lib/interviews";
import { startMic, startPhone } from "@/lib/listen";
import { store } from "@/lib/store";
import { Answer } from "@/ui/Answer";
import { ArrowUp, Eye, EyeOff, Refresh, ThumbsDown, ThumbsUp } from "@/ui/icons";
import {
  Button,
  Card,
  Fold,
  Note,
  Round,
  Screen,
  T,
  type Tone,
  Waiting,
  s,
  useConfirm,
} from "@/ui/kit";
import { c, f } from "@/ui/theme";

const STATUS: Record<string, [string, Tone]> = {
  idle: ["Ready", "muted"],
  starting: ["Starting", "muted"],
  listening: ["Listening", "good"],
  reconnecting: ["Reconnecting", "warn"],
  stopped: ["Stopped", "warn"],
  error: ["Stopped", "bad"],
  ended: ["Saved", "muted"],
};
/** Always on screen: whether real-time answers are on, and why that is all right. */
const ASSISTANT: Record<InterviewMode, string> = {
  mock: "Assistant on · practice",
  assisted: "Assistant on · allowed",
  standard: "Live answers off",
};
const HIDE = "im-hide-answers";

const Level = ({ label, value }: { label: string; value: number }) => (
  <View
    accessible
    accessibilityRole="progressbar"
    accessibilityLabel={label}
    accessibilityValue={{ min: 0, max: 100, now: Math.min(100, Math.round(value * 400)) }}
    style={{ flexDirection: "row", alignItems: "center", gap: 3, height: 26 }}
  >
    {[0.5, 0.8, 1, 0.7, 0.45].map((h, i) => (
      <View
        key={i}
        style={{
          width: 4,
          borderRadius: 2,
          backgroundColor: value > 0.005 ? c.good : c.line,
          height: 5 + Math.min(1, value * 4) * 21 * h,
        }}
      />
    ))}
  </View>
);

/** The question as it was heard, and what to say. */
function Current({ o, again }: { o: Outline; again: () => void }) {
  const { blur, setBlur, patchOutline } = useLiveStore();
  const text = answerOf(o.text, o.state === "streaming");
  const hidden = blur && !o.revealed;
  const rate = (value: "up" | "down") => {
    patchOutline({ feedback: value });
    interviews.rate(o.suggestionId!, value).catch(() => patchOutline({ feedback: undefined }));
  };
  return (
    <Card>
      <T kind="small">{o.question}</T>
      {o.state === "error" ? (
        <Note tone="bad">
          {[o.error?.message, o.error?.next_step].filter(Boolean).join(" ") || "No answer came."}
        </Note>
      ) : !text ? (
        <T kind="small">Writing…</T>
      ) : hidden ? (
        <Button kind="soft" label="Show answer" onPress={() => patchOutline({ revealed: true })} />
      ) : (
        <Answer big text={text} />
      )}
      {o.flags.length ? (
        <Note tone="warn">Check this against your CV: {o.flags.join(", ")}</Note>
      ) : null}
      <View style={[s.row, { justifyContent: "space-between" }]}>
        <Round
          flat
          icon={blur ? EyeOff : Eye}
          filled={false}
          label={blur ? "Stop hiding answers" : "Hide answers until I tap"}
          onPress={() => {
            setBlur(!blur);
            void store.set(HIDE, blur ? "" : "1").catch(() => {});
          }}
        />
        {o.state !== "streaming" ? (
          <View style={[s.row, { gap: 8 }]}>
            {o.state === "done" && o.suggestionId ? (
              <>
                <Round
                  flat
                  icon={ThumbsUp}
                  dark={o.feedback === "up"}
                  label="Useful"
                  onPress={() => rate("up")}
                />
                <Round
                  flat
                  icon={ThumbsDown}
                  dark={o.feedback === "down"}
                  label="Not useful"
                  onPress={() => rate("down")}
                />
              </>
            ) : null}
            <Round flat icon={Refresh} label="Write it again" onPress={again} />
          </View>
        ) : null}
      </View>
    </Card>
  );
}

const WHO = { partner: "Them", you: "You", typed: "Typed", gap: "" } as const;
function Transcript() {
  const lines = useLiveStore((st) => st.lines);
  if (!lines.length) return null;
  return (
    <Fold title="Transcript" open={false}>
      {lines.map((l) => (
        <T key={l.key} kind="small" selectable>
          {WHO[l.speaker] ? (
            <Text style={{ color: c.ink, fontFamily: f.semi }}>{WHO[l.speaker]} </Text>
          ) : null}
          {l.text}
        </T>
      ))}
    </Fold>
  );
}

function Ask({ send }: { send: (q: string) => void }) {
  const [text, setText] = useState("");
  return (
    <View style={[s.row, { alignItems: "flex-end", gap: 8 }]}>
      <TextInput
        accessibilityLabel="Type a question"
        placeholder="Type a question"
        placeholderTextColor={c.faint}
        multiline
        maxLength={6000}
        value={text}
        onChangeText={setText}
        style={[s.input, { flex: 1, maxHeight: 160 }]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Ask"
        accessibilityState={{ disabled: !text.trim() }}
        disabled={!text.trim()}
        onPress={() => {
          send(text);
          setText("");
        }}
        style={[
          s.round,
          { width: 54, height: 54, borderRadius: 27, backgroundColor: c.ink },
          !text.trim() && { opacity: 0.4 },
        ]}
      >
        <ArrowUp color={c.surface} size={22} />
      </Pressable>
    </View>
  );
}

type Sound = "mic" | "dual" | "device";
type Params = { id: string; rate?: string; mode?: InterviewMode; sound?: Sound; by?: string };

/** The interview itself, on the same engine as the website: it listens, shows each question as it is
 *  heard and writes an answer to speak from. The phone's screen protection is never lowered here. */
function Live({ id, rate, mode, sound, by }: Params & { mode: InterviewMode }) {
  const router = useRouter();
  const { ask, dialog } = useConfirm();
  const {
    status,
    problem,
    notice,
    level,
    micLevel,
    partial,
    outline,
    lines,
    turnStart,
    micProblem,
  } = useLiveStore();
  const [source, setSource] = useState<Sound>(sound ?? "mic");
  const gone = useRef(false);
  useKeepAwake();

  const live = useMemo(() => {
    // the screen may close while the phone is still asking for permission: never listen after that
    const only = async <X extends { stop(): void }>(opening: Promise<X>) => {
      const open = await opening;
      if (!gone.current) return open;
      open.stop();
      throw new CaptureError("cancelled", "Listening stopped.");
    };
    return new LiveSessionController({
      sessionId: id,
      sampleRate: Number(rate) || 24000,
      source,
      fetchToken: () => interviews.audioToken(id),
      endSession: () => interviews.end(id),
      answersOff: () => mode === "standard",
      capture: (hz, cb) => only(startMic(hz, cb)),
      nativeCapture: (m, hz, cb) => only(startPhone(m, hz, cb)),
    });
  }, [id, rate, source, mode]);
  useEffect(() => {
    gone.current = false;
    useLiveStore.getState().reset();
    store
      .get(HIDE)
      .then((v) => v && useLiveStore.getState().setBlur(true))
      .catch(() => {});
    return () => {
      gone.current = true;
      live.dispose();
    };
  }, [live]);

  const active = status === "listening" || status === "reconnecting" || status === "starting";
  const heard = [
    ...lines.slice(turnStart).filter((l) => l.speaker === "partner"),
    { text: partial },
  ]
    .map((l) => l.text)
    .join(" ")
    .trim();
  const finish = async () => {
    await live.end();
    void client.invalidateQueries({ queryKey: ["sessions"] });
    void client.invalidateQueries({ queryKey: ["session", id] });
    router.replace(`/session/${id}`);
  };
  const [word, tone] = STATUS[status];
  const leave = () =>
    ask("End this interview?", "It is saved for you to review.", "End", () => void finish());
  useEffect(() => {
    // Android's back button asks too, instead of quietly stopping
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      leave();
      return true;
    });
    return () => sub.remove();
  });

  return (
    <Screen
      footer={
        mode === "standard" ? null : outline ? (
          <Button label="Next question" onPress={() => live.markDone()} />
        ) : (
          <Ask send={(q) => live.submitManual(q)} />
        )
      }
    >
      <Stack.Screen
        options={{
          title: word,
          headerRight: () => <Button kind="plain" label="End" onPress={leave} />,
        }}
      />
      <View style={[s.row, { justifyContent: "space-between" }]}>
        <View accessible accessibilityLabel="Assistant status" style={[s.row, { gap: 8, flex: 1 }]}>
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: 4,
              backgroundColor: mode === "standard" ? c.faint : c.glow[2],
            }}
          />
          <T kind="small" style={{ flex: 1 }} numberOfLines={2}>
            {ASSISTANT[mode]}
            {mode === "assisted" && by ? ` by ${by}` : ""}
          </T>
        </View>
        {active ? (
          <View style={[s.row, { gap: 10 }]}>
            <Level label="How loud they are" value={level} />
            {source === "dual" ? <Level label="How loud you are" value={micLevel} /> : null}
          </View>
        ) : null}
      </View>

      {problem ? <Note tone={tone === "bad" ? "bad" : "warn"}>{problem}</Note> : null}
      {notice ? <Note tone="warn">{notice}</Note> : null}
      {micProblem ? <Note tone="warn">{micProblem}</Note> : null}
      {!active ? (
        <Button
          label={status === "idle" ? "Start listening" : "Listen again"}
          onPress={() => void live.share()}
        />
      ) : null}
      {!active && source !== "mic" ? (
        <Button kind="soft" label="Use the microphone instead" onPress={() => setSource("mic")} />
      ) : null}

      {outline && mode !== "standard" ? (
        <Current o={outline} again={() => live.regenerate()} />
      ) : null}
      {(!outline || mode === "standard") && active ? (
        <Card>
          <T style={!heard && { color: c.muted }} accessibilityLiveRegion="polite">
            {heard || (mode === "standard" ? "Listening." : "Listening for a question.")}
          </T>
        </Card>
      ) : null}
      <Transcript />
      {dialog}
    </Screen>
  );
}

export default function LiveScreen() {
  const p = useLocalSearchParams<Params>();
  const saved = useSession(p.id);
  // Coming back to one already going: never offer answers before knowing whether they are allowed.
  const mode = p.mode ?? (saved.data?.mode as InterviewMode | undefined);
  if (!mode) return <Waiting error={saved.error} retry={() => void saved.refetch()} />;
  return (
    <Live
      key={p.id}
      {...p}
      mode={mode}
      by={p.by ?? saved.data?.assist_authorized_by ?? undefined}
    />
  );
}
