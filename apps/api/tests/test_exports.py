import pytest
from fastapi.testclient import TestClient

from app import main

client = TestClient(main.app, base_url="http://localhost:8000")


def save_run(title):
    run_id = str(main.uuid4())
    with main.db_connection() as connection:
        timestamp = main.now_string()
        connection.execute("INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)", (run_id, title, timestamp, timestamp))
    return run_id


@pytest.mark.parametrize(
    ("title", "filename"),
    [
        ("Weekly release note!", "promptdeck-weekly-release-note.md"),
        ("ग्राहक को जवाब", "promptdeck-conversation.md"),
        ("Café menu", "promptdeck-caf-menu.md"),
    ],
)
def test_exports_work_for_any_title(title, filename):
    response = client.get(f"/api/exports/conversations/{save_run(title)}?format=markdown", headers={"Origin": "http://localhost:3000"})
    assert response.status_code == 200
    assert response.headers["content-disposition"] == f'attachment; filename="{filename}"'
    assert response.text.startswith(f"# {title}")
    # The site can only read the file name if the browser is told it may.
    assert "content-disposition" in response.headers["access-control-expose-headers"].lower()
