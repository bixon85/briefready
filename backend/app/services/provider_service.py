"""Provider settings, encrypted credential storage, routing and health tests."""

from __future__ import annotations

import json
import os
import time
import uuid
from datetime import datetime, timezone
from typing import Any

from pydantic import BaseModel
from sqlalchemy.orm import Session

from app import models
from app.config import get_settings
from app.services import usage_tracking
from app.services.provider_adapters import (
    GeminiProvider,
    LLMProvider,
    OllamaProvider,
    OpenAIProvider,
    ProviderResult,
    XAIProvider,
)
from app.services.secret_store import decrypt_secret, encrypt_secret, mask_secret

PROVIDERS = ("ollama", "openai", "xai", "gemini")
TASKS = (
    "requirement_extraction", "evidence_reasoning", "conflict_analysis",
    "clarification_questions", "srs_sections", "master_prompts",
    "architecture_planning", "initial_scaffold", "incremental_edit",
    "refactoring", "auto_fix", "summaries_chat",
)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _settings_key() -> str:
    return "ai_settings"


def _health_key() -> str:
    return "provider_health"


def _get_setting(db: Session, key: str) -> dict[str, Any]:
    row = db.query(models.AppSetting).filter(models.AppSetting.key == key).first()
    if row is None:
        return {}
    try:
        value = json.loads(row.value_json or "{}")
        return value if isinstance(value, dict) else {}
    except ValueError:
        return {}


def _set_setting(db: Session, key: str, value: dict[str, Any]) -> None:
    row = db.query(models.AppSetting).filter(models.AppSetting.key == key).first()
    if row is None:
        row = models.AppSetting(key=key, value_json=json.dumps(value), updated_at=_now())
        db.add(row)
    else:
        row.value_json = json.dumps(value)
        row.updated_at = _now()
    db.commit()


def _default_settings() -> dict[str, Any]:
    settings = get_settings()
    return {
        "default_provider": "ollama",
        "routing_mode": "local_only",
        "fallback_provider": "",
        "allow_cross_privacy_fallback": False,
        "enabled": {name: True for name in PROVIDERS},
        "models": {
            "ollama": settings.llm_model or "qwen3.5:4b",
            "openai": "gpt-4o-mini",
            "xai": "grok-4",
            "gemini": "gemini-2.5-flash",
        },
        "base_urls": {
            "ollama": settings.llm_base_url or "http://127.0.0.1:11434",
            "openai": settings.openai_base_url,
            "xai": settings.xai_base_url,
            "gemini": settings.gemini_base_url,
        },
        "task_routes": {},
        "privacy_notice": "Cloud providers receive project text only when selected or permitted by routing settings.",
    }


def get_ai_settings(db: Session) -> dict[str, Any]:
    defaults = _default_settings()
    stored = _get_setting(db, _settings_key())
    merged = {**defaults, **stored}
    for nested in ("enabled", "models", "base_urls", "task_routes"):
        merged[nested] = {**defaults[nested], **(stored.get(nested) or {})}
    return merged


def update_ai_settings(db: Session, patch: dict[str, Any]) -> dict[str, Any]:
    current = get_ai_settings(db)
    allowed = {
        "default_provider", "routing_mode", "fallback_provider",
        "allow_cross_privacy_fallback", "enabled", "models", "base_urls", "task_routes",
    }
    for key, value in patch.items():
        if key not in allowed:
            continue
        if key in {"enabled", "models", "base_urls", "task_routes"} and isinstance(value, dict):
            current[key] = {**current.get(key, {}), **value}
        else:
            current[key] = value
    if current["default_provider"] not in PROVIDERS:
        current["default_provider"] = "ollama"
    if current["routing_mode"] not in {"manual", "automatic", "local_only"}:
        current["routing_mode"] = "local_only"
    if current.get("fallback_provider") and current["fallback_provider"] not in PROVIDERS:
        current["fallback_provider"] = ""
    _set_setting(db, _settings_key(), current)
    return current


def _env_key(provider: str) -> str:
    settings = get_settings()
    if provider == "openai":
        return settings.openai_api_key or os.getenv("OPENAI_API_KEY", "")
    if provider == "xai":
        return settings.xai_api_key or os.getenv("XAI_API_KEY", "")
    if provider == "gemini":
        return settings.gemini_api_key or os.getenv("GEMINI_API_KEY", "")
    return ""


