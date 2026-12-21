# BriefReady AI pipeline architecture

## Design principle

No single large prompt owns the analysis. Each stage is a small function with a
structured output, its own error handling and a timing record. The orchestrator
(`backend/app/services/pipeline.py`) coordinates stages; deterministic
verification decides what may be presented as confirmed. Model output is always
a proposal.

```
Client text
   │
   ├─ 01 request understanding ..... intent.py (new / modification / question / recommendation / insufficient)
   ├─ 01b language detection ....... language.py (script, rule-support disclosure)
   ├─ 02 project classification .... domains.py (20 configurable profiles, no false forced label)
   ├─ 03 segmentation .............. segmenter.py (spaCy or regex, exact char offsets)
   ├─ 03 requirement extraction .... extractor.py (rules) + llm_gateway.py (optional proposals) + domains.py
   ├─ 04 atomic normalization ...... quote-key dedup; canonical rule labels win
   ├─ 05–06 evidence mapping ....... evidence.py (exact / case-insensitive / whitespace-normalised)
   ├─ 07 semantic support .......... semantic_support.py (deterministic overlap; weak → unclear)
   ├─ 08 ambiguity analysis ........ ambiguity_taxonomy.py (MIT-adapted 8-class cue spans)
   ├─ 09 missing decisions ......... domain profiles + feature rules, relevance-filtered
   ├─ 10 conflicts ................. rules.py (deadlines, capability negation; both quotes preserved)
   ├─ 11 dependencies .............. directed graph, explicit vs inferred edges
   ├─ 12 acceptance criteria ....... rules.py subjective-target detection
   ├─ 13 risk radar ................ deterministic four-dimension formula
   ├─ 14 status + firewall ......... confirmed / unclear / missing, evidence tags
   ├─ 15 questions ................. prioritised, linked to findings/dependencies
   ├─ 16 brief composition ......... confirmed-only scope, open decisions, approval note
   ├─ 17 quality gate .............. 13 deterministic dimensions → repair → revalidate
   └─ 18 human review .............. persistence via API; approval and feedback endpoints
```

## Stage contract

Each stage appends to `stage_report`:
`{name, status: ok|error|skipped, ms, detail}`. A stage error is recorded, not
hidden; the orchestrator continues with the last safe value. No stage exposes
private chain-of-thought — only concise explanations, evidence and validation
results are stored.

## General project understanding

`domains.py` holds 20 `DomainProfile` data records (web, mobile, SaaS, AI/ML,
data engineering, API/backend, IoT/embedded, robotics, hardware+software,
e-commerce, healthcare, fintech, edtech, ERP, cloud/DevOps, cybersecurity,
blockchain, desktop, research/data science, other/mixed). Each profile supplies:

- **signals** — regexes that detect the domain from the client's words;
- **features** — atomic requirement rules mapped to canonical statements;
- **decisions** — missing-decision questions emitted only for that domain;
- **dependencies** — directed recommendations, marked `inferred`.

This is one engine with configurable data, not twenty extractors. Unknown
domains get a generic fallback statement built from the client's own words and
a small set of universal decisions; no technology is invented and no false
domain label is assigned.

## Intent routing

`intent.py` distinguishes five routes with confidence and signal lists:

| Route | Example | Effect |
|---|---|---|
| `new_request` | "Build an AI-powered inventory application." | Full analysis |
| `modification` | "The application should also support offline access." | Proposed scope change; never silently overwrites an approved brief |
| `question` | "What are the biggest missing decisions?" | Ask BriefReady context answer |
| `recommendation` | "Which architecture would suit this project?" | Labelled recommendation, separate from confirmed scope |
| `insufficient` | "hi", "A" | Useful observation + focused clarification, no invented requirements |

## Evidence and assumptions

- Every confirmed requirement must carry a quote found verbatim in the source
  at recorded offsets (`evidence.py`).
- LLM proposals are filtered for injection markers, then validated by exact
  quote matching; ungrounded proposals are discarded (`extractor.extract_with_llm`).
- Missing decisions never come from the LLM and never carry a quote.
- The Assumption Firewall tags every item: `evidence_backed`,
  `needs_confirmation`, `suggested_idea`, `human_approved`. Only the first and
  last may enter the brief's confirmed scope.

## Ask BriefReady

`ask.py` reads only the selected request's saved analysis. It classifies the
question into topics (missing, confirmed, provider, conflicts, dependencies,
risks, handover, architecture, summary, non-technical explanation), returns
facts with source quotes, explicitly labelled inferences and recommendations,
and lists unanswered items and follow-up questions. There is no cross-project
lookup path: the API resolves one request id and passes only its payload.

## Feedback loop

`POST /api/requests/{id}/feedback` stores the category, note, correction,
model/prompt versions and the exact saved analysis that produced the result.
`POST /api/feedback/{id}/review` marks it reviewed and, only with explicit
human action, exports a labelled fixture to
`backend/evaluations/datasets/reviewed_examples.jsonl`. Unreviewed feedback
never changes production requirements or trains a model.

## Extension points

- Add a domain by adding one `DomainProfile` entry; no pipeline change needed.
- Add an ambiguity cue by extending `ambiguity_taxonomy.CUE_LEXICON`.
- Add a quality check by extending `quality.evaluate` with a dimension key.
- Swap the LLM provider in `llm_gateway.py`; the evidence firewall is
  provider-independent.
