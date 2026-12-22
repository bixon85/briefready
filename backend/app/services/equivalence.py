"""Semantic comparison of two brief analyses.

The comparison aligns confirmed requirements by meaning (canonical concept)
rather than by exact wording, so paraphrases such as "Build an online store
with customer accounts, product search and checkout" and "Create an
e-commerce platform. Customers must be able to register, search for items and
complete purchases." can be compared without forcing identical quotes.

This is a transparent deterministic canonicalisation layer, not a claim of
embedding or NLI inference. Human-reviewed reference pairs live in
backend/tests/fixtures/equivalence_reference.json.
"""

from __future__ import annotations

import re
from typing import Any

METHOD = "canonical_concept_alignment_v1"
EQUIVALENCE_THRESHOLD = 0.9

# Specific concepts first: "Product search" must not fall through to "search".
CONCEPT_PATTERNS: tuple[tuple[str, str], ...] = (
    ("ecommerce_website", r"\b(?:e-?commerce(?:\s+(?:website|platform|store|application|app))?|online\s+store|shopping\s+website|web\s+shop)\b"),
    ("customer_accounts", r"\b(?:customer\s+accounts?|make\s+accounts?|register|sign[- ]?up|user\s+accounts?)\b"),
    ("customer_login", r"\b(?:customer\s+login|customers?\s+can\s+log\s?in|log\s?in)\b"),
    ("product_search", r"\b(?:product\s+search|find\s+products?|search\s+for\s+items?|search\s+items?)\b"),
    ("product_browsing", r"\b(?:product\s+browsing|see\s+products?|browse\s+products?|browse\s+restaurants?)\b"),
    ("add_to_cart", r"\b(?:add\s+to\s+cart|add\s+products?\s+(?:in|to)\s+cart|shopping\s+cart)\b"),
    ("checkout_purchase", r"\b(?:checkout|check\s?out|checkout\s+and\s+purchases?|complete\s+purchases?|buy\s+things?|purchase\s+products?)\b"),
    ("online_payments", r"\b(?:online\s+payments?|pay\s+online)\b"),
    ("admin_product_management", r"\b(?:admin(?:istrator)?\s+product\s+management|admin(?:istrator)?s?\s+manage\s+products?)\b"),
    ("notes_application", r"\bnotes?\s+(?:application|app)\b"),
    ("offline_mode", r"\b(?:offline\s+(?:mode|support|access|sync(?:hronization)?)|offline\s+synchronization)\b"),
    ("automatic_saving", r"\b(?:auto(?:matic(?:ally)?)?[\s-]?sav(?:e|ing))\b"),
    ("search_filters", r"\b(?:search\s+and\s+filters?|search)\b"),
    ("mobile_banking_application", r"\bmobile\s+banking\s+(?:application|app)\b"),
    ("fingerprint_login", r"\bfingerprint\s+login\b"),
    ("check_balances", r"\b(?:check\s+account\s+balances?|check\s+balances?)\b"),
    ("transaction_history", r"\bview\s+transaction\s+history\b"),
    ("transfer_money", r"\btransfer\s+money\b"),
    ("food_delivery_website", r"\bfood\s+delivery\s+website\b"),
    ("restaurant_browsing", r"\bbrowse\s+restaurants?\b"),
    ("order_placement", r"\bplace\s+orders?\b"),
    ("portfolio_website", r"\bportfolio(?:\s+website)?\b"),
    ("home_page", r"\bhome\s?page\b"),
    ("about_page", r"\babout\s+page\b"),
    ("project_gallery", r"\b(?:project\s+)?gallery\b"),
    ("contact_form", r"\bcontact\s+form\b"),
    ("real_estate_website", r"\breal\s+estate(?:\s+(?:agency|website))?\b"),
    ("property_search", r"\bproperty\s+search\b"),
    ("property_listing_pages", r"\bproperty\s+listing\s+pages?\b"),
    ("enquiry_forms", r"\benquiry\s+forms?\b"),
)

_STOP_WORDS = {
    "a", "an", "the", "with", "and", "for", "where", "can", "should", "must",
    "able", "to", "of", "in", "on", "at", "by", "be", "their", "they", "people",
    "users", "customers", "create", "build", "develop", "make", "we", "need",
    "want", "i", "my", "our", "is", "are", "that", "this", "it", "as", "or",
}


def _clean(value: str) -> str:
    return re.sub(r"\s+", " ", (value or "").lower()).strip()


