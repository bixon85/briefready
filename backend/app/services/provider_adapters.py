"""Provider-neutral LLM adapters.

Every adapter normalises results into ``ProviderResult``.  Network errors are
returned as structured failures instead of raised, so the router can report
provider-specific problems and decide whether fallback is allowed.
"""

from __future__ import annotations

import json
import time
from dataclasses import dataclass, field
from typing import Any, Iterator

import httpx
from pydantic import BaseModel, ValidationError


@dataclass
class ProviderResult:
    provider: str
    model: str
    task_type: str = ""
    ok: bool = False
    text: str = ""
    structured: dict[str, Any] | None = None
    finish_reason: str = ""
    input_tokens: int = 0
    output_tokens: int = 0
    latency_ms: float = 0.0
    request_id: str = ""
    retryable: bool = False
    capability_used: str = "text"
    error: str = ""
    meta: dict[str, Any] = field(default_factory=dict)

    def as_dict(self) -> dict[str, Any]:
        return {
            "provider": self.provider,
            "model": self.model,
            "task_type": self.task_type,
            "ok": self.ok,
            "text": self.text,
            "structured": self.structured,
            "finish_reason": self.finish_reason,
            "input_tokens": self.input_tokens,
            "output_tokens": self.output_tokens,
            "latency_ms": round(self.latency_ms, 2),
            "request_id": self.request_id,
            "retryable": self.retryable,
            "capability_used": self.capability_used,
            "error": self.error,
            "meta": self.meta,
        }


def _schema_dict(schema: type[BaseModel] | dict[str, Any]) -> dict[str, Any]:
    if isinstance(schema, dict):
        return schema
    return schema.model_json_schema()


def _sanitize_gemini_schema(raw: dict[str, Any]) -> dict[str, Any]:
    """Convert Pydantic JSON Schema into a subset accepted by Gemini responseSchema."""
    defs = raw.get("$defs") or raw.get("definitions") or {}

    def _clean(node: Any, depth: int = 0) -> Any:
        if depth > 12:
            return {}
        if isinstance(node, list):
            return [_clean(item, depth + 1) for item in node]
        if not isinstance(node, dict):
            return node
        if "$ref" in node:
            ref_name = str(node["$ref"]).split("/")[-1]
            target = defs.get(ref_name)
            if isinstance(target, dict):
                return _clean(target, depth + 1)
        # Gemini does not accept anyOf with null in many cases; unwrap first non-null type.
        if "anyOf" in node and isinstance(node["anyOf"], list):
            non_null = [item for item in node["anyOf"] if isinstance(item, dict) and item.get("type") != "null"]
            if non_null:
                cleaned = _clean(non_null[0], depth + 1)
                if "description" in node and "description" not in cleaned:
                    cleaned["description"] = node["description"]
                return cleaned
        allowed = {
            "type", "description", "enum", "properties", "required", "items",
            "nullable", "format",
        }
        result: dict[str, Any] = {}
        for key, value in node.items():
            if key not in allowed:
                continue
            if key == "properties" and isinstance(value, dict):
                result[key] = {k: _clean(v, depth + 1) for k, v in value.items()}
            elif key == "items":
                result[key] = _clean(value, depth + 1)
            else:
                result[key] = value
        # Ensure required only references properties that actually exist.
        if "required" in result and "properties" in result and isinstance(result["required"], list):
            result["required"] = [r for r in result["required"] if r in result["properties"]]
        return result

    return _clean(raw)


def _parse_json(text: str) -> dict[str, Any] | None:
    try:
        start, end = text.find("{"), text.rfind("}")
        if start < 0 or end <= start:
            return None
        parsed = json.loads(text[start : end + 1])
        return parsed if isinstance(parsed, dict) else None
    except (ValueError, json.JSONDecodeError):
        return None


