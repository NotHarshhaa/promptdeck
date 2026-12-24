import asyncio
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app import limits as limits_module
from app import main, providers
from app.limits import LimitReached, Limits, UsageMeter

client = TestClient(main.app, base_url="http://localhost:8000")
UNLIMITED = {"daily_runs": 0, "daily_tokens": 0, "runs_per_minute": 0, "max_output_tokens": 0, "max_input_tokens": 0}
HELLO = [{"role": "user", "content": "hello"}]


@pytest.fixture
def calls(monkeypatch):
    made = []

    async def fake_completion(**parameters):
        made.append(parameters)
        prompt = parameters["messages"][-1]["content"]
        if prompt == "rejected":
            error = RuntimeError("bad request")
            error.status_code = 400
            raise error
        if prompt == "server error":
            raise RuntimeError("connection lost")

        async def stream():
            delta = SimpleNamespace(content="Paris")
            yield SimpleNamespace(choices=[SimpleNamespace(delta=delta, finish_reason=None)], usage=None)
            yield SimpleNamespace(
                choices=[SimpleNamespace(delta=SimpleNamespace(content=None), finish_reason="stop")],
                usage=SimpleNamespace(prompt_tokens=10, completion_tokens=5),
            )

        return stream()

    monkeypatch.setattr(providers.litellm, "acompletion", fake_completion)
    return made


@pytest.fixture
def limit(monkeypatch):
    def apply(**values):
        with main.db_connection() as connection:
            connection.execute("DELETE FROM usage_ledger")
        meter = UsageMeter(main.db_connection, Limits(**{**UNLIMITED, **values}))
        monkeypatch.setattr(main, "meter", meter)
        return meter

    return apply


def chat(prompt="hello", max_tokens=100, **values):
    body = {"provider": "openai", "model": "gpt-test", "prompt": prompt, "max_tokens": max_tokens, **values}
    return client.post("/api/chat/stream", json=body)


def compare():
    targets = [{"provider": "openai", "model": "a"}, {"provider": "openai", "model": "b"}]
    return client.post("/api/comparisons", json={"prompt": "hello", "max_tokens": 100, "targets": targets})


def make_suite(cases):
    case = {"input": "x", "assertions": [{"type": "contains", "value": "Paris"}]}
    body = {"title": "Suite", "prompt_template": "{{input}}", "cases": [{**case, "name": str(n)} for n in range(cases)]}
    return client.post("/api/test-suites", json=body).json()["id"]


def run_suite(suite_id):
    body = {"provider": "openai", "model": "gpt-test", "max_tokens": 100}
    return client.post(f"/api/test-suites/{suite_id}/runs", json=body)


def test_daily_runs_cover_chat_comparisons_and_suites(limit, calls):
    suite_id = make_suite(3)
    limit(daily_runs=6)
    assert chat().status_code == 200
    assert compare().status_code == 201
    assert run_suite(suite_id).status_code == 201
    assert len(calls) == 6

    conversations = len(client.get("/api/conversations").json())
    for refused in (chat(), compare(), run_suite(suite_id)):
        assert refused.status_code == 429
        assert "Daily run limit" in refused.json()["detail"]
        assert int(refused.headers["retry-after"]) > 0
    assert len(calls) == 6
    assert len(client.get("/api/conversations").json()) == conversations


def test_a_group_that_does_not_fit_runs_nothing(limit, calls):
    suite_id = make_suite(3)
    meter = limit(daily_runs=2)
    assert run_suite(suite_id).status_code == 429
    assert calls == []
    assert meter.today() == (0, 0)


def test_daily_tokens_reserve_the_worst_case_then_settle(limit, calls):
    meter = limit(daily_tokens=300)
    assert chat(max_tokens=400).status_code == 429
    assert calls == []
    assert chat(max_tokens=100).status_code == 200
    assert meter.today() == (1, 15)


def test_deleting_history_does_not_give_usage_back(limit, calls):
    limit(daily_runs=1)
    assert chat().status_code == 200
    for conversation in client.get("/api/conversations").json():
        client.delete(f"/api/conversations/{conversation['id']}")
    assert chat().status_code == 429


