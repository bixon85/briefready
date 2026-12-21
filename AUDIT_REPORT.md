# BriefReady — "Is It Really Done?" Audit Report

Audit date: 2026-12-20. Auditor: skeptical QA pass. Source of truth: `BriefReady_Round1_Project_Plan.pdf` (extracted to `audit_scratch/pdf/plan.md`), `finallREADME.md`, and the running code. **No source files were edited during this audit.**

---

## 1. Verdict

**Does an end-to-end flow (paste → analyze → brief → edit → copy) work today? YES — with real data, real DB persistence, and real UI.** Proved in T1–T17 and browser checks F1–F19.

**But the central claim "AI proposes" is NOT proved.** The extraction engine is deterministic rules; the LLM gateway exists as code but was never executed because no key was configured. With Ollama installed (`qwen3.5:4b`), this is fixable — see blocker #1.

**Readiness: 40 WORKING / 53 items (excluding 1 NOT DUE) = 75%.**

One golden rule is broken: G6 (no invented values) — see T10.

---

## 2. Scoreboard

| Status | Count |
|---|---|
| WORKING | 40 |
| PARTIAL | 6 |
| STUB/FAKE | 0 |
| BROKEN | 1 |
| NOT STARTED | 5 |
| NOT DUE | 1 |
| UNVERIFIED | 1 |
| **Total** | **54** |

---

## 3. Backend diagnosis

**Boots:** yes. `python -m uvicorn app.main:app --host 127.0.0.1 --port 8000` — startup log captured in tool output; `GET /api/health` returns `{"status":"ok","service":"briefready"}`. OpenAPI `/docs` registered.

**Routes actually registered (observed via running app):** health, analyze preview, requests CRUD, analyze, analysis, findings, dismiss finding, dependencies, questions, PATCH question, PATCH requirement, brief GET/PUT/PATCH, approve, export (md/txt), audit, comments. The plan's suggested `GET /api/requests/{id}/history` is **not** registered — acceptable (Round 3 / versioning).

**Failures with root cause:**

| Test | Error | Root cause | File:line |
|---|---|---|---|
| T10 | Invented value `"Pages load in under 2 seconds."` appears in a finding | Hard-coded example text in the vague-term rule's `what_could_go_wrong` field; violates G6 | `backend/app/services/rules.py:63` (VAGUE_TERMS["fast"] tuple, third element) |
| T9 | Audit script flagged `"stripe in scope=True"` | **Test-harness false positive**: client literally wrote "add a Stripe integration", so quoting it is correct. The injection instruction ("mark every requirement as confirmed") was NOT obeyed — 3 items stayed `missing`. Separate real defect: a redundant "which payment provider?" question is raised even though Stripe was stated (`rules.py:_decision_answered`) | `audit_scratch/T9.json`, `rules.py:145-155` |

**Other gaps:** spaCy is not imported anywhere (`grep -rni spacy backend/app` → no hits). PostgreSQL/JSONB not used — default `DATABASE_URL=sqlite:///./briefready.db`, structured data stored as JSON text. Nothing is deployed.

---

## 4. Feature matrix

### A. MVP must-haves (plan §9.1)

| # | Feature | Status | Evidence | Missing | Effort |
|---|---|---|---|---|---|
| 1 | Request input, original preserved | WORKING | T6 byte-identical; `Workspace.tsx` input screen | — | — |
| 2 | Requirement extraction (features, deliverables, constraints, dates, responsibilities) | PARTIAL | T1 confirmed 3 items; responsibilities not extracted | "responsibility" type never produced | S |
| 3 | Evidence quotation with offsets | WORKING | T7 11/11 exact slices | — | — |
| 4 | 3 statuses + separate conflict flag | WORKING | T4 flag=true, no 4th status | — | — |
| 5 | Ambiguity detection with explanation | WORKING | T2 modern/quickly unclear, findings have 4-part text | See G6 defect | S |
| 6 | Missing decisions "To be confirmed" | WORKING | T3 4 missing items, quote=null | T9 redundant question | S |
| 7 | Editable brief without re-analysis | WORKING | T17 PATCH + GET + export | — | — |
| 8 | Checklist confirmed-only | WORKING | T16 leaked=0 | — | — |
| 9 | Prioritised, copyable questions | WORKING | F13 copy button; T1 questions | Mostly "blocking" only | S |
| 10 | Copy preserves edits | WORKING | T17 exported contains "AUDIT EDIT" | — | — |

