"""Builds the real providers and the research runner from settings."""

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app import metrics
from app.adapters.deepgram_stt import DeepgramStt, FallbackStt
from app.adapters.fakes import ScriptedAnswerLlm, ScriptedStt
from app.adapters.interfaces import LlmProvider, SttProvider
from app.adapters.openai_provider import OpenAILlm, OpenAISearch, UnconfiguredProvider, make_client
from app.adapters.openai_realtime import OpenAIRealtimeStt, UnconfiguredStt
from app.config import Settings
from app.services.fetcher import Fetcher
from app.workers.research_worker import ResearchRunner


def build_fetcher(settings: Settings) -> Fetcher:
    return Fetcher(
        user_agent=settings.fetch_user_agent,
        timeout=settings.fetch_timeout_seconds,
        max_bytes=settings.fetch_max_bytes,
        max_redirects=settings.fetch_max_redirects,
        host_interval=settings.fetch_host_interval_seconds,
        text_max_chars=settings.source_text_max_chars,
    )


def build_runner(
    settings: Settings, session_factory: async_sessionmaker[AsyncSession]
) -> ResearchRunner:
    key = settings.openai_api_key.get_secret_value()
    llm: OpenAILlm | UnconfiguredProvider
    search: OpenAISearch | UnconfiguredProvider
    if key:
        client = make_client(key)
        llm = OpenAILlm(
            client,
            answer_model=settings.openai_answer_model,
            research_model=settings.openai_research_model,
        )
        search = OpenAISearch(  # it only gathers sources
            client,
            model=settings.openai_light_model,
            fallback_model=settings.openai_research_model,
        )
    else:
        llm = search = UnconfiguredProvider()
    return ResearchRunner(
        session_factory=session_factory,
        fetcher=build_fetcher(settings),
        llm=llm,
        search=search,
        settings=settings,
    )


FAKE_CAPTIONS = [
    "Tell me about a time you led a project under a tight deadline?",
    "Why do you want to work here?",
]


def build_stt(settings: Settings) -> SttProvider:
    """Speech to text. Deepgram is the main transcriber and OpenAI the automatic backup; with only
    one key set, that one is used alone. STT_PROVIDER=deepgram or openai forces one provider."""
    if settings.use_fake_providers:
        return ScriptedStt(FAKE_CAPTIONS, seconds_per_line=2.0, rate=settings.stt_sample_rate)
    mode = (settings.stt_provider or "auto").lower()
    dg_key = settings.deepgram_api_key.get_secret_value()
    oa_key = settings.openai_api_key.get_secret_value()
    deepgram: SttProvider | None = (
        DeepgramStt(
            dg_key,
            model=settings.deepgram_model,
            language=settings.deepgram_language,
            url=settings.deepgram_url,
            api_base=settings.deepgram_api_base,
            endpointing_ms=settings.deepgram_endpointing_ms,
        )
        if dg_key and mode in ("auto", "deepgram")
        else None
    )
    openai: SttProvider | None = (
        OpenAIRealtimeStt(
            oa_key,
            model=settings.openai_stt_model,
            url=settings.openai_realtime_url,
            protocol=settings.openai_realtime_protocol,
            fallback_model=settings.openai_stt_fallback_model,
        )
        if oa_key and mode in ("auto", "openai")
        else None
    )
    if deepgram is not None and openai is not None:
        return FallbackStt(
            deepgram,
            openai,
            on_switch=lambda: metrics.provider_calls.labels("stt", "fallback", "openai").inc(),
        )
    if deepgram is not None:
        return deepgram
    if openai is not None:
        return openai
    return UnconfiguredStt("No transcription key (Deepgram or OpenAI) is set on the server.")


def build_answer_llm(settings: Settings, *, json_model: str | None = None) -> LlmProvider:
    """The model for live answers (`openai_answer_model`) and for structured background jobs, which
    use the cheapest model unless `json_model` names another (the end-of-session scoring does)."""
    if settings.use_fake_providers:
        return ScriptedAnswerLlm()
    key = settings.openai_api_key.get_secret_value()
    if not key:
        return UnconfiguredProvider()
    return OpenAILlm(
        make_client(key),
        answer_model=settings.openai_answer_model,
        research_model=json_model or settings.openai_light_model,
    )
