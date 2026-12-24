"""Provider catalogue, live model discovery, pricing, and streaming execution."""

from __future__ import annotations

import asyncio
import os
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any

import httpx
import litellm

MODEL_CACHE_SECONDS = 600
REQUEST_TIMEOUT_SECONDS = 300
NON_CHAT_MARKERS = (
    "audio", "babbage", "dall-e", "davinci", "embed", "guard", "gpt-3.5-turbo-instruct", "image", "imagen", "live",
    "moderation", "realtime", "search", "sora", "transcribe", "tts", "veo", "whisper",
)


@dataclass(frozen=True)
class ProviderSpec:
    id: str
    name: str
    color: str
    litellm_prefix: str
    # Preferred model when the provider reports it as available. Ollama has none: it depends on what is pulled.
    default_model: str | None
    env_key: str | None = None
    api_base_env: str | None = None

    @property
    def required_env(self) -> str:
        return self.env_key or self.api_base_env or ""

    def is_configured(self) -> bool:
        return bool(os.getenv(self.required_env, "").strip())


PROVIDER_SPECS = (
    ProviderSpec("openai", "OpenAI", "#5eead4", "openai", "gpt-6.2-sol", "OPENAI_API_KEY"),
    ProviderSpec("anthropic", "Anthropic", "#f6ad7b", "anthropic", "claude-opus-5-6", "ANTHROPIC_API_KEY"),
    ProviderSpec("google", "Google AI", "#8ab4f8", "gemini", "gemini-3.8-flash", "GEMINI_API_KEY"),
    ProviderSpec("groq", "Groq", "#fb7185", "groq", "openai/gpt-oss-120b", "GROQ_API_KEY"),
    ProviderSpec("ollama", "Ollama", "#cbd5e1", "ollama_chat", None, api_base_env="OLLAMA_BASE_URL"),
)
PROVIDER_BY_ID = {provider.id: provider for provider in PROVIDER_SPECS}

# USD per million tokens, used only when LiteLLM's price map has no entry yet.
# Source: https://platform.claude.com/docs/en/about-claude/pricing (checked 2026-12-24).
FALLBACK_PRICES: dict[tuple[str, str], tuple[float, float]] = {
    ("anthropic", "claude-fable-5-2"): (8.00, 40.00),
    ("anthropic", "claude-opus-5-6"): (4.00, 20.00),
    ("anthropic", "claude-sonnet-5-6"): (2.00, 10.00),
}


class ModelDiscoveryError(RuntimeError):
    """The provider's model list could not be loaded."""


@dataclass
class RunUsage:
    """Filled in while a stream is consumed."""

    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    finish_reason: str | None = None


@dataclass
class _CachedModels:
    models: list[str]
    credential: str
    loaded_at: float = field(default_factory=time.monotonic)


_model_cache: dict[str, _CachedModels] = {}


def _model_list_request(spec: ProviderSpec, credential: str) -> tuple[str, dict[str, str], dict[str, str]]:
    if spec.id == "openai":
        return "https://api.openai.com/v1/models", {"Authorization": f"Bearer {credential}"}, {}
    if spec.id == "groq":
        return "https://api.groq.com/openai/v1/models", {"Authorization": f"Bearer {credential}"}, {}
    if spec.id == "anthropic":
        return "https://api.anthropic.com/v1/models", {"x-api-key": credential, "anthropic-version": "2023-06-01"}, {"limit": "1000"}
    if spec.id == "google":
        return "https://generativelanguage.googleapis.com/v1beta/models", {"x-goog-api-key": credential}, {"pageSize": "1000"}
    return f"{credential.rstrip('/')}/api/tags", {}, {}


def parse_model_ids(provider_id: str, payload: dict[str, Any]) -> list[str]:
    if provider_id == "google":
        models = [
            item["name"].removeprefix("models/")
            for item in payload.get("models", [])
            if "generateContent" in item.get("supportedGenerationMethods", [])
        ]
    elif provider_id == "ollama":
        models = [item["name"] for item in payload.get("models", [])]
    else:
        models = [item["id"] for item in payload.get("data", [])]
    if provider_id != "ollama":
        models = [model for model in models if not any(marker in model.lower() for marker in NON_CHAT_MARKERS)]
    return sorted(set(models))