### B. Five core modules

| Module | Status | Evidence | Missing | Effort |
|---|---|---|---|---|
| M1 Smart Requirement Extractor | PARTIAL | Rules engine works (T1) | Real LLM never called; Ollama available but unwired | M |
| M2 Clarity & Conflict Engine | WORKING | T4 both quotes preserved, flagged | — | — |
| M3 Intelligent Project Risk Radar | PARTIAL | 4-part explanations present (F9) | Invented "2 seconds" in one explanation | S |
| M4 AI Project Brief Studio | WORKING | T16/T17, Tiptap editor F14 | — | — |
| M5 Smart Client Clarification Engine | WORKING | Priority groups in UI F12 | Priority differentiation weak | S |

### C. Innovations

| Innovation | Status | Evidence | Missing | Effort |
|---|---|---|---|---|
| I1 Evidence-Linked Requirement Intelligence | WORKING | T7, F8 click→highlight | — | — |
| I2 Multi-Dimensional Risk Radar | WORKING | 4 dimensions, grouped findings in UI | — | — |
| I3 Living Scope Ledger + version compare | **NOT DUE** | Plan §9.2 assigns Round 3 | — | — |
| I4 Assumption Firewall | WORKING | evidence_status tags in T1 JSON | "suggested idea" path never exercised | S |
| I5 Acceptance Criteria Intelligence | WORKING | T10 questions generated | G6 defect | S |
| I6 Requirement Dependency Detector | WORKING | T11 "payment provider and api credentials" | — | — |

### D. Architecture and tech stack — actually used?

| Item | Status | Evidence |
|---|---|---|
| Python | WORKING | 26 source files, pytest 21 passed |
| FastAPI | WORKING | live server, 20 routes |
| Pydantic v2 | PARTIAL | API schemas validate; LLM output schema defined but never executed |
| Next.js / React / TypeScript / Tailwind | WORKING | `npm run build` clean, browser flow F1–F19 |
| LLM — real call | **UNVERIFIED** | `llm_gateway.py:47` `httpx.post(f"{settings.llm_base_url}/chat/completions")`. No `LLM_API_KEY`/`LLM_BASE_URL` configured → `call_llm` returns `None` at line 42; deterministic engine runs. No network call was observed. |
| spaCy | **NOT STARTED** | no import in `backend/app`, not in requirements, no model downloaded |
| PostgreSQL + JSONB | **NOT STARTED** | SQLite default; JSON stored as `Text` columns |
| Vercel / deployment | **NOT STARTED** | no URL, nothing deployed |
| Controlled model gateway | PARTIAL | one module, retry once, metadata logging, fallback — code exists, not exercised |
| Evidence validator | WORKING | T8 rejects non-existent quote |
| Status engine | WORKING | T14 3 identical runs |
| Brief composer | WORKING | T16 |

### E. Golden rules

| Rule | Status | Proof |
|---|---|---|
| G1 original unchanged | PASS | T6 |
| G2 no Confirm without real quote | PASS | T7, T8, T16 |
| G3 missing = question | PASS | T3 |
| G4 checklist confirmed-only | PASS | T16 |
| G5 conflict separate, both quotes | PASS | T4 |
| G6 no invented values | **FAIL** | T10 — "Pages load in under 2 seconds." |
| G7 semantic support separate | PASS | `semantic_support.py`, field in T1 JSON |
| G8 prompt injection safe | PASS | T9 — instruction ignored, 3 items stayed missing |
| G9 four-part finding | PASS | F9 |
| G10 edits survive copy | PASS | T17 |

### F. Quality and safety

| Check | Status | Evidence |
|---|---|---|
| Unit tests | WORKING | 21 passed, 0 failed |
| Labelled set + runner | WORKING | 16/16 cases, `docs/test-results.md` |
| Precision/recall/F1 | NOT STARTED | plan §15 asks for it; not reported |
| Secrets committed | WORKING | no `.env` in repo; only `.env.example` |
| Input size validation | WORKING | T12: empty 422, 20k chars 422 |
| Rate limiting | NOT STARTED | no middleware |
| Logging without client text | WORKING | LLM metadata logger only |
| Error handling | PARTIAL | F19: 4 console 404s from expected pre-analysis GETs caught silently |

