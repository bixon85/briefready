# BriefReady UI/UX Review & Improvement Plan

**Date:** 2026-12-23
**Method:** heuristic evaluation (Nielsen's 10 usability heuristics, Shneiderman's eight golden rules)
plus WCAG 2.2 AA checks, against the Round 1 project plan as the product reference.

## 1. What was already good

- Clear navigational model: icon rail → sidebar → work area; Studio is a first-class destination.
- Every async surface has loading, empty and error states (`Spinner`, `Empty`, `ErrorText`).
- Honest language: statuses are labelled, AI output is distinguished from confirmed scope,
  approvals are explicit, and nothing pretends to be finished.
- Semantic colour system (emerald = confirmed, amber = unclear, rose = missing, indigo = active).
- Destructive actions are confirmed; modals close on Escape and expose `role="dialog"`.

## 2. Issues found and fixed in this pass

| # | Heuristic / criterion | Issue | Fix |
|---|---|---|---|
| 1 | H1 visibility of system status | Findings and Studio tab strips did not expose selection to assistive tech | `role="tablist"` / `role="tab"` + `aria-selected` |
| 2 | H1 / accessibility | Build version chips restored a version immediately on click, with no way to inspect it | Version chips now open a diff view; restore is an explicit action |
| 3 | H2 match to real world | Generated file panel was a flat list | Recursive file tree by folder |
| 4 | H4 consistency | Nested interactive element (`span role=button` inside `button`) in requirement cards | Card is `div role=button`; details toggle is a real `button` |
| 5 | WCAG 2.1.1 keyboard | Source-text highlights were mouse-only | Highlights are focusable with Enter/Space activation and ARIA labels |
| 6 | WCAG 2.4.1 bypass blocks | No way to skip navigation | "Skip to main content" link + `#main-content` landmark |
| 7 | H1 / completeness | Ask BriefReady fetched facts, inferences, recommendations and unanswered items but rendered none | All four groups render with distinct tones |
| 8 | H3 user control | AI Providers tab was unreachable when no project existed | Tab bar always renders; provider settings work without a project |
| 9 | H6 recognition | Full page reload when navigating to Studio | `next/link` client-side navigation |
| 10 | Consistency | Docker image could not build (`COPY public` with no public directory) | `frontend/public/` added |
| 11 | H4 consistency | Tiny 9-10 px labels and low-contrast `slate-400` tab text | Findings tabs raised to 10.5 px / `slate-500` |
| 12 | H7 flexibility | Build events were available from the API but not surfaced in the IDE | Events timeline is shown in App Builder |

## 3. Remaining backlog (prioritised, not yet done)

| Priority | Item | Why |
|---|---|---|
| P1 | Focus trap + focus restore in modals | WCAG 2.4.3; currently only Escape + initial focus |
| P1 | Persist dismissed findings | They reappear after reload (client-only state) |
| P1 | Use the backend's `max_input_chars` instead of a hardcoded 8000 | Two sources of truth |
| P2 | Visual diff between two complete brief versions | Living Scope Ledger shows a timeline, not a side-by-side diff |
| P2 | Full ARIA keyboard model for tab lists (arrow keys) | Tab semantics exist; arrow-key navigation does not |
| P2 | Self-host Monaco instead of the CDN loader | Offline deployments |
| P2 | Raise remaining 9-10 px text and `slate-400` labels across panels | Readability and WCAG contrast |
| P2 | Responsive audit of the 3-column App Builder on tablets | Layout collapses at `2xl` only |

## 4. Round 1 plan → implementation traceability

The Round 1 plan defines the MVP as one complete path from a pasted request to a reviewed output.

### 4.1 MVP must-have features (plan section 9.1)

| Planned feature | Implementation | Status |
|---|---|---|
| Request input, original wording preserved | `POST /api/requests`, `Workspace` intake form, `requests.original_text` never edited | PASS |
| Requirement extraction | `services/extractor.py` + optional LLM proposals | PASS |
| Evidence quotation | `services/evidence.py`, `SourceView` highlights with offsets | PASS |
| Status labels (Confirmed / Unclear / Missing) + separate conflict flag | `services/status.py`, `ConflictBadge` | PASS |
| Ambiguity detection | `services/rules.py`, `ambiguity_taxonomy.py` | PASS |
| Missing decisions | `services/rules.py` missing-decision specs | PASS |
| Editable brief | `services/brief.py`, `BriefEditor` (Tiptap) | PASS |
| Deliverables checklist | `ChecklistPanel` (confirmed requirements only) | PASS |
| Clarification questions | `services/questions.py` | PASS |
| Copy output | Copy + Markdown/text export in `Workspace` | PASS |

### 4.2 The design principle

> AI proposes. Evidence validates. Humans approve.

| Principle | Enforced by |
|---|---|
| AI proposes | LLM output is a proposal only; strict schema validation; rejected/duplicate counts recorded |
| Evidence validates | Exact-quote checks with offsets, semantic-support review, assumption firewall, input guard |
| Humans approve | Brief approval, baseline approval (immutable versions), SRS approval, build-plan approval, deployment approval |

### 4.3 Three differentiating innovations (plan section 10)

| Innovation | Status |
|---|---|
| Evidence-Linked Requirement Intelligence | PASS - every requirement keeps its quote and character offsets |
| Multi-Dimensional Risk Radar | PASS - ambiguity, missing decisions, conflicts and acceptance-criteria gaps |
| Living Scope Ledger | PARTIAL - API, audit trail, proposed-change flow and timeline exist; side-by-side version diff is planned |

## 5. Notes on scope

The plan's "out of scope" list (automatic email/chat/PM integrations, external actions, contract
generation, multi-agent orchestration claims) is respected. The Project Studio adds later-round
capabilities (SRS, prompts, app builder) on top of the MVP without changing the evidence-first
core: the LLM never becomes the authority for scope, and generated applications consume only an
approved baseline and an approved SRS.
