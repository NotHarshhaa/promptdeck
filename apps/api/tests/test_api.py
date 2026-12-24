import asyncio
import json
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app import main, providers

client = TestClient(main.app, base_url="http://localhost:8000")


def chunk(content=None, finish_reason=None, usage=None):
    choice = SimpleNamespace(delta=SimpleNamespace(content=content), finish_reason=finish_reason)
    return SimpleNamespace(choices=[choice], usage=usage)


@pytest.fixture
def provider_calls(monkeypatch):
    """Replace the network call and record what would have been sent to the provider."""
    calls = []

    async def fake_completion(**parameters):
        calls.append(parameters)
        prompt = parameters["messages"][-1]["content"]

        async def stream():
            if prompt == "fail":
                raise RuntimeError("provider exploded")
            if prompt == "think forever":
                yield chunk(finish_reason="length")
                return
            yield chunk("reply to ")
            yield chunk(prompt, "stop", SimpleNamespace(prompt_tokens=1000, completion_tokens=100))

        return stream()

    monkeypatch.setattr(providers.litellm, "acompletion", fake_completion)
    return calls


def chat(prompt, **overrides):
    body = {"provider": "anthropic", "model": "claude-opus-5-6", "prompt": prompt, "system_prompt": "Be brief.", **overrides}
    response = client.post("/api/chat/stream", json=body)
    assert response.status_code == 200, response.text
    return [json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")]


def test_follow_up_sends_previous_turns(provider_calls):
    first = chat("one")
    chat("two", conversation_id=first[0]["conversation_id"])
    assert provider_calls[1]["messages"] == [
        {"role": "system", "content": "Be brief."},
        {"role": "user", "content": "one"},
        {"role": "assistant", "content": "reply to one"},
        {"role": "user", "content": "two"},
    ]


def test_failed_turn_is_not_replayed(provider_calls):
    first = chat("fail")
    assert [event["type"] for event in first] == ["start", "error"]
    chat("two", conversation_id=first[0]["conversation_id"])
    assert [message["role"] for message in provider_calls[1]["messages"]] == ["system", "user"]


def test_selected_model_is_the_one_called_and_priced(provider_calls):
    events = chat("hi", model="claude-sonnet-5-6")
    assert provider_calls[0]["model"] == "anthropic/claude-sonnet-5-6"
    metrics = events[-1]["metrics"]
    assert metrics["model"] == "claude-sonnet-5-6"
    assert metrics["token_source"] == "provider"
    assert metrics["cost_usd"] == pytest.approx(0.003)


def test_temperature_is_only_sent_when_chosen(provider_calls):
    chat("hi")
    chat("hi", temperature=0.2)
    assert "temperature" not in provider_calls[0]
    assert provider_calls[1]["temperature"] == 0.2


def test_empty_reply_is_an_error(provider_calls):
    events = chat("think forever")
    assert events[-1]["type"] == "error"
    assert "token limit" in events[-1]["message"]


def test_unconfigured_provider_is_rejected():
    response = client.post("/api/chat/stream", json={"provider": "google", "model": "x", "prompt": "hi"})
    assert response.status_code == 409


def test_stopped_stream_keeps_partial_reply(provider_calls):
    conversation = main.create_conversation_record("stop me")
    request = main.ChatRequest(provider="anthropic", model="claude-opus-5-6", prompt="hi", conversation_id=conversation.id)

    async def stop_after_first_token():
        messages = [{"role": "user", "content": "hi"}]
        [reservation] = main.meter.reserve([("anthropic", request.model, messages)], request.max_tokens)
        stream = main.stream_response(reservation, request, conversation, main.PROVIDER_BY_ID["anthropic"], messages)
        await anext(stream)
        await anext(stream)
        await stream.aclose()

    asyncio.run(stop_after_first_token())
    saved = client.get(f"/api/conversations/{conversation.id}").json()
    assert [message["content"] for message in saved["messages"]] == ["reply to"]
    runs = client.get(f"/api/exports/conversations/{conversation.id}?format=json").json()["runs"]
    assert [run["status"] for run in runs] == ["stopped"]


def test_comparison_accepts_two_models_from_one_provider(provider_calls):
    body = {"prompt": "hi", "targets": [{"provider": "anthropic", "model": "claude-opus-5-6"}, {"provider": "anthropic", "model": "claude-sonnet-5-6"}]}
    results = client.post("/api/comparisons", json=body).json()["results"]
    assert [result["model"] for result in results] == ["claude-opus-5-6", "claude-sonnet-5-6"]
    assert sorted(call["model"] for call in provider_calls) == ["anthropic/claude-opus-5-6", "anthropic/claude-sonnet-5-6"]


def test_suite_run_checks_live_output(provider_calls):
    cases = [
        {"name": "pass", "input": "blue", "assertions": [{"type": "contains", "value": "blue"}]},
        {"name": "miss", "input": "blue", "assertions": [{"type": "contains", "value": "red"}]},
        {"name": "error", "input": "fail", "assertions": [{"type": "contains", "value": "x"}]},
    ]
    suite = client.post("/api/test-suites", json={"title": "s", "prompt_template": "{{input}}", "cases": cases}).json()
    run = client.post(f"/api/test-suites/{suite['id']}/runs", json={"provider": "openai", "model": "gpt-6-luna"}).json()
    assert (run["passed_cases"], run["failed_cases"], run["status"]) == (1, 2, "error")
    assert client.delete(f"/api/test-suites/{suite['id']}").status_code == 204


def test_old_demo_runs_are_excluded_from_metrics():
    conversation = main.create_conversation_record("old")
    before = client.get("/api/metrics/summary").json()["total_runs"]
    with main.db_connection() as connection:
        connection.execute("INSERT INTO runs VALUES ('demo-1', ?, 'openai', 'gpt-4o', 'demo', 'complete', 1, 1, 1, 1.0, 'estimated', 'now')", (conversation.id,))
    assert client.get("/api/metrics/summary").json()["total_runs"] == before


def test_model_parsing_keeps_chat_models_only():
    openai = {"data": [{"id": "gpt-6-luna"}, {"id": "text-embedding-3-small"}, {"id": "gpt-4o-mini-tts"}]}
    google = {"models": [
        {"name": "models/gemini-3.8-flash", "supportedGenerationMethods": ["generateContent"]},
        {"name": "models/other", "supportedGenerationMethods": ["embedContent"]},
    ]}
    assert providers.parse_model_ids("openai", openai) == ["gpt-6-luna"]
    assert providers.parse_model_ids("google", google) == ["gemini-3.8-flash"]


def test_default_model_falls_back_to_an_available_one():
    spec = providers.PROVIDER_BY_ID["openai"]
    assert providers.choose_default_model(spec, ["gpt-6-luna", "gpt-6.2-sol"]) == "gpt-6.2-sol"
    assert providers.choose_default_model(spec, ["gpt-6-luna"]) == "gpt-6-luna"


def test_unknown_price_is_not_invented():
    assert providers.estimate_cost_usd("openai", "no-such-model", 1000, 1000) is None
