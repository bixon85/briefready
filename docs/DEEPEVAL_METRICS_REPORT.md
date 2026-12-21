# DeepEval-style custom metrics report

Generated: 2026-12-20T17:54:07.341250+00:00
Cases: 50 (eval split) · Dataset: v1 · Engine: deterministic-v1

These are custom deterministic metrics written against DeepEval's `BaseMetric` interface. They do not call an LLM judge or any hosted service, so no client text leaves the machine. Scores are per-case check fractions; the mean is reported, not a calibrated accuracy figure.

| Metric | Mean score | Cases meeting threshold | Threshold |
|---|---:|---:|---:|
| evidence_faithfulness | 1.0 | 50/50 | 1.0 |
| requirement_completeness | 1.0 | 50/50 | 1.0 |
| hallucination | 1.0 | 50/50 | 1.0 |
| brief_consistency | 1.0 | 50/50 | 1.0 |
| question_relevance | 1.0 | 50/50 | 1.0 |

## Ask BriefReady grounding (real answers)

| Question | Grounded | Quotes cited | Labelled recommendations |
|---|---:|---:|---:|
| Which payment gateway has the client selected? | 1.0 | 1 | 1 |
| Which requirements are confirmed? | 1.0 | 3 | 0 |
| What should I ask the client? | 1.0 | 0 | 1 |
| Summarize the entire project. | 1.0 | 0 | 0 |
| What are the biggest missing decisions? | 1.0 | 0 | 1 |
| Which architecture would suit this project? | 1.0 | 0 | 1 |

A score of 1 means every quoted reference in the answer exists verbatim in the client text.

## Failing cases

| Case | Metric | Score | Reason |
|---|---|---:|---|
