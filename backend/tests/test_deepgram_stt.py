"""Deepgram as the main transcriber with OpenAI behind it: the live protocol as the adapter assumes it
(tested against a local server that speaks it), how an utterance's pieces are joined, and the
automatic move to the backup when the main provider cannot be opened or drops mid-interview."""

import asyncio
import json
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
import websockets

from app.adapters.deepgram_stt import (
    DeepgramStt,
    FallbackStt,
    ResultParser,
    keyterms_from_prompt,
    listen_url,
)
from app.adapters.interfaces import ProviderError, ProviderNotConfigured, SttEvent
from app.adapters.openai_realtime import OpenAIRealtimeStt, UnconfiguredStt
from app.config import Settings, stt_price_per_minute
from app.services.providers import build_stt
from app.services.vocab import stt_prompt


def result(text, *, final=False, speech_final=False):
    return {
        "type": "Results",
        "is_final": final,
        "speech_final": speech_final,
        "channel": {"alternatives": [{"transcript": text}]},
    }


# ------------------------------------------------------------------------------ the pure parts


def test_the_hint_becomes_key_terms_for_the_role_the_company_and_the_jargon():
    terms = keyterms_from_prompt(stt_prompt("Senior Product Manager", "Acme Payments"))
    assert terms[:2] == ["Senior Product Manager", "Acme Payments"]
    assert "RICE" in terms and "north star metric" in terms
    assert len(terms) <= 40 and len({t.lower() for t in terms}) == len(terms)
    assert keyterms_from_prompt("") == []


def test_the_address_asks_for_linear_pcm_interim_results_and_the_key_terms():
    url = listen_url(
        "wss://api.deepgram.com/v1/listen",
        model="nova-3",
        language="en",
        sample_rate=24000,
        keyterms=["Acme", "RICE"],
        endpointing_ms=500,
    )
    q = parse_qs(urlparse(url).query)
    assert q["encoding"] == ["linear16"] and q["sample_rate"] == ["24000"]
    assert q["interim_results"] == ["true"] and q["endpointing"] == ["500"]
    assert q["keyterm"] == ["Acme", "RICE"] and "keywords" not in q
    old = listen_url("wss://x", model="nova-2", language="en", sample_rate=16000,
                     keyterms=["Acme"], endpointing_ms=300)  # fmt: skip
    assert "keywords=Acme" in old and "keyterm" not in old


def test_the_pieces_of_a_question_are_joined_into_one_final():
    p = ResultParser()
    assert p.parse(result("Tell me about")) == [SttEvent(kind="partial", text="Tell me about")]
    assert p.parse(result("Tell me about a time", final=True)) == [
        SttEvent(kind="partial", text="Tell me about a time")
    ]
    # the next piece is shown after the one already settled
    assert p.parse(result("you led")) == [
        SttEvent(kind="partial", text="Tell me about a time you led")
    ]
    out = p.parse(result("you led a team.", final=True, speech_final=True))
    assert out == [SttEvent(kind="final", text="Tell me about a time you led a team.")]
    assert p.parse(result("Next one", final=True, speech_final=True)) == [
        SttEvent(kind="final", text="Next one")
    ]  # a new question starts clean


def test_the_silence_that_ends_a_question_finishes_it_when_no_end_flag_came():
    p = ResultParser()
    p.parse(result("Why do you want this job?", final=True))
    assert p.parse({"type": "UtteranceEnd"}) == [
        SttEvent(kind="final", text="Why do you want this job?")
    ]
    assert p.parse({"type": "UtteranceEnd"}) == []  # nothing left to finish


def test_an_error_never_leaks_provider_detail_and_other_messages_are_ignored():
    out = ResultParser().parse({"type": "Error", "description": "secret project id"})
    assert out[0].kind == "error" and "secret" not in out[0].message
    assert ResultParser().parse({"type": "Metadata"}) == []
    assert ResultParser().parse({"type": "SpeechStarted"}) == []
    assert ResultParser().parse(result("", final=True)) == []  # silence says nothing


# ------------------------------------------------------------- the live connection, end to end


class FakeDeepgram:
    """A local WebSocket server speaking Deepgram's live protocol as the adapter assumes it."""

    def __init__(self):
        self.audio: list[bytes] = []
        self.control: list[dict] = []
        self.headers = None
        self.path = ""
        self.script: list[dict] = []

    async def handler(self, ws):
        self.headers = ws.request.headers
        self.path = ws.request.path
        async for raw in ws:
            if isinstance(raw, bytes):
                self.audio.append(raw)
                if self.script:
                    await ws.send(json.dumps(self.script.pop(0)))
            else:
                self.control.append(json.loads(raw))


@pytest.fixture
async def server():
    fake = FakeDeepgram()
    async with websockets.serve(fake.handler, "127.0.0.1", 0) as srv:
        fake.url = f"ws://127.0.0.1:{srv.sockets[0].getsockname()[1]}"
        yield fake


