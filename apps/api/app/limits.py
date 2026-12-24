"""Usage limits that protect the owner's provider quota.

Every run reserves its worst case before the provider is called and is corrected to the real token
count afterwards, so simultaneous requests cannot pass a limit together. The ledger is separate from
run history: deleting a conversation does not give its usage back.
"""

from __future__ import annotations

import math
import os
import sqlite3
import time
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from app.providers import ProviderSpec, RunUsage, stream_completion


class LimitReached(Exception):
    def __init__(self, message: str, status_code: int = 429, retry_after: int | None = None) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.retry_after = retry_after


def _whole_number(name: str, default: int) -> int:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    if not raw.isdecimal():
        raise ValueError(f"{name} must be a whole number, or 0 for no limit. It is set to {raw!r}.")
    return int(raw)


@dataclass(frozen=True)
class Limits:
    """0 means no limit. An empty allowed_models means every model."""

    daily_runs: int = 200
    daily_tokens: int = 300_000
    runs_per_minute: int = 30
    max_output_tokens: int = 8192
    max_input_tokens: int = 16_000
    allowed_models: frozenset[str] = frozenset()

    @classmethod
    def from_environment(cls) -> Limits:
        return cls(
            daily_runs=_whole_number("PROMPTDECK_DAILY_RUNS", cls.daily_runs),
            daily_tokens=_whole_number("PROMPTDECK_DAILY_TOKENS", cls.daily_tokens),
            runs_per_minute=_whole_number("PROMPTDECK_RUNS_PER_MINUTE", cls.runs_per_minute),
            max_output_tokens=_whole_number("PROMPTDECK_MAX_OUTPUT_TOKENS", cls.max_output_tokens),
            max_input_tokens=_whole_number("PROMPTDECK_MAX_INPUT_TOKENS", cls.max_input_tokens),
            allowed_models=frozenset(
                item.strip() for item in os.getenv("PROMPTDECK_ALLOWED_MODELS", "").split(",") if item.strip()
            ),
        )

    def allows(self, provider_id: str, model: str) -> bool:
        return not self.allowed_models or f"{provider_id}/{model}" in self.allowed_models

    def allowed_for(self, provider_id: str) -> list[str]:
        prefix = f"{provider_id}/"
        return sorted(item.removeprefix(prefix) for item in self.allowed_models if item.startswith(prefix))

    def clamp_output(self, requested: int) -> int:
        return min(requested, self.max_output_tokens) if self.max_output_tokens else requested


def estimate_input_tokens(messages: list[dict[str, str]]) -> int:
    """Deliberately high. Counting bytes keeps scripts that use a token per character from being undercounted."""
    return sum(math.ceil(len(message["content"].encode()) / 3) + 8 for message in messages)


def _today() -> str:
    return datetime.now(UTC).date().isoformat()


def resets_at() -> datetime:
    tomorrow = datetime.now(UTC).date() + timedelta(days=1)
    return datetime(tomorrow.year, tomorrow.month, tomorrow.day, tzinfo=UTC)