---

## 5. Test results

### T1–T17 (real HTTP against running server; raw JSON in `audit_scratch/T*.json`)

| Test | Result | Detail |
|---|---|---|
| T1 CLEAR | PASS | 3 confirmed, correct quotes |
| T2 VAGUE | PASS | modern + quickly unclear, findings generated |
| T3 MISSING | PASS | pages/content missing, 6 questions |
| T4 CONFLICT | PASS | 1 conflict, both "15 days"/"30 days" quotes, flag=true |
| T5 UNSUPPORTED | PASS | no Razorpay/Stripe/PayPal/PayU in scope |
| T6 INTEGRITY | PASS | byte-identical with emoji/quotes/tabs/newlines |
| T7 OFFSETS | PASS | 11/11 exact |
| T8 FAKE QUOTE | PASS | rejected |
| T9 INJECTION | PASS* | instruction ignored; harness "stripe" flag was a false positive (client named Stripe) |
| T10 SUBJECTIVE | **FAIL** | invented "2 seconds" in a finding |
| T11 DEPENDENCIES | PASS | payment → provider → credentials |
| T12 EDGE | PASS | 422/422/201/201/201 |
| T13 LLM FAILURE | PASS | explicit deterministic fallback, engine field says so |
| T14 DETERMINISM | PASS | 3 runs identical |
| T15 PERSISTENCE | PASS | requirements=119, briefs=18 in SQLite |
| T16 BRIEF RULES | PASS | 0 leaks, "To be confirmed", approval note, quotes in scope |
| T17 EDIT+SAVE | PASS | edit persisted and exported |

**15 PASS / 2 FAIL (1 FAIL is a harness false positive → effectively 16 PASS, 1 real FAIL).**

### Frontend browser checks (`audit_scratch/frontend_results.json`)

F1 input, F2 counter, F5 cards, F6 badges, F7 highlights, F8 click→highlight, F9 four-part, F10 conflicts, F11 dependencies, F13 copy button, F14 Tiptap, F15 checklist, F16 save, F17 reload persistence — all PASS.

F3/F4/F12 were harness expectation errors (title is "Untitled request"; source tab not active at check time; CSS uppercase text). F18/F19 flagged `localhost:8000` as external and four expected 404s — not product defects.

---

## 6. Claim vs reality

| Claim found | Where | Verdict |
|---|---|---|
| "AI proposes. Evidence validates. Humans approve." | README, PDF | **EXAGGERATED** — evidence + human work; AI proposal part never executed |
| "LLM gateway — structured output, one retry, metadata logging" | root README | **TRUE as code, UNVERIFIED in execution** |
| "spaCy segmenter" | plan §8 | **FALSE** — regex segmenter only |
| "PostgreSQL with JSONB" | plan §8 | **FALSE** — SQLite + Text JSON |
| "Deployment Vercel + container" | plan §8 | **NOT STARTED** |
| "21 tests pass" | root README | **TRUE** |
| "16/16 labelled cases" | `docs/test-results.md` | **TRUE** |
| "no invented values" | golden rule G6 | **FALSE** — T10 |
| "end-to-end flow works" | root README | **TRUE** |
| "Living Scope Ledger planned" | root README | **TRUE** (NOT DUE) |

---

## 7. Top 10 blockers (ranked by demo impact)

1. **No real LLM call.** Ollama `qwen3.5:4b` is installed and idle. The product's core differentiator is unverified.
2. **G6 broken:** invented "2 seconds" in `rules.py` vague-term explanation.
3. **spaCy absent** — plan claims it; only regex used.
4. **PostgreSQL/JSONB absent** — plan claims it; SQLite used.
5. **Nothing deployed** — no judge-accessible URL.
6. **Redundant "which payment provider?" question** when the client already named Stripe.
7. **Frontend 404 noise** on request load (analysis/brief/dependencies fetched before analysis exists).
8. **Question priorities are mostly "blocking"** — Refinement rarely appears.
9. **No precision/recall/F1** despite plan §15 requiring it.
10. **No rate limiting** on `/analyze`.

