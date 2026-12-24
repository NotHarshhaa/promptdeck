import time

import pytest
from fastapi.testclient import TestClient

from app import auth as auth_module
from app import main
from app.auth import Auth

PASSWORD = "correct horse battery"
SITE = "https://promptdeck.example.com"


@pytest.fixture
def configure(monkeypatch):
    def apply(password="", cors_origins="", host="https://api.example.com"):
        auth = Auth(password, cors_origins)
        monkeypatch.setattr(auth_module, "auth", auth)
        monkeypatch.setattr(main, "auth", auth)
        return TestClient(main.app, base_url=host), auth

    return apply


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def test_every_route_except_health_and_session_needs_a_session(configure):
    client, _ = configure(PASSWORD)
    checked = 0
    for path, operations in main.app.openapi()["paths"].items():
        if path in {"/health", "/api/session"}:
            continue
        for method in operations:
            assert client.request(method, path).status_code == 401, (method, path)
            checked += 1
    assert checked > 20
    assert client.get("/docs").status_code == 401
    assert client.get("/openapi.json").status_code == 401
    assert client.get("/health").json() == {"status": "ok", "service": "promptdeck-api"}


def test_signing_in_gives_a_working_session(configure):
    client, _ = configure(PASSWORD)
    assert client.get("/api/session").json()["access"] == "sign_in"
    assert client.post("/api/session", json={"password": "wrong"}).status_code == 401
    token = client.post("/api/session", json={"password": PASSWORD}).json()["token"]
    assert client.get("/api/providers", headers=bearer(token)).status_code == 200
    assert client.get("/api/session", headers=bearer(token)).json()["access"] == "signed_in"


def test_bad_expired_and_old_password_tokens_are_refused(configure, monkeypatch):
    client, auth = configure(PASSWORD)
    token = auth.issue()
    expires, signature = token.split(".")
    for bad in ("", ".", "x.y", "é.é", f"{int(expires) + 1}.{signature}", f"{expires}.", signature):
        headers = {"Authorization": f"Bearer {bad}".encode()}
        assert client.get("/api/providers", headers=headers).status_code == 401, bad

    changed, _ = configure("a different password")
    assert changed.get("/api/providers", headers=bearer(token)).status_code == 401

    now = time.time()
    monkeypatch.setattr(auth_module.time, "time", lambda: now + auth_module.SESSION_SECONDS + 1)
    assert not auth.verify(token)


def test_repeated_wrong_passwords_are_slowed_down(configure):
    client, auth = configure(PASSWORD)
    token = auth.issue()
    for _ in range(auth_module.MAX_FAILURES):
        assert client.post("/api/session", json={"password": "wrong"}).status_code == 401
    blocked = client.post("/api/session", json={"password": PASSWORD})
    assert blocked.status_code == 429
    assert int(blocked.headers["retry-after"]) > 0
    # People who are already signed in are not affected.
    assert client.get("/api/providers", headers=bearer(token)).status_code == 200


@pytest.mark.parametrize(
    ("settings", "headers"),
    [
        ({}, {}),
        ({"password": "short"}, {}),
        ({"host": "http://localhost:8000", "cors_origins": SITE}, {}),
        ({"host": "http://localhost:8000"}, {"X-Forwarded-For": "203.0.113.9"}),
    ],
)
def test_a_reachable_api_without_a_good_password_is_locked(configure, settings, headers):
    client, _ = configure(**settings)
    assert client.get("/api/providers", headers=headers).status_code == 503
    assert client.post("/api/session", json={"password": "short"}, headers=headers).status_code == 503
    session = client.get("/api/session", headers=headers).json()
    assert session["access"] == "locked"
    assert "PROMPTDECK_PASSWORD" in session["detail"]


@pytest.mark.parametrize("host", ["localhost:8000", "127.0.0.1:8000", "[::1]:8000"])
def test_local_use_needs_no_password(configure, host):
    client, _ = configure()
    assert client.get("/api/providers", headers={"Host": host}).status_code == 200


def test_the_browser_can_read_a_refusal(configure):
    client, _ = configure(PASSWORD)
    response = client.get("/api/providers", headers={"Origin": "http://localhost:3000"})
    assert response.status_code == 401
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"
    preflight = client.options(
        "/api/providers",
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization",
        },
    )
    assert preflight.status_code == 200