class LLMProvider:
    name = "base"
    local = False

    def __init__(
        self,
        api_key: str = "",
        base_url: str = "",
        model: str = "",
        timeout: float = 60.0,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.timeout = timeout
        self.transport = transport

    def capabilities(self) -> dict[str, bool]:
        return {"structured": False, "streaming": False, "models": False}

    def _client(self) -> httpx.Client:
        return httpx.Client(timeout=self.timeout, transport=self.transport)

    def _error(self, task: str, exc: Exception, started: float, retryable: bool | None = None) -> ProviderResult:
        retry = retryable if retryable is not None else isinstance(
            exc, (httpx.TimeoutException, httpx.ConnectError, httpx.NetworkError)
        )
        return ProviderResult(
            provider=self.name,
            model=self.model,
            task_type=task,
            ok=False,
            latency_ms=(time.monotonic() - started) * 1000,
            retryable=retry,
            error=f"{type(exc).__name__}: {exc}",
        )

    def generate(self, task: str, system: str, prompt: str, **kwargs: Any) -> ProviderResult:
        raise NotImplementedError

    def stream(self, task: str, system: str, prompt: str, **kwargs: Any) -> Iterator[str]:
        raise NotImplementedError

    def generate_structured(
        self, task: str, system: str, prompt: str, schema: type[BaseModel] | dict[str, Any], **kwargs: Any
    ) -> ProviderResult:
        raise NotImplementedError

    def health_check(self) -> ProviderResult:
        raise NotImplementedError

    def list_models(self) -> list[str]:
        return []


class OllamaProvider(LLMProvider):
    name = "ollama"
    local = True

    def __init__(self, base_url: str = "http://127.0.0.1:11434", model: str = "qwen3.5:4b", **kwargs: Any) -> None:
        super().__init__(api_key="", base_url=base_url or "http://127.0.0.1:11434", model=model, **kwargs)

    def capabilities(self) -> dict[str, bool]:
        return {"structured": True, "streaming": True, "models": True}

    def _payload(self, system: str, prompt: str, structured: bool, schema: Any = None, **kwargs: Any) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "model": self.model,
            "system": system,
            "prompt": prompt,
            "stream": False,
            "keep_alive": "10m",
            "options": {
                "temperature": kwargs.get("temperature", 0.0),
                "num_predict": kwargs.get("max_tokens", 1200),
            },
        }
        if structured:
            payload["format"] = _schema_dict(schema) if schema is not None else "json"
        return payload

    def generate(self, task: str, system: str, prompt: str, **kwargs: Any) -> ProviderResult:
        started = time.monotonic()
        try:
            with self._client() as client:
                response = client.post(f"{self.base_url}/api/generate", json=self._payload(system, prompt, False, **kwargs))
                response.raise_for_status()
                data = response.json()
            return ProviderResult(
                provider=self.name,
                model=self.model,
                task_type=task,
                ok=True,
                text=str(data.get("response", "")),
                finish_reason=str(data.get("done_reason", "stop") or "stop"),
                input_tokens=int(data.get("prompt_eval_count", 0) or 0),
                output_tokens=int(data.get("eval_count", 0) or 0),
                latency_ms=(time.monotonic() - started) * 1000,
                capability_used="text",
            )
        except Exception as exc:  # noqa: BLE001 - normalised into ProviderResult
            return self._error(task, exc, started)

    def generate_structured(
        self, task: str, system: str, prompt: str, schema: type[BaseModel] | dict[str, Any], **kwargs: Any
    ) -> ProviderResult:
        started = time.monotonic()
        try:
            with self._client() as client:
                response = client.post(
                    f"{self.base_url}/api/generate", json=self._payload(system, prompt, True, schema, **kwargs)
                )
                response.raise_for_status()
                data = response.json()
            text = str(data.get("response", ""))
            parsed = _parse_json(text)
            if parsed is None:
                return ProviderResult(
                    provider=self.name,
                    model=self.model,
                    task_type=task,
                    ok=False,
                    text=text,
                    retryable=True,
                    error="Provider returned non-JSON output",
                    latency_ms=(time.monotonic() - started) * 1000,
                    capability_used="json_schema",
                )
            if isinstance(schema, type) and issubclass(schema, BaseModel):
                try:
                    schema.model_validate(parsed)
                except ValidationError as exc:
                    return ProviderResult(
                        provider=self.name,
                        model=self.model,
                        task_type=task,
                        ok=False,
                        text=text,
                        retryable=True,
                        error=f"Schema validation failed: {exc.errors()[:2]}",
                        latency_ms=(time.monotonic() - started) * 1000,
                        capability_used="json_schema",
                    )
            return ProviderResult(
                provider=self.name,
                model=self.model,
                task_type=task,
                ok=True,
                text=text,
                structured=parsed,
                finish_reason=str(data.get("done_reason", "stop") or "stop"),
                input_tokens=int(data.get("prompt_eval_count", 0) or 0),
                output_tokens=int(data.get("eval_count", 0) or 0),
                latency_ms=(time.monotonic() - started) * 1000,
                capability_used="json_schema",
            )
        except Exception as exc:  # noqa: BLE001
            return self._error(task, exc, started)

    def stream(self, task: str, system: str, prompt: str, **kwargs: Any) -> Iterator[str]:
        payload = self._payload(system, prompt, False, **kwargs)
        payload["stream"] = True
        with self._client() as client:
            with client.stream("POST", f"{self.base_url}/api/generate", json=payload) as response:
                response.raise_for_status()
                for line in response.iter_lines():
                    if not line:
                        continue
                    try:
                        chunk = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    text = chunk.get("response", "")
                    if text:
                        yield str(text)

    def health_check(self) -> ProviderResult:
        started = time.monotonic()
        try:
            with self._client() as client:
                response = client.get(f"{self.base_url}/api/tags")
                response.raise_for_status()
                data = response.json()
            models = [str(item.get("name", "")) for item in data.get("models", []) if item.get("name")]
            available = self.model in models
            return ProviderResult(
                provider=self.name,
                model=self.model,
                task_type="health",
                ok=available,
                text="Ollama reachable" if available else "Ollama reachable but configured model is not installed",
                latency_ms=(time.monotonic() - started) * 1000,
                capability_used="health",
                error="" if available else f"Model {self.model} not found; available: {', '.join(models[:8])}",
                meta={"models": models},
            )
        except Exception as exc:  # noqa: BLE001
            return self._error("health", exc, started)

    def list_models(self) -> list[str]:
        with self._client() as client:
            response = client.get(f"{self.base_url}/api/tags")
            response.raise_for_status()
            data = response.json()
        return [str(item.get("name", "")) for item in data.get("models", []) if item.get("name")]