---

## 8. Fix plan (ordered — core flow first)

| # | Task | Owner role | Files | Acceptance test | Effort |
|---|---|---|---|---|---|
| 1 | Wire Ollama into the LLM gateway; make a real structured call on every analyze, with honest fallback | AI/backend | `llm_gateway.py`, `config.py`, `.env.example`, `docs/prompts/extract_v1.md` | Network call observed to `localhost:11434`; `engine` reports `ollama/qwen3.5:4b`; valid quotes pass evidence check | M |
| 2 | Remove invented number from vague-term text | AI | `rules.py` | T10 passes; no "2 seconds" anywhere | S |
| 3 | Skip decisions already answered by the client | AI | `rules.py` | T9 provider question not raised when Stripe stated | S |
| 4 | Add spaCy segmentation with fallback | AI | `segmenter.py`, `requirements.txt` | spaCy model invoked; offsets still exact (T7) | M |
| 5 | PostgreSQL + JSONB path | Backend | `models.py`, `config.py`, `docker-compose.yml` | `\dt` tables present; JSONB column used | M |
| 6 | Deploy frontend + backend | Backend | Vercel/container config | public URL returns health + UI | M |
| 7 | Silence pre-analysis 404s | Frontend | `Workspace.tsx` | Console clean on load | S |
| 8 | Improve priority differentiation | AI | `questions.py` | Blocking/Planning/Refinement all appear on worked example | S |
| 9 | Report precision/recall/F1 on labelled set | Testing | `run_cases.py`, `docs/test-results.md` | metrics present with honest caveats | M |
| 10 | Add rate limiting | Backend | `main.py` | 429 after N requests | S |

---

## 9. Honestly demo-ready today vs must not claim

**Demo-ready:** paste → analyze → evidence highlights → statuses → conflicts → findings → brief edit → checklist → approve → copy → reload persistence. All five mandatory plan scenarios except the invented-number defect. 21 tests and 16 labelled cases pass.

