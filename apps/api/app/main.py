from __future__ import annotations

import asyncio
import csv
import html
import io
import json
import os
import re
import sqlite3
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from markdown_it import MarkdownIt
from pydantic import BaseModel, Field
from starlette.responses import Response, StreamingResponse

# Load .env before anything reads the environment, including CORS settings and LiteLLM.
for env_directory in (Path.cwd(), *Path(__file__).resolve().parents):
    load_dotenv(env_directory / ".env")

from app.auth import AuthMiddleware, auth  # noqa: E402
from app.limits import LimitReached, Limits, UsageMeter, resets_at  # noqa: E402
from app.providers import (  # noqa: E402
    PROVIDER_BY_ID,
    PROVIDER_SPECS,
    ModelDiscoveryError,
    ProviderSpec,
    RunUsage,
    choose_default_model,
    discover_models,
    estimate_cost_usd,
)

app = FastAPI(
    title="PromptDeck API",
    version="0.4.0",
    description="A local prompt engineering control plane that runs prompts against live providers.",
)

cors_origins_env = os.getenv("CORS_ORIGINS", "")
allowed_origins = [
    origin.strip()
    for origin in cors_origins_env.split(",")
    if origin.strip()
] or ["http://localhost:3000", "http://127.0.0.1:3000"]