class OpenAICompatibleProvider(LLMProvider):
    name = "openai"
    local = False

    def capabilities(self) -> dict[str, bool]:
        return {"structured": True, "streaming": True, "models": True}

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"}

    def _payload(self, system: str, prompt: str, structured: bool, **kwargs: Any) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": prompt}],
            "temperature": kwargs.get("temperature", 0.0),
            "max_tokens": kwargs.get("max_tokens", 1200),
        }
        if structured:
            payload["response_format"] = {"type": "json_object"}
        return payload

    def generate(self, task: str, system: str, prompt: str, **kwargs: Any) -> ProviderResult:
        started = time.monotonic()
        try:
            with self._client() as client:
                response = client.post(
                    f"{self.base_url}/chat/completions",
                    headers=self._headers(),
                    json=self._payload(system, prompt, False, **kwargs),
                )
                response.raise_for_status()
                data = response.json()
            choice = (data.get("choices") or [{}])[0]
            usage = data.get("usage") or {}
            return ProviderResult(
                provider=self.name,
                model=str(data.get("model") or self.model),
                task_type=task,
                ok=True,
                text=str((choice.get("message") or {}).get("content") or ""),
                finish_reason=str(choice.get("finish_reason") or ""),
                input_tokens=int(usage.get("prompt_tokens", 0) or 0),
                output_tokens=int(usage.get("completion_tokens", 0) or 0),
                latency_ms=(time.monotonic() - started) * 1000,
                request_id=str(data.get("id") or ""),
                capability_used="text",
            )
        except Exception as exc:  # noqa: BLE001
            return self._error(task, exc, started)

    def generate_structured(
        self, task: str, system: str, prompt: str, schema: type[BaseModel] | dict[str, Any], **kwargs: Any
    ) -> ProviderResult:
        started = time.monotonic()
        try:
            with self._client() as client:
                response = client.post(
                    f"{self.base_url}/chat/completions",
                    headers=self._headers(),
                    json=self._payload(system, prompt, True, **kwargs),
                )
                response.raise_for_status()
                data = response.json()
            choice = (data.get("choices") or [{}])[0]
            text = str((choice.get("message") or {}).get("content") or "")
            parsed = _parse_json(text)
            usage = data.get("usage") or {}
            if parsed is None:
                return ProviderResult(
                    provider=self.name,
                    model=str(data.get("model") or self.model),
                    task_type=task,
                    ok=False,
                    text=text,
                    retryable=True,
                    error="Provider returned non-JSON output",
                    latency_ms=(time.monotonic() - started) * 1000,
                    capability_used="json_object",
                )
            if isinstance(schema, type) and issubclass(schema, BaseModel):
                try:
                    schema.model_validate(parsed)
                except ValidationError as exc:
                    return ProviderResult(
                        provider=self.name,
                        model=str(data.get("model") or self.model),
                        task_type=task,
                        ok=False,
                        text=text,
                        retryable=True,
                        error=f"Schema validation failed: {exc.errors()[:2]}",
                        latency_ms=(time.monotonic() - started) * 1000,
                        capability_used="json_object",
                    )
            return ProviderResult(
                provider=self.name,
                model=str(data.get("model") or self.model),
                task_type=task,
                ok=True,
                text=text,
                structured=parsed,
                finish_reason=str(choice.get("finish_reason") or ""),
                input_tokens=int(usage.get("prompt_tokens", 0) or 0),
                output_tokens=int(usage.get("completion_tokens", 0) or 0),
                latency_ms=(time.monotonic() - started) * 1000,
                request_id=str(data.get("id") or ""),
                capability_used="json_object",
            )
        except Exception as exc:  # noqa: BLE001
            return self._error(task, exc, started)

    def stream(self, task: str, system: str, prompt: str, **kwargs: Any) -> Iterator[str]:
        payload = self._payload(system, prompt, False, **kwargs)
        payload["stream"] = True
        with self._client() as client:
            with client.stream(
                "POST", f"{self.base_url}/chat/completions", headers=self._headers(), json=payload
            ) as response:
                response.raise_for_status()
                for line in response.iter_lines():
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if not data or data == "[DONE]":
                        continue
                    try:
                        chunk = json.loads(data)
                    except json.JSONDecodeError:
                        continue
                    delta = ((chunk.get("choices") or [{}])[0].get("delta") or {}).get("content")
                    if delta:
                        yield str(delta)

    def health_check(self) -> ProviderResult:
        started = time.monotonic()
        try:
            with self._client() as client:
                response = client.get(f"{self.base_url}/models", headers=self._headers())
                response.raise_for_status()
                data = response.json()
            models = [str(item.get("id", "")) for item in data.get("data", []) if item.get("id")]
            available = self.model in models if models else True
            return ProviderResult(
                provider=self.name,
                model=self.model,
                task_type="health",
                ok=available,
                text="Provider reachable" if available else "Provider reachable but configured model is not listed",
                latency_ms=(time.monotonic() - started) * 1000,
                capability_used="health",
                error="" if available else f"Model {self.model} not listed; available: {', '.join(models[:8])}",
                meta={"models": models},
            )
        except Exception as exc:  # noqa: BLE001
            return self._error("health", exc, started)

    def list_models(self) -> list[str]:
        with self._client() as client:
            response = client.get(f"{self.base_url}/models", headers=self._headers())
            response.raise_for_status()
            data = response.json()
        return [str(item.get("id", "")) for item in data.get("data", []) if item.get("id")]


