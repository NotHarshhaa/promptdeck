import pytest
from fastapi.testclient import TestClient

from app import main

client = TestClient(main.app, base_url="http://localhost:8000")


@pytest.fixture(autouse=True)
def runs():
    with main.db_connection() as connection:
        for table in ("runs", "messages", "conversations"):
            connection.execute(f"DELETE FROM {table}")
        for number in range(5):
            stamp = f"2026-01-0{number + 1}T00:00:00+00:00"
            connection.execute("INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)", (f"r{number}", f"Run {number}", stamp, stamp))
        for role, content in (("system", "secret instruction"), ("user", "Saves 50% of time"), ("assistant", "snake_case it is")):
            connection.execute("INSERT INTO messages (id, conversation_id, role, content, model, created_at) VALUES (?, 'r1', ?, ?, NULL, '2026-01-01')", (role, role, content))


def ids(query=""):
    response = client.get(f"/api/conversations{query}")
    assert response.status_code == 200
    return [run["id"] for run in response.json()]


def test_pages_follow_each_other():
    assert ids() == ["r4", "r3", "r2", "r1", "r0"]
    assert ids("?limit=2") + ids("?limit=2&offset=2") + ids("?limit=2&offset=4") == ids()
    assert client.get("/api/conversations?limit=0").status_code == 422


def test_search_covers_titles_and_messages():
    assert ids("?search=run 3") == ["r3"]
    assert ids("?search=SNAKE_case") == ["r1"]
    assert ids("?search=50%25") == ["r1"]
    # Wildcards are matched as typed, and system instructions are left out.
    assert ids("?search=5%25time") == []
    assert ids("?search=snake-case") == []
    assert ids("?search=secret") == []


def test_list_shows_models_and_tokens():
    columns = "id, conversation_id, provider, model, mode, status, latency_ms, prompt_tokens, completion_tokens, cost_usd, token_source, created_at"
    with main.db_connection() as connection:
        for number, model in enumerate(("b", "a", "b")):
            connection.execute(f"INSERT INTO runs ({columns}) VALUES (?, 'r2', 'openai', ?, 'live', 'complete', 1, 10, 5, NULL, 'provider', '2026-01-01')", (f"run{number}", model))
    run = next(item for item in client.get("/api/conversations").json() if item["id"] == "r2")
    assert (run["models"], run["total_tokens"]) == (["b", "a"], 45)


def test_opened_run_shows_what_each_reply_used_and_its_latest_rating():
    columns = "id, conversation_id, provider, model, mode, status, latency_ms, prompt_tokens, completion_tokens, cost_usd, token_source, created_at"
    with main.db_connection() as connection:
        for name, model, minute, status in (("replaced", "a", 1, "complete"), ("failed", "a", 3, "error"), ("first", "a", 4, "complete"), ("second", "b", 6, "stopped")):
            stamp = f"2026-01-01T00:0{minute}:01+00:00"
            connection.execute(f"INSERT INTO runs ({columns}) VALUES (?, 'r3', 'openai', ?, 'live', ?, 1, 10, 5, NULL, 'provider', ?)", (name, model, status, stamp))
        for name, model, minute in (("m1", "a", 2), ("m2", "b", 6)):
            connection.execute("INSERT INTO messages (id, conversation_id, role, content, model, created_at) VALUES (?, 'r3', 'assistant', 'x', ?, ?)", (name, model, f"2026-01-01T00:0{minute}:00+00:00"))
    for rating in (-1, 1):
        assert client.post("/api/runs/first/feedback", json={"rating": rating}).status_code == 201
    messages = client.get("/api/conversations/r3").json()["messages"]
    assert [(m["metrics"]["id"], m["rating"]) for m in messages] == [("first", 1), ("second", None)]
