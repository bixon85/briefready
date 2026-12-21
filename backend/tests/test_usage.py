from fastapi.testclient import TestClient

from app.database import init_db
from app.main import app
from app.services import usage_tracking

init_db()


def test_cost_is_null_for_local_ollama_and_unpriced_providers():
    assert usage_tracking.estimate_cost("ollama", "qwen3.5:4b", 1000, 500) == (
        None,
        "",
        "local_runtime_no_api_charge",
    )
    cost, currency, source = usage_tracking.estimate_cost("openai", "unpriced-model", 1000, 500)
    assert cost is None
    assert currency == ""
    assert source == "pricing_unavailable"


def test_cost_uses_configured_pricing_record(monkeypatch):
    monkeypatch.setattr(
        usage_tracking,
        "load_pricing",
        lambda: {
            "currency": "USD",
            "records": [
                {
                    "provider": "openai",
                    "model": "priced-model",
                    "effective_date": "2020-01-01",
                    "input_price_per_million": 2.0,
                    "output_price_per_million": 4.0,
                    "currency": "USD",
                    "source": "test fixture",
                }
            ],
        },
    )
    cost, currency, source = usage_tracking.estimate_cost("openai", "priced-model", 1_000_000, 500_000)
    assert cost == 4.0
    assert currency == "USD"
    assert source == "test fixture"


def test_usage_records_and_endpoints_roundtrip():
    client = TestClient(app)
    created = client.post(
        "/api/requests",
        json={"title": "Usage test", "client_name": "Acme", "raw_text": "Build a website with login."},
    )
    assert created.status_code == 201
    request_id = created.json()["id"]

    usage_tracking.set_context(request_id=request_id, analysis_id="analysis-usage-test")
    usage_tracking.set_stage("03b_llm_proposals")
    usage_tracking.record_call(
        provider="ollama", model="qwen3.5:4b", model_version="1.0.0",
        input_tokens=120, output_tokens=30, duration_ms=1500.0,
        retry_count=0, status="ok",
    )
    usage_tracking.record_call(
        provider="ollama", model="qwen3.5:4b", model_version="1.0.0",
        input_tokens=100, output_tokens=0, duration_ms=900.0,
        retry_count=1, status="error", error_type="ConnectError",
    )
    usage_tracking.clear_context()

    response = client.get(f"/api/requests/{request_id}/usage")
    assert response.status_code == 200
    data = response.json()
    assert data["calls"] == 2
    assert data["analyses"] == 1
    assert data["input_tokens"] == 220
    assert data["output_tokens"] == 30
    assert data["total_tokens"] == 250
    assert data["failed_calls"] == 1
    assert data["retry_count"] == 1
    assert data["average_estimated_cost"] is None
    assert data["by_provider_model"][0]["provider"] == "ollama"

    summary = client.get("/api/usage/summary")
    assert summary.status_code == 200
    assert summary.json()["calls"] >= 2

    missing = client.get("/api/requests/does-not-exist/usage")
    assert missing.status_code == 404
