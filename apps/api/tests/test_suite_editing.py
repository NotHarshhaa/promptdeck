from fastapi.testclient import TestClient

from app import main
from tests.test_api import chunk, providers

client = TestClient(main.app, base_url="http://localhost:8000")


def case(name, text="hi", expected="ok", **extra):
    return {"name": name, "input": text, "assertions": [{"type": "contains", "value": expected}], **extra}


def suite_body(*cases):
    return {"title": "Suite", "description": "", "prompt_template": "{{input}}", "system_prompt": "", "cases": list(cases)}


def create(*cases):
    return client.post("/api/test-suites", json=suite_body(*cases)).json()


def save(suite, *cases):
    return client.put(f"/api/test-suites/{suite['id']}", json=suite_body(*cases))


def test_cases_can_be_renamed_reordered_added_and_removed():
    suite = create(case("a", "1"), case("b", "2"), case("c", "3"))
    a, b, _ = [item["id"] for item in suite["cases"]]
    saved = save(suite, case("b", "2", id=b), case("new", "4"), case("renamed", "1", id=a)).json()
    assert [item["name"] for item in saved["cases"]] == ["b", "new", "renamed"]
    assert (saved["cases"][0]["id"], saved["cases"][2]["id"]) == (b, a)


def test_editing_keeps_past_runs_and_gives_changed_cases_a_new_id(monkeypatch):
    async def fake_completion(**_):
        async def stream():
            yield chunk("ok", "stop")

        return stream()

    monkeypatch.setattr(providers.litellm, "acompletion", fake_completion)
    suite = create(case("kept", "1"), case("changed", "2"), case("removed", "3"))
    kept, changed, _ = [item["id"] for item in suite["cases"]]
    assert client.post(f"/api/test-suites/{suite['id']}/runs", json={"provider": "openai", "model": "m"}).status_code == 201

    saved = save(suite, case("kept", "1", id=kept), case("changed", "2", expected="other", id=changed)).json()
    assert saved["cases"][0]["id"] == kept
    assert saved["cases"][1]["id"] != changed
    assert len(saved["cases"]) == 2
    assert [item["case_name"] for item in saved["runs"][0]["case_runs"]] == ["kept", "changed", "removed"]

    # Only the cases still in the suite run again, and deleting the suite clears the hidden ones too.
    run = client.post(f"/api/test-suites/{suite['id']}/runs", json={"provider": "openai", "model": "m"}).json()
    assert [item["passed"] for item in run["case_runs"]] == [True, False]
    assert client.delete(f"/api/test-suites/{suite['id']}").status_code == 204
    with main.db_connection() as connection:
        assert connection.execute("SELECT COUNT(*) FROM test_cases WHERE suite_id = ?", (suite["id"],)).fetchone()[0] == 0


def test_a_case_from_another_suite_is_copied_not_moved():
    first, second = create(case("a")), create(case("b"))
    saved = save(second, case("a", id=first["cases"][0]["id"])).json()
    assert saved["cases"][0]["id"] != first["cases"][0]["id"]
    assert len(client.get(f"/api/test-suites/{first['id']}").json()["cases"]) == 1


def test_editing_rejects_missing_suites_and_empty_ones():
    assert client.put("/api/test-suites/missing", json=suite_body(case("a"))).status_code == 404
    assert save(create(case("a"))).status_code == 422


def test_older_databases_gain_the_new_columns():
    suite = create(case("a"))
    with main.db_connection() as connection:
        connection.execute("ALTER TABLE test_cases DROP COLUMN position")
        connection.execute("ALTER TABLE test_cases DROP COLUMN removed")
    main.initialize_quality_database()
    assert [item["name"] for item in client.get(f"/api/test-suites/{suite['id']}").json()["cases"]] == ["a"]
