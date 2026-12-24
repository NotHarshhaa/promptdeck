import sqlite3
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app import main
from tests.test_api import chunk, providers

client = TestClient(main.app, base_url="http://localhost:8000")


@pytest.fixture
def sent(monkeypatch):
    calls = []

    async def fake_completion(**parameters):
        calls.append(parameters["messages"])
        prompt = parameters["messages"][-1]["content"]

        async def stream():
            if prompt == "fail":
                raise RuntimeError("provider exploded")
            yield chunk(f"reply {len(calls)}", "stop")

        return stream()

    monkeypatch.setattr(providers.litellm, "acompletion", fake_completion)
    return calls


def chat(prompt, conversation_id=None, replace=None):
    body = {"provider": "openai", "model": "m", "prompt": prompt, "system_prompt": "", "conversation_id": conversation_id}
    return client.post("/api/chat/stream", json={**body, "replace_message_id": replace})


def newest_id():
    with main.db_connection() as connection:
        return connection.execute("SELECT id FROM conversations ORDER BY rowid DESC").fetchone()[0]


def turns(conversation_id):
    messages = client.get(f"/api/conversations/{conversation_id}").json()["messages"]
    return [message for message in messages if message["role"] != "system"]


def test_replacing_the_last_turn(sent):
    chat("first")
    run = newest_id()
    chat("second", run)
    last_prompt = turns(run)[2]["id"]
    response = chat("second, edited", run, last_prompt)
    assert '"prompt_id"' in response.text
    assert [message["content"] for message in turns(run)] == ["first", "reply 1", "second, edited", "reply 3"]
    # The model must not see the turn that was replaced.
    assert [message["content"] for message in sent[-1]] == ["first", "reply 1", "second, edited"]


def test_a_failed_replacement_keeps_the_old_reply(sent):
    chat("first")
    run = newest_id()
    before = turns(run)
    assert "provider exploded" in chat("fail", run, before[0]["id"]).text
    assert turns(run) == before


def test_only_the_last_turn_can_be_replaced(sent):
    chat("first")
    run = newest_id()
    first_prompt = turns(run)[0]["id"]
    chat("second", run)
    assert chat("again", run, first_prompt).status_code == 409
    assert len(turns(run)) == 4
    assert len(sent) == 2


def test_rename_and_pin(sent):
    chat("older")
    older = newest_id()
    chat("newer")
    updated = client.patch(f"/api/conversations/{older}", json={"title": "  Renamed  "}).json()
    assert (updated["title"], updated["pinned"]) == ("Renamed", False)
    assert client.patch(f"/api/conversations/{older}", json={"pinned": True}).json()["title"] == "Renamed"
    assert client.get("/api/conversations").json()[0]["id"] == older
    assert client.patch(f"/api/conversations/{older}", json={"pinned": False}).json()["pinned"] is False
    assert client.patch(f"/api/conversations/{older}", json={"title": "   "}).status_code == 422
    assert client.patch("/api/conversations/missing", json={"pinned": True}).status_code == 404


def test_existing_databases_gain_the_pinned_column(tmp_path, monkeypatch):
    path = tmp_path / "old.db"
    with sqlite3.connect(path) as connection:
        connection.execute("CREATE TABLE conversations (id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)")
        connection.execute("INSERT INTO conversations VALUES ('a', 'Old run', '2026-01-01T00:00:00+00:00', '2026-01-01T00:00:00+00:00')")
    monkeypatch.setattr(main, "DB_PATH", path)
    main.initialize_database()
    main.initialize_database()
    [run] = client.get("/api/conversations").json()
    assert (run["title"], run["pinned"]) == ("Old run", False)


def test_daily_usage_groups_by_local_day(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "DB_PATH", tmp_path / "usage.db")
    main.initialize_database()
    main.initialize_quality_database()
    monkeypatch.setattr(main, "now", lambda: datetime(2026, 3, 10, 20, 0, tzinfo=UTC))
    run = main.create_conversation_record("usage").id
    rows = [
        ("complete", 100, 0.5, datetime(2026, 3, 10, 19, 0, tzinfo=UTC)),
        ("complete", 10, None, datetime(2026, 3, 10, 1, 0, tzinfo=UTC)),
        ("error", 7, None, datetime(2026, 3, 10, 1, 0, tzinfo=UTC)),
        ("complete", 1000, 1.0, datetime(2026, 3, 10, tzinfo=UTC) - timedelta(days=30)),
    ]
    with main.db_connection() as connection:
        for index, (status, tokens, cost, created) in enumerate(rows):
            connection.execute(
                "INSERT INTO runs VALUES (?, ?, 'openai', 'm', 'live', ?, 2000, ?, 0, ?, 'provider', ?)",
                (str(index), run, status, tokens, cost, created.isoformat()),
            )

    week = client.get("/api/analytics/costs?days=7").json()
    assert (week["total_runs"], week["failed_runs"], week["total_tokens"], week["total_cost_usd"]) == (2, 1, 110, 0.5)
    assert week["average_latency_ms"] == 2000
    assert len(week["daily"]) == 7
    assert week["daily"][-1] == {"day": "2026-03-10", "runs": 2, "failed_runs": 1, "tokens": 110, "total_cost_usd": 0.5}
    assert week["daily"][0]["runs"] == 0

    # In India, 19:00 UTC on the 10th is already the 11th.
    india = client.get("/api/analytics/costs?days=7&utc_offset_minutes=330").json()["daily"]
    assert [(day["day"], day["runs"]) for day in india[-2:]] == [("2026-03-10", 1), ("2026-03-11", 1)]

    everything = client.get("/api/analytics/costs").json()
    assert (everything["total_runs"], everything["daily"]) == (3, [])
    assert client.get("/api/analytics/costs?days=0").status_code == 422
