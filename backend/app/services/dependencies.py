"""Static dependency map, returned in resolve-first order."""

import uuid
from typing import Any

DEPENDENCY_MAP: list[tuple[str, str, str]] = [
    ("ecommerce", "Which pages should the website include at launch?", "Page list must be agreed before design and build."),
    ("payments", "Payment provider and API credentials", "Integration cannot start until a provider is chosen."),
    ("user_auth", "Authentication method", "Login flow cannot be built before the method is chosen."),
    ("catalog", "Product data owner and content source", "Catalogue cannot be populated without named content ownership."),
    ("notifications", "Notification channels and trigger events", "Channel choice determines the integration work."),
    ("platform", "Target browsers and OS versions", "Responsive behaviour must be tested against agreed targets."),
]


def build(categories: set[str]) -> list[dict[str, Any]]:
    dependencies: list[dict[str, Any]] = []
    order = ["ecommerce", "payments", "user_auth", "catalog", "notifications", "platform"]
    for category in order:
        if category not in categories:
            continue
        for source, decision, explanation in DEPENDENCY_MAP:
            if source == category:
                dependencies.append(
                    {
                        "id": f"dep_{uuid.uuid4().hex[:8]}_{category}",
                        "requirement": category,
                        "depends_on": decision,
                        "from_requirement": category,
                        "to_decision": decision,
                        "explanation": explanation,
                    }
                )
    return dependencies
