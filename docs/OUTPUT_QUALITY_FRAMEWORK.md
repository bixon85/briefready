# Output quality framework

## What the gate is

`backend/app/services/quality.py` evaluates the analysis **before it is
returned**. It uses deterministic checks only. There is no "98% accuracy"
badge: the only quantitative output is `checks_passed / checks_total`, and the
report explicitly labels it as a transparent check ratio, not model accuracy.

## Dimensions A–M

| ID | Dimension | Deterministic check |
|---|---|---|
| A | Requirement completeness | Each substantive source segment leaves a requirement or finding trace (heuristic, non-blocking) |
| B | Atomicity | Statement does not merge independently testable features behind a long conjunction |
| C | Evidence accuracy | Every confirmed quote exists in the source at the recorded offsets |
| D | Semantic support | Confirmed items have `supported` semantic support; weak → repair |
| E | Classification | `confirmed ⇒ evidence_backed`; `missing ⇒ no quote`; `unclear ⇒ reason` |
| F | Missing-decision relevance | Missing decisions map to a detected domain/feature and explain why they matter |
| G | Conflict accuracy | A conflict preserves both original statements as evidence |
| H | Dependency correctness | Edges are non-empty, non-self-referential, explained and labelled explicit/inferred |
| I | Risk relevance | Every finding has a four-part explanation and an evidence or missing-information basis |
| J | Question quality | Questions are non-empty, unique and linked to a finding/dependency |
| K | Brief quality | Brief exposes confirmed scope, discloses unconfirmed decisions, no hardcoded e-commerce summary |
| L | Assumption safety | No unstated provider or suggested idea in confirmed scope/brief |
| M | Readability | Statements are short enough to read; findings have complete explanations |

## Validation sequence

```
LLM generation (optional)
  → structured Pydantic schema validation (one retry)
  → deterministic evidence validation (exact quotes + offsets)
  → semantic support check
  → rule-based QA checks (A–M)
  → optional offline evaluation (Promptfoo / DeepEval, separate from serving)
  → quality gate
       PASS → display
       FAIL → identify failure → targeted repair → revalidate
                  → display verified output or flag for human review
```

## Repair policy (`repair.py`)

1. At most **two** attempts. No infinite retry loop.
2. Only the failing portion is repaired: evidence offsets recalculated,
   unsupported items downgraded, invalid conflicts withdrawn, duplicate
   questions removed, brief recomposed from validated scope.
3. An optional **single** targeted LLM call recovers requirements for source
   segments with no trace; every proposal still passes the quote firewall.
4. If a defect cannot be repaired safely, the item is **downgraded to
   `unclear` / `needs_confirmation`** and the section is flagged for human
   review. It is never shown as Confirmed.
5. The original client text is preserved untouched.

## Evidence for the repair loop

`backend/tests/test_quality.py` injects a fabricated "Razorpay integration"
requirement with a quote that does not exist in the source. The gate rejects it
(dimensions C and L), repair downgrades it to `unclear` with
`needs_confirmation`, and the revalidated report passes. The attempt count is
asserted to be ≤ 2.

## Human review

The UI exposes the QA tab in the Findings panel: pass/fail, failing dimensions,
the transparent check ratio and the explanation of its meaning. Users can
report incorrect findings, missing requirements, irrelevant questions,
exaggerated risks, wrong classification or incomplete briefs. Reports are
stored with the original model output and model/prompt versions; only an
explicit review can promote an example into the evaluation dataset.

## Known limitations

- Completeness (A) is a trace heuristic, not a measured recall; it cannot prove
  that every meaningful requirement was extracted.
- Semantic support (D) is deterministic word overlap, not an NLI model. Weak
  cases are downgraded rather than guessed.
- The check ratio is not calibrated against independent human labels; the
  100-case dataset is author-labelled (see `LLM_EVALUATION_REPORT.md`).