def concept_for(requirement: dict[str, Any]) -> str:
    """Map one requirement to a stable semantic concept key."""
    text = _clean(
        f"{requirement.get('statement', '')} {requirement.get('quote') or ''}"
    )
    for concept, pattern in CONCEPT_PATTERNS:
        if re.search(pattern, text, re.I):
            return concept
    # Generic fallback: category plus content words from the statement.
    statement = _clean(requirement.get("statement", ""))
    statement = re.sub(r"\([^)]*\)", " ", statement)
    words = [
        word for word in re.findall(r"[a-z0-9]+", statement)
        if word not in _STOP_WORDS and len(word) > 2
    ]
    category = _clean(requirement.get("category", "feature")).replace(" ", "_")
    return f"{category}:{'_'.join(sorted(set(words)))}" if words else category


def _confirmed(analysis: dict[str, Any]) -> list[dict[str, Any]]:
    return [
        req for req in analysis.get("requirements", [])
        if req.get("status") == "confirmed" and not req.get("conflict_flag")
    ]


def _missing(analysis: dict[str, Any]) -> list[dict[str, Any]]:
    return [
        req for req in analysis.get("requirements", [])
        if req.get("status") == "missing"
    ]


def _missing_key(requirement: dict[str, Any]) -> str:
    text = _clean(requirement.get("statement", ""))
    return " ".join(
        sorted(
            word for word in re.findall(r"[a-z0-9]+", text)
            if word not in {"which", "what", "who", "should", "must", "the", "and", "for", "are", "will"}
        )
    )


def canonical_requirements(analysis: dict[str, Any]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for req in _confirmed(analysis):
        rows.append(
            {
                "concept": concept_for(req),
                "statement": req.get("statement", ""),
                "quote": req.get("quote"),
                "category": req.get("category", ""),
                "type": req.get("type", ""),
            }
        )
    return rows


def compare_analyses(left: dict[str, Any], right: dict[str, Any]) -> dict[str, Any]:
    left_rows = canonical_requirements(left)
    right_rows = canonical_requirements(right)

    left_by: dict[str, dict[str, Any]] = {}
    right_by: dict[str, dict[str, Any]] = {}
    for row in left_rows:
        left_by.setdefault(row["concept"], row)
    for row in right_rows:
        right_by.setdefault(row["concept"], row)

    left_concepts = set(left_by)
    right_concepts = set(right_by)
    matched_concepts = sorted(left_concepts & right_concepts)
    left_only = sorted(left_concepts - right_concepts)
    right_only = sorted(right_concepts - left_concepts)

    if not left_concepts and not right_concepts:
        f1 = 1.0
        precision = recall = 1.0
    elif not left_concepts or not right_concepts:
        f1 = precision = recall = 0.0
    else:
        precision = len(matched_concepts) / len(left_concepts)
        recall = len(matched_concepts) / len(right_concepts)
        f1 = (
            2 * precision * recall / (precision + recall)
            if precision + recall
            else 0.0
        )

    matched = [
        {
            "concept": concept,
            "left_statement": left_by[concept]["statement"],
            "right_statement": right_by[concept]["statement"],
            "left_quote": left_by[concept]["quote"],
            "right_quote": right_by[concept]["quote"],
            "same_quote": left_by[concept]["quote"] == right_by[concept]["quote"],
        }
        for concept in matched_concepts
    ]

    left_missing = {_missing_key(req): req for req in _missing(left)}
    right_missing = {_missing_key(req): req for req in _missing(right)}
    missing_matched = sorted(set(left_missing) & set(right_missing))
    missing_left_only = sorted(set(left_missing) - set(right_missing))
    missing_right_only = sorted(set(right_missing) - set(left_missing))

    equivalent = bool(f1 >= EQUIVALENCE_THRESHOLD and matched_concepts)
    if not left_concepts and not right_concepts:
        equivalent = False

    return {
        "method": METHOD,
        "equivalent": equivalent,
        "score": round(f1, 4),
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "threshold": EQUIVALENCE_THRESHOLD,
        "matched": matched,
        "left_only": [
            {"concept": concept, **left_by[concept]} for concept in left_only
        ],
        "right_only": [
            {"concept": concept, **right_by[concept]} for concept in right_only
        ],
        "missing_decisions": {
            "matched": missing_matched,
            "left_only": missing_left_only,
            "right_only": missing_right_only,
        },
        "left_confirmed": left_rows,
        "right_confirmed": right_rows,
        "note": (
            "Confirmed requirements are compared by canonical concept, not exact "
            "wording. Quotes remain the client's original words and are not forced "
            "to match."
        ),
    }
