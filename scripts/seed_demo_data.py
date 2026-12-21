"""Seed 10 isolated, reproducible BriefReady verification requests.

Usage: python scripts/seed_demo_data.py [--run-id ID]
Each title is prefixed BR-VERIFY-<run-id> and a manifest is written to
artifacts/seed_manifest_<run-id>.json. Cleanup uses only that manifest.
"""
from __future__ import annotations

import argparse
import json
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "backend" / "tests" / "fixtures" / "briefready_test_cases.json"
ARTIFACTS = ROOT / "artifacts"


def call(base: str, method: str, path: str, payload: dict | None = None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    request = urllib.request.Request(base + path, data=data, method=method,
                                     headers={"Content-Type": "application/json"} if data else {})
    with urllib.request.urlopen(request, timeout=300) as response:
        raw = response.read().decode("utf-8", "replace")
        return json.loads(raw) if raw else None


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--run-id", default=time.strftime("%Y%m%dT%H%M%S"))
    parser.add_argument("--api-base", default="http://127.0.0.1:8000/api")
    args = parser.parse_args()
    dataset = json.loads(FIXTURES.read_text(encoding="utf-8"))
    prefix = f"{dataset['seed_prefix']}{args.run_id} "
    ARTIFACTS.mkdir(exist_ok=True)
    manifest = {"run_id": args.run_id, "seed_prefix": prefix, "dataset_version": dataset["dataset_version"], "records": []}

    for case in dataset["cases"]:
        started = time.monotonic()
        record = call(args.api_base, "POST", "/requests", {
            "title": prefix + case["title"], "client_name": case["client_name"], "text": case["text"]})
        analysis = call(args.api_base, "POST", f"/requests/{record['id']}/analyze")
        entry = {
            "case_id": case["id"], "category": case["category"], "request_id": record["id"],
            "title": record["title"], "original_text": case["text"],
            "requirements": len(analysis["requirements"]), "findings": len(analysis["findings"]),
            "questions": len(analysis["questions"]), "engine": analysis["engine"],
            "analysis_ms": analysis["total_ms"],
        }
        if case["id"] == "T01":
            call(args.api_base, "POST", f"/requests/{record['id']}/approve")
            call(args.api_base, "POST", f"/requests/{record['id']}/proposed-changes",
                 {"text": "Add wishlist functionality and change the launch deadline to 30 days."})
            entry["approved"] = True
            entry["proposed_change_added"] = True
        manifest["records"].append(entry)
        print(f"{case['id']} {case['title']}: {entry['requirements']} req, {entry['findings']} findings, "
              f"{entry['questions']} questions, {time.monotonic() - started:.1f}s", flush=True)

    path = ARTIFACTS / f"seed_manifest_{args.run_id}.json"
    path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"manifest: {path}")


if __name__ == "__main__":
    main()
