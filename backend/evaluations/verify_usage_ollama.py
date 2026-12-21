"""Real Ollama call to verify token/latency/cost accounting end to end.

Run from backend/ with a temporary database:
    DATABASE_URL=sqlite:///./usage_verify.db LLM_PROVIDER=ollama NLI_ENABLED=false \
        LLM_BASE_URL=http://127.0.0.1:11434 LLM_MODEL=qwen3.5:4b \
        python evaluations/verify_usage_ollama.py
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

TEXT = "Build a booking website with customer login, online payment and an admin dashboard."


def main() -> None:
    report: dict[str, object] = {"generated_at": datetime.now(timezone.utc).isoformat()}
    with TestClient(app) as client:
        config = client.get("/api/config").json()
        report["config"] = config
        created = client.post(
            "/api/requests",
            json={"title": "Usage verification", "client_name": "Acme", "raw_text": TEXT},
        )
        assert created.status_code == 201, created.text
        request_id = created.json()["id"]
        analysed = client.post(f"/api/requests/{request_id}/analyze")
        assert analysed.status_code == 200, analysed.text
        result = analysed.json()
        report["engine"] = result.get("engine")
        report["requirements"] = len(result.get("requirements", []))
        report["usage"] = client.get(f"/api/requests/{request_id}/usage").json()
        report["summary"] = client.get("/api/usage/summary").json()

    out = Path(__file__).resolve().parent / "results" / "usage_ollama_verification.json"
    out.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