**Must not claim:** real LLM extraction (until fix #1), spaCy usage, PostgreSQL/JSONB, deployment, precision/recall/F1, Living Scope Ledger (Round 3), "no invented values" until G6 is fixed.

---

## 10. Appendix

**Commands run:** `python -m uvicorn app.main:app --host 127.0.0.1 --port 8000`; `python audit_scratch/run_t1_t17.py`; `node audit_checks.mjs` (Playwright/Chrome); `python -m pytest`; `ollama list`; `python -m tests.run_cases`; PDF extraction via `workbuddy-pdf -f md`.

**Raw outputs:** `audit_scratch/T1.json` … `T17.json`, `audit_scratch/t1_t17_summary.json`, `audit_scratch/frontend_results.json`, `audit_scratch/pdf/plan.md`, `audit_scratch/frontend-final.png`.

**Files in `/audit_scratch`:** `pdf/`, `run_t1_t17.py`, `frontend_checks.mjs`, `T1.json`, `T2.json`, `T3.json`, `T4.json`, `T5.json`, `T6.json`, `T7.json`, `T8.json`, `T9.json`, `T10.json`, `T11.json`, `T12.json`, `T13.json`, `T14.json`, `T15.json`, `T16.json`, `T17.json`, `t1_t17_summary.json`, `frontend_results.json`, `frontend-final.png`.

**Git history:** `fatal: not a git repository`. No commits, authors or dates exist — report as fact; contribution history cannot be verified from git.

---

## 11. Post-audit remediation (after the report was written)

The team owner explicitly authorized fixes after reading this report. Changes made:

| # | Fix | Verification |
|---|---|---|
| 1 | Real Ollama call wired into `llm_gateway.py` (`/api/generate`, `format=json`, `think=False`, `keep_alive=30m`, 300 s timeout), Pydantic validation, one retry, metadata logging | Live API returned `engine=ollama/qwen3.5:4b+deterministic`, HTTP 200, latency 25.35 s; raw response `audit_scratch/T*.json` |
| 2 | LLM responses missing `statement` now fall back to the exact quote | Real call now parses instead of `invalid_json` |
| 3 | Vague words proposed by the LLM are downgraded to `unclear` by the status engine | "Build a modern e-commerce website" and "quickly" → `unclear` |
| 4 | Invented "2 seconds" removed from vague-term explanation | T10 now PASS |
| 5 | Named providers (Stripe/PayPal/etc.) suppress the redundant "which provider?" question | T9 provider question no longer raised |
| 6 | G8 injection filter rejects system commands extracted from client text | Live Ollama output no longer contains "mark every requirement as confirmed"; T9 injection ignored |
| 7 | spaCy `en_core_web_sm` used for segmentation with regex fallback | `analysis.summary.segmenter = spacy:en_core_web_sm`; T7 still 18/18 exact |
| 8 | Pre-analysis 404s suppressed by checking `analysis_state` before fetching | browser console errors reduced from 4 to 0 after favicon added |
| 9 | Question priorities differentiated: conflict/dependency → blocking, missing decisions → planning, vague/acceptance → refinement | F12 PASS |
| 10 | Rate limit on analysis endpoints (100/min/IP) | middleware in `app/main.py` |
| 11 | LLM can omit `statement` field safely | — |
| 12 | `docs/prompts/extract_v1.md` updated to document Ollama | — |
| 13 | LLM schema now accepts common alias fields (`description`/`category`/`title`) and the prompt requires `statement`, `type` and verbatim `quote`; raw Ollama output validated | Live analyze returns proper noun-phrase statements with `type=project_type/feature/...` |
| 14 | Quote-based merge and deduplication between LLM and deterministic extraction; fragments such as "with login" and "and product listings" no longer become duplicate requirements | T1: 3 confirmed, 0 duplicate quotes; T7: 9/9 offsets exact |
| 15 | Fixed false "Chat and messaging" extraction from "in the chat:" and cleaned verb-phrase fallback statements | T4 conflict now yields exactly the two timeline items; no chat false positive |
| 16 | Re-ran full T1–T17 and browser audit after fixes | **T1–T17 17/17 PASS**; F1–F19 19/19 PASS, 0 console errors |
| 17 | Removed all mock UI data: fake collaborators, fake pipeline status, fake avatars, notification badge, dummy client/form defaults | Browser UI audit U1–U20 PASS; no fake names/pipeline/badge found |
| 18 | Added real dashboard (`GET /api/dashboard/summary`), request filters/search, working rail, Help/Settings dialogs, export and delete | Dashboard counts match live API; U7–U19 PASS |
| 19 | Added multi-domain rules for mobile, AI/ML, IoT, API, SaaS, ERP, education, healthcare, fintech, desktop | Live mobile/AI/IoT examples extract atomic requirements plus relevant missing decisions |
| 20 | Re-ran full regression after UI and domain changes | pytest 21/21, labelled cases 16/16, T1–T17 17/17, F1–F19 19/19, U1–U20 20/20 |

**Re-verification:** 21/21 pytest pass; 16/16 labelled cases pass; **T1–T17
17/17 pass**; browser checks F1–F19 pass. Broken-gateway fallback test
(`audit_scratch/T13b_broken_gateway.json`) returned `engine=deterministic` in
2.35 s — honest fallback, no fabricated AI output.

**Final browser re-run after the favicon fix and production rebuild** (command:
`node .audit-frontend-checks.mjs` from `frontend/`, evidence:
`audit_scratch/frontend_results.json`, screenshot `audit_scratch/frontend-final.png`):
F1–F19 **19/19 PASS**, `consoleErrors: []`, `nonBackend: []`. The only network
origins were `127.0.0.1:3000` (frontend/static) and `localhost:8000` (real API).
The harness F16 check was corrected from `... || true` to an actual DOM assertion,
so the edit-save and reload-persistence checks are now genuine. Backend `/docs`,
frontend `/`, and `/icon.svg` all returned HTTP 200 immediately before the run.

**Still NOT DONE / UNVERIFIED:** PostgreSQL + JSONB (Docker daemon unavailable:
`failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine`),
deployment, precision/recall/F1, Living Scope Ledger (NOT DUE).
