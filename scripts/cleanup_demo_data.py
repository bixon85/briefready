"""Delete only records created by scripts/seed_demo_data.py.

Usage: python scripts/cleanup_demo_data.py --run-id ID | --all-seed-runs
A record is deleted only when its ID is in a seed manifest AND its title
starts with that manifest's prefix. Genuine user data is never touched.
"""
from __future__ import annotations

import argparse
import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ARTIFACTS = ROOT / "artifacts"


def call(base: str, method: str, path: str):
    request = urllib.request.Request(base + path, method=method)
    with urllib.request.urlopen(request, timeout=60) as response:
        raw = response.read().decode("utf-8", "replace")
        return json.loads(raw) if raw else None


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--run-id")
    parser.add_argument("--all-seed-runs", action="store_true")
    parser.add_argument("--api-base", default="http://127.0.0.1:8000/api")
    args = parser.parse_args()
    if not args.run_id and not args.all_seed_runs:
        parser.error("provide --run-id or --all-seed-runs")
    manifests = (sorted(ARTIFACTS.glob("seed_manifest_*.json")) if args.all_seed_runs
                 else [ARTIFACTS / f"seed_manifest_{args.run_id}.json"])
    live = {r["id"]: r for r in call(args.api_base, "GET", "/requests")}
    removed, skipped = [], []
    for path in manifests:
        if not path.exists():
            continue
        manifest = json.loads(path.read_text(encoding="utf-8"))
        for entry in manifest["records"]:
            rid, record = entry["request_id"], live.get(entry["request_id"])
            if not record:
                continue
            if not record["title"].startswith(manifest["seed_prefix"]):
                skipped.append(rid)
                continue
            call(args.api_base, "DELETE", f"/requests/{rid}")
            removed.append(rid)
    print(f"removed {len(removed)} seeded record(s); skipped {len(skipped)} unsafe match(es)")


if __name__ == "__main__":
    main()
