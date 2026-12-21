"""Seed BriefReady with reproducible verification data.

Usage:
    python artifacts/seed_demo_data.py [--keep-others]

By default every existing request is deleted first so the dashboard state is
predictable. All analyses run through the real API and real Ollama gateway.
"""
from __future__ import annotations

import json
import sys
import time
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:8000/api"

SEED = [
    {
        "title": "Bakery e-commerce website",
        "client_name": "Sweet Crumb Bakery",
        "text": (
            "We need a responsive e-commerce website for our bakery. Customers should be able to "
            "browse products, add items to a shopping cart and pay online with Stripe. Admin staff "
            "must be able to upload product photos and update prices. We need the site launched "
            "within 6 weeks. The design should be modern and easy to use. We also need email "
            "notifications when an order is placed. The client will provide all product descriptions and images."
        ),
        "approve": False,
    },
    {
        "title": "Mobile food delivery app",
        "client_name": "QuickBite",
        "text": (
            "Create an Android and iOS food delivery application with customer login, restaurant "
            "listings, order tracking and push notifications. The design must be modern and fast."
        ),
        "approve": False,
    },
    {
        "title": "Conflicting deadline brief",
        "client_name": "Northwind Studio",
        "text": (
            "Build a booking website. Delivery in 15 days. Later we agreed delivery in 30 days. "
            "It must be easy and fast."
        ),
        "approve": True,
    },
]


def call(method: str, path: str, payload: dict | None = None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        BASE + path,
        data=data,
        method=method,
        headers={"Content-Type": "application/json"} if data else {},
    )
    try:
        with urllib.request.urlopen(req, timeout=300) as resp:
            raw = resp.read().decode("utf-8", "replace")
            if not raw:
                return None
            return json.loads(raw) if "json" in resp.headers.get("Content-Type", "") else raw
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"{method} {path} -> {exc.code}: {exc.read().decode('utf-8', 'replace')[:300]}") from exc


def main() -> None:
    keep_others = "--keep-others" in sys.argv
    existing = call("GET", "/requests") or []
    if not keep_others:
        for record in existing:
            call("DELETE", f"/requests/{record['id']}")
        print(f"cleared {len(existing)} existing request(s)")

    for spec in SEED:
        started = time.monotonic()
        record = call("POST", "/requests", {
            "title": spec["title"],
            "client_name": spec["client_name"],
            "text": spec["text"],
        })
        analysis = call("POST", f"/requests/{record['id']}/analyze")
        if spec["approve"]:
            call("POST", f"/requests/{record['id']}/approve")
        print(
            f"seeded {spec['title']}: {len(analysis['requirements'])} requirements, "
            f"{len(analysis['findings'])} findings, {len(analysis['questions'])} questions, "
            f"{analysis['engine']}, {time.monotonic() - started:.1f}s",
            flush=True,
        )

    summary = call("GET", "/dashboard/summary")
    print("dashboard:", json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    main()
