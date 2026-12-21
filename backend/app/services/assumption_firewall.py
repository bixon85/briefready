"""Assumption Firewall: tag every generated statement with an EvidenceStatus."""

from typing import Any

from app.services.evidence import verified


def tag(requirement: dict[str, Any]) -> dict[str, Any]:
    """Apply the four allowed tags. Only evidence-backed or human-approved
    statements may enter confirmed scope."""
    if requirement.get("status") == "missing":
        requirement["evidence_status"] = "needs_confirmation"
    elif requirement.get("conflict_flag"):
        requirement["evidence_status"] = "needs_confirmation"
    elif requirement.get("evidence_status") == "human_approved":
        pass
    elif requirement.get("evidence_status") == "suggested_idea":
        pass
    elif (
        requirement.get("evidence")
        and all(verified(e) for e in requirement["evidence"])
        and requirement.get("semantic_support") == "supported"
        and requirement.get("status") == "confirmed"
    ):
        requirement["evidence_status"] = "evidence_backed"
    else:
        requirement["evidence_status"] = "needs_confirmation"
    return requirement


def tag_all(requirements: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [tag(req) for req in requirements]


def may_enter_scope(requirement: dict[str, Any]) -> bool:
    return requirement.get("evidence_status") in {"evidence_backed", "human_approved"} and requirement.get("status") == "confirmed"
