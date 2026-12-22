import json
from pathlib import Path

import pytest

from app.services.equivalence import compare_analyses, concept_for
from app.services.pipeline import analyze

DATASET = Path(__file__).parent / "fixtures" / "equivalence_reference.json"

S8_TEXTS = {
    "S8A": "Build an online store with customer accounts, product search and checkout.",
    "S8B": "We need a shopping website where people can make accounts, find products and buy things.",
    "S8C": "Create an e-commerce platform. Customers must be able to register, search for items and complete purchases.",
}


def test_reference_dataset_is_human_reviewed_and_complete():
    data = json.loads(DATASET.read_text(encoding="utf-8"))
    assert data["dataset_version"]
    assert data["reviewed_by"]
    assert data["reviewed_at"]
    pairs = data["pairs"]
    assert len(pairs) >= 7
    assert any(pair["label"] == "equivalent" for pair in pairs)
    assert any(pair["label"] == "not_equivalent" for pair in pairs)
    for pair in pairs:
        assert pair["id"]
        assert pair["rationale"]
        assert pair["label"] in {"equivalent", "not_equivalent"}


@pytest.mark.parametrize("pair", json.loads(DATASET.read_text(encoding="utf-8"))["pairs"], ids=lambda p: p["id"])
def test_reference_pairs_match_human_labels(pair):
    left = analyze(pair["left"], pair["id"] + "-L")
    right = analyze(pair["right"], pair["id"] + "-R")
    result = compare_analyses(left, right)
    expected_equivalent = pair["label"] == "equivalent"
    assert result["equivalent"] is expected_equivalent, (
        pair["id"], result["score"], result["left_only"], result["right_only"]
    )
    if expected_equivalent:
        concepts = {row["concept"] for row in result["matched"]}
        assert set(pair["expected_concepts"]) <= concepts
        assert result["score"] == pytest.approx(1.0)


def test_s8_variants_are_equivalent_without_identical_wording():
    analyses = {key: analyze(text, key) for key, text in S8_TEXTS.items()}
    for left_key, right_key in (("S8A", "S8B"), ("S8A", "S8C"), ("S8B", "S8C")):
        result = compare_analyses(analyses[left_key], analyses[right_key])
        assert result["equivalent"] is True
        assert result["score"] == pytest.approx(1.0)
        matched = {row["concept"]: row for row in result["matched"]}
        assert {"ecommerce_website", "customer_accounts", "product_search", "checkout_purchase"} <= set(matched)
        # Quotes must remain each brief's own exact words.
        assert all(not row["same_quote"] for row in matched.values())
    for key, analysis in analyses.items():
        confirmed = [r for r in analysis["requirements"] if r["status"] == "confirmed"]
        quotes = [r["quote"] for r in confirmed]
        assert all(quote in S8_TEXTS[key] for quote in quotes)
        statements = {concept_for(r) for r in confirmed}
        assert statements == {"ecommerce_website", "customer_accounts", "product_search", "checkout_purchase"}


def test_missing_decisions_are_compared_separately_from_confirmed_scope():
    left = analyze(S8_TEXTS["S8A"], "S8A")
    right = analyze(S8_TEXTS["S8C"], "S8C")
    result = compare_analyses(left, right)
    missing = result["missing_decisions"]
    assert not missing["left_only"]
    assert not missing["right_only"]
    assert len(missing["matched"]) >= 4