async def discover_models(spec: ProviderSpec, refresh: bool = False) -> list[str]:
    """Ask the provider which models this credential can use right now."""
    credential = os.getenv(spec.required_env, "").strip()
    cached = _model_cache.get(spec.id)
    if cached and not refresh and cached.credential == credential and time.monotonic() - cached.loaded_at < MODEL_CACHE_SECONDS:
        return cached.models
    url, headers, params = _model_list_request(spec, credential)
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            response = await client.get(url, headers=headers, params=params)
        response.raise_for_status()
        models = parse_model_ids(spec.id, response.json())
    except httpx.HTTPStatusError as error:
        status = error.response.status_code
        hint = f" Check {spec.required_env}." if status in (400, 401, 403) else ""
        raise ModelDiscoveryError(f"{spec.name} returned HTTP {status} for its model list.{hint}") from error
    except (httpx.HTTPError, httpx.InvalidURL) as error:
        raise ModelDiscoveryError(f"Could not reach {spec.name} to load its models.") from error
    except (ValueError, KeyError, TypeError, AttributeError) as error:
        raise ModelDiscoveryError(f"{spec.name} returned an unexpected model list.") from error
    _model_cache[spec.id] = _CachedModels(models, credential)
    return models


def choose_default_model(spec: ProviderSpec, models: list[str]) -> str | None:
    if spec.default_model and (not models or spec.default_model in models):
        return spec.default_model
    return models[0] if models else None


def estimate_cost_usd(provider_id: str, model: str, prompt_tokens: int, completion_tokens: int) -> float | None:
    """Price a run from known rates. Unknown and local models return None rather than a made-up value."""
    spec = PROVIDER_BY_ID.get(provider_id)
    if spec is None or spec.id == "ollama":
        return None
    try:
        input_cost, output_cost = litellm.cost_per_token(
            model=f"{spec.litellm_prefix}/{model}", prompt_tokens=prompt_tokens, completion_tokens=completion_tokens
        )
        total = input_cost + output_cost
    except Exception:  # LiteLLM raises several unrelated types for unmapped models.
        total = 0.0
    if total > 0:
        return round(total, 8)
    rates = FALLBACK_PRICES.get((provider_id, model))
    if rates is None:
        return None
    return round((prompt_tokens * rates[0] + completion_tokens * rates[1]) / 1_000_000, 8)


async def stream_completion(
    spec: ProviderSpec,
    model: str,
    messages: list[dict[str, str]],
    max_tokens: int,
    temperature: float | None,
    usage: RunUsage,
) -> AsyncIterator[str]:
    parameters: dict[str, Any] = {
        "model": f"{spec.litellm_prefix}/{model}",
        "messages": messages,
        "stream": True,
        "stream_options": {"include_usage": True},
        "timeout": REQUEST_TIMEOUT_SECONDS,
        # Current OpenAI models only accept the newer name for the output limit.
        "max_completion_tokens" if spec.id == "openai" else "max_tokens": max_tokens,
    }
    # Many current models reject sampling parameters, so send one only when the user chose a value.
    if temperature is not None:
        parameters["temperature"] = temperature
    if spec.api_base_env:
        parameters["api_base"] = os.environ[spec.api_base_env].strip().rstrip("/")

    response = await litellm.acompletion(**parameters)
    try:
        async for chunk in response:
            reported = getattr(chunk, "usage", None)
            if reported:
                usage.prompt_tokens = getattr(reported, "prompt_tokens", None) or usage.prompt_tokens
                usage.completion_tokens = getattr(reported, "completion_tokens", None) or usage.completion_tokens
            choices = getattr(chunk, "choices", None)
            if not choices:
                continue
            usage.finish_reason = getattr(choices[0], "finish_reason", None) or usage.finish_reason
            content = getattr(getattr(choices[0], "delta", None), "content", None)
            if content:
                yield content
    finally:
        # Close the upstream request too, so a stopped run does not keep generating billable tokens.
        close = getattr(response, "aclose", None)
        if close is not None:
            try:
                await asyncio.shield(close())
            except (Exception, asyncio.CancelledError):
                pass
