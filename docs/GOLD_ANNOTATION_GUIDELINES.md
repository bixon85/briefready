# Gold annotation guidelines

Dataset: `backend/evaluations/datasets/briefready_gold_v1.json` (gold-v1).

## Annotator status

The cases were authored and annotated by the implementer. They are **single-annotator, not independently human-reviewed**. They are synthetic scenarios, not real client records. Do not describe them as independent human annotations until a second human reviewer confirms or corrects them.

## Required fields per case

| Field | Rule |
|---|---|
| `text` | Exact synthetic client message. Never rewritten for convenience. |
| `requirements[].quote` | Exact substring of `text`. |
| `requirements[].start/end` | Character offsets into `text`, computed from the exact quote. |
| `requirements[].status` | `confirmed` only when the quote is explicit and unambiguous. |
| `missing_decisions` | Decisions relevant to delivery but absent from `text`; never assigned a quote. |
| `ambiguity_categories` | Cues present in the text: `vague`, `quantitative`, `temporal`, `referential`, `scope`, `conditional`, `comparative`, `lexical`. |
| `conflicts` | Two incompatible original statements, both with quotes and offsets. |
| `dependencies` | Directed from a feature to a decision that is needed to implement it. |
| `clarification_questions` | One question per missing decision. |

## Review workflow

1. Reviewer A checks every quote/offset pair against `text`.
2. Reviewer B independently labels at least 20–30% of cases; disagreements are adjudicated.
3. Record agreement using exact-match on requirements, status and ambiguity labels.
4. Freeze the reviewed version and update the dataset hash in the evaluation report.
5. Never tune prompts or thresholds against the held-out `eval` split after review.

## Matching rules used by the metric runner

- Requirement match: normalized statement match OR exact source span match with a compatible category.
- Duplicate predictions do not increase recall; each gold requirement can match at most one prediction.
- Evidence accuracy requires the exact quote to exist in the source and offsets to match the found span.
- Classification metrics use the three statuses `confirmed`, `unclear` and `missing`; conflict remains a separate flag.
