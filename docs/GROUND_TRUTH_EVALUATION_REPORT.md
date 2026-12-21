# Ground-truth evaluation report

Dataset `gold-v1` sha256 `fb7efbcf50429b8e2bef04212619ad56f7292352770dc7fb46831f4d8dd396ec`. Cases: 100; domains: 20.

**Annotation honesty:** this dataset is implementer-authored and single-annotator. It is not independent human ground truth. These numbers are measured extraction performance on synthetic cases, not production accuracy.

## Overall

| Metric | Value |
|---|---:|
| cases | 100 |
| requirement_precision | 0.7633 |
| requirement_recall | 0.805 |
| requirement_f1 | 0.7713 |
| quote_match_accuracy | 1.0 |
| offset_accuracy | 1.0 |
| ambiguity_precision | 0.1133 |
| ambiguity_recall | 0.12 |
| conflict_precision | 0.04 |
| conflict_recall | 0.04 |
| missing_retrieved | 0 |
| missing_matched_fuzzy | 1 |
| missing_precision | 0.0025 |
| missing_recall | 0.01 |
| missing_f1 | 0.004 |
| missing_gold_total | 100 |
| missing_additional_not_annotated | 349 |
| question_relevance | 0.1042 |
| brief_coverage | 0.62 |

## Status confusion (gold → predicted)

| Gold \ Predicted | confirmed | unclear | missing |
|---|---:|---:|---:|
| confirmed | 71 | 15 | 0 |
| unclear | 0 | 0 | 0 |
| missing | 0 | 0 | 0 |

## By domain

| Domain | Cases | Req P | Req R | Req F1 | Quote acc | Offset acc |
|---|---:|---:|---:|---:|---:|---:|
| ai_ml | 5 | 0.8 | 0.8 | 0.8 | 1.0 | 1.0 |
| api_backend | 5 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 |
| blockchain | 5 | 0.6 | 0.6 | 0.6 | 1.0 | 1.0 |
| cloud_devops | 5 | 0.8 | 0.7 | 0.7333 | 1.0 | 1.0 |
| cybersecurity | 5 | 0.8 | 0.8 | 0.8 | 1.0 | 1.0 |
| data_engineering | 5 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 |
| desktop_application | 5 | 0.9 | 1.0 | 0.9333 | 1.0 | 1.0 |
| ecommerce | 5 | 0.9 | 1.0 | 0.9333 | 1.0 | 1.0 |
| edtech | 5 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 |
| enterprise_erp | 5 | 0.9 | 1.0 | 0.9333 | 1.0 | 1.0 |
| fintech | 5 | 0.9 | 1.0 | 0.9333 | 1.0 | 1.0 |
| hardware_software | 5 | 0.5 | 0.6 | 0.5333 | 1.0 | 1.0 |
| healthcare | 5 | 0.7 | 0.8 | 0.7333 | 1.0 | 1.0 |
| iot_embedded | 5 | 0.6333 | 0.8 | 0.6933 | 1.0 | 1.0 |
| logistics | 5 | 0.8 | 0.8 | 0.8 | 1.0 | 1.0 |
| mobile_application | 5 | 0.6333 | 0.8 | 0.6333 | 1.0 | 1.0 |
| research_data_science | 5 | 0.8 | 0.8 | 0.8 | 1.0 | 1.0 |
| robotics_automation | 5 | 0.6 | 0.6 | 0.6 | 1.0 | 1.0 |
| saas_platform | 5 | 0.7 | 0.7 | 0.6667 | 1.0 | 1.0 |
| web_application | 5 | 0.3 | 0.3 | 0.3 | 1.0 | 1.0 |

## Honest limitations

- No second independent annotator; inter-annotator agreement cannot be computed.
- Cases are synthetic, not real client records.
- Requirement matching uses exact source spans, quote containment, token-subset checks and normalized token Jaccard; it is one documented policy, not a universal semantic equivalence proof.
- `missing_additional_not_annotated` counts decisions produced beyond the hand-labelled required set. Without a second annotator these cannot honestly be classified as irrelevant, so they are not reported as false positives.
- Missing decisions are matched by normalized containment or token Jaccard >= 0.5 because predicted items are phrased as questions; this is a retrieval check, not proof of semantic equivalence.
- `question_relevance` counts a question as relevant only when its tokens overlap a gold missing decision. Questions about other real ambiguities are counted as not relevant under this strict definition.
- The ambiguity labels were spot-checked during this evaluation and several look inconsistent (for example precise dates such as 'by 15 March 2026' labelled temporal, and precise numbers such as '1000 users' labelled quantitative). Ambiguity, conflict and question metrics therefore reflect a weak single-annotator gold set, not verified human ground truth; they must not be used to claim production quality until an independent reviewer relabels them.
- Held-out `eval` cases were not used to tune prompts or thresholds in this runner.