# Added before CORS so that CORS wraps it: the browser can then read a 401 and show the sign-in screen.
app.add_middleware(AuthMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

DB_PATH = Path(os.getenv("PROMPTDECK_DB_PATH", "./data/promptdeck.db"))


# Bounds parallel provider calls in a suite run so a large suite does not trip rate limits.
MAX_PARALLEL_CASES = 5


@app.exception_handler(LimitReached)
async def limit_reached(_: Request, error: LimitReached) -> JSONResponse:
    headers = {"Retry-After": str(error.retry_after)} if error.retry_after else None
    return JSONResponse({"detail": str(error)}, status_code=error.status_code, headers=headers)


class Provider(BaseModel):
    id: str
    name: str
    color: str
    default_model: str | None
    configured: bool
    required_env: str


class ProviderModels(BaseModel):
    provider: str
    models: list[str]
    default_model: str | None
    error: str | None = None


class Message(BaseModel):
    id: str
    role: Literal["user", "assistant", "system"]
    content: str
    model: str | None = None
    created_at: datetime
    # The run that wrote this reply and how it was rated. Filled in when a conversation is opened.
    metrics: "RunMetric | None" = None
    rating: Literal[-1, 1] | None = None


class Conversation(BaseModel):
    id: str
    title: str
    created_at: datetime
    updated_at: datetime
    pinned: bool = False
    # Filled in by the list endpoint only.
    models: list[str] = Field(default_factory=list)
    total_tokens: int = 0
    messages: list[Message] = Field(default_factory=list)


class ConversationCreate(BaseModel):
    title: str = Field(min_length=1, max_length=120)


class ConversationUpdate(BaseModel):
    title: str | None = Field(default=None, max_length=120)
    pinned: bool | None = None


class RunMetric(BaseModel):
    id: str
    conversation_id: str
    provider: str
    model: str
    status: Literal["complete", "error", "stopped"]
    latency_ms: int
    prompt_tokens: int
    completion_tokens: int
    cost_usd: float | None = None
    token_source: Literal["estimated", "provider"] = "estimated"
    created_at: datetime


class MetricsSummary(BaseModel):
    total_runs: int
    completed_runs: int
    total_tokens: int
    average_latency_ms: int
    total_cost_usd: float | None


class ChatRequest(BaseModel):
    provider: str
    model: str = Field(min_length=1, max_length=180)
    prompt: str = Field(min_length=1, max_length=50_000)
    system_prompt: str = "You are a helpful assistant."
    temperature: float | None = Field(default=None, ge=0, le=2)
    max_tokens: int = Field(default=4096, ge=1, le=64_000)
    conversation_id: str | None = None
    # The last user message, when this run should take the place of that turn.
    replace_message_id: str | None = None


class PromptRevision(BaseModel):
    id: str
    prompt_id: str
    version: int
    content: str
    system_prompt: str
    change_note: str | None = None
    created_at: datetime


class PromptTemplate(BaseModel):
    id: str
    title: str
    description: str
    category: str
    tags: list[str] = Field(default_factory=list)
    content: str
    system_prompt: str
    latest_version: int
    created_at: datetime
    updated_at: datetime
    revisions: list[PromptRevision] = Field(default_factory=list)


class PromptTemplateCreate(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    category: str = Field(default="General", min_length=1, max_length=80)
    tags: list[str] = Field(default_factory=list, max_length=12)
    content: str = Field(min_length=1, max_length=50_000)
    system_prompt: str = Field(default="You are a helpful assistant.", max_length=20_000)
    change_note: str | None = Field(default="Initial version", max_length=300)


class PromptTemplateUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    category: str | None = Field(default=None, min_length=1, max_length=80)
    tags: list[str] | None = Field(default=None, max_length=12)
    content: str | None = Field(default=None, min_length=1, max_length=50_000)
    system_prompt: str | None = Field(default=None, max_length=20_000)
    change_note: str | None = Field(default=None, max_length=300)


class ComparisonTarget(BaseModel):
    provider: str
    model: str = Field(min_length=1, max_length=180)


class ComparisonResult(BaseModel):
    id: str
    comparison_id: str
    provider: str
    model: str
    response: str
    status: Literal["complete", "error"]
    latency_ms: int
    prompt_tokens: int
    completion_tokens: int
    cost_usd: float | None
    token_source: Literal["estimated", "provider"]
    error: str | None = None
    created_at: datetime


class Comparison(BaseModel):
    id: str
    title: str
    prompt: str
    system_prompt: str
    created_at: datetime
    results: list[ComparisonResult] = Field(default_factory=list)


class ComparisonCreate(BaseModel):
    title: str = Field(default="Model comparison", min_length=1, max_length=120)
    prompt: str = Field(min_length=1, max_length=50_000)
    system_prompt: str = Field(default="You are a helpful assistant.", max_length=20_000)
    temperature: float | None = Field(default=None, ge=0, le=2)
    max_tokens: int = Field(default=4096, ge=1, le=64_000)
    targets: list[ComparisonTarget] = Field(min_length=2, max_length=5)


class EvaluationAssertion(BaseModel):
    type: Literal["contains", "not_contains", "equals", "json_valid", "max_length"]
    value: str | None = Field(default=None, max_length=5_000)


class EvaluationResult(BaseModel):
    id: str
    evaluation_id: str
    assertion_type: str
    expected: str | None
    passed: bool
    detail: str


class Evaluation(BaseModel):
    id: str
    title: str
    input: str
    output: str
    passed: bool
    created_at: datetime
    results: list[EvaluationResult] = Field(default_factory=list)


class EvaluationCreate(BaseModel):
    title: str = Field(default="Response evaluation", min_length=1, max_length=120)
    input: str = Field(default="", max_length=50_000)
    output: str = Field(min_length=1, max_length=100_000)
    assertions: list[EvaluationAssertion] = Field(min_length=1, max_length=20)


class CostBreakdown(BaseModel):
    provider: str
    model: str
    runs: int
    tokens: int
    total_cost_usd: float | None
    average_latency_ms: int


class DailyUsage(BaseModel):
    day: str
    runs: int = 0
    failed_runs: int = 0
    tokens: int = 0
    total_cost_usd: float | None = None


class CostAnalytics(BaseModel):
    total_runs: int
    failed_runs: int
    average_latency_ms: int
    total_tokens: int
    total_cost_usd: float | None
    by_model: list[CostBreakdown]
    daily: list[DailyUsage]


def now() -> datetime:
    return datetime.now(UTC)


def now_string() -> str:
    return now().isoformat()


def db_connection() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(DB_PATH)
    connection.execute("PRAGMA foreign_keys = ON;")
    connection.row_factory = sqlite3.Row
    return connection


def initialize_database() -> None:
    with db_connection() as connection:
        connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS conversations (
              id TEXT PRIMARY KEY,
              title TEXT NOT NULL,
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS messages (
              id TEXT PRIMARY KEY,
              conversation_id TEXT NOT NULL,
              role TEXT NOT NULL,
              content TEXT NOT NULL,
              model TEXT,
              created_at TEXT NOT NULL,
              FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS runs (
              id TEXT PRIMARY KEY,
              conversation_id TEXT NOT NULL,
              provider TEXT NOT NULL,
              model TEXT NOT NULL,
              mode TEXT NOT NULL,
              status TEXT NOT NULL,
              latency_ms INTEGER NOT NULL,
              prompt_tokens INTEGER NOT NULL,
              completion_tokens INTEGER NOT NULL,
              cost_usd REAL,
              token_source TEXT NOT NULL,
              created_at TEXT NOT NULL,
              FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS run_feedback (
              id TEXT PRIMARY KEY,
              run_id TEXT NOT NULL,
              rating INTEGER NOT NULL CHECK(rating IN (-1, 1)),
              comment TEXT,
              created_at TEXT NOT NULL,
              FOREIGN KEY(run_id) REFERENCES runs(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS prompt_templates (
              id TEXT PRIMARY KEY,
              title TEXT NOT NULL,
              description TEXT NOT NULL,
              category TEXT NOT NULL,
              tags_json TEXT NOT NULL,
              content TEXT NOT NULL,
              system_prompt TEXT NOT NULL,
              latest_version INTEGER NOT NULL,
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS prompt_revisions (
              id TEXT PRIMARY KEY,
              prompt_id TEXT NOT NULL,
              version INTEGER NOT NULL,
              content TEXT NOT NULL,
              system_prompt TEXT NOT NULL,
              change_note TEXT,
              created_at TEXT NOT NULL,
              UNIQUE(prompt_id, version),
              FOREIGN KEY(prompt_id) REFERENCES prompt_templates(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS comparisons (
              id TEXT PRIMARY KEY,
              title TEXT NOT NULL,
              prompt TEXT NOT NULL,
              system_prompt TEXT NOT NULL,
              mode TEXT NOT NULL,
              created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS comparison_results (
              id TEXT PRIMARY KEY,
              comparison_id TEXT NOT NULL,
              provider TEXT NOT NULL,
              model TEXT NOT NULL,
              response TEXT NOT NULL,
              status TEXT NOT NULL,
              latency_ms INTEGER NOT NULL,
              prompt_tokens INTEGER NOT NULL,
              completion_tokens INTEGER NOT NULL,
              cost_usd REAL,
              token_source TEXT NOT NULL,
              error TEXT,
              created_at TEXT NOT NULL,
              FOREIGN KEY(comparison_id) REFERENCES comparisons(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS evaluations (
              id TEXT PRIMARY KEY,
              title TEXT NOT NULL,
              input TEXT NOT NULL,
              output TEXT NOT NULL,
              passed INTEGER NOT NULL,
              created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS evaluation_results (
              id TEXT PRIMARY KEY,
              evaluation_id TEXT NOT NULL,
              assertion_type TEXT NOT NULL,
              expected TEXT,
              passed INTEGER NOT NULL,
              detail TEXT NOT NULL,
              FOREIGN KEY(evaluation_id) REFERENCES evaluations(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS test_suites (
              id TEXT PRIMARY KEY,
              title TEXT NOT NULL,
              description TEXT NOT NULL,
              prompt_template TEXT NOT NULL,
              system_prompt TEXT NOT NULL,
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS test_cases (
              id TEXT PRIMARY KEY,
              suite_id TEXT NOT NULL,
              name TEXT NOT NULL,
              input TEXT NOT NULL,
              assertions_json TEXT NOT NULL,
              created_at TEXT NOT NULL,
              FOREIGN KEY(suite_id) REFERENCES test_suites(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS test_suite_runs (
              id TEXT PRIMARY KEY,
              suite_id TEXT NOT NULL,
              provider TEXT NOT NULL,
              model TEXT NOT NULL,
              mode TEXT NOT NULL,
              status TEXT NOT NULL,
              total_cases INTEGER NOT NULL,
              passed_cases INTEGER NOT NULL,
              failed_cases INTEGER NOT NULL,
              created_at TEXT NOT NULL,
              FOREIGN KEY(suite_id) REFERENCES test_suites(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS test_case_runs (
              id TEXT PRIMARY KEY,
              suite_run_id TEXT NOT NULL,
              case_id TEXT NOT NULL,
              case_name TEXT NOT NULL,
              response TEXT NOT NULL,
              status TEXT NOT NULL,
              passed INTEGER NOT NULL,
              latency_ms INTEGER NOT NULL,
              prompt_tokens INTEGER NOT NULL,
              completion_tokens INTEGER NOT NULL,
              cost_usd REAL,
              token_source TEXT NOT NULL,
              error TEXT,
              outcomes_json TEXT NOT NULL,
              created_at TEXT NOT NULL,
              FOREIGN KEY(suite_run_id) REFERENCES test_suite_runs(id) ON DELETE CASCADE,
              FOREIGN KEY(case_id) REFERENCES test_cases(id) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS conversations_updated_at ON conversations(updated_at DESC);
            CREATE INDEX IF NOT EXISTS messages_conversation_id ON messages(conversation_id, created_at);
            CREATE INDEX IF NOT EXISTS runs_conversation_id ON runs(conversation_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS run_feedback_run_id ON run_feedback(run_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS prompt_revisions_prompt_id ON prompt_revisions(prompt_id, version DESC);
            CREATE INDEX IF NOT EXISTS comparison_results_comparison_id ON comparison_results(comparison_id);
            CREATE INDEX IF NOT EXISTS evaluations_created_at ON evaluations(created_at DESC);
            CREATE INDEX IF NOT EXISTS test_cases_suite_id ON test_cases(suite_id);
            CREATE INDEX IF NOT EXISTS test_suite_runs_suite_id ON test_suite_runs(suite_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS test_case_runs_suite_run_id ON test_case_runs(suite_run_id);
            """
        )
        # Databases created before runs could be pinned.
        columns = {row["name"] for row in connection.execute("PRAGMA table_info(conversations)")}
        if "pinned" not in columns:
            connection.execute("ALTER TABLE conversations ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0")


def to_provider(spec: ProviderSpec) -> Provider:
    return Provider(
        id=spec.id, name=spec.name, color=spec.color, default_model=spec.default_model,
        configured=spec.is_configured(), required_env=spec.required_env,
    )


def require_live_provider(provider_id: str) -> ProviderSpec:
    spec = PROVIDER_BY_ID.get(provider_id)
    if spec is None:
        raise HTTPException(status_code=422, detail=f"Unknown provider: {provider_id}")
    if not spec.is_configured():
        raise HTTPException(status_code=409, detail=f"{spec.name} is not configured. Set {spec.required_env} in your environment and restart the API.")
    return spec


def row_to_message(row: sqlite3.Row) -> Message:
    return Message(id=row["id"], role=row["role"], content=row["content"], model=row["model"], created_at=row["created_at"])


def row_to_conversation(row: sqlite3.Row, messages: list[Message] | None = None) -> Conversation:
    return Conversation(id=row["id"], title=row["title"], created_at=row["created_at"], updated_at=row["updated_at"], pinned=bool(row["pinned"]), messages=messages or [])


def row_to_run(row: sqlite3.Row) -> RunMetric:
    return RunMetric(
        id=row["id"], conversation_id=row["conversation_id"], provider=row["provider"], model=row["model"],
        status=row["status"], latency_ms=row["latency_ms"], prompt_tokens=row["prompt_tokens"], completion_tokens=row["completion_tokens"],
        cost_usd=row["cost_usd"], token_source=row["token_source"], created_at=row["created_at"],
    )


def row_to_revision(row: sqlite3.Row) -> PromptRevision:
    return PromptRevision(id=row["id"], prompt_id=row["prompt_id"], version=row["version"], content=row["content"], system_prompt=row["system_prompt"], change_note=row["change_note"], created_at=row["created_at"])


def row_to_prompt(row: sqlite3.Row, revisions: list[PromptRevision] | None = None) -> PromptTemplate:
    return PromptTemplate(
        id=row["id"], title=row["title"], description=row["description"], category=row["category"], tags=json.loads(row["tags_json"]),
        content=row["content"], system_prompt=row["system_prompt"], latest_version=row["latest_version"], created_at=row["created_at"],
        updated_at=row["updated_at"], revisions=revisions or [],
    )


def row_to_comparison_result(row: sqlite3.Row) -> ComparisonResult:
    return ComparisonResult(
        id=row["id"], comparison_id=row["comparison_id"], provider=row["provider"], model=row["model"], response=row["response"],
        status=row["status"], latency_ms=row["latency_ms"], prompt_tokens=row["prompt_tokens"], completion_tokens=row["completion_tokens"],
        cost_usd=row["cost_usd"], token_source=row["token_source"], error=row["error"], created_at=row["created_at"],
    )


def row_to_evaluation_result(row: sqlite3.Row) -> EvaluationResult:
    return EvaluationResult(id=row["id"], evaluation_id=row["evaluation_id"], assertion_type=row["assertion_type"], expected=row["expected"], passed=bool(row["passed"]), detail=row["detail"])


def create_conversation_record(title: str) -> Conversation:
    created_at = now_string()
    conversation = Conversation(id=str(uuid4()), title=title, created_at=created_at, updated_at=created_at)
    with db_connection() as connection:
        connection.execute("INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)", (conversation.id, conversation.title, created_at, created_at))
    return conversation


def get_conversation_record(conversation_id: str, include_messages: bool = True) -> Conversation | None:
    with db_connection() as connection:
        conversation_row = connection.execute("SELECT * FROM conversations WHERE id = ?", (conversation_id,)).fetchone()
        if conversation_row is None:
            return None
        messages: list[Message] = []
        if include_messages:
            rows = connection.execute("SELECT id, role, content, model, created_at FROM messages WHERE conversation_id = ? ORDER BY created_at, rowid", (conversation_id,)).fetchall()
            messages = [row_to_message(row) for row in rows]
            attach_runs(connection, conversation_id, messages)
    return row_to_conversation(conversation_row, messages)


def attach_runs(connection: sqlite3.Connection, conversation_id: str, messages: list[Message]) -> None:
    """A run is recorded right after its reply, so a reply belongs to the first run by its model that follows it."""
    rows = connection.execute("SELECT * FROM runs WHERE conversation_id = ? AND status != 'error' ORDER BY created_at, rowid", (conversation_id,)).fetchall()
    runs = [row_to_run(row) for row in rows]
    ratings = {
        row["run_id"]: row["rating"]
        for row in connection.execute(
            "SELECT run_id, rating FROM run_feedback WHERE run_id IN (SELECT id FROM runs WHERE conversation_id = ?) ORDER BY created_at, rowid", (conversation_id,)
        )
    }
    for message in messages:
        if message.role == "assistant":
            message.metrics = next((run for run in runs if run.model == message.model and run.created_at >= message.created_at), None)
            message.rating = ratings.get(message.metrics.id) if message.metrics else None


def persist_message(conversation_id: str, role: Literal["user", "assistant", "system"], content: str, model: str | None = None) -> Message:
    message = Message(id=str(uuid4()), role=role, content=content, model=model, created_at=now_string())
    with db_connection() as connection:
        connection.execute("INSERT INTO messages (id, conversation_id, role, content, model, created_at) VALUES (?, ?, ?, ?, ?, ?)", (message.id, conversation_id, message.role, message.content, message.model, message.created_at.isoformat()))
        connection.execute("UPDATE conversations SET updated_at = ? WHERE id = ?", (now_string(), conversation_id))
    return message


def delete_messages(message_ids: list[str]) -> None:
    with db_connection() as connection:
        connection.executemany("DELETE FROM messages WHERE id = ?", [(message_id,) for message_id in message_ids])


def split_last_turn(messages: list[Message], message_id: str) -> tuple[list[Message], list[str]]:
    """Return the history before the last turn, and the ids of the messages that make up that turn."""
    index = max((position for position, message in enumerate(messages) if message.role == "user"), default=None)
    if index is None or messages[index].id != message_id:
        raise HTTPException(status_code=409, detail="This run has changed since you opened it. Open it again and retry.")
    return messages[:index], [message.id for message in messages[index:] if message.role != "system"]


def persist_run(conversation_id: str, request: ChatRequest, status: Literal["complete", "error", "stopped"], latency_ms: int, prompt_tokens: int, completion_tokens: int, token_source: Literal["estimated", "provider"] = "estimated") -> RunMetric:
    cost_usd = None if status == "error" else estimate_cost_usd(request.provider, request.model, prompt_tokens, completion_tokens)
    run = RunMetric(id=str(uuid4()), conversation_id=conversation_id, provider=request.provider, model=request.model, status=status, latency_ms=latency_ms, prompt_tokens=prompt_tokens, completion_tokens=completion_tokens, cost_usd=cost_usd, token_source=token_source, created_at=now_string())
    with db_connection() as connection:
        # The mode column stays for databases created before demo mode was removed.
        connection.execute(
            """INSERT INTO runs (id, conversation_id, provider, model, mode, status, latency_ms, prompt_tokens, completion_tokens, cost_usd, token_source, created_at)
               VALUES (?, ?, ?, ?, 'live', ?, ?, ?, ?, ?, ?, ?)""",
            (run.id, run.conversation_id, run.provider, run.model, run.status, run.latency_ms, run.prompt_tokens, run.completion_tokens, run.cost_usd, run.token_source, run.created_at.isoformat()),
        )
    return run


def estimate_tokens(text: str) -> int:
    return max(1, round(len(text) / 4)) if text else 0


def sse(payload: dict[str, Any], event_type: str = "message") -> str:
    return f"event: {event_type}\ndata: {json.dumps(payload)}\n\n"


def build_chat_messages(system_prompt: str, history: list[Message], prompt: str) -> list[dict[str, str]]:
    """Assemble the full conversation for the model.

    Only answered turns are replayed. A prompt whose run failed has no reply, and sending it
    again would put two user messages in a row, which some providers reject.
    """
    messages: list[dict[str, str]] = []
    if system_prompt.strip():
        messages.append({"role": "system", "content": system_prompt})
    pending: str | None = None
    for message in history:
        if message.role == "user":
            pending = message.content
        elif message.role == "assistant" and pending is not None and message.content.strip():
            messages.append({"role": "user", "content": pending})
            messages.append({"role": "assistant", "content": message.content})
            pending = None
    messages.append({"role": "user", "content": prompt})
    return messages


@dataclass
class Execution:
    text: str
    latency_ms: int
    prompt_tokens: int
    completion_tokens: int
    token_source: Literal["estimated", "provider"]
    cost_usd: float | None
    error: str | None = None


def resolve_tokens(usage: RunUsage, messages: list[dict[str, str]], text: str) -> tuple[int, int, Literal["estimated", "provider"]]:
    if usage.prompt_tokens is not None and usage.completion_tokens is not None:
        return usage.prompt_tokens, usage.completion_tokens, "provider"
    return estimate_tokens(" ".join(message["content"] for message in messages)), estimate_tokens(text), "estimated"


def empty_response_error(usage: RunUsage) -> str:
    if usage.finish_reason == "length":
        return "The model used its whole token limit before writing an answer. Raise maximum tokens and try again."
    return f"The model returned no text (finish reason: {usage.finish_reason or 'not reported'})."


async def execute_prompt(reservation: int, spec: ProviderSpec, model: str, system_prompt: str, prompt: str, temperature: float | None, max_tokens: int) -> Execution:
    """Run one prompt to completion, reporting provider failures in the result."""
    messages = build_chat_messages(system_prompt, [], prompt)
    usage = RunUsage()
    text = ""
    error_text: str | None = None
    started_at = time.perf_counter()
    try:
        async for token in meter.stream(reservation, spec, model, messages, max_tokens, temperature, usage):
            text += token
        if not text.strip():
            error_text = empty_response_error(usage)
    except Exception as error:
        error_text = str(error) or "Provider execution failed."
    latency_ms = round((time.perf_counter() - started_at) * 1000)
    prompt_tokens, completion_tokens, token_source = resolve_tokens(usage, messages, text)
    cost = None if error_text else estimate_cost_usd(spec.id, model, prompt_tokens, completion_tokens)
    return Execution(text.strip(), latency_ms, prompt_tokens, completion_tokens, token_source, cost, error_text)


async def stream_response(reservation: int, request: ChatRequest, conversation: Conversation, spec: ProviderSpec, messages: list[dict[str, str]], prompt_id: str = "", replaced_ids: list[str] | None = None) -> AsyncIterator[str]:
    """Stream one reply. A turn being replaced is removed only once its replacement has text."""
    started_at = time.perf_counter()
    text = ""
    usage = RunUsage()
    recorded = False

    def record(status: Literal["complete", "error", "stopped"]) -> RunMetric:
        nonlocal recorded
        recorded = True
        latency_ms = round((time.perf_counter() - started_at) * 1000)
        prompt_tokens, completion_tokens, token_source = resolve_tokens(usage, messages, text)
        return persist_run(conversation.id, request, status, latency_ms, prompt_tokens, completion_tokens, token_source)

    def finish_replacement() -> None:
        if replaced_ids:
            delete_messages(replaced_ids if text.strip() else [prompt_id])

    source = meter.stream(reservation, spec, request.model, messages, request.max_tokens, request.temperature, usage)
    try:
        # Sent first so a run that is stopped or fails can still be continued in the same conversation.
        yield sse({"type": "start", "conversation_id": conversation.id, "title": conversation.title, "prompt_id": prompt_id})
        async for token in source:
            text += token
            yield sse({"type": "token", "content": token})
        if not text.strip():
            raise RuntimeError(empty_response_error(usage))
        assistant_message = persist_message(conversation.id, "assistant", text.strip(), request.model)
        metrics = record("complete")
        finish_replacement()
        yield sse({"type": "complete", "conversation_id": conversation.id, "title": conversation.title, "message_id": assistant_message.id, "truncated": usage.finish_reason == "length", "metrics": metrics.model_dump(mode="json")})
    except (asyncio.CancelledError, GeneratorExit):
        # The browser disconnected or the user pressed Stop: keep what was generated.
        if not recorded:
            if text.strip():
                persist_message(conversation.id, "assistant", text.strip(), request.model)
            record("stopped")
            finish_replacement()
        raise
    except Exception as error:
        if not recorded:
            record("error")
            if replaced_ids:
                delete_messages([prompt_id])
        yield sse({"type": "error", "message": str(error) or "The provider run failed."})
    finally:
        await source.aclose()


def get_prompt_record(prompt_id: str, include_revisions: bool = True) -> PromptTemplate | None:
    with db_connection() as connection:
        row = connection.execute("SELECT * FROM prompt_templates WHERE id = ?", (prompt_id,)).fetchone()
        if row is None:
            return None
        revisions: list[PromptRevision] = []
        if include_revisions:
            revision_rows = connection.execute("SELECT * FROM prompt_revisions WHERE prompt_id = ? ORDER BY version DESC", (prompt_id,)).fetchall()
            revisions = [row_to_revision(revision) for revision in revision_rows]
    return row_to_prompt(row, revisions)


def append_prompt_revision(connection: sqlite3.Connection, prompt_id: str, version: int, content: str, system_prompt: str, change_note: str | None) -> None:
    connection.execute("INSERT INTO prompt_revisions (id, prompt_id, version, content, system_prompt, change_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", (str(uuid4()), prompt_id, version, content, system_prompt, change_note, now_string()))


async def run_comparison_target(reservation: int, comparison_id: str, payload: ComparisonCreate, target: ComparisonTarget) -> ComparisonResult:
    run = await execute_prompt(reservation, PROVIDER_BY_ID[target.provider], target.model, payload.system_prompt, payload.prompt, payload.temperature, payload.max_tokens)
    return ComparisonResult(id=str(uuid4()), comparison_id=comparison_id, provider=target.provider, model=target.model, response=run.text, status="error" if run.error else "complete", latency_ms=run.latency_ms, prompt_tokens=run.prompt_tokens, completion_tokens=run.completion_tokens, cost_usd=run.cost_usd, token_source=run.token_source, error=run.error, created_at=now_string())


def evaluate_assertion(output: str, assertion: EvaluationAssertion) -> tuple[bool, str]:
    if assertion.type == "contains":
        expected = assertion.value or ""
        return expected in output, f"Response {'contains' if expected in output else 'does not contain'} {expected!r}."
    if assertion.type == "not_contains":
        expected = assertion.value or ""
        return expected not in output, f"Response {'does not contain' if expected not in output else 'contains'} {expected!r}."
    if assertion.type == "equals":
        expected = assertion.value or ""
        return output.strip() == expected.strip(), "Response matches expected text." if output.strip() == expected.strip() else "Response differs from expected text."
    if assertion.type == "json_valid":
        try:
            json.loads(output)
            return True, "Response is valid JSON."
        except json.JSONDecodeError as error:
            return False, f"Response is not valid JSON: {error.msg}."
    try:
        maximum = int(assertion.value or "")
    except ValueError:
        return False, "max_length requires an integer value."
    return len(output) <= maximum, f"Response length is {len(output)} characters (limit {maximum})."


initialize_database()
meter = UsageMeter(db_connection, Limits.from_environment())


@app.get("/health", tags=["system"])
def health() -> dict[str, str]:
    return {"status": "ok", "service": "promptdeck-api"}


class SignInRequest(BaseModel):
    password: str = Field(min_length=1, max_length=1000)


@app.get("/api/session", tags=["session"])
def get_session(request: Request) -> dict[str, str | None]:
    access = auth.access(request.headers)
    return {"access": access, "detail": auth.locked_reason if access == "locked" else None}


@app.post("/api/session", tags=["session"])
def sign_in(payload: SignInRequest, request: Request) -> dict[str, str]:
    access = auth.access(request.headers)
    if access == "locked":
        raise HTTPException(status_code=503, detail=auth.locked_reason)
    if access == "open":
        raise HTTPException(status_code=409, detail="This API does not use a password.")
    if wait := auth.seconds_until_retry():
        raise HTTPException(
            status_code=429,
            detail=f"Too many wrong passwords. Try again in {wait} seconds.",
            headers={"Retry-After": str(wait)},
        )
    if not auth.check_password(payload.password):
        raise HTTPException(status_code=401, detail="That password is not correct.")
    return {"token": auth.issue()}


@app.get("/api/providers", response_model=list[Provider], tags=["providers"])
def list_providers() -> list[Provider]:
    return [to_provider(spec) for spec in PROVIDER_SPECS]


@app.get("/api/providers/{provider_id}/models", response_model=ProviderModels, tags=["providers"])
async def list_provider_models(provider_id: str, refresh: bool = False) -> ProviderModels:
    spec = require_live_provider(provider_id)
    try:
        models = await discover_models(spec, refresh)
    except ModelDiscoveryError as error:
        allowed = meter.limits.allowed_for(spec.id)
        return ProviderModels(provider=spec.id, models=allowed, default_model=choose_default_model(spec, allowed), error=str(error))
    if meter.limits.allowed_models:
        models = [model for model in models if meter.limits.allows(spec.id, model)]
        if not models:
            return ProviderModels(provider=spec.id, models=[], default_model=None, error=f"No {spec.name} models are allowed here.")
    return ProviderModels(provider=spec.id, models=models, default_model=choose_default_model(spec, models))


@app.get("/api/metrics/summary", response_model=MetricsSummary, tags=["metrics"])
def metrics_summary() -> MetricsSummary:
    with db_connection() as connection:
        row = connection.execute("""SELECT COUNT(*) AS total_runs, COALESCE(SUM(CASE WHEN status = 'complete' THEN 1 ELSE 0 END), 0) AS completed_runs, COALESCE(SUM(prompt_tokens + completion_tokens), 0) AS total_tokens, COALESCE(AVG(latency_ms), 0) AS average_latency_ms, SUM(cost_usd) AS total_cost_usd FROM runs WHERE mode = 'live'""").fetchone()
    return MetricsSummary(total_runs=row["total_runs"], completed_runs=row["completed_runs"], total_tokens=row["total_tokens"], average_latency_ms=round(row["average_latency_ms"]), total_cost_usd=row["total_cost_usd"])


class UsageToday(BaseModel):
    """Limits are 0 when there is none."""

    runs: int
    daily_runs: int
    tokens: int
    daily_tokens: int
    max_output_tokens: int
    resets_at: datetime


@app.get("/api/usage", response_model=UsageToday, tags=["metrics"])
def usage_today() -> UsageToday:
    runs, tokens = meter.today()
    limits = meter.limits
    return UsageToday(runs=runs, daily_runs=limits.daily_runs, tokens=tokens, daily_tokens=limits.daily_tokens, max_output_tokens=limits.max_output_tokens, resets_at=resets_at())


# Every model call that has a saved result, whichever screen started it.
ALL_RUNS_SQL = """
    SELECT provider, model, status, prompt_tokens + completion_tokens AS tokens, cost_usd, latency_ms, created_at
      FROM runs WHERE mode = 'live'
    UNION ALL
    SELECT provider, model, status, prompt_tokens + completion_tokens, cost_usd, latency_ms, created_at
      FROM comparison_results WHERE comparison_id IN (SELECT id FROM comparisons WHERE mode = 'live')
    UNION ALL
    SELECT test_suite_runs.provider, test_suite_runs.model, test_case_runs.status,
           test_case_runs.prompt_tokens + test_case_runs.completion_tokens, test_case_runs.cost_usd,
           test_case_runs.latency_ms, test_case_runs.created_at
      FROM test_case_runs INNER JOIN test_suite_runs ON test_suite_runs.id = test_case_runs.suite_run_id
     WHERE test_suite_runs.mode = 'live'
"""


@app.get("/api/analytics/costs", response_model=CostAnalytics, tags=["analytics"])
def cost_analytics(
    days: int | None = Query(default=None, ge=1, le=365),
    utc_offset_minutes: int = Query(default=0, ge=-840, le=840),
) -> CostAnalytics:
    """Totals for the last `days` local days, or for all time. Failed runs are counted separately."""
    shift = f"{utc_offset_minutes:+d} minutes"
    today = (now() + timedelta(minutes=utc_offset_minutes)).date()
    first = today - timedelta(days=days - 1) if days else None
    source = f"SELECT *, date(created_at, ?) AS day FROM ({ALL_RUNS_SQL})"  # noqa: S608 - no user text
    since = first.isoformat() if first else ""
    with db_connection() as connection:
        rows = connection.execute(
            f"""SELECT provider, model, COUNT(*) AS runs, SUM(tokens) AS tokens, SUM(cost_usd) AS total_cost_usd,
                       AVG(latency_ms) AS average_latency_ms
                  FROM ({source}) WHERE status != 'error' AND day >= ?
                 GROUP BY provider, model ORDER BY total_cost_usd DESC, tokens DESC""",
            (shift, since),
        ).fetchall()
        day_rows = connection.execute(
            f"""SELECT day, SUM(status != 'error') AS runs, SUM(status = 'error') AS failed_runs,
                       SUM(CASE WHEN status != 'error' THEN tokens ELSE 0 END) AS tokens,
                       SUM(CASE WHEN status != 'error' THEN cost_usd END) AS total_cost_usd
                  FROM ({source}) WHERE day >= ? GROUP BY day""",
            (shift, since),
        ).fetchall()
    breakdown = [CostBreakdown(provider=row["provider"], model=row["model"], runs=row["runs"], tokens=row["tokens"] or 0, total_cost_usd=row["total_cost_usd"], average_latency_ms=round(row["average_latency_ms"] or 0)) for row in rows]
    by_day = {row["day"]: DailyUsage(**dict(row)) for row in day_rows}
    daily: list[DailyUsage] = []
    if first and days:
        for index in range(days):
            day = (first + timedelta(days=index)).isoformat()
            daily.append(by_day.get(day) or DailyUsage(day=day))
    total_runs = sum(item.runs for item in breakdown)
    return CostAnalytics(
        total_runs=total_runs,
        failed_runs=sum(item.failed_runs for item in by_day.values()),
        total_tokens=sum(item.tokens for item in breakdown),
        total_cost_usd=round(sum(item.total_cost_usd or 0 for item in breakdown), 8) if any(item.total_cost_usd is not None for item in breakdown) else None,
        average_latency_ms=round(sum(item.average_latency_ms * item.runs for item in breakdown) / total_runs) if total_runs else 0,
        by_model=breakdown,
        daily=daily,
    )


@app.get("/api/conversations", response_model=list[Conversation], tags=["conversations"])
def list_conversations(
    search: str = Query(default="", max_length=200),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> list[Conversation]:
    """Pinned runs first, then the most recent. The search covers titles and what was said, not system instructions."""
    pattern = "%" + re.sub(r"([\\%_])", r"\\\1", search.strip()) + "%"
    with db_connection() as connection:
        rows = connection.execute(
            """
            SELECT * FROM conversations
            WHERE title LIKE ? ESCAPE '\\' OR EXISTS (
              SELECT 1 FROM messages
              WHERE messages.conversation_id = conversations.id AND role != 'system' AND content LIKE ? ESCAPE '\\'
            )
            ORDER BY pinned DESC, updated_at DESC, id LIMIT ? OFFSET ?
            """,
            (pattern, pattern, limit, offset),
        ).fetchall()
        conversations = [row_to_conversation(row) for row in rows]
        placeholders = ",".join("?" for _ in conversations)
        usage = connection.execute(
            f"""
            SELECT conversation_id, model, SUM(prompt_tokens + completion_tokens) AS tokens FROM runs
            WHERE conversation_id IN ({placeholders}) GROUP BY conversation_id, model ORDER BY MIN(rowid)
            """,
            [conversation.id for conversation in conversations],
        ).fetchall()
    by_id = {conversation.id: conversation for conversation in conversations}
    for row in usage:
        by_id[row["conversation_id"]].models.append(row["model"])
        by_id[row["conversation_id"]].total_tokens += row["tokens"] or 0
    return conversations


@app.post("/api/conversations", response_model=Conversation, status_code=201, tags=["conversations"])
def create_conversation(payload: ConversationCreate) -> Conversation:
    return create_conversation_record(payload.title)


@app.get("/api/conversations/{conversation_id}", response_model=Conversation, tags=["conversations"])
def get_conversation(conversation_id: str) -> Conversation:
    conversation = get_conversation_record(conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conversation


@app.patch("/api/conversations/{conversation_id}", response_model=Conversation, tags=["conversations"])
def update_conversation(conversation_id: str, payload: ConversationUpdate) -> Conversation:
    title = payload.title.strip() if payload.title is not None else None
    if title == "":
        raise HTTPException(status_code=422, detail="Enter a name for this run.")
    with db_connection() as connection:
        connection.execute(
            "UPDATE conversations SET title = COALESCE(?, title), pinned = COALESCE(?, pinned) WHERE id = ?",
            (title, payload.pinned, conversation_id),
        )
    conversation = get_conversation_record(conversation_id, include_messages=False)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conversation


@app.delete("/api/conversations/{conversation_id}", status_code=204, tags=["conversations"])
def delete_conversation(conversation_id: str) -> Response:
    with db_connection() as connection:
        row = connection.execute("SELECT id FROM conversations WHERE id = ?", (conversation_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Conversation not found")
        connection.execute("DELETE FROM run_feedback WHERE run_id IN (SELECT id FROM runs WHERE conversation_id = ?)", (conversation_id,))
        connection.execute("DELETE FROM runs WHERE conversation_id = ?", (conversation_id,))
        connection.execute("DELETE FROM messages WHERE conversation_id = ?", (conversation_id,))
        connection.execute("DELETE FROM conversations WHERE id = ?", (conversation_id,))
    return Response(status_code=204)


@app.post("/api/chat/stream", tags=["chat"])
async def chat_stream(request: ChatRequest) -> StreamingResponse:
    spec = require_live_provider(request.provider)
    replaced_ids: list[str] = []
    if request.conversation_id:
        conversation = get_conversation_record(request.conversation_id)
        if conversation is None:
            raise HTTPException(status_code=404, detail="Conversation not found")
        history = conversation.messages
        if request.replace_message_id:
            history, replaced_ids = split_last_turn(history, request.replace_message_id)
    else:
        conversation, history = None, []

    messages = build_chat_messages(request.system_prompt, history, request.prompt)
    # Before anything is saved, so a refused run leaves no empty conversation behind.
    [reservation] = meter.reserve([(spec.id, request.model, messages)], request.max_tokens)
    if conversation is None:
        conversation = create_conversation_record(request.prompt.strip().split("\n", maxsplit=1)[0][:72] or "Untitled playground")

    previous_system = next((message.content for message in reversed(conversation.messages) if message.role == "system"), None)
    if previous_system != request.system_prompt:
        persist_message(conversation.id, "system", request.system_prompt)
    prompt_id = persist_message(conversation.id, "user", request.prompt).id
    return StreamingResponse(stream_response(reservation, request, conversation, spec, messages, prompt_id, replaced_ids), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "Connection": "keep-alive", "X-Accel-Buffering": "no"})


@app.get("/api/prompts", response_model=list[PromptTemplate], tags=["prompts"])
def list_prompts(search: str = Query(default="", max_length=120)) -> list[PromptTemplate]:
    query = f"%{search.strip()}%"
    with db_connection() as connection:
        rows = connection.execute("SELECT * FROM prompt_templates WHERE title LIKE ? OR description LIKE ? OR category LIKE ? ORDER BY updated_at DESC", (query, query, query)).fetchall()
    return [row_to_prompt(row) for row in rows]


@app.post("/api/prompts", response_model=PromptTemplate, status_code=201, tags=["prompts"])
def create_prompt(payload: PromptTemplateCreate) -> PromptTemplate:
    prompt_id, timestamp = str(uuid4()), now_string()
    tags = [tag.strip() for tag in payload.tags if tag.strip()]
    with db_connection() as connection:
        connection.execute("INSERT INTO prompt_templates (id, title, description, category, tags_json, content, system_prompt, latest_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", (prompt_id, payload.title.strip(), payload.description.strip(), payload.category.strip(), json.dumps(tags), payload.content, payload.system_prompt, 1, timestamp, timestamp))
        append_prompt_revision(connection, prompt_id, 1, payload.content, payload.system_prompt, payload.change_note)
    prompt = get_prompt_record(prompt_id)
    assert prompt is not None
    return prompt


@app.get("/api/prompts/{prompt_id}", response_model=PromptTemplate, tags=["prompts"])
def get_prompt(prompt_id: str) -> PromptTemplate:
    prompt = get_prompt_record(prompt_id)
    if prompt is None:
        raise HTTPException(status_code=404, detail="Prompt template not found")
    return prompt


@app.put("/api/prompts/{prompt_id}", response_model=PromptTemplate, tags=["prompts"])
def update_prompt(prompt_id: str, payload: PromptTemplateUpdate) -> PromptTemplate:
    current = get_prompt_record(prompt_id, include_revisions=False)
    if current is None:
        raise HTTPException(status_code=404, detail="Prompt template not found")
    fields = payload.model_dump(exclude_unset=True)
    content = fields.get("content", current.content)
    system_prompt = fields.get("system_prompt", current.system_prompt)
    changed_content = content != current.content or system_prompt != current.system_prompt
    next_version = current.latest_version + 1 if changed_content else current.latest_version
    tags = fields.get("tags", current.tags)
    with db_connection() as connection:
        connection.execute("UPDATE prompt_templates SET title = ?, description = ?, category = ?, tags_json = ?, content = ?, system_prompt = ?, latest_version = ?, updated_at = ? WHERE id = ?", (fields.get("title", current.title).strip(), fields.get("description", current.description).strip(), fields.get("category", current.category).strip(), json.dumps([tag.strip() for tag in tags if tag.strip()]), content, system_prompt, next_version, now_string(), prompt_id))
        if changed_content:
            append_prompt_revision(connection, prompt_id, next_version, content, system_prompt, fields.get("change_note") or "Updated prompt")
    updated = get_prompt_record(prompt_id)
    assert updated is not None
    return updated


@app.post("/api/prompts/{prompt_id}/revisions/{version}/restore", response_model=PromptTemplate, tags=["prompts"])
def restore_prompt_revision(prompt_id: str, version: int) -> PromptTemplate:
    current = get_prompt_record(prompt_id, include_revisions=False)
    if current is None:
        raise HTTPException(status_code=404, detail="Prompt template not found")
    with db_connection() as connection:
        revision = connection.execute("SELECT * FROM prompt_revisions WHERE prompt_id = ? AND version = ?", (prompt_id, version)).fetchone()
        if revision is None:
            raise HTTPException(status_code=404, detail="Prompt revision not found")
        next_version = current.latest_version + 1
        connection.execute("UPDATE prompt_templates SET content = ?, system_prompt = ?, latest_version = ?, updated_at = ? WHERE id = ?", (revision["content"], revision["system_prompt"], next_version, now_string(), prompt_id))
        append_prompt_revision(connection, prompt_id, next_version, revision["content"], revision["system_prompt"], f"Restored version {version}")
    restored = get_prompt_record(prompt_id)
    assert restored is not None
    return restored


@app.delete("/api/prompts/{prompt_id}", status_code=204, tags=["prompts"])
def delete_prompt(prompt_id: str) -> Response:
    with db_connection() as connection:
        row = connection.execute("SELECT id FROM prompt_templates WHERE id = ?", (prompt_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Prompt template not found")
        connection.execute("DELETE FROM prompt_revisions WHERE prompt_id = ?", (prompt_id,))
        connection.execute("DELETE FROM prompt_templates WHERE id = ?", (prompt_id,))
    return Response(status_code=204)


@app.get("/api/comparisons", response_model=list[Comparison], tags=["comparisons"])
def list_comparisons() -> list[Comparison]:
    with db_connection() as connection:
        rows = connection.execute("SELECT * FROM comparisons WHERE mode = 'live' ORDER BY created_at DESC LIMIT 25").fetchall()
        result_rows = connection.execute("SELECT * FROM comparison_results ORDER BY rowid").fetchall()
    results: dict[str, list[ComparisonResult]] = {}
    for row in result_rows:
        result = row_to_comparison_result(row)
        results.setdefault(result.comparison_id, []).append(result)
    return [Comparison(id=row["id"], title=row["title"], prompt=row["prompt"], system_prompt=row["system_prompt"], created_at=row["created_at"], results=results.get(row["id"], [])) for row in rows]


@app.post("/api/comparisons", response_model=Comparison, status_code=201, tags=["comparisons"])
async def create_comparison(payload: ComparisonCreate) -> Comparison:
    unique_targets = {(target.provider, target.model) for target in payload.targets}
    if len(unique_targets) != len(payload.targets):
        raise HTTPException(status_code=422, detail="Each comparison target must be unique")
    for target in payload.targets:
        require_live_provider(target.provider)
    messages = build_chat_messages(payload.system_prompt, [], payload.prompt)
    reservations = meter.reserve([(target.provider, target.model, messages) for target in payload.targets], payload.max_tokens)
    comparison_id, timestamp = str(uuid4()), now_string()
    with db_connection() as connection:
        connection.execute("INSERT INTO comparisons (id, title, prompt, system_prompt, mode, created_at) VALUES (?, ?, ?, ?, 'live', ?)", (comparison_id, payload.title.strip(), payload.prompt, payload.system_prompt, timestamp))
    results = await asyncio.gather(*(run_comparison_target(reservation, comparison_id, payload, target) for reservation, target in zip(reservations, payload.targets, strict=True)))
    with db_connection() as connection:
        for result in results:
            connection.execute("INSERT INTO comparison_results (id, comparison_id, provider, model, response, status, latency_ms, prompt_tokens, completion_tokens, cost_usd, token_source, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", (result.id, result.comparison_id, result.provider, result.model, result.response, result.status, result.latency_ms, result.prompt_tokens, result.completion_tokens, result.cost_usd, result.token_source, result.error, result.created_at.isoformat()))
    return Comparison(id=comparison_id, title=payload.title.strip(), prompt=payload.prompt, system_prompt=payload.system_prompt, created_at=timestamp, results=results)


@app.delete("/api/comparisons/{comparison_id}", status_code=204, tags=["comparisons"])
def delete_comparison(comparison_id: str) -> Response:
    with db_connection() as connection:
        row = connection.execute("SELECT id FROM comparisons WHERE id = ?", (comparison_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Comparison not found")
        connection.execute("DELETE FROM comparison_results WHERE comparison_id = ?", (comparison_id,))
        connection.execute("DELETE FROM comparisons WHERE id = ?", (comparison_id,))
    return Response(status_code=204)


@app.get("/api/evaluations", response_model=list[Evaluation], tags=["evaluations"])
def list_evaluations() -> list[Evaluation]:
    with db_connection() as connection:
        rows = connection.execute("SELECT * FROM evaluations ORDER BY created_at DESC LIMIT 50").fetchall()
        result_rows = connection.execute("SELECT * FROM evaluation_results").fetchall()
    results: dict[str, list[EvaluationResult]] = {}
    for row in result_rows:
        result = row_to_evaluation_result(row)
        results.setdefault(result.evaluation_id, []).append(result)
    return [Evaluation(id=row["id"], title=row["title"], input=row["input"], output=row["output"], passed=bool(row["passed"]), created_at=row["created_at"], results=results.get(row["id"], [])) for row in rows]


@app.post("/api/evaluations", response_model=Evaluation, status_code=201, tags=["evaluations"])
def create_evaluation(payload: EvaluationCreate) -> Evaluation:
    evaluation_id = str(uuid4())
    results: list[EvaluationResult] = []
    for assertion in payload.assertions:
        passed, detail = evaluate_assertion(payload.output, assertion)
        results.append(EvaluationResult(id=str(uuid4()), evaluation_id=evaluation_id, assertion_type=assertion.type, expected=assertion.value, passed=passed, detail=detail))
    passed = all(result.passed for result in results)
    timestamp = now_string()
    with db_connection() as connection:
        connection.execute("INSERT INTO evaluations (id, title, input, output, passed, created_at) VALUES (?, ?, ?, ?, ?, ?)", (evaluation_id, payload.title.strip(), payload.input, payload.output, int(passed), timestamp))
        for result in results:
            connection.execute("INSERT INTO evaluation_results (id, evaluation_id, assertion_type, expected, passed, detail) VALUES (?, ?, ?, ?, ?, ?)", (result.id, result.evaluation_id, result.assertion_type, result.expected, int(result.passed), result.detail))
    return Evaluation(id=evaluation_id, title=payload.title.strip(), input=payload.input, output=payload.output, passed=passed, created_at=timestamp, results=results)


@app.delete("/api/evaluations/{evaluation_id}", status_code=204, tags=["evaluations"])
def delete_evaluation(evaluation_id: str) -> Response:
    with db_connection() as connection:
        row = connection.execute("SELECT id FROM evaluations WHERE id = ?", (evaluation_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Evaluation not found")
        connection.execute("DELETE FROM evaluation_results WHERE evaluation_id = ?", (evaluation_id,))
        connection.execute("DELETE FROM evaluations WHERE id = ?", (evaluation_id,))
    return Response(status_code=204)


EXPORT_STYLES = """
body{font:16px/1.65 system-ui,sans-serif;color:#21142a;max-width:720px;margin:48px auto;padding:0 20px}
h1{font-size:28px;line-height:1.2}article{border-top:1px solid #e6dfe9;padding:20px 0;overflow-wrap:anywhere}
article>h2:first-child{font-size:14px;color:#6b5a73;margin:0 0 8px}.typed{white-space:pre-wrap;margin:0}
.user{background:#f9eef9;border:0;border-radius:12px;padding:16px 20px;margin:20px 0}
pre{background:#f6f1f7;border-radius:8px;padding:14px;overflow-x:auto}code{font:14px/1.6 ui-monospace,monospace}
table{border-collapse:collapse}th,td{border-bottom:1px solid #e6dfe9;padding:6px 12px;text-align:left}
blockquote{margin:0;padding-left:16px;border-left:3px solid #e6dfe9;color:#6b5a73}a{color:#8a158f}
"""

# Replies are untrusted: raw HTML stays text, unsafe link types are refused, and images are left as links so that
# opening an export never contacts an address the model chose.
export_markdown = MarkdownIt("commonmark", {"html": False}).enable(["table", "strikethrough"]).disable("image")


@app.get("/api/exports/conversations/{conversation_id}", tags=["exports"])
def export_conversation(conversation_id: str, format: Literal["json", "markdown", "csv", "html"] = "json") -> Response:
    conversation = get_conversation_record(conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    with db_connection() as connection:
        run_rows = connection.execute("SELECT * FROM runs WHERE conversation_id = ? ORDER BY created_at", (conversation_id,)).fetchall()
    runs = [row_to_run(row) for row in run_rows]
    # HTTP headers cannot carry every script, so the file name keeps only plain letters and digits.
    slug = re.sub(r"[^a-z0-9]+", "-", conversation.title.lower())[:48].strip("-")
    filename_base = f"promptdeck-{slug or 'conversation'}"
    if format == "json":
        content = json.dumps({"conversation": conversation.model_dump(mode="json", exclude={"models", "total_tokens"}), "runs": [run.model_dump(mode="json") for run in runs]}, indent=2)
        media_type, extension = "application/json", "json"
    elif format == "markdown":
        blocks = [f"# {conversation.title}", f"_Exported {now().strftime('%Y-%m-%d %H:%M UTC')}_"]
        blocks.extend(f"\n## {message.role.title()}{f' · {message.model}' if message.model else ''}\n\n{message.content}" for message in conversation.messages)
        if runs:
            blocks.append("\n## Run telemetry\n\n| Provider | Model | Latency | Tokens | Cost |\n| --- | --- | ---: | ---: | ---: |")
            blocks.extend(f"| {run.provider} | {run.model} | {run.latency_ms} ms | {run.prompt_tokens + run.completion_tokens} | {run.cost_usd if run.cost_usd is not None else '—'} |" for run in runs)
        content, media_type, extension = "\n".join(blocks), "text/markdown", "md"
    elif format == "csv":
        stream = io.StringIO()
        writer = csv.writer(stream)
        writer.writerow(["record_type", "role", "model", "content", "created_at", "provider", "latency_ms", "tokens", "cost_usd"])
        writer.writerows(["message", message.role, message.model or "", message.content, message.created_at.isoformat(), "", "", "", ""] for message in conversation.messages)
        writer.writerows(["run", "", run.model, "", run.created_at.isoformat(), run.provider, run.latency_ms, run.prompt_tokens + run.completion_tokens, run.cost_usd if run.cost_usd is not None else ""] for run in runs)
        content, media_type, extension = stream.getvalue(), "text/csv", "csv"
    else:
        blocks = [
            f"<article class='{message.role}'><h2>{html.escape(message.role.title())}{f' · {html.escape(message.model)}' if message.model else ''}</h2>"
            # Prompts are shown as typed; only replies are written as Markdown.
            + (export_markdown.render(message.content) if message.role == "assistant" else f"<p class='typed'>{html.escape(message.content)}</p>")
            + "</article>"
            for message in conversation.messages
        ]
        title = html.escape(conversation.title)
        content = f"<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width'><title>{title}</title><style>{EXPORT_STYLES}</style></head><body><h1>{title}</h1>{''.join(blocks)}</body></html>"
        media_type, extension = "text/html", "html"
    return Response(content=content, media_type=f"{media_type}; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{filename_base}.{extension}"'})



# --- Quality tooling: suites, human feedback, and local-only safety checks ---


class RunFeedbackCreate(BaseModel):
    rating: Literal[-1, 1]
    comment: str | None = Field(default=None, max_length=2_000)


class RunFeedback(BaseModel):
    id: str
    run_id: str
    rating: Literal[-1, 1]
    comment: str | None = None
    created_at: datetime


class SafetyScanRequest(BaseModel):
    content: str = Field(min_length=1, max_length=50_000)


class SafetyFinding(BaseModel):
    category: Literal["secret", "pii"]
    kind: str
    severity: Literal["medium", "high", "critical"]
    start: int
    end: int
    masked_match: str


class SafetyScan(BaseModel):
    safe: bool
    risk_level: Literal["none", "medium", "high", "critical"]
    findings: list[SafetyFinding]
    redacted_content: str


class TestCaseCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    input: str = Field(min_length=1, max_length=50_000)
    assertions: list[EvaluationAssertion] = Field(min_length=1, max_length=20)


class TestSuiteCreate(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    prompt_template: str = Field(min_length=1, max_length=50_000)
    system_prompt: str = Field(default="You are a helpful assistant.", max_length=20_000)
    cases: list[TestCaseCreate] = Field(min_length=1, max_length=25)


class TestCaseUpdate(TestCaseCreate):
    id: str | None = None


class TestSuiteUpdate(TestSuiteCreate):
    cases: list[TestCaseUpdate] = Field(min_length=1, max_length=25)


class TestSuiteCase(TestCaseCreate):
    id: str
    suite_id: str
    created_at: datetime


class AssertionOutcome(BaseModel):
    assertion_type: str
    expected: str | None = None
    passed: bool
    detail: str


class TestCaseRun(BaseModel):
    id: str
    suite_run_id: str
    case_id: str
    case_name: str
    response: str
    status: Literal["complete", "error"]
    passed: bool
    latency_ms: int
    prompt_tokens: int
    completion_tokens: int
    cost_usd: float | None
    token_source: Literal["estimated", "provider"]
    error: str | None = None
    outcomes: list[AssertionOutcome] = Field(default_factory=list)
    created_at: datetime


class TestSuiteRun(BaseModel):
    id: str
    suite_id: str
    provider: str
    model: str
    status: Literal["complete", "error"]
    total_cases: int
    passed_cases: int
    failed_cases: int
    created_at: datetime
    case_runs: list[TestCaseRun] = Field(default_factory=list)


class TestSuite(BaseModel):
    id: str
    title: str
    description: str
    prompt_template: str
    system_prompt: str
    created_at: datetime
    updated_at: datetime
    cases: list[TestSuiteCase] = Field(default_factory=list)
    runs: list[TestSuiteRun] = Field(default_factory=list)


class TestSuiteRunRequest(BaseModel):
    provider: str
    model: str = Field(min_length=1, max_length=180)
    temperature: float | None = Field(default=None, ge=0, le=2)
    max_tokens: int = Field(default=4096, ge=1, le=64_000)


def initialize_quality_database() -> None:
    with db_connection() as connection:
        connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS run_feedback (
              id TEXT PRIMARY KEY,
              run_id TEXT NOT NULL,
              rating INTEGER NOT NULL CHECK(rating IN (-1, 1)),
              comment TEXT,
              created_at TEXT NOT NULL,
              FOREIGN KEY(run_id) REFERENCES runs(id)
            );
            CREATE TABLE IF NOT EXISTS test_suites (
              id TEXT PRIMARY KEY,
              title TEXT NOT NULL,
              description TEXT NOT NULL,
              prompt_template TEXT NOT NULL,
              system_prompt TEXT NOT NULL,
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS test_cases (
              id TEXT PRIMARY KEY,
              suite_id TEXT NOT NULL,
              name TEXT NOT NULL,
              input TEXT NOT NULL,
              assertions_json TEXT NOT NULL,
              created_at TEXT NOT NULL,
              FOREIGN KEY(suite_id) REFERENCES test_suites(id)
            );
            CREATE TABLE IF NOT EXISTS test_suite_runs (
              id TEXT PRIMARY KEY,
              suite_id TEXT NOT NULL,
              provider TEXT NOT NULL,
              model TEXT NOT NULL,
              mode TEXT NOT NULL,
              status TEXT NOT NULL,
              total_cases INTEGER NOT NULL,
              passed_cases INTEGER NOT NULL,
              failed_cases INTEGER NOT NULL,
              created_at TEXT NOT NULL,
              FOREIGN KEY(suite_id) REFERENCES test_suites(id)
            );
            CREATE TABLE IF NOT EXISTS test_case_runs (
              id TEXT PRIMARY KEY,
              suite_run_id TEXT NOT NULL,
              case_id TEXT NOT NULL,
              case_name TEXT NOT NULL,
              response TEXT NOT NULL,
              status TEXT NOT NULL,
              passed INTEGER NOT NULL,
              latency_ms INTEGER NOT NULL,
              prompt_tokens INTEGER NOT NULL,
              completion_tokens INTEGER NOT NULL,
              cost_usd REAL,
              token_source TEXT NOT NULL,
              error TEXT,
              outcomes_json TEXT NOT NULL,
              created_at TEXT NOT NULL,
              FOREIGN KEY(suite_run_id) REFERENCES test_suite_runs(id),
              FOREIGN KEY(case_id) REFERENCES test_cases(id)
            );
            CREATE INDEX IF NOT EXISTS run_feedback_run_id ON run_feedback(run_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS test_cases_suite_id ON test_cases(suite_id);
            CREATE INDEX IF NOT EXISTS test_suite_runs_suite_id ON test_suite_runs(suite_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS test_case_runs_suite_run_id ON test_case_runs(suite_run_id);
            """
        )
        columns = {row["name"] for row in connection.execute("PRAGMA table_info(test_cases)")}
        for column in ("position", "removed"):
            if column not in columns:
                connection.execute(f"ALTER TABLE test_cases ADD COLUMN {column} INTEGER NOT NULL DEFAULT 0")


def row_to_test_case(row: sqlite3.Row) -> TestSuiteCase:
    return TestSuiteCase(
        id=row["id"], suite_id=row["suite_id"], name=row["name"], input=row["input"],
        assertions=[EvaluationAssertion.model_validate(item) for item in json.loads(row["assertions_json"])], created_at=row["created_at"],
    )


def row_to_test_case_run(row: sqlite3.Row) -> TestCaseRun:
    return TestCaseRun(
        id=row["id"], suite_run_id=row["suite_run_id"], case_id=row["case_id"], case_name=row["case_name"], response=row["response"],
        status=row["status"], passed=bool(row["passed"]), latency_ms=row["latency_ms"], prompt_tokens=row["prompt_tokens"],
        completion_tokens=row["completion_tokens"], cost_usd=row["cost_usd"], token_source=row["token_source"], error=row["error"],
        outcomes=[AssertionOutcome.model_validate(item) for item in json.loads(row["outcomes_json"])], created_at=row["created_at"],
    )


def get_test_suite_record(suite_id: str, include_runs: bool = True) -> TestSuite | None:
    with db_connection() as connection:
        suite_row = connection.execute("SELECT * FROM test_suites WHERE id = ?", (suite_id,)).fetchone()
        if suite_row is None:
            return None
        case_rows = connection.execute("SELECT * FROM test_cases WHERE suite_id = ? AND removed = 0 ORDER BY position, created_at, rowid", (suite_id,)).fetchall()
        runs: list[TestSuiteRun] = []
        if include_runs:
            run_rows = connection.execute("SELECT * FROM test_suite_runs WHERE suite_id = ? AND mode = 'live' ORDER BY created_at DESC LIMIT 20", (suite_id,)).fetchall()
            if run_rows:
                run_ids = [row["id"] for row in run_rows]
                placeholders = ",".join("?" for _ in run_ids)
                case_run_rows = connection.execute(f"SELECT * FROM test_case_runs WHERE suite_run_id IN ({placeholders}) ORDER BY rowid", run_ids).fetchall()
                grouped_case_runs: dict[str, list[TestCaseRun]] = {}
                for case_run_row in case_run_rows:
                    case_run = row_to_test_case_run(case_run_row)
                    grouped_case_runs.setdefault(case_run.suite_run_id, []).append(case_run)
                runs = [TestSuiteRun(id=row["id"], suite_id=row["suite_id"], provider=row["provider"], model=row["model"], status=row["status"], total_cases=row["total_cases"], passed_cases=row["passed_cases"], failed_cases=row["failed_cases"], created_at=row["created_at"], case_runs=grouped_case_runs.get(row["id"], [])) for row in run_rows]
    return TestSuite(id=suite_row["id"], title=suite_row["title"], description=suite_row["description"], prompt_template=suite_row["prompt_template"], system_prompt=suite_row["system_prompt"], created_at=suite_row["created_at"], updated_at=suite_row["updated_at"], cases=[row_to_test_case(row) for row in case_rows], runs=runs)


def test_case_prompt(suite: TestSuite, case: TestSuiteCase) -> str:
    return suite.prompt_template.replace("{{input}}", case.input)


async def run_test_case(reservation: int, suite_run_id: str, suite: TestSuite, case: TestSuiteCase, request: TestSuiteRunRequest, spec: ProviderSpec, limiter: asyncio.Semaphore) -> TestCaseRun:
    async with limiter:
        run = await execute_prompt(reservation, spec, request.model, suite.system_prompt, test_case_prompt(suite, case), request.temperature, request.max_tokens)
    outcomes: list[AssertionOutcome] = []
    if run.error is None:
        for assertion in case.assertions:
            passed, detail = evaluate_assertion(run.text, assertion)
            outcomes.append(AssertionOutcome(assertion_type=assertion.type, expected=assertion.value, passed=passed, detail=detail))
    return TestCaseRun(id=str(uuid4()), suite_run_id=suite_run_id, case_id=case.id, case_name=case.name, response=run.text, status="error" if run.error else "complete", passed=run.error is None and all(outcome.passed for outcome in outcomes), latency_ms=run.latency_ms, prompt_tokens=run.prompt_tokens, completion_tokens=run.completion_tokens, cost_usd=run.cost_usd, token_source=run.token_source, error=run.error, outcomes=outcomes, created_at=now_string())


SAFETY_PATTERNS: tuple[tuple[str, Literal["secret", "pii"], Literal["medium", "high", "critical"], re.Pattern[str]], ...] = (
    ("OpenAI-style API key", "secret", "critical", re.compile(r"\bsk-[A-Za-z0-9_-]{20,}\b")),
    ("AWS access key", "secret", "critical", re.compile(r"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b")),
    ("Private key block", "secret", "critical", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----")),
    ("Credential assignment", "secret", "high", re.compile(r"(?i)\b(?:api[_-]?key|access[_-]?token|password|secret)\s*[:=]\s*[^\s'\"]{8,}")),
    ("Email address", "pii", "medium", re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.IGNORECASE)),
    ("Phone number", "pii", "medium", re.compile(r"(?<!\w)(?:\+?\d[\d(). -]{8,}\d)(?!\w)")),
)


def scan_sensitive_content(content: str) -> SafetyScan:
    findings: list[SafetyFinding] = []
    spans: list[tuple[int, int]] = []
    for kind, category, severity, pattern in SAFETY_PATTERNS:
        for match in pattern.finditer(content):
            start, end = match.span()
            if any(start < existing_end and end > existing_start for existing_start, existing_end in spans):
                continue
            spans.append((start, end))
            findings.append(SafetyFinding(category=category, kind=kind, severity=severity, start=start, end=end, masked_match=f"[REDACTED {category}]") )
    findings.sort(key=lambda item: item.start)
    redacted = content
    for finding in reversed(findings):
        redacted = redacted[:finding.start] + finding.masked_match + redacted[finding.end:]
    severities = {finding.severity for finding in findings}
    risk_level: Literal["none", "medium", "high", "critical"] = "critical" if "critical" in severities else "high" if "high" in severities else "medium" if "medium" in severities else "none"
    return SafetyScan(safe=not findings, risk_level=risk_level, findings=findings, redacted_content=redacted)


initialize_quality_database()


@app.post("/api/runs/{run_id}/feedback", response_model=RunFeedback, status_code=201, tags=["feedback"])
def create_run_feedback(run_id: str, payload: RunFeedbackCreate) -> RunFeedback:
    with db_connection() as connection:
        run = connection.execute("SELECT id FROM runs WHERE id = ?", (run_id,)).fetchone()
        if run is None:
            raise HTTPException(status_code=404, detail="Run not found")
        feedback = RunFeedback(id=str(uuid4()), run_id=run_id, rating=payload.rating, comment=payload.comment.strip() if payload.comment else None, created_at=now_string())
        connection.execute("INSERT INTO run_feedback (id, run_id, rating, comment, created_at) VALUES (?, ?, ?, ?, ?)", (feedback.id, feedback.run_id, feedback.rating, feedback.comment, feedback.created_at.isoformat()))
    return feedback


@app.get("/api/runs/{run_id}/feedback", response_model=list[RunFeedback], tags=["feedback"])
def list_run_feedback(run_id: str) -> list[RunFeedback]:
    with db_connection() as connection:
        rows = connection.execute("SELECT * FROM run_feedback WHERE run_id = ? ORDER BY created_at DESC", (run_id,)).fetchall()
    return [RunFeedback(id=row["id"], run_id=row["run_id"], rating=row["rating"], comment=row["comment"], created_at=row["created_at"]) for row in rows]


@app.post("/api/safety/scan", response_model=SafetyScan, tags=["safety"])
def scan_safety(payload: SafetyScanRequest) -> SafetyScan:
    """Scan in process only. Prompt content and scan findings are deliberately not persisted."""
    return scan_sensitive_content(payload.content)


@app.get("/api/test-suites", response_model=list[TestSuite], tags=["testing"])
def list_test_suites() -> list[TestSuite]:
    with db_connection() as connection:
        rows = connection.execute("SELECT id FROM test_suites ORDER BY updated_at DESC LIMIT 50").fetchall()
    return [suite for row in rows if (suite := get_test_suite_record(row["id"])) is not None]


def insert_test_case(connection: sqlite3.Connection, suite_id: str, position: int, case: TestCaseCreate, timestamp: str) -> None:
    assertions = json.dumps([assertion.model_dump() for assertion in case.assertions])
    connection.execute("INSERT INTO test_cases (id, suite_id, name, input, assertions_json, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", (str(uuid4()), suite_id, case.name.strip(), case.input, assertions, position, timestamp))


@app.post("/api/test-suites", response_model=TestSuite, status_code=201, tags=["testing"])
def create_test_suite(payload: TestSuiteCreate) -> TestSuite:
    suite_id, timestamp = str(uuid4()), now_string()
    with db_connection() as connection:
        connection.execute("INSERT INTO test_suites (id, title, description, prompt_template, system_prompt, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)", (suite_id, payload.title.strip(), payload.description.strip(), payload.prompt_template, payload.system_prompt, timestamp, timestamp))
        for position, case in enumerate(payload.cases):
            insert_test_case(connection, suite_id, position, case, timestamp)
    suite = get_test_suite_record(suite_id)
    assert suite is not None
    return suite


@app.get("/api/test-suites/{suite_id}", response_model=TestSuite, tags=["testing"])
def get_test_suite(suite_id: str) -> TestSuite:
    suite = get_test_suite_record(suite_id)
    if suite is None:
        raise HTTPException(status_code=404, detail="Test suite not found")
    return suite


@app.put("/api/test-suites/{suite_id}", response_model=TestSuite, tags=["testing"])
def update_test_suite(suite_id: str, payload: TestSuiteUpdate) -> TestSuite:
    """Save the suite as given. Past runs are kept.

    A case whose input or checks change becomes a new case, so earlier results are never shown against rules they were
    not judged by. Cases that are replaced or left out are hidden, not deleted, because past runs refer to them.
    """
    current = get_test_suite_record(suite_id, include_runs=False)
    if current is None:
        raise HTTPException(status_code=404, detail="Test suite not found")
    existing = {case.id: case for case in current.cases}
    timestamp = now_string()
    with db_connection() as connection:
        connection.execute("UPDATE test_suites SET title = ?, description = ?, prompt_template = ?, system_prompt = ?, updated_at = ? WHERE id = ?", (payload.title.strip(), payload.description.strip(), payload.prompt_template, payload.system_prompt, timestamp, suite_id))
        for position, case in enumerate(payload.cases):
            previous = existing.get(case.id) if case.id else None
            if previous and previous.input == case.input and previous.assertions == case.assertions:
                del existing[previous.id]
                connection.execute("UPDATE test_cases SET name = ?, position = ? WHERE id = ?", (case.name.strip(), position, previous.id))
            else:
                insert_test_case(connection, suite_id, position, case, timestamp)
        connection.executemany("UPDATE test_cases SET removed = 1 WHERE id = ?", [(case_id,) for case_id in existing])
    suite = get_test_suite_record(suite_id)
    assert suite is not None
    return suite


@app.post("/api/test-suites/{suite_id}/runs", response_model=TestSuiteRun, status_code=201, tags=["testing"])
async def run_test_suite(suite_id: str, payload: TestSuiteRunRequest) -> TestSuiteRun:
    suite = get_test_suite_record(suite_id, include_runs=False)
    if suite is None:
        raise HTTPException(status_code=404, detail="Test suite not found")
    spec = require_live_provider(payload.provider)
    reservations = meter.reserve(
        [(spec.id, payload.model, build_chat_messages(suite.system_prompt, [], test_case_prompt(suite, case))) for case in suite.cases],
        payload.max_tokens,
    )
    limiter = asyncio.Semaphore(MAX_PARALLEL_CASES)
    suite_run_id, timestamp = str(uuid4()), now_string()
    case_runs = await asyncio.gather(*(run_test_case(reservation, suite_run_id, suite, case, payload, spec, limiter) for reservation, case in zip(reservations, suite.cases, strict=True)))
    completed = all(case_run.status == "complete" for case_run in case_runs)
    run = TestSuiteRun(id=suite_run_id, suite_id=suite_id, provider=payload.provider, model=payload.model, status="complete" if completed else "error", total_cases=len(case_runs), passed_cases=sum(case_run.passed for case_run in case_runs), failed_cases=sum(not case_run.passed for case_run in case_runs), created_at=timestamp, case_runs=case_runs)
    with db_connection() as connection:
        connection.execute("INSERT INTO test_suite_runs (id, suite_id, provider, model, mode, status, total_cases, passed_cases, failed_cases, created_at) VALUES (?, ?, ?, ?, 'live', ?, ?, ?, ?, ?)", (run.id, run.suite_id, run.provider, run.model, run.status, run.total_cases, run.passed_cases, run.failed_cases, run.created_at.isoformat()))
        connection.execute("UPDATE test_suites SET updated_at = ? WHERE id = ?", (now_string(), suite_id))
        for case_run in case_runs:
            connection.execute("INSERT INTO test_case_runs (id, suite_run_id, case_id, case_name, response, status, passed, latency_ms, prompt_tokens, completion_tokens, cost_usd, token_source, error, outcomes_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", (case_run.id, case_run.suite_run_id, case_run.case_id, case_run.case_name, case_run.response, case_run.status, int(case_run.passed), case_run.latency_ms, case_run.prompt_tokens, case_run.completion_tokens, case_run.cost_usd, case_run.token_source, case_run.error, json.dumps([outcome.model_dump() for outcome in case_run.outcomes]), case_run.created_at.isoformat()))
    return run


@app.delete("/api/test-suites/{suite_id}", status_code=204, tags=["testing"])
def delete_test_suite(suite_id: str) -> Response:
    with db_connection() as connection:
        row = connection.execute("SELECT id FROM test_suites WHERE id = ?", (suite_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Test suite not found")
        connection.execute("DELETE FROM test_case_runs WHERE suite_run_id IN (SELECT id FROM test_suite_runs WHERE suite_id = ?)", (suite_id,))
        connection.execute("DELETE FROM test_suite_runs WHERE suite_id = ?", (suite_id,))
        connection.execute("DELETE FROM test_cases WHERE suite_id = ?", (suite_id,))
        connection.execute("DELETE FROM test_suites WHERE id = ?", (suite_id,))
    return Response(status_code=204)
