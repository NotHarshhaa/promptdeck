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


def test_web_page_export_formats_replies_safely():
    run_id = save_run("Page")
    reply = "**Bold** and `code`\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n<script>alert(1)</script>\n\n[bad](javascript:alert(1)) ![x](https://example.com/track.png)"
    with main.db_connection() as connection:
        for role, content in (("user", "**typed** <b>"), ("assistant", reply)):
            connection.execute("INSERT INTO messages (id, conversation_id, role, content, model, created_at) VALUES (?, ?, ?, ?, ?, ?)", (str(main.uuid4()), run_id, role, content, None, main.now_string()))
    page = client.get(f"/api/exports/conversations/{run_id}?format=html").text
    assert "<strong>Bold</strong>" in page
    assert "<table>" in page
    assert "**typed** &lt;b&gt;" in page
    assert "<script" not in page
    assert "href=\"javascript" not in page
    assert "<img" not in page