def _credential_row(db: Session, provider: str) -> models.ProviderCredential | None:
    return db.query(models.ProviderCredential).filter(models.ProviderCredential.provider == provider).first()


def get_provider_key(db: Session, provider: str) -> tuple[str, str]:
    """Return (key, source) without ever returning a masked or logged value."""
    provider = provider.lower()
    if provider == "ollama":
        return "", "local"
    row = _credential_row(db, provider)
    if row is not None and row.configured and row.encrypted_key:
        key = decrypt_secret(row.encrypted_key)
        if key:
            return key, "encrypted_store"
    env_key = _env_key(provider)
    if env_key:
        return env_key, "environment"
    return "", "missing"


def is_configured(db: Session, provider: str) -> bool:
    if provider == "ollama":
        return True
    return bool(get_provider_key(db, provider)[0])


def _default_model(provider: str, ai_settings: dict[str, Any]) -> str:
    return str((ai_settings.get("models") or {}).get(provider) or _default_settings()["models"][provider])


def build_provider(
    db: Session,
    provider: str,
    model: str | None = None,
    base_url: str | None = None,
    timeout: float = 60.0,
) -> LLMProvider:
    provider = provider.lower()
    ai_settings = get_ai_settings(db)
    key, _source = get_provider_key(db, provider)
    base = base_url or str((ai_settings.get("base_urls") or {}).get(provider) or "")
    selected_model = model or _default_model(provider, ai_settings)
    if provider == "ollama":
        return OllamaProvider(base_url=base or "http://127.0.0.1:11434", model=selected_model, timeout=120.0)
    if provider == "openai":
        return OpenAIProvider(api_key=key, base_url=base or "https://api.openai.com/v1", model=selected_model, timeout=timeout)
    if provider == "xai":
        return XAIProvider(api_key=key, base_url=base or "https://api.x.ai/v1", model=selected_model, timeout=timeout)
    if provider == "gemini":
        extra_keys: list[str] = []
        raw_multi = os.getenv("GEMINI_API_KEYS", "")
        if raw_multi:
            extra_keys.extend(k.strip() for k in raw_multi.split(",") if k.strip())
        env_primary = _env_key("gemini")
        if env_primary:
            extra_keys.append(env_primary)
        for idx in range(2, 11):
            extra = os.getenv(f"GEMINI_API_KEY_{idx}", "").strip()
            if extra:
                extra_keys.append(extra)
        return GeminiProvider(
            api_key=key,
            extra_api_keys=extra_keys,
            base_url=base or "https://generativelanguage.googleapis.com/v1beta",
            model=selected_model,
            timeout=timeout,
        )
    raise ValueError(f"Unknown provider: {provider}")


def provider_statuses(db: Session) -> list[dict[str, Any]]:
    ai_settings = get_ai_settings(db)
    health = _get_setting(db, _health_key())
    rows: list[dict[str, Any]] = []
    for provider in PROVIDERS:
        key, source = get_provider_key(db, provider)
        configured = provider == "ollama" or bool(key)
        local = provider == "ollama"
        last = health.get(provider) or {}
        rows.append(
            {
                "provider": provider,
                "name": {"ollama": "Ollama (local)", "openai": "OpenAI", "xai": "xAI Grok", "gemini": "Google Gemini"}[provider],
                "local": local,
                "configured": configured,
                "enabled": bool((ai_settings.get("enabled") or {}).get(provider, True)),
                "key_source": source,
                "key_masked": mask_secret(key) if key else "",
                "default_model": _default_model(provider, ai_settings),
                "base_url": str((ai_settings.get("base_urls") or {}).get(provider) or ""),
                "capabilities": build_provider(db, provider).capabilities(),
                "last_health": last or None,
            }
        )
    return rows


