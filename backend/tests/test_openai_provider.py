import json
from types import SimpleNamespace

import openai
import pytest

from app.adapters.interfaces import ProviderError, ProviderNotConfigured
from app.adapters.openai_provider import (
    OpenAILlm,
    OpenAISearch,
    UnconfiguredProvider,
    make_client,
    parse_search_response,
)

SEARCH_RESPONSE = {
    "output": [
        {"type": "web_search_call", "id": "ws_1", "status": "completed"},
        {
            "type": "message",
            "content": [
                {
                    "type": "output_text",
                    "text": "Acme raised a Series B in May 2026. It sells point-of-sale software.",
                    "annotations": [
                        {
                            "type": "url_citation",
                            "url": "https://news.example.com/acme#:~:text=Series",
                            "title": "Acme raises Series B",
                            "start_index": 0,
                            "end_index": 36,
                        },
                        {
                            "type": "url_citation",
                            "url": "https://news.example.com/acme",
                            "title": "duplicate",
                            "start_index": 0,
                            "end_index": 5,
                        },
                        {
                            "type": "url_citation",
                            "url": "https://acme.com/products",
                            "title": "Acme products",
                            "start_index": 37,
                            "end_index": 70,
                        },
                        {"type": "file_citation", "file_id": "f1"},
                    ],
                }
            ],
        },
    ],
    "usage": {"total_tokens": 1234},
}


def test_parse_search_response_dedupes_urls_and_keeps_only_url_citations():
    out = parse_search_response(SEARCH_RESPONSE)
    assert [r.url for r in out.results] == [
        "https://news.example.com/acme",
        "https://acme.com/products",
    ]
    assert out.results[0].title == "Acme raises Series B"
    assert "Series B" in out.results[0].snippet
    assert out.tokens == 1234


def test_parse_search_response_handles_empty_and_odd_shapes():
    assert parse_search_response({}).results == []
    assert parse_search_response({"output": [{"type": "message", "content": [{}]}]}).results == []


def test_missing_key_raises_a_clear_error():
    with pytest.raises(ProviderNotConfigured):
        make_client("")


class FakeResponses:
    def __init__(self, result=None, error=None):
        self.result, self.error, self.kwargs = result, error, None

    async def create(self, **kwargs):
        self.kwargs = kwargs
        if self.error:
            raise self.error
        return self.result


def fake_client(**kw):
    return SimpleNamespace(responses=FakeResponses(**kw))


async def test_generate_json_sends_the_schema_and_returns_text():
    result = SimpleNamespace(output_text='{"a": 1}', usage=SimpleNamespace(total_tokens=5))
    client = fake_client(result=result)
    llm = OpenAILlm(client, answer_model="a", research_model="r")
    out = await llm.generate_json(system="sys", user="usr", schema={"type": "object"})
    assert json.loads(out) == {"a": 1}
    sent = client.responses.kwargs
    assert sent["model"] == "r" and sent["instructions"] == "sys" and sent["input"] == "usr"
    assert sent["text"]["format"]["schema"] == {"type": "object"}


async def test_search_requests_the_web_search_tool_and_domain_filter():
    result = SimpleNamespace(model_dump_json=lambda: json.dumps(SEARCH_RESPONSE))
    client = fake_client(result=result)
    out = await OpenAISearch(client, model="m").search("acme news", allowed_domains=["acme.com"])
    sent = client.responses.kwargs
    assert sent["tools"] == [
        {
            "type": "web_search",
            "search_context_size": "low",  # the cheapest, quickest amount of page text
            "filters": {"allowed_domains": ["acme.com"]},
        }
    ]
    assert "acme news" in sent["input"]
    assert len(out.results) == 2


@pytest.fixture(autouse=True)
def not_busy(monkeypatch):
    from app.adapters import openai_provider

    monkeypatch.setattr(openai_provider, "_busy_until", 0.0)


async def test_after_a_refusal_for_being_busy_calls_fail_at_once_for_a_while():
    client = fake_client(error=_status_error(openai.RateLimitError))
    llm = OpenAILlm(client, answer_model="a", research_model="r")
    with pytest.raises(ProviderError):
        await llm.generate_json(system="s", user="u", schema={})
    calls = len(client.responses.calls) if hasattr(client.responses, "calls") else None
    with pytest.raises(ProviderError) as e:
        await llm.generate_json(system="s", user="u", schema={})
    assert "busy" in e.value.message
    if calls is not None:
        assert len(client.responses.calls) == calls  # the service was not asked again


def _status_error(cls):
    import httpx

    req = httpx.Request("POST", "https://api.openai.com/v1/responses")
    return cls("secret request detail", response=httpx.Response(429, request=req), body=None)


