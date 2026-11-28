"""Streaming speech-to-text over Deepgram's live WebSocket, and its file API for the per-sentence
fallback. Deepgram is the main transcriber; OpenAI is the automatic backup (`FallbackStt`).

UNVERIFIED AGAINST THE LIVE SERVICE. The build sandbox cannot reach api.deepgram.com, so this was
written from Deepgram's documented protocol and tested only against a local server that speaks it:
raw 16-bit PCM as binary frames, `Results` messages with `is_final` and `speech_final`,
`UtteranceEnd`, `KeepAlive` and `CloseStream`. The wire details live in the two small pure
functions below (`listen_url`, `ResultParser`); the first real run must confirm that captions arrive
while the speaker is still talking and that a finished question arrives as one `final`.

The browser expects `partial` to carry the whole utterance so far and `final` to carry the whole
utterance. Deepgram sends an utterance as several `is_final` pieces and marks its end with
`speech_final` (or an `UtteranceEnd` message), so the parser joins the pieces."""

import asyncio
import contextlib
import io
import json
import logging
import re
import time
import wave
from collections import deque
from collections.abc import AsyncIterator, Awaitable, Callable
from typing import Any
from urllib.parse import urlencode

import httpx
import websockets

from app.adapters.interfaces import (
    ProviderError,
    ProviderNotConfigured,
    SttEvent,
    SttProvider,
    SttStream,
)

log = logging.getLogger("app.stt")

Connect = Callable[..., Awaitable[Any]]
KEEPALIVE_SECONDS = 4.0
MAX_TERMS = 40


def keyterms_from_prompt(prompt: str) -> list[str]:
    """The words worth teaching the transcriber, from the prose hint the live screen builds ('The
    role is X. The company is Y. Terms that may come up: a, b, c.'): the role, the company and the
    listed terms, each short, at most MAX_TERMS."""
    out: list[str] = []

    def add(term: str) -> None:
        t = re.sub(r"[^\w .&+/#'-]", " ", term)
        t = " ".join(t.split()).strip(" .")
        if 2 <= len(t) <= 40 and t.lower() not in {x.lower() for x in out}:
            out.append(t)

    for pattern in (r"The role is ([^.]+)\.", r"The company is ([^.]+)\."):
        m = re.search(pattern, prompt or "")
        if m:
            add(m.group(1))
    m = re.search(r"Terms that may come up:(.*?)(?:\.\s|\.$|$)", prompt or "", re.S)
    if m:
        for term in m.group(1).split(","):
            add(term)
    return out[:MAX_TERMS]


def listen_url(
    base: str,
    *,
    model: str,
    language: str,
    sample_rate: int,
    keyterms: list[str],
    endpointing_ms: int,
) -> str:
    """The live-transcription address with its options: 16-bit mono PCM at the browser's rate,
    interim results, a question ends after `endpointing_ms` of silence."""
    params: list[tuple[str, str]] = [
        ("model", model),
        ("language", language),
        ("encoding", "linear16"),
        ("sample_rate", str(sample_rate)),
        ("channels", "1"),
        ("interim_results", "true"),
        ("punctuate", "true"),
        ("smart_format", "true"),
        ("endpointing", str(endpointing_ms)),
        ("utterance_end_ms", "1000"),
        ("vad_events", "true"),
    ]
    # Nova-3 takes `keyterm`; older models take `keywords`
    name = "keyterm" if model.startswith("nova-3") else "keywords"
    params += [(name, t) for t in keyterms]
    return f"{base}?{urlencode(params)}"


class ResultParser:
    """Turns Deepgram messages into SttEvents, joining the pieces of one utterance."""

    def __init__(self) -> None:
        self._parts: list[str] = []

    def _joined(self, extra: str = "") -> str:
        return " ".join([*self._parts, extra] if extra else self._parts).strip()

    def _finish(self) -> list[SttEvent]:
        text = self._joined()
        self._parts = []
        return [SttEvent(kind="final", text=text)] if text else []

    def parse(self, msg: dict[str, Any]) -> list[SttEvent]:
        kind = msg.get("type", "")
        if kind == "Results":
            alts = ((msg.get("channel") or {}).get("alternatives")) or [{}]
            text = str(alts[0].get("transcript", "")).strip()
            if not msg.get("is_final"):
                shown = self._joined(text)
                return [SttEvent(kind="partial", text=shown)] if shown else []
            if text:
                self._parts.append(text)
            if msg.get("speech_final"):
                return self._finish()
            shown = self._joined()
            return [SttEvent(kind="partial", text=shown)] if shown else []
        if kind == "UtteranceEnd":
            return self._finish()  # the silence that ends a question, when no speech_final came
        if kind in ("Error", "error"):
            log.warning(
                "stt upstream error", extra={"fields": {"code": str(msg.get("err_code", ""))}}
            )
            return [SttEvent(kind="error", message="The transcription service reported an error.")]
        return []  # Metadata, SpeechStarted: not needed