def test_failures_only_release_what_the_provider_refused(limit, calls):
    meter = limit()
    chat("rejected")
    assert meter.today() == (1, 0)
    chat("server error")
    assert meter.today()[1] > 100


def test_a_stopped_run_keeps_its_reservation(limit, calls):
    meter = limit()
    [reservation] = meter.reserve([("openai", "m", HELLO)], 500)
    before = meter.today()

    async def stop_early():
        source = meter.stream(
            reservation, providers.PROVIDER_BY_ID["openai"], "m", HELLO, 500, None, providers.RunUsage()
        )
        await anext(source)
        await source.aclose()

    asyncio.run(stop_early())
    assert meter.today() == before
    assert before[1] > 500


def test_simultaneous_requests_cannot_pass_the_limit_together(limit):
    meter = limit(daily_runs=5)

    def attempt(_):
        try:
            return bool(meter.reserve([("openai", "m", HELLO)], 10))
        except LimitReached:
            return False

    with ThreadPoolExecutor(20) as pool:
        assert sum(pool.map(attempt, range(40))) == 5


def test_runs_per_minute_recovers(limit, calls, monkeypatch):
    limit(runs_per_minute=2)
    assert [chat().status_code for _ in range(3)] == [200, 200, 429]
    later = limits_module.time.time() + 61
    monkeypatch.setattr(limits_module.time, "time", lambda: later)
    assert chat().status_code == 200


def test_a_new_day_starts_from_zero(limit, calls, monkeypatch):
    limit(daily_runs=1)
    assert [chat().status_code for _ in range(2)] == [200, 429]
    monkeypatch.setattr(limits_module, "_today", lambda: "2999-01-01")
    assert chat().status_code == 200


def test_one_run_is_capped_in_both_directions(limit, calls):
    limit(max_output_tokens=50, max_input_tokens=100)
    assert chat(max_tokens=64_000).status_code == 200
    assert calls[0]["max_completion_tokens"] == 50
    for refused in (chat("x" * 400), chat("日" * 120), chat(system_prompt="x" * 400)):
        assert refused.status_code == 413
    assert len(calls) == 1


def test_only_allowed_models_run_and_are_listed(limit, calls, monkeypatch):
    async def fake_discover(spec, refresh=False):
        return ["gpt-expensive", "gpt-test"]

    monkeypatch.setattr(main, "discover_models", fake_discover)
    limit(allowed_models=frozenset({"openai/gpt-test"}))
    assert chat().status_code == 200
    assert chat(model="gpt-expensive").status_code == 403
    assert chat(provider="anthropic", model="gpt-test").status_code == 403
    assert compare().status_code == 403
    assert len(calls) == 1
    listed = client.get("/api/providers/openai/models").json()
    assert (listed["models"], listed["default_model"]) == (["gpt-test"], "gpt-test")
    assert client.get("/api/providers/anthropic/models").json()["models"] == []


def test_limits_are_on_by_default_and_typos_stop_startup(monkeypatch):
    for name in ("DAILY_RUNS", "DAILY_TOKENS", "RUNS_PER_MINUTE", "MAX_OUTPUT_TOKENS", "MAX_INPUT_TOKENS"):
        monkeypatch.delenv(f"PROMPTDECK_{name}")
    assert Limits.from_environment() == Limits()
    assert all(value > 0 for value in (Limits().daily_runs, Limits().daily_tokens, Limits().runs_per_minute))
    for bad in ("lots", "-5", "1.5"):
        monkeypatch.setenv("PROMPTDECK_DAILY_RUNS", bad)
        with pytest.raises(ValueError, match="PROMPTDECK_DAILY_RUNS"):
            Limits.from_environment()


def test_usage_is_reported(limit, calls):
    limit(daily_runs=9, daily_tokens=5000, max_output_tokens=2048)
    chat()
    usage = client.get("/api/usage").json()
    assert (usage["runs"], usage["daily_runs"], usage["tokens"], usage["daily_tokens"]) == (1, 9, 15, 5000)
    assert usage["max_output_tokens"] == 2048