async def test_audio_goes_as_binary_frames_with_the_token_and_captions_come_back(server):
    server.script = [
        result("Why"),
        result("Why Acme?", final=True, speech_final=True),
    ]
    stt = DeepgramStt("dg-test", url=server.url)
    stream = await stt.open_stream(sample_rate=24000, prompt=stt_prompt("Product Manager", "Acme"))
    await stream.send_audio(b"\x01\x02" * 100)
    await stream.send_audio(b"\x03\x04" * 100)
    got = []
    async for ev in stream.events():
        got.append((ev.kind, ev.text))
        if ev.kind == "final":
            break
    await stream.close()
    assert got == [("partial", "Why"), ("final", "Why Acme?")]
    assert server.audio[0] == b"\x01\x02" * 100
    assert server.headers["Authorization"] == "Token dg-test"
    q = parse_qs(urlparse(server.path).query)
    assert q["model"] == ["nova-3"] and "Acme" in q["keyterm"]
    await asyncio.sleep(0.05)
    assert {"type": "CloseStream"} in server.control


async def test_a_quiet_moment_is_kept_alive(server, monkeypatch):
    import app.adapters.deepgram_stt as dg

    monkeypatch.setattr(dg, "KEEPALIVE_SECONDS", 0.05)
    stream = await DeepgramStt("k", url=server.url).open_stream()
    await asyncio.sleep(0.3)
    await stream.close()
    assert {"type": "KeepAlive"} in server.control


async def test_a_dropped_connection_becomes_an_error_event_then_ends(server):
    stream = await DeepgramStt("k", url=server.url).open_stream()
    await stream._ws.close()
    assert [ev.kind async for ev in stream.events()] == ["error"]
    await stream.close()


async def test_connect_failure_is_a_plain_error_and_a_missing_key_is_said_clearly():
    with pytest.raises(ProviderError) as e:
        await DeepgramStt("k", url="ws://127.0.0.1:1").open_stream()
    assert "127.0.0.1" not in e.value.message
    with pytest.raises(ProviderNotConfigured):
        await DeepgramStt("").open_stream()


# ------------------------------------------------------------------ a finished sentence as a file


def _client(handler):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


async def test_a_segment_is_sent_as_a_wav_with_the_token_and_the_transcript_is_read():
    seen = {}

    def handler(req: httpx.Request) -> httpx.Response:
        seen["auth"], seen["body"] = req.headers["authorization"], req.content[:4]
        seen["q"] = dict(req.url.params)
        return httpx.Response(
            200,
            json={"results": {"channels": [{"alternatives": [{"transcript": " Hello there. "}]}]}},
        )

    stt = DeepgramStt("dg-test", http=_client(handler))
    assert await stt.transcribe_segment(b"\x00\x01" * 400, sample_rate=24000) == "Hello there."
    assert seen["auth"] == "Token dg-test" and seen["body"] == b"RIFF"
    assert seen["q"]["model"] == "nova-3"


async def test_a_refused_or_unreadable_segment_is_a_plain_error():
    refused = DeepgramStt("k", http=_client(lambda r: httpx.Response(402, text="secret account")))
    with pytest.raises(ProviderError) as e:
        await refused.transcribe_segment(b"\x00\x00" * 10)
    assert "secret" not in e.value.message
    odd = DeepgramStt("k", http=_client(lambda r: httpx.Response(200, json={"x": 1})))
    with pytest.raises(ProviderError):
        await odd.transcribe_segment(b"\x00\x00" * 10)


# ------------------------------------------------------------- main with OpenAI as the backup


class Stream:
    def __init__(self, events=None, fail_send_after=None):
        self.sent: list[bytes] = []
        self.closed = False
        self._events = asyncio.Queue()
        for e in events or []:
            self._events.put_nowait(e)
        self.fail_send_after = fail_send_after

    async def send_audio(self, pcm16):
        if self.fail_send_after is not None and len(self.sent) >= self.fail_send_after:
            raise ConnectionError("gone")
        self.sent.append(pcm16)

    async def events(self):
        while True:
            e = await self._events.get()
            if e is None:
                return
            yield e

    async def close(self):
        self.closed = True


class Provider:
    def __init__(self, stream=None, fail=None, segment="text"):
        self.stream, self.fail, self.segment = stream, fail, segment
        self.opened = 0
        self.segments = 0

    async def open_stream(self, *, sample_rate=24000, prompt=""):
        self.opened += 1
        if self.fail:
            raise self.fail
        return self.stream

    async def transcribe_segment(self, pcm16, *, sample_rate=24000, prompt=""):
        self.segments += 1
        if self.fail:
            raise self.fail
        return self.segment


async def test_the_main_provider_is_used_when_it_works():
    main, backup = Provider(Stream()), Provider(Stream())
    stream = await FallbackStt(main, backup).open_stream()
    await stream.send_audio(b"ab")
    assert main.stream.sent == [b"ab"] and backup.opened == 0