class OpenAIProvider(OpenAICompatibleProvider):
    name = "openai"

    def __init__(
        self,
        api_key: str = "",
        base_url: str = "https://api.openai.com/v1",
        model: str = "gpt-4o-mini",
        **kwargs: Any,
    ) -> None:
        super().__init__(api_key=api_key, base_url=base_url or "https://api.openai.com/v1", model=model, **kwargs)


class XAIProvider(OpenAICompatibleProvider):
    name = "xai"

    def __init__(
        self,
        api_key: str = "",
        base_url: str = "https://api.x.ai/v1",
        model: str = "grok-4",
        **kwargs: Any,
    ) -> None:
        super().__init__(api_key=api_key, base_url=base_url or "https://api.x.ai/v1", model=model, **kwargs)


class GeminiProvider(LLMProvider):
    name = "gemini"
    local = False

    def __init__(self, *args: Any, extra_api_keys: list[str] | tuple[str, ...] = (), **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        seen: set[str] = set()
        pool: list[str] = []
        for candidate in (self.api_key, *extra_api_keys):
            clean = str(candidate or "").strip()
            if clean and clean not in seen:
                seen.add(clean)
                pool.append(clean)
        self._key_pool = pool or ([self.api_key] if self.api_key else [""])

    def _headers_for(self, key: str) -> dict[str, str]:
        return {"x-goog-api-key": key, "content-type": "application/json"}

    def _post_with_fallback(
        self,
        client: httpx.Client,
        payload: dict[str, Any],
        allow_model_fallback: bool = True,
        structured: bool = False,
        fallback_payload_fn: Any = None,
    ) -> tuple[httpx.Response, str]:
        """Try primary model across available keys, then 1-hop lighter model on 404/429/503."""
        last_resp: httpx.Response | None = None
        # 1. Try configured model across the key pool (bounded, stops on first 2xx).
        for idx, key in enumerate(self._key_pool):
            resp = client.post(
                f"{self.base_url}/models/{self.model}:generateContent",
                headers=self._headers_for(key),
                json=payload,
            )
            last_resp = resp
            if resp.is_success:
                return resp, self.model
            # Only rotate keys on quota/overload errors (429/503).
            if resp.status_code not in {429, 503}:
                break
            if idx + 1 < len(self._key_pool):
                continue
        # 2. Single-hop model fallback when overloaded (503/429) or retired (404).
        if last_resp is not None and last_resp.status_code in {404, 429, 503} and allow_model_fallback:
            fb_candidates = [
                m for m in ("gemini-3.1-flash-lite", "gemini-flash-lite-latest", "gemini-2.5-flash")
                if m != self.model
            ]
            fb_payload = fallback_payload_fn() if callable(fallback_payload_fn) else payload
            for fb_model in fb_candidates[:2]:
                for key in self._key_pool[:2]:
                    fb_resp = client.post(
                        f"{self.base_url}/models/{fb_model}:generateContent",
                        headers=self._headers_for(key),
                        json=fb_payload,
                    )
                    if fb_resp.is_success:
                        return fb_resp, fb_model
                    last_resp = fb_resp
                    if fb_resp.status_code not in {429, 503}:
                        break
        assert last_resp is not None
        return last_resp, self.model

    def capabilities(self) -> dict[str, bool]:
        return {"structured": True, "streaming": True, "models": True}

    def _headers(self) -> dict[str, str]:
        return {"x-goog-api-key": self.api_key, "Content-Type": "application/json"}

    def _payload(self, system: str, prompt: str, structured: bool, schema: Any = None, **kwargs: Any) -> dict[str, Any]:
        config: dict[str, Any] = {
            "temperature": kwargs.get("temperature", 0.0),
            "maxOutputTokens": kwargs.get("max_tokens", 1200),
        }
        thinking_budget = kwargs.get("thinking_budget")
        if thinking_budget is not None:
            config["thinkingConfig"] = {"thinkingBudget": int(thinking_budget)}
        if structured:
            config["responseMimeType"] = "application/json"
            if schema is not None:
                config["responseSchema"] = _sanitize_gemini_schema(_schema_dict(schema))
        return {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": config,
        }

    @staticmethod
    def _text_from(data: dict[str, Any]) -> str:
        candidates = data.get("candidates") or []
        if not candidates:
            return ""
        parts = ((candidates[0].get("content") or {}).get("parts") or [])
        return "".join(str(part.get("text") or "") for part in parts)

    def generate(self, task: str, system: str, prompt: str, **kwargs: Any) -> ProviderResult:
        started = time.monotonic()
        try:
            payload = self._payload(system, prompt, False, **kwargs)
            with self._client() as client:
                response, used_model = self._post_with_fallback(
                    client,
                    payload,
                    allow_model_fallback=bool(kwargs.get("allow_model_fallback", True)),
                    structured=False,
                    fallback_payload_fn=lambda: self._payload(
                        system, prompt, False, **{k: v for k, v in kwargs.items() if k != "thinking_budget"}
                    ),
                )
                response.raise_for_status()
                data = response.json()
            usage = data.get("usageMetadata") or {}
            candidate = (data.get("candidates") or [{}])[0]
            return ProviderResult(
                provider=self.name,
                model=str(data.get("modelVersion") or used_model),
                task_type=task,
                ok=True,
                text=self._text_from(data),
                finish_reason=str(candidate.get("finishReason") or ""),
                input_tokens=int(usage.get("promptTokenCount", 0) or 0),
                output_tokens=int(usage.get("candidatesTokenCount", 0) or 0),
                latency_ms=(time.monotonic() - started) * 1000,
                request_id=str(data.get("responseId") or ""),
                capability_used="text",
            )
        except Exception as exc:  # noqa: BLE001
            return self._error(task, exc, started)

    def generate_structured(
        self, task: str, system: str, prompt: str, schema: type[BaseModel] | dict[str, Any], **kwargs: Any
    ) -> ProviderResult:
        started = time.monotonic()
        try:
            payload = self._payload(system, prompt, True, schema, **kwargs)
            with self._client() as client:
                response, _used_model = self._post_with_fallback(
                    client,
                    payload,
                    allow_model_fallback=bool(kwargs.get("allow_model_fallback", True)),
                    structured=True,
                    fallback_payload_fn=lambda: self._payload(
                        system, prompt, True, schema, **{k: v for k, v in kwargs.items() if k != "thinking_budget"}
                    ),
                )
                response.raise_for_status()
                data = response.json()
            text = self._text_from(data)
            parsed = _parse_json(text)
            usage = data.get("usageMetadata") or {}
            candidate = (data.get("candidates") or [{}])[0]
            if parsed is None:
                return ProviderResult(
                    provider=self.name,
                    model=str(data.get("modelVersion") or self.model),
                    task_type=task,
                    ok=False,
                    text=text,
                    retryable=True,
                    error="Provider returned non-JSON output",
                    latency_ms=(time.monotonic() - started) * 1000,
                    capability_used="json_schema",
                )
            if isinstance(schema, type) and issubclass(schema, BaseModel):
                try:
                    schema.model_validate(parsed)
                except ValidationError as exc:
                    return ProviderResult(
                        provider=self.name,
                        model=str(data.get("modelVersion") or self.model),
                        task_type=task,
                        ok=False,
                        text=text,
                        retryable=True,
                        error=f"Schema validation failed: {exc.errors()[:2]}",
                        latency_ms=(time.monotonic() - started) * 1000,
                        capability_used="json_schema",
                    )
            return ProviderResult(
                provider=self.name,
                model=str(data.get("modelVersion") or self.model),
                task_type=task,
                ok=True,
                text=text,
                structured=parsed,
                finish_reason=str(candidate.get("finishReason") or ""),
                input_tokens=int(usage.get("promptTokenCount", 0) or 0),
                output_tokens=int(usage.get("candidatesTokenCount", 0) or 0),
                latency_ms=(time.monotonic() - started) * 1000,
                request_id=str(data.get("responseId") or ""),
                capability_used="json_schema",
            )
        except Exception as exc:  # noqa: BLE001
            return self._error(task, exc, started)

    def stream(self, task: str, system: str, prompt: str, **kwargs: Any) -> Iterator[str]:
        payload = self._payload(system, prompt, False, **kwargs)
        with self._client() as client:
            with client.stream(
                "POST",
                f"{self.base_url}/models/{self.model}:streamGenerateContent?alt=sse",
                headers=self._headers(),
                json=payload,
            ) as response:
                response.raise_for_status()
                for line in response.iter_lines():
                    if not line.startswith("data:"):
                        continue
                    try:
                        chunk = json.loads(line[5:].strip())
                    except json.JSONDecodeError:
                        continue
                    text = self._text_from(chunk)
                    if text:
                        yield text

    def health_check(self) -> ProviderResult:
        started = time.monotonic()
        try:
            with self._client() as client:
                response = client.get(f"{self.base_url}/models", headers=self._headers())
                response.raise_for_status()
                data = response.json()
            models = [str(item.get("name", "")).split("/")[-1] for item in data.get("models", []) if item.get("name")]
            available = self.model in models if models else True
            return ProviderResult(
                provider=self.name,
                model=self.model,
                task_type="health",
                ok=available,
                text="Gemini reachable" if available else "Gemini reachable but configured model is not listed",
                latency_ms=(time.monotonic() - started) * 1000,
                capability_used="health",
                error="" if available else f"Model {self.model} not listed; available: {', '.join(models[:8])}",
                meta={"models": models},
            )
        except Exception as exc:  # noqa: BLE001
            return self._error("health", exc, started)

    def list_models(self) -> list[str]:
        with self._client() as client:
            response = client.get(f"{self.base_url}/models", headers=self._headers())
            response.raise_for_status()
            data = response.json()
        return [str(item.get("name", "")).split("/")[-1] for item in data.get("models", []) if item.get("name")]