class DeepgramStream:
    def __init__(self, ws: Any) -> None:
        self._ws = ws
        self._parser = ResultParser()
        self._queue: asyncio.Queue[SttEvent | None] = asyncio.Queue()
        self._closed = False
        self._last_audio = time.monotonic()
        self._tasks: list[asyncio.Task[None]] = []

    async def start(self) -> None:
        self._tasks = [asyncio.create_task(self._read()), asyncio.create_task(self._keepalive())]

    async def _read(self) -> None:
        try:
            async for raw in self._ws:
                if isinstance(raw, bytes):
                    continue
                try:
                    events = self._parser.parse(json.loads(raw))
                except (ValueError, TypeError):
                    continue
                for e in events:
                    self._queue.put_nowait(e)
        except websockets.ConnectionClosed:
            pass
        except Exception as exc:  # the reader must never die silently
            log.warning("stt reader failed", extra={"fields": {"error": type(exc).__name__}})
        finally:
            if not self._closed:
                self._queue.put_nowait(
                    SttEvent(kind="error", message="The transcription connection closed.")
                )
            self._queue.put_nowait(None)

    async def _keepalive(self) -> None:
        """Deepgram closes a connection that hears nothing for about ten seconds: a quiet moment
        in the interview must not end the transcription."""
        try:
            while True:
                await asyncio.sleep(KEEPALIVE_SECONDS)
                if time.monotonic() - self._last_audio >= KEEPALIVE_SECONDS:
                    await self._ws.send(json.dumps({"type": "KeepAlive"}))
        except Exception:  # noqa: BLE001 - the reader reports a dead connection
            return

    async def send_audio(self, pcm16: bytes) -> None:
        self._last_audio = time.monotonic()
        await self._ws.send(pcm16)

    async def events(self) -> AsyncIterator[SttEvent]:
        while True:
            event = await self._queue.get()
            if event is None:
                return
            yield event

    async def close(self) -> None:
        self._closed = True
        with contextlib.suppress(Exception):
            await self._ws.send(json.dumps({"type": "CloseStream"}))
        with contextlib.suppress(Exception):
            await self._ws.close()
        for t in self._tasks:
            t.cancel()
        for t in self._tasks:
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await t


class DeepgramStt:
    def __init__(
        self,
        api_key: str,
        *,
        model: str = "nova-3",
        language: str = "en",
        url: str = "wss://api.deepgram.com/v1/listen",
        api_base: str = "https://api.deepgram.com",
        endpointing_ms: int = 500,
        connect: Connect | None = None,
        http: httpx.AsyncClient | None = None,
    ) -> None:
        self.api_key = api_key
        self.model = model
        self.language = language
        self.url = url
        self._api_base = api_base
        self._endpointing = endpointing_ms
        self._connect = connect or websockets.connect
        self._http = http

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Token {self.api_key}"}

    async def open_stream(self, *, sample_rate: int = 24000, prompt: str = "") -> SttStream:
        if not self.api_key:
            raise ProviderNotConfigured("The Deepgram key is not configured on the server.")
        url = listen_url(
            self.url,
            model=self.model,
            language=self.language,
            sample_rate=sample_rate,
            keyterms=keyterms_from_prompt(prompt),
            endpointing_ms=self._endpointing,
        )
        try:
            ws = await self._connect(url, additional_headers=self._headers(), open_timeout=5)
            stream = DeepgramStream(ws)
            await stream.start()
            return stream
        except ProviderError:
            raise
        except Exception as exc:
            log.warning("stt connect failed", extra={"fields": {"error": type(exc).__name__}})
            raise ProviderError("Couldn't reach the transcription service.") from None

    async def transcribe_segment(
        self, pcm16: bytes, *, sample_rate: int = 24000, prompt: str = ""
    ) -> str:
        """Per-utterance fallback: one finished speech segment sent as a file."""
        if not self.api_key:
            raise ProviderNotConfigured("The Deepgram key is not configured on the server.")
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(sample_rate)
            w.writeframes(pcm16)
        terms = keyterms_from_prompt(prompt)
        name = "keyterm" if self.model.startswith("nova-3") else "keywords"
        params: list[tuple[str, str | int | float | bool | None]] = [
            ("model", self.model),
            ("language", self.language),
            ("punctuate", "true"),
            ("smart_format", "true"),
            *[(name, t) for t in terms],
        ]
        client = self._http or httpx.AsyncClient(timeout=20)
        try:
            resp = await client.post(
                f"{self._api_base}/v1/listen",
                params=params,
                headers={**self._headers(), "Content-Type": "audio/wav"},
                content=buf.getvalue(),
            )
        except httpx.HTTPError as exc:
            log.warning(
                "segment transcription failed", extra={"fields": {"error": type(exc).__name__}}
            )
            raise ProviderError("Couldn't reach the transcription service.") from None
        finally:
            if self._http is None:
                await client.aclose()
        if resp.status_code >= 400:
            log.warning(
                "segment transcription refused", extra={"fields": {"status": resp.status_code}}
            )
            raise ProviderError("The transcription service couldn't transcribe that.")
        try:
            alt = resp.json()["results"]["channels"][0]["alternatives"][0]
            return str(alt.get("transcript", "")).strip()
        except (ValueError, KeyError, IndexError, TypeError):
            raise ProviderError(
                "The transcription service returned an unreadable answer."
            ) from None