def save_credential(db: Session, provider: str, api_key: str) -> dict[str, Any]:
    provider = provider.lower()
    if provider not in PROVIDERS or provider == "ollama":
        raise ValueError("Credentials are only accepted for cloud providers")
    api_key = api_key.strip()
    if not api_key:
        raise ValueError("API key is required")
    row = _credential_row(db, provider)
    token = encrypt_secret(api_key)
    last4 = api_key[-4:]
    if row is None:
        row = models.ProviderCredential(
            id=uuid.uuid4().hex, provider=provider, encrypted_key=token,
            key_last4=last4, configured=True, updated_at=_now(),
        )
        db.add(row)
    else:
        row.encrypted_key = token
        row.key_last4 = last4
        row.configured = True
        row.updated_at = _now()
    db.commit()
    return {"provider": provider, "configured": True, "key_masked": f"••••{last4}", "key_source": "encrypted_store"}


def delete_credential(db: Session, provider: str) -> dict[str, Any]:
    provider = provider.lower()
    row = _credential_row(db, provider)
    if row is not None:
        db.delete(row)
        db.commit()
    return {"provider": provider, "configured": bool(_env_key(provider)), "key_source": "environment" if _env_key(provider) else "missing"}


class _ProbeResult(BaseModel):
    ok: bool
    message: str


def _store_health(db: Session, provider: str, result: ProviderResult) -> None:
    health = _get_setting(db, _health_key())
    health[provider] = {
        "ok": result.ok,
        "text": result.text[:300],
        "error": result.error[:300],
        "latency_ms": round(result.latency_ms, 2),
        "checked_at": _now(),
    }
    _set_setting(db, _health_key(), health)


def test_provider(db: Session, provider: str, mode: str = "health") -> dict[str, Any]:
    provider = provider.lower()
    if provider not in PROVIDERS:
        return {"provider": provider, "ok": False, "mode": mode, "error": "Unknown provider", "text": ""}
    if not is_configured(db, provider):
        return {
            "provider": provider, "ok": False, "mode": mode,
            "error": "Provider is not configured. Add an API key or environment variable first.",
            "text": "", "latency_ms": 0.0,
        }
    instance = build_provider(db, provider)
    if mode == "health":
        result = instance.health_check()
    elif mode == "structured":
        result = instance.generate_structured(
            "health_structured",
            "Return a JSON object with fields ok (boolean) and message (string).",
            'Respond with {"ok": true, "message": "structured output works"}.',
            _ProbeResult,
            max_tokens=400,
        )
    elif mode == "stream":
        started = time.monotonic()
        chunks: list[str] = []
        try:
            for chunk in instance.stream("health_stream", "Reply briefly.", "Say: stream works", max_tokens=256):
                chunks.append(chunk)
                if len(chunks) >= 20:
                    break
            result = ProviderResult(
                provider=provider, model=instance.model, task_type="health_stream",
                ok=bool(chunks), text="".join(chunks), latency_ms=(time.monotonic() - started) * 1000,
                capability_used="stream", error="" if chunks else "No streamed content received",
            )
        except Exception as exc:  # noqa: BLE001
            result = ProviderResult(
                provider=provider, model=instance.model, task_type="health_stream", ok=False,
                latency_ms=(time.monotonic() - started) * 1000, capability_used="stream",
                error=f"{type(exc).__name__}: {exc}",
            )
    else:
        return {"provider": provider, "ok": False, "mode": mode, "error": "Unsupported test mode", "text": ""}
    if mode == "health":
        _store_health(db, provider, result)
    return {"mode": mode, **result.as_dict()}


def list_provider_models(db: Session, provider: str) -> dict[str, Any]:
    provider = provider.lower()
    if provider not in PROVIDERS:
        return {"provider": provider, "ok": False, "models": [], "error": "Unknown provider"}
    if not is_configured(db, provider):
        return {"provider": provider, "ok": False, "models": [], "error": "Provider is not configured"}
    try:
        models_list = build_provider(db, provider).list_models()
        return {"provider": provider, "ok": True, "models": models_list, "error": ""}
    except Exception as exc:  # noqa: BLE001
        return {"provider": provider, "ok": False, "models": [], "error": f"{type(exc).__name__}: {exc}"}


