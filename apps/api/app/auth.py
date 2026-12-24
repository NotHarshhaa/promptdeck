"""Password sign-in for a PromptDeck API that other people can reach.

Set PROMPTDECK_PASSWORD to require it. Without a password the API only answers local requests, so
deploying it without one cannot expose the provider keys or saved runs.
"""

from __future__ import annotations

import hashlib
import hmac
import os
import time
from collections import deque
from typing import Literal
from urllib.parse import urlsplit

from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

MIN_PASSWORD_LENGTH = 12
SESSION_SECONDS = 7 * 24 * 60 * 60
MAX_FAILURES = 10
FAILURE_WINDOW_SECONDS = 60
# Everything else needs a session, including the interactive docs and any route added later.
PUBLIC_PATHS = {"/health", "/api/session"}
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}
PROXY_HEADERS = ("forwarded", "x-forwarded-for", "x-forwarded-host")

Access = Literal["open", "signed_in", "sign_in", "locked"]


def is_local(url: str) -> bool:
    try:
        return urlsplit(url).hostname in LOCAL_HOSTS
    except ValueError:
        return False


class Auth:
    def __init__(self, password: str, cors_origins: str = "") -> None:
        self.password = password
        self.serves_other_sites = any(
            not is_local(origin.strip()) for origin in cors_origins.split(",") if origin.strip()
        )
        # Derived from the password, so changing the password ends every session.
        self.key = hashlib.scrypt(password.encode(), salt=b"promptdeck-session", n=2**14, r=8, p=1)
        self.failures: deque[float] = deque()

    @property
    def locked_reason(self) -> str:
        if self.password:
            return f"PROMPTDECK_PASSWORD must be at least {MIN_PASSWORD_LENGTH} characters. Change it on the API server and restart."
        return "This API has no password yet. Set PROMPTDECK_PASSWORD on the API server and restart."

    def access(self, headers: Headers) -> Access:
        if self.password:
            if len(self.password) < MIN_PASSWORD_LENGTH:
                return "locked"
            scheme, _, token = headers.get("authorization", "").partition(" ")
            return "signed_in" if scheme.lower() == "bearer" and self.verify(token) else "sign_in"
        proxied = any(name in headers for name in PROXY_HEADERS)
        if self.serves_other_sites or proxied or not is_local(f"//{headers.get('host', '')}"):
            return "locked"
        return "open"

    def _sign(self, expires: str) -> str:
        return hmac.new(self.key, expires.encode(), hashlib.sha256).hexdigest()

    def issue(self) -> str:
        expires = str(int(time.time()) + SESSION_SECONDS)
        return f"{expires}.{self._sign(expires)}"

    def verify(self, token: str) -> bool:
        expires, _, signature = token.partition(".")
        if not hmac.compare_digest(signature.encode(), self._sign(expires).encode()):
            return False
        return int(expires) > time.time()

    def seconds_until_retry(self) -> int:
        """The limit is shared by all callers, because a proxy hides who each one is."""
        now = time.monotonic()
        while self.failures and now - self.failures[0] >= FAILURE_WINDOW_SECONDS:
            self.failures.popleft()
        if len(self.failures) < MAX_FAILURES:
            return 0
        return int(FAILURE_WINDOW_SECONDS - (now - self.failures[0])) + 1

    def check_password(self, attempt: str) -> bool:
        if hmac.compare_digest(attempt.encode(), self.password.encode()):
            return True
        self.failures.append(time.monotonic())
        return False


auth = Auth(os.getenv("PROMPTDECK_PASSWORD", "").strip(), os.getenv("CORS_ORIGINS", ""))


class AuthMiddleware:
    """Plain ASGI, so streamed replies pass through unbuffered."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["path"] in PUBLIC_PATHS:
            await self.app(scope, receive, send)
            return
        access = auth.access(Headers(scope=scope))
        if access == "locked":
            await JSONResponse({"detail": auth.locked_reason}, status_code=503)(scope, receive, send)
        elif access == "sign_in":
            response = JSONResponse(
                {"detail": "Sign in to continue."}, status_code=401, headers={"WWW-Authenticate": "Bearer"}
            )
            await response(scope, receive, send)
        else:
            await self.app(scope, receive, send)