async def test_when_the_main_cannot_be_opened_the_backup_takes_over_and_the_main_rests():
    backup = Provider(Stream())
    noted = []
    fb = FallbackStt(
        Provider(fail=ProviderError("down")), backup, on_switch=lambda: noted.append(1)
    )
    first = await fb.open_stream()
    assert first is backup.stream and noted == [1]
    again = await fb.open_stream()  # the main is not tried again straight away
    assert again is backup.stream and fb.primary.opened == 1


async def test_a_main_that_is_not_set_up_goes_to_the_backup_and_both_missing_is_an_error():
    backup = Provider(Stream())
    fb = FallbackStt(Provider(fail=ProviderNotConfigured("no key")), backup)
    assert await fb.open_stream() is backup.stream
    both = FallbackStt(
        Provider(fail=ProviderNotConfigured("a")), Provider(fail=ProviderNotConfigured("b"))
    )
    with pytest.raises(ProviderNotConfigured):
        await both.open_stream()


async def test_a_connection_that_drops_mid_interview_moves_to_the_backup_and_replays_the_sentence():
    main = Provider(Stream(fail_send_after=2))
    backup = Provider(Stream(events=[SttEvent(kind="final", text="From the backup.")]))
    stream = await FallbackStt(main, backup).open_stream()
    for chunk in (b"1", b"2", b"3"):  # the third send fails on the main
        await stream.send_audio(chunk)
    assert main.stream.closed
    assert backup.stream.sent == [b"1", b"2", b"3"]  # the sentence in progress, heard again
    await stream.send_audio(b"4")
    assert backup.stream.sent[-1] == b"4" and main.stream.sent == [b"1", b"2"]


async def test_an_error_event_from_the_main_continues_on_the_backups_events():
    main = Provider(Stream(events=[SttEvent(kind="partial", text="Tell"),
                                   SttEvent(kind="error", message="closed")]))  # fmt: skip
    backup = Provider(Stream(events=[SttEvent(kind="final", text="Tell me more."), None]))
    stream = await FallbackStt(main, backup).open_stream()
    got = []
    async for ev in stream.events():
        got.append((ev.kind, ev.text))
    assert got == [("partial", "Tell"), ("final", "Tell me more.")]  # no error shown to the person


async def test_with_no_backup_left_the_error_reaches_the_screen_as_before():
    main = Provider(Stream(events=[SttEvent(kind="error", message="closed")]))
    stream = await FallbackStt(main, Provider(fail=ProviderError("down"))).open_stream()
    assert [e.kind async for e in stream.events()] == ["error"]


async def test_a_finished_sentence_is_not_replayed_to_the_backup():
    main = Provider(Stream(events=[SttEvent(kind="final", text="One."), None], fail_send_after=2))
    backup = Provider(Stream())
    stream = await FallbackStt(main, backup).open_stream()
    await stream.send_audio(b"1")
    async for ev in stream.events():
        assert ev.kind == "final"
        break
    await stream.send_audio(b"2")
    await stream.send_audio(b"3")  # fails on the main
    assert backup.stream.sent == [b"2", b"3"]  # not b"1": that sentence was finished


async def test_a_segment_falls_back_too():
    fb = FallbackStt(Provider(fail=ProviderError("x")), Provider(segment="from openai"))
    assert await fb.transcribe_segment(b"\x00\x00") == "from openai"
    assert (
        await FallbackStt(Provider(segment="main"), Provider(segment="x")).transcribe_segment(
            b"\x00\x00"
        )
        == "main"
    )


# ------------------------------------------------------------------------- which one is built


def settings(**kw):
    base = {"use_fake_providers": False, "openai_api_key": "", "deepgram_api_key": ""}
    return Settings(**{**base, **kw})


def test_both_keys_mean_deepgram_first_and_openai_behind_it():
    s = build_stt(settings(openai_api_key="sk", deepgram_api_key="dg"))
    assert isinstance(s, FallbackStt)
    assert isinstance(s.primary, DeepgramStt) and isinstance(s.secondary, OpenAIRealtimeStt)


def test_one_key_means_that_provider_alone_and_no_key_says_so():
    assert isinstance(build_stt(settings(deepgram_api_key="dg")), DeepgramStt)
    assert isinstance(build_stt(settings(openai_api_key="sk")), OpenAIRealtimeStt)
    none = build_stt(settings())
    assert isinstance(none, UnconfiguredStt) and "Deepgram or OpenAI" in none.message


def test_a_provider_can_be_forced():
    both = {"openai_api_key": "sk", "deepgram_api_key": "dg"}
    assert isinstance(build_stt(settings(stt_provider="openai", **both)), OpenAIRealtimeStt)
    assert isinstance(build_stt(settings(stt_provider="deepgram", **both)), DeepgramStt)
    assert isinstance(
        build_stt(settings(stt_provider="deepgram", openai_api_key="sk")), UnconfiguredStt
    )


def test_the_cost_view_uses_the_price_of_the_provider_used_first():
    assert stt_price_per_minute(settings(deepgram_api_key="dg")) == 0.0077
    assert stt_price_per_minute(settings(openai_api_key="sk")) == 0.017
    assert stt_price_per_minute(settings(stt_provider="openai", deepgram_api_key="dg")) == 0.017