def resolve_provider_for_task(db: Session, task: str) -> tuple[str, str, dict[str, Any]]:
    ai_settings = get_ai_settings(db)
    mode = str(ai_settings.get("routing_mode") or "local_only")
    enabled = ai_settings.get("enabled") or {}
    task_routes = ai_settings.get("task_routes") or {}
    chosen = ""
    source = mode
    if mode == "local_only":
        chosen = "ollama"
    elif mode == "manual":
        chosen = str(ai_settings.get("default_provider") or "ollama")
    else:
        route = task_routes.get(task) or {}
        candidate = str(route.get("provider") or "")
        if candidate and enabled.get(candidate, True) and is_configured(db, candidate):
            chosen = candidate
            source = "task_route"
        else:
            chosen = str(ai_settings.get("default_provider") or "ollama")
            if not (enabled.get(chosen, True) and is_configured(db, chosen)):
                for name in PROVIDERS:
                    if enabled.get(name, True) and is_configured(db, name):
                        chosen = name
                        source = "automatic_fallback"
                        break
    route = task_routes.get(task) or {}
    model = str(route.get("model") or "") if route.get("provider") == chosen else ""
    model = model or _default_model(chosen, ai_settings)
    return chosen, model, {"routing_mode": mode, "route_source": source, "task": task}


def generate_for_task(
    db: Session,
    task: str,
    system: str,
    prompt: str,
    schema: type[BaseModel] | None = None,
    max_tokens: int = 1200,
    allow_fallback: bool = True,
    temperature: float = 0.0,
    thinking_budget: int | None = None,
) -> ProviderResult:
    ai_settings = get_ai_settings(db)
    provider_name, model, meta = resolve_provider_for_task(db, task)
    if not is_configured(db, provider_name):
        return ProviderResult(
            provider=provider_name, model=model, task_type=task, ok=False,
            error=f"Provider {provider_name} is not configured", meta=meta,
        )
    instance = build_provider(db, provider_name, model=model)
    extra_kwargs: dict[str, Any] = {"max_tokens": max_tokens, "temperature": temperature}
    if thinking_budget is not None and provider_name == "gemini":
        extra_kwargs["thinking_budget"] = thinking_budget
    if schema is not None:
        result = instance.generate_structured(task, system, prompt, schema, **extra_kwargs)
    else:
        result = instance.generate(task, system, prompt, **extra_kwargs)
    result.meta.update(meta)
    usage_tracking.record_call(
        provider=result.provider, model=result.model, model_version="provider-adapter",
        input_tokens=result.input_tokens, output_tokens=result.output_tokens,
        duration_ms=result.latency_ms, retry_count=0, status="ok" if result.ok else "error",
        error_type="" if result.ok else "provider_error", stage=task,
    )
    fallback = str(ai_settings.get("fallback_provider") or "")
    cross_privacy_ok = bool(ai_settings.get("allow_cross_privacy_fallback"))
    primary_local = provider_name == "ollama"
    can_fallback = (
        allow_fallback and not result.ok and fallback and fallback != provider_name
        and fallback in PROVIDERS and (ai_settings.get("enabled") or {}).get(fallback, True)
        and is_configured(db, fallback)
        and str(ai_settings.get("routing_mode")) != "local_only"
        and (cross_privacy_ok or (fallback == "ollama") == primary_local)
    )
    if can_fallback:
        fb_instance = build_provider(db, fallback)
        if schema is not None:
            fb_result = fb_instance.generate_structured(task, system, prompt, schema, max_tokens=max_tokens)
        else:
            fb_result = fb_instance.generate(task, system, prompt, max_tokens=max_tokens)
        fb_result.meta.update({
            "routing_mode": meta.get("routing_mode"), "route_source": "fallback",
            "fallback_used": True, "primary_provider": provider_name, "primary_error": result.error,
        })
        if not fb_result.ok and result.error:
            fb_result.error = f"[{provider_name}: {result.error}] -> [{fallback}: {fb_result.error}]"
        usage_tracking.record_call(
            provider=fb_result.provider, model=fb_result.model, model_version="provider-adapter",
            input_tokens=fb_result.input_tokens, output_tokens=fb_result.output_tokens,
            duration_ms=fb_result.latency_ms, retry_count=1, status="ok" if fb_result.ok else "error",
            error_type="" if fb_result.ok else "provider_error", stage=task,
        )
        return fb_result
    result.meta.setdefault("fallback_used", False)
    return result
