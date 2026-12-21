"""Accurate LLM call accounting with nullable, source-backed cost estimates."""

from __future__ import annotations

import contextvars
import json
import uuid
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import func

from app.config import get_settings
from app.database import SessionLocal

_CTX: contextvars.ContextVar[dict[str, str | None]] = contextvars.ContextVar(
    "briefready_usage_context", default={}
)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def set_context(request_id: str | None = None, analysis_id: str | None = None) -> None:
    current = dict(_CTX.get())
    if request_id is not None:
        current["request_id"] = request_id
    if analysis_id is not None:
        current["analysis_id"] = analysis_id
    _CTX.set(current)


def set_stage(stage: str) -> None:
    current = dict(_CTX.get())
    current["stage"] = stage
    _CTX.set(current)


def clear_context() -> None:
    _CTX.set({})


def _pricing_path() -> Path:
    settings = get_settings()
    path = Path(settings.pricing_file)
    if not path.is_absolute():
        path = Path(__file__).resolve().parents[2] / path
    return path


def load_pricing() -> dict[str, Any]:
    path = _pricing_path()
    if not path.exists():
        return {"currency": "", "records": []}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"currency": "", "records": []}


def estimate_cost(provider: str, model: str, input_tokens: int, output_tokens: int) -> tuple[float | None, str, str]:
    """Return (cost, currency, source). Missing pricing is never zero-filled."""
    if provider.lower() == "ollama":
        return None, "", "local_runtime_no_api_charge"
    pricing = load_pricing()
    today = date.today().isoformat()
    for record in pricing.get("records", []):
        if str(record.get("provider", "")).lower() != provider.lower():
            continue
        if str(record.get("model", "")) != model:
            continue
        effective = str(record.get("effective_date", ""))
        if not effective or effective > today:
            continue
        try:
            cost = (
                input_tokens / 1_000_000 * float(record["input_price_per_million"])
                + output_tokens / 1_000_000 * float(record["output_price_per_million"])
            )
        except (KeyError, TypeError, ValueError):
            continue
        return round(cost, 8), str(record.get("currency", pricing.get("currency", "USD"))), str(
            record.get("source", "configured pricing record")
        )
    return None, "", "pricing_unavailable"


def record_call(
    *,
    provider: str,
    model: str,
    model_version: str,
    input_tokens: int,
    output_tokens: int,
    duration_ms: float,
    retry_count: int,
    status: str,
    error_type: str = "",
    stage: str | None = None,
) -> None:
    ctx = _CTX.get()
    total = max(0, int(input_tokens)) + max(0, int(output_tokens))
    cost, currency, source = estimate_cost(provider, model, max(0, int(input_tokens)), max(0, int(output_tokens)))
    db = SessionLocal()
    try:
        from app import models

        db.add(
            models.UsageRecord(
                id=uuid.uuid4().hex,
                request_id=ctx.get("request_id"),
                analysis_id=ctx.get("analysis_id"),
                stage=stage or ctx.get("stage") or "",
                provider=provider,
                model=model,
                model_version=model_version,
                input_tokens=max(0, int(input_tokens)),
                output_tokens=max(0, int(output_tokens)),
                total_tokens=total,
                duration_ms=round(float(duration_ms), 2),
                retry_count=int(retry_count),
                status=status,
                error_type=error_type[:80],
                cost_estimate=cost,
                currency=currency,
                cost_source=source,
                created_at=_now(),
            )
        )
        db.commit()
    except Exception:
        db.rollback()
    finally:
        db.close()


def summary(request_id: str | None = None) -> dict[str, Any]:
    db = SessionLocal()
    try:
        from app import models

        query = db.query(models.UsageRecord)
        if request_id:
            query = query.filter(models.UsageRecord.request_id == request_id)
        rows = query.order_by(models.UsageRecord.created_at.asc()).all()
        if not rows:
            return {
                "calls": 0, "analyses": 0, "input_tokens": 0, "output_tokens": 0, "total_tokens": 0,
                "average_latency_ms": 0.0, "failed_calls": 0, "retry_count": 0,
                "average_estimated_cost": None, "currency": "", "by_provider_model": [],
                "cost_note": "No usage records yet.",
            }
        total_tokens = sum(r.total_tokens for r in rows)
        durations = [r.duration_ms for r in rows]
        costs = [r.cost_estimate for r in rows if r.cost_estimate is not None]
        groups: dict[tuple[str, str], dict[str, Any]] = {}
        for row in rows:
            key = (row.provider, row.model)
            group = groups.setdefault(
                key,
                {
                    "provider": row.provider, "model": row.model, "calls": 0,
                    "total_tokens": 0, "failed_calls": 0, "retry_count": 0,
                },
            )
            group["calls"] += 1
            group["total_tokens"] += row.total_tokens
            group["failed_calls"] += 1 if row.status != "ok" else 0
            group["retry_count"] += row.retry_count
        analysis_ids = {r.analysis_id for r in rows if r.analysis_id}
        return {
            "calls": len(rows),
            "analyses": len(analysis_ids),
            "input_tokens": sum(r.input_tokens for r in rows),
            "output_tokens": sum(r.output_tokens for r in rows),
            "total_tokens": total_tokens,
            "average_latency_ms": round(sum(durations) / len(durations), 2),
            "failed_calls": sum(1 for r in rows if r.status != "ok"),
            "retry_count": sum(r.retry_count for r in rows),
            "average_estimated_cost": round(sum(costs) / len(costs), 8) if costs else None,
            "currency": rows[0].currency if rows and rows[0].currency else "",
            "by_provider_model": list(groups.values()),
            "cost_note": (
                "Cost is null when no pricing record exists. Local Ollama is reported as local compute, not an API charge."
            ),
        }
    finally:
        db.close()
