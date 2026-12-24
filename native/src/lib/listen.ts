import { requireOptionalNativeModule } from "expo";
import { requestRecordingPermissionsAsync } from "expo-audio";
import AudioModule from "expo-audio/build/AudioModule";
import type { AudioStreamBuffer, AudioStreamStatus } from "expo-audio";

import type { NativeCaptureCallbacks } from "@web/audio/captureNative";
import { type CaptureCallbacks, CaptureError, type TabCapture } from "@web/audio/captureTab";

/** modules/call-audio, on Android only. */
type CallAudio = {
  supported(): boolean;
  start(sampleRate: number): Promise<void>;
  stop(): void;
  addListener(name: "frame", fn: (e: { data: ArrayBuffer }) => void): { remove(): void };
  addListener(name: "ended", fn: () => void): { remove(): void };
};
const phone = requireOptionalNativeModule<CallAudio>("CallAudio");

/** Whether this phone can hear the sound it plays itself. iPhones cannot. */
export const hearsPhone = () => !!phone?.supported();

/** The same sound at another rate, for the rare phone that cannot record at the one asked for. */
export function resample(from: Int16Array, rate: number, wanted: number): Int16Array {
  if (rate === wanted) return from;
  const out = new Int16Array(Math.floor((from.length * wanted) / rate));
  for (let i = 0; i < out.length; i++) {
    const at = (i * rate) / wanted;
    const a = Math.floor(at);
    const next = from[Math.min(a + 1, from.length - 1)];
    out[i] = Math.round(from[a] + (next - from[a]) * (at - a));
  }
  return out;
}

async function allowed() {
  const { granted, canAskAgain } = await requestRecordingPermissionsAsync();
  if (!granted)
    throw new CaptureError(
      "cancelled",
      canAskAgain
        ? "Allow the microphone to start listening."
        : "The microphone is off for InterviewMeet. Turn it on in your phone's settings.",
    );
}

/** The phone's microphone as 16-bit mono sound, a tenth of a second at a time. */
export async function startMic(rate: number, cb: CaptureCallbacks): Promise<TabCapture> {
  await allowed();
  let stopped = false;
  const stream = new AudioModule.AudioStream({ sampleRate: rate, channels: 1, encoding: "int16" });
  const heard = stream.addListener("audioStreamBuffer", (b: AudioStreamBuffer) => {
    if (!stopped) cb.onFrame(resample(new Int16Array(b.data), b.sampleRate, rate));
  });
  const stop = () => {
    if (stopped) return;
    stopped = true;
    heard.remove();
    state.remove();
    stream.stop();
    stream.release();
  };
  const state = stream.addListener("audioStreamStatus", (st: AudioStreamStatus) => {
    if (st.isStreaming || stopped) return;
    stop();
    cb.onEnded();
  });
  try {
    await stream.start();
  } catch {
    stop();
    throw new CaptureError(
      "failed",
      "Another app is using the microphone. Close it and try again.",
    );
  }
  return { stop };
}

/** The sound the phone is playing (Android), with the microphone beside it in "dual". */
export async function startPhone(
  mode: "dual" | "device" | "mic",
  rate: number,
  cb: NativeCaptureCallbacks,
): Promise<TabCapture> {
  if (!phone) throw new CaptureError("unsupported", "This phone can only use its microphone.");
  await allowed(); // Android wants it for the phone's own sound too
  let mic: TabCapture | null = null;
  let stopped = false;
  const frames = phone.addListener("frame", (e) => {
    if (!stopped) cb.onInterviewerFrame(new Int16Array(e.data));
  });
  const stop = () => {
    if (stopped) return;
    stopped = true;
    frames.remove();
    ended.remove();
    mic?.stop();
    phone.stop();
  };
  const finish = () => {
    if (stopped) return;
    stop();
    cb.onEnded();
  };
  const ended = phone.addListener("ended", finish);
  try {
    await phone.start(rate);
    if (mode === "dual")
      mic = await startMic(rate, {
        onFrame: (pcm) => cb.onCandidateFrame?.(pcm),
        onEnded: finish,
      });
  } catch (e) {
    stop();
    if (e instanceof CaptureError) throw e;
    throw new CaptureError(
      "failed",
      (e as { code?: string }).code === "cancelled"
        ? "Android needs your OK to hear the call. Try again, or use the microphone."
        : "The phone's sound could not be opened. Use the microphone instead.",
    );
  }
  return { stop };
}