class UsageMeter:
    def __init__(self, connect: Callable[[], sqlite3.Connection], limits: Limits) -> None:
        self.connect = connect
        self.limits = limits
        connection = connect()
        with connection:
            connection.execute(
                """CREATE TABLE IF NOT EXISTS usage_ledger (
                     id INTEGER PRIMARY KEY, day TEXT NOT NULL, created_at REAL NOT NULL, tokens INTEGER NOT NULL
                   )"""
            )
            connection.execute("CREATE INDEX IF NOT EXISTS idx_usage_ledger_day ON usage_ledger (day)")
        connection.close()

    def reserve(self, requests: list[tuple[str, str, list[dict[str, str]]]], max_tokens: int) -> list[int]:
        """Reserve one run per (provider, model, messages), or raise without reserving any of them."""
        limits = self.limits
        needed: list[int] = []
        for provider_id, model, messages in requests:
            if not limits.allows(provider_id, model):
                raise LimitReached(f"{model} is not available here. Choose another model.", status_code=403)
            input_tokens = estimate_input_tokens(messages)
            if limits.max_input_tokens and input_tokens > limits.max_input_tokens:
                raise LimitReached(
                    f"This is too long to send: about {input_tokens:,} tokens, and the limit is "
                    f"{limits.max_input_tokens:,}. Shorten the prompt or start a new run.",
                    status_code=413,
                )
            needed.append(input_tokens + limits.clamp_output(max_tokens))

        count, now, day = len(needed), time.time(), _today()
        until_reset = max(1, int((resets_at() - datetime.now(UTC)).total_seconds()))
        connection = self.connect()
        try:
            with connection:
                # Takes the write lock first, so no other request can read the same totals.
                connection.execute("BEGIN IMMEDIATE")
                runs, tokens = connection.execute(
                    "SELECT COUNT(*), COALESCE(SUM(tokens), 0) FROM usage_ledger WHERE day = ?", (day,)
                ).fetchone()
                recent = connection.execute(
                    "SELECT COUNT(*) FROM usage_ledger WHERE created_at > ?", (now - 60,)
                ).fetchone()[0]
                if limits.daily_runs and runs + count > limits.daily_runs:
                    left = max(0, limits.daily_runs - runs)
                    raise LimitReached(
                        f"Daily run limit reached: {left} of {limits.daily_runs:,} runs left and this needs {count}. "
                        "It resets at midnight UTC.",
                        retry_after=until_reset,
                    )
                if limits.daily_tokens and tokens + sum(needed) > limits.daily_tokens:
                    left = max(0, limits.daily_tokens - tokens)
                    raise LimitReached(
                        f"Not enough of today's token limit is left: {left:,} of {limits.daily_tokens:,} remain and this "
                        f"could use up to {sum(needed):,}. Lower maximum tokens, or wait for the reset at midnight UTC.",
                        retry_after=until_reset,
                    )
                if limits.runs_per_minute and recent + count > limits.runs_per_minute:
                    if count > limits.runs_per_minute:
                        raise LimitReached(
                            f"This needs {count} runs at once, and the limit is {limits.runs_per_minute} a minute."
                        )
                    raise LimitReached("Too many runs in the last minute. Wait a moment and try again.", retry_after=60)
                return [
                    connection.execute(
                        "INSERT INTO usage_ledger (day, created_at, tokens) VALUES (?, ?, ?)", (day, now, tokens_needed)
                    ).lastrowid
                    for tokens_needed in needed
                ]
        finally:
            connection.close()

    def settle(self, reservation: int, tokens: int) -> None:
        connection = self.connect()
        with connection:
            connection.execute("UPDATE usage_ledger SET tokens = ? WHERE id = ?", (tokens, reservation))
        connection.close()

    def today(self) -> tuple[int, int]:
        connection = self.connect()
        row = connection.execute(
            "SELECT COUNT(*), COALESCE(SUM(tokens), 0) FROM usage_ledger WHERE day = ?", (_today(),)
        ).fetchone()
        connection.close()
        return row[0], row[1]

    async def stream(
        self,
        reservation: int,
        spec: ProviderSpec,
        model: str,
        messages: list[dict[str, str]],
        max_tokens: int,
        temperature: float | None,
        usage: RunUsage,
    ) -> AsyncIterator[str]:
        """Call the provider under a reservation. The only way the API should run a model."""
        source = stream_completion(spec, model, messages, self.limits.clamp_output(max_tokens), temperature, usage)
        try:
            async for token in source:
                yield token
        except Exception as error:
            # A rejected request is not billed. Anything else might be, so its reservation stands.
            status = getattr(error, "status_code", None)
            if isinstance(status, int) and 400 <= status < 500 and status != 408 and usage.completion_tokens is None:
                self.settle(reservation, 0)
            raise
        else:
            # A stopped run never gets here: the provider may have generated more than it reported.
            if usage.prompt_tokens is not None and usage.completion_tokens is not None:
                self.settle(reservation, usage.prompt_tokens + usage.completion_tokens)
        finally:
            await source.aclose()