@pytest.mark.parametrize(
    "exc,expected",
    [
        (_status_error(openai.RateLimitError), "busy"),
        (_status_error(openai.AuthenticationError), "rejected"),
        (openai.APITimeoutError(request=None), "reach"),
    ],
)
async def test_sdk_errors_become_plain_messages_without_leaking_details(exc, expected):
    llm = OpenAILlm(fake_client(error=exc), answer_model="a", research_model="r")
    with pytest.raises(ProviderError) as e:
        await llm.generate_json(system="s", user="u", schema={})
    assert expected in e.value.message
    assert "secret request detail" not in e.value.message


async def test_unconfigured_provider_fails_clearly():
    p = UnconfiguredProvider()
    with pytest.raises(ProviderNotConfigured):
        await p.generate_json(system="", user="", schema={})
    with pytest.raises(ProviderNotConfigured):
        await p.search("x")


class _Stream:
    def __init__(self):
        self.events = [
            SimpleNamespace(type="response.output_text.delta", delta="Hi"),
            SimpleNamespace(
                type="response.completed",
                response=SimpleNamespace(usage=SimpleNamespace(input_tokens=5, output_tokens=2)),
            ),
        ]

    def __aiter__(self):
        async def gen():
            for e in self.events:
                yield e

        return gen()


async def test_a_live_answer_shares_a_cached_start_and_is_capped_in_length():
    client = fake_client(result=_Stream())
    llm = OpenAILlm(client, answer_model="a", research_model="r")
    got = [
        d async for d in llm.stream_text(system="s", user="u", cache_key="live-1", max_tokens=450)
    ]
    assert [d.text for d in got if d.text] == ["Hi"] and got[-1].done
    sent = client.responses.kwargs
    assert sent["prompt_cache_key"] == "live-1" and sent["max_output_tokens"] == 450
    assert sent["model"] == "a" and sent["stream"] is True

    client = fake_client(result=_Stream())
    llm = OpenAILlm(client, answer_model="a", research_model="r")
    [d async for d in llm.stream_text(system="s", user="u")]
    assert "prompt_cache_key" not in client.responses.kwargs
    assert "max_output_tokens" not in client.responses.kwargs


def _not_found():
    req = SimpleNamespace(method="POST", url="https://api.openai.com/v1/responses")
    resp = SimpleNamespace(status_code=404, request=req, headers={})
    return openai.NotFoundError(
        "model", response=resp, body={"code": "model_not_found", "message": "no"}
    )


class _PerModel:
    """Answers for the models it knows and says 'not found' for the rest."""

    def __init__(self, known, result):
        self.known, self.result, self.models = known, result, []

    async def create(self, **kwargs):
        self.models.append(kwargs["model"])
        if kwargs["model"] not in self.known:
            raise _not_found()
        return self.result


@pytest.fixture
def clean_models(monkeypatch):
    from app.adapters import openai_provider

    monkeypatch.setattr(openai_provider, "_missing_models", set())


async def test_a_cheaper_model_the_account_lacks_is_set_aside_and_the_main_one_used(clean_models):
    result = SimpleNamespace(output_text="{}", usage=SimpleNamespace(total_tokens=1))
    client = SimpleNamespace(responses=_PerModel({"main"}, result))
    llm = OpenAILlm(client, answer_model="main", research_model="light-missing")
    assert await llm.generate_json(system="s", user="u", schema={}) == "{}"
    assert client.responses.models == ["light-missing", "main"]  # one failed call, then the main
    await llm.generate_json(system="s", user="u", schema={})
    assert client.responses.models[2:] == ["main"]  # remembered: no second failed call


async def test_a_missing_live_answer_fallback_model_uses_the_answer_model(clean_models):
    client = SimpleNamespace(responses=_PerModel({"main"}, _Stream()))
    llm = OpenAILlm(client, answer_model="main", research_model="main")
    got = [d async for d in llm.stream_text(system="s", user="u", model="fallback-missing")]
    assert [d.text for d in got if d.text] == ["Hi"]
    assert client.responses.models == ["fallback-missing", "main"]


async def test_the_search_call_also_falls_back(clean_models):
    result = SimpleNamespace(model_dump_json=lambda: json.dumps(SEARCH_RESPONSE))
    client = SimpleNamespace(responses=_PerModel({"main"}, result))
    out = await OpenAISearch(client, model="light-missing", fallback_model="main").search("acme")
    assert len(out.results) == 2 and client.responses.models == ["light-missing", "main"]


async def test_the_main_model_missing_is_a_plain_error_not_a_loop(clean_models):
    client = SimpleNamespace(responses=_PerModel(set(), None))
    llm = OpenAILlm(client, answer_model="main", research_model="main")
    with pytest.raises(ProviderError):
        await llm.generate_json(system="s", user="u", schema={})
    assert client.responses.models == ["main"]
