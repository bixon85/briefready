# Model benchmark report

Generated: 2026-12-20T16:49:29.274961+00:00
Fixed case set: 8 representative requests (clear, unfamiliar, robotics, fintech, conflict, vague, injection, multilingual).

These are **observed measurements in this environment**, not estimates. Latency includes the full pipeline. `llm_used=false` means the gateway was unavailable and the deterministic fallback ran — that is reported as a fallback, not as a model result.

| Metric | Deterministic | Configured LLM |
|---|---:|---:|
| Cases | 8 | 8 |
| LLM actually used | False | True |
| Mean latency (ms) | 23.02 | 7734.19 |
| Median latency (ms) | 4.17 | 7605.92 |
| Max latency (ms) | 155.06 | 15585.31 |
| Expected phrase hit rate | 0.8667 | 1.0 |
| Mean requirements | 6.38 | 6.5 |
| Mean confirmed | 1 | 1.62 |
| Duplicate quotes | 0 | 0 |
| Unsupported semantic findings | 4 | 0 |
| Provider leaks | 0 | 0 |
| Quality gates passed | 8 | 8 |

## Stage timing (mean ms, configured-LLM run)

| Stage | ms |
|---|---:|
| 01_request_understanding | 0.03 |
| 01b_language_detection | 0.34 |
| 02_project_classification | 0.39 |
| 03_segmentation | 4.12 |
| 03_requirement_extraction | 0.89 |
| 03b_llm_proposals | 7725.21 |
| 03c_domain_extraction | 0.24 |
| 04_atomic_normalization | 0.04 |
| 05_evidence_mapping | 0.0 |
| 06_exact_quote_validation | 0.0 |
| 07_semantic_support | 0.0 |
| 08_ambiguity_analysis | 0.49 |
| 09_rules_findings | 0.87 |
| 09b_domain_decisions | 0.02 |
| 09c_rule_decisions | 0.02 |
| 11_dependency_analysis | 0.02 |
| 14_status_classification | 0.56 |
| 14b_assumption_firewall | 0.01 |
| 15_question_generation | 0.01 |
| 13_risk_radar | 0.01 |
| 16_brief_composition | 0.03 |
| 17_quality_gate | 0.12 |
| 18_human_review_ready | 0.0 |

## Notes

- JSON-schema compliance is enforced by Pydantic in the LLM gateway with one retry; schema-failure counts are logged as metadata by `briefready.llm` and are not fabricated here.
- Token usage and cost are not reported because the local Ollama gateway does not expose a price and no hosted provider key is configured.
- Memory usage was not sampled during this run; no value is claimed.
- Multilingual support depends on the selected model; deterministic English rules are not expected to extract Chinese text.

## Reproduce

```bash
cd backend
python -m evaluations.benchmark_models --mode deterministic
python -m evaluations.benchmark_models --mode ollama
python -m evaluations.benchmark_models --compare
```