# --------------------------------------------------------------- main with an automatic backup


class _FallbackStream:
    """A live stream that starts on the main provider and moves to the backup by itself if the main
    one drops or errors, replaying the audio of the sentence in progress so nothing is lost."""

    def __init__(
        self,
        current: SttStream,
        secondary: SttProvider,
        *,
        sample_rate: int,
        prompt: str,
        replay_seconds: float,
        on_switch: Callable[[], None],
    ) -> None:
        self._current = current
        self._secondary = secondary
        self._rate = sample_rate
        self._prompt = prompt
        self._cap = int(replay_seconds * sample_rate * 2)
        self._buf: deque[bytes] = deque()
        self._buf_bytes = 0
        self._lock = asyncio.Lock()
        self.on_backup = False
        self._on_switch = on_switch

    def _remember(self, data: bytes) -> None:
        self._buf.append(data)
        self._buf_bytes += len(data)
        while self._buf_bytes > self._cap and len(self._buf) > 1:
            self._buf_bytes -= len(self._buf.popleft())

    async def _switch(self) -> bool:
        async with self._lock:
            if self.on_backup:
                return True  # another task already moved us
            try:
                fresh = await self._secondary.open_stream(
                    sample_rate=self._rate, prompt=self._prompt
                )
            except (ProviderError, ProviderNotConfigured):
                return False
            old, self._current = self._current, fresh
            self.on_backup = True
            self._on_switch()
            with contextlib.suppress(Exception):
                await old.close()
            for chunk in list(self._buf):  # the sentence in progress, heard again by the backup
                with contextlib.suppress(Exception):
                    await fresh.send_audio(chunk)
            return True

    async def send_audio(self, pcm16: bytes) -> None:
        self._remember(pcm16)
        if self.on_backup:
            await self._current.send_audio(pcm16)
            return
        try:
            await self._current.send_audio(pcm16)
        except Exception:
            if not await self._switch():
                raise

    async def events(self) -> AsyncIterator[SttEvent]:
        while True:
            stream = self._current
            switched = False
            async for ev in stream.events():
                if ev.kind == "final":
                    self._buf.clear()  # nothing of a finished sentence needs replaying
                    self._buf_bytes = 0
                if ev.kind == "error" and not self.on_backup and await self._switch():
                    switched = True
                    break
                yield ev
                if ev.kind == "error":
                    return
            if switched or self._current is not stream:
                continue  # carry on with the backup's events
            return

    async def close(self) -> None:
        with contextlib.suppress(Exception):
            await self._current.close()


class FallbackStt:
    """Deepgram first, OpenAI behind it. A connection that cannot be opened goes to the backup at
    once (and the main one is not tried again for a minute); one that drops mid-interview moves to
    the backup without the person doing anything."""

    def __init__(
        self,
        primary: SttProvider,
        secondary: SttProvider,
        *,
        rest_seconds: float = 60.0,
        replay_seconds: float = 4.0,
        on_switch: Callable[[], None] | None = None,
    ) -> None:
        self.primary = primary
        self.secondary = secondary
        self._rest = rest_seconds
        self._replay = replay_seconds
        self._down_until = 0.0
        self._note = on_switch or (lambda: None)

    def _fell_back(self) -> None:
        self._down_until = time.monotonic() + self._rest
        self._note()

    async def open_stream(self, *, sample_rate: int = 24000, prompt: str = "") -> SttStream:
        if time.monotonic() >= self._down_until:
            try:
                stream = await self.primary.open_stream(sample_rate=sample_rate, prompt=prompt)
                return _FallbackStream(
                    stream,
                    self.secondary,
                    sample_rate=sample_rate,
                    prompt=prompt,
                    replay_seconds=self._replay,
                    on_switch=self._fell_back,
                )
            except (ProviderError, ProviderNotConfigured):
                self._fell_back()
        return await self.secondary.open_stream(sample_rate=sample_rate, prompt=prompt)

    async def transcribe_segment(
        self, pcm16: bytes, *, sample_rate: int = 24000, prompt: str = ""
    ) -> str:
        if time.monotonic() >= self._down_until:
            try:
                return await self.primary.transcribe_segment(
                    pcm16, sample_rate=sample_rate, prompt=prompt
                )
            except (ProviderError, ProviderNotConfigured):
                self._fell_back()
        return await self.secondary.transcribe_segment(
            pcm16, sample_rate=sample_rate, prompt=prompt
        )
