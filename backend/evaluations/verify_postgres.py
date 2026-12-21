"""End-to-end API verification against a real PostgreSQL database.

Run with DATABASE_URL pointing at PostgreSQL, for example:
    DATABASE_URL=postgresql+psycopg://postgres:@127.0.0.1:54411/postgres \
        LLM_PROVIDER=none NLI_ENABLED=false python evaluations/verify_postgres.py
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.database import SessionLocal, engine  # noqa: E402
from app import models  # noqa: E402

TEXT = (
    "Build a modern e-commerce website quickly, with product listings and online payment. "
    "Delivery in 15 days. Later we agreed delivery in 30 days."
)


def main() -> None:
    assert engine.dialect.name == "postgresql", engine.dialect.name
    report: dict[str, object] = {"dialect": engine.dialect.name, "server": list(engine.dialect.server_version_info or ())}
    client = TestClient(app)
    with client:
        health = client.get("/api/health")
        report["health"] = health.status_code
        created = client.post(
            "/api/requests",
            json={"title": "Postgres verification", "client_name": "Acme", "raw_text": TEXT},
        )
        assert created.status_code == 201, created.text
        rid = created.json()["id"]
        analysed = client.post(f"/api/requests/{rid}/analyze")
        assert analysed.status_code == 200, analysed.text
        result = analysed.json()
        report["requirements"] = len(result.get("requirements", []))
        report["findings"] = len(result.get("findings", []))
        report["engine"] = result.get("engine")
        report["prompt_version"] = result.get("prompt_version")

        findings = client.get(f"/api/requests/{rid}/findings")
        report["findings_endpoint"] = findings.status_code
        brief = client.get(f"/api/requests/{rid}/brief")
        report["brief_endpoint"] = brief.status_code
        exported = client.get(f"/api/requests/{rid}/export?format=md")
        report["export_md"] = exported.status_code
        approved = client.post(f"/api/requests/{rid}/approve")
        report["approved"] = approved.json().get("approved") if approved.status_code == 200 else approved.status_code
        usage = client.get(f"/api/requests/{rid}/usage")
        report["usage_endpoint"] = usage.status_code
        summary = client.get("/api/usage/summary")
        report["usage_summary_endpoint"] = summary.status_code
        report["usage_summary"] = summary.json() if summary.status_code == 200 else summary.text

    with SessionLocal() as db:
        report["db_requests"] = db.query(models.Request).count()
        report["db_requirements"] = db.query(models.Requirement).count()
        report["db_findings"] = db.query(models.Finding).count()
        report["db_briefs"] = db.query(models.Brief).count()

    print(json.dumps(report, indent=2, default=str))
    out = Path(__file__).resolve().parent / "results" / "postgres_verification.json"
    out.write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")


if __name__ == "__main__":
    main()
