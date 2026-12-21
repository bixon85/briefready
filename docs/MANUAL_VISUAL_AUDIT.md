# BriefReady — Manual Screen-by-Screen Visual Audit

**Date:** 2026-12-20
**Auditor role:** Principal UI/UX Engineer + Full-Stack + QA
**Method:** Real running app (SQLite → FastAPI `127.0.0.1:8000` → Next.js 15 production build `127.0.0.1:3000` → Playwright/Chrome), screenshots captured before any change and after every fix, each screenshot inspected visually (not just generated), issues logged here, fixed in the real React components, then re-inspected and re-verified in the browser plus API/DB checks.

- Before set: `artifacts/screenshots/before/` — 25 desktop screens + 19 responsive screens (8 viewports)
- After set: `artifacts/screenshots/after/` — 25 desktop screens + 19 responsive screens + 12 audit screens in `after/audit/`
- Capture scripts: `frontend_checks/capture_screens.mjs` (both sets, `--fresh` reseeds identical data), `frontend_checks/full_screen_visual_and_interaction_audit.mjs` (50 checks)
- Capture metadata: `artifacts/screenshots/before/capture_meta.json`, `artifacts/screenshots/after/capture_meta.json` — **0 console errors, 0 horizontal overflow at all 8 viewports** in both sets
- Seeded data used for both sets (identical): `Bakery e-commerce website` (draft, needs review), `Mobile food delivery app` (draft, needs review), `Conflicting deadline brief` (approved, has a conflict)

---

## 1. Issue register

Severity: **High** = blocks use / hides information; **Medium** = visibly broken or misleading; **Low** = polish / consistency.

| ID | Screen | Screenshot | Issue | Severity | Component | Fix | Verified |
|---|---|---|---|---|---|---|---|
| V-01 | Findings panel (every view) | `before/desktop/08`, `13`, `15`, `16`, `17`, `before/responsive/findings-430` | Tab strip overflowed the 320px panel: "Comments" was cut to "Com"; selecting a later tab scrolled the strip so "Risk Radar" was cut to "k Radar", with no scroll affordance | High | `frontend/components/FindingsPanel.tsx` | Replaced the horizontal-scroll strip with a 3-column wrapping grid (3 tabs + 2 tabs); all five labels always visible; added explicit `aria-label` + `aria-pressed` | `after/desktop/09`, `14`, `15`, `17`, `after/responsive/findings-390`; audit **B6** (each tab box inside panel, no text clip), **B7** (5 tabs switch content); all **G-*** overlay checks |
| V-02 | Home, Requests list, New request | `before/desktop/01`, `02`, `03`, `06`, `07` | Findings panel occupied the right column showing "Findings 0 / No findings yet" whenever no request was open, and the toolbar toggle did nothing useful there | High | `frontend/components/Workspace.tsx`, `frontend/components/TopBar.tsx` | Panel is only rendered when `view === "analysis" && selected`; toolbar toggle is hidden when no request is open; main content (already `max-w-[900px] mx-auto`) now uses the full card | `after/desktop/02`, `03`, `06`; audit **A4** (no panel, no toggle on Home) |
| V-03 | Workspace footer, mobile ≤ 430px | `before/responsive/workspace-430x932`, `workspace-375x812` | Footer action bar wrapped inside fixed-height buttons: "Re-analyze" split into "Re-" / "analyze" and clipped; "View brief" / "Copy brief" wrapped; "Last analysed" clipped at 375px | High | `frontend/components/Workspace.tsx` | `flex-wrap` bar, `shrink-0 whitespace-nowrap` buttons, tighter padding on small screens, timestamp allowed to wrap to its own line | `after/responsive/workspace-430x932` (single line), `workspace-375x812` (buttons row 1, timestamp row 2); audit **G-430**, **G-390**, **G-375** (button `scrollHeight/Width` vs client box, footer inside main card) |
| V-04 | Top bar at 375px | `before/responsive/home-375x812`, `workspace-375x812` | Findings-panel toggle button was pushed off the right edge (invisible) because the search field was a fixed 170px | Medium | `frontend/components/TopBar.tsx` | Search field becomes `flex-1 min-w-0` below `sm` (fixed 170px at md–lg, 230px at xl); action cluster `shrink-0`; shortcut hint hidden below `sm`, input right padding reduced accordingly | `after/responsive/workspace-375x812`, `home-375x812` (all four toolbar buttons visible); audit **G-375** (toggle inside viewport) |
| V-05 | Breadcrumb at 1024 / 768 | `before/responsive/home-1024x768`, `workspace-1024x768`, `workspace-768x1024` | Breadcrumb truncated mid-word: "Overv…", "Conflicti…" | Medium | `frontend/components/TopBar.tsx` | Narrower search at md–lg, crumbs `shrink-0 whitespace-nowrap`, only the final title crumb can truncate as a last resort | `after/responsive/home-1024x768` ("Home › Requests › Overview" complete); audit **A5**, **G-1024** |
| V-06 | Home stat cards at 1366 | `before/responsive/home-1366x768` | "REQUIREMENTS" label collided with its clock icon (4 cards sharing the row with the panel open) | Medium | `frontend/components/Dashboard.tsx` | `gap-2`, label `min-w-0 truncate` at 10–10.5px, icon `shrink-0` and hidden only in the 1280–1399px band where the 4-up row is tightest | `after/responsive/home-1366x768`, `home-1440x900` (icons back at ≥1400), `home-430x932` |
| V-07 | Home stat cards at 1024 | (regression introduced by the first V-06 attempt, caught while inspecting the first after-set) | After switching the grid to `lg:grid-cols-4`, labels ellipsised to "NEEDS REVI…" / "REQUIREME…" at 1024 | Medium | `frontend/components/Dashboard.tsx` | Grid now `grid-cols-1 sm:grid-cols-2 xl:grid-cols-4`; label size/tracking and icon visibility tied to the same breakpoints | `after/responsive/home-1024x768` (2×2 grid, full labels, icons); audit **G-1024** label-truncation assertion |
| V-08 | Requirements tab | `before/desktop/09-workspace-requirements`, `10-workspace-requirements-bottom` | Every confirmed requirement repeated the same unrelated clarification chips ("Which currencies and payment methods must be supported", "Which browsers and OS versions must be supported", …) | Medium | `backend/app/services/status.py` | Scope-level `missing_decision` findings are no longer linked to requirements by anchor segment; per-requirement chips now only show findings that truly share the requirement's evidence | `after/desktop/09` (no chips on confirmed cards); audit **B8** (`chipsInConfirmed=0`) |
| V-09 | Requirements tab | `before/desktop/09` | Type label casing/spelling inconsistent ("Project Type · Should", "Constraint · Should") and every card displayed a "Should" priority that the backend never computes | Low | `frontend/components/RequirementsView.tsx` | Sentence-case label (`Project type`, `Acceptance criterion`, `Feature`, `Decision`); priority suffix rendered only when the API actually provides one | `after/desktop/09`, `10` |
| V-10 | Workspace header at 375 | `before/responsive/workspace-375x812` | Request title truncated to "Conflicting de…" next to the status badge | Low | `frontend/components/Workspace.tsx` | Title wraps (`break-words`, 22px on mobile → 25px from `sm`) instead of truncating | `after/responsive/workspace-375x812` (full two-line title); audit **G-*** title-clip assertion |
| V-11 | Workspace tab switching | `before/desktop/11-workspace-brief` | Switching from Requirements (scrolled to the bottom) to Scope Brief kept the old scroll offset, so the user landed on blank space below the editor — this is also why the Scope Brief looked "empty" in the first before-capture | Medium | `frontend/components/Workspace.tsx` | Scroll container ref resets `scrollTop` to 0 whenever the active tab or selected request changes | `after/desktop/11-workspace-brief` (editor content at top), `12-workspace-brief-bottom` (checklist after scrolling) |
| V-12 | New request → analysis | (found during the interaction audit, not visible in static screenshots) | After clicking "Analyze request" the app stayed on the form showing only a button spinner for the entire model run (tens of seconds); the workspace appeared only after analysis finished | Medium | `frontend/components/Workspace.tsx` | The created record is inserted into the client list immediately and `analyzing` is set before loading; the workspace opens at once with the "Analysing…" state in the footer | audit **B4** (workspace heading appears immediately, analysis completes with `ollama/qwen3.5:4b+deterministic`) |
| V-13 | Top bar shortcut hint | `before/desktop/02-home-populated` and all desktop before screens | Hint showed "⌘ F" on Windows while the Help dialog says "Ctrl/⌘ F" | Low | `frontend/components/TopBar.tsx` | Platform-aware hint: "Ctrl F" on Windows/Linux, "⌘ F" on macOS | `after/desktop/02` (shows "Ctrl F") |
| V-14 | Findings panel accessibility | (found during the audit while querying tabs by accessible name) | Tab buttons exposed lowercase accessible names ("conflicts", "dependencies", …) because CSS `capitalize` changed the rendered text used by Chromium's name computation | Low | `frontend/components/FindingsPanel.tsx` | Explicit `aria-label` ("Risk Radar", "Conflicts", "Dependencies", "Questions", "Comments") and `aria-pressed` | audit **B6**, **B7**, **B14**, **B15** |

**Totals:** 14 issues found, 14 fixed in the real components (no duplicate UI was added), 14 verified in the after screenshots and/or automated browser checks.

---

## 2. Investigated and cleared (looked like bugs, were not)

| Observation | Where | Conclusion |
|---|---|---|
| Search dropdown appeared cut off at ~40px | `before/desktop/18-search-results`, `19-search-empty` | Measured: the dropdown is fully rendered and sits above the main card; its height matches its content (1 result row / 1 empty row). It overlaps the card heading like any dropdown. Audit **C1** and **C3** assert the dropdown's bottom edge is inside the viewport and its height > 40px. |
| Scope Brief tab showed an empty bordered box | `before/desktop/11-workspace-brief` | The brief existed (`GET /brief` returned all 8 sections); the editor was scrolled past its text because of V-11. Fixed via the scroll reset. |
| Findings panel covers part of the screen on mobile | `after/responsive/findings-390x844`, `findings-430x932` | Intentional side sheet (`fixed right-3 top-[112px] w-[320px] max-w-[calc(100vw-24px)]`); it stays inside the viewport, has a visible close button, and the toolbar toggle reopens it. Verified by **G-390/430/375**. |
| Sidebar row menu overlaps the rows below it | `before/desktop/22-sidebar-row-menu`, `after/desktop/22` | Standard dropdown placement under the trigger; nothing is clipped and all three items are reachable. Accepted. |
| Long request title ellipsised in the last breadcrumb crumb at 768–1023px | `after/responsive/workspace-768x1024` | Deliberate graceful truncation of the final crumb only; the complete title is the page's `<h1>` directly below and the audit asserts the `h1` is never clipped. Accepted. |
| "Recent requests" block inside the New request card | `before/desktop/06`, `after/desktop/06` | Real data from the database, separated by a divider inside the scrollable form; not a defect. |

---

## 3. Per-screen inspection notes (after fixes)

| Screen | Result |
|---|---|
| Home — empty | Genuine empty state ("Your workspace is ready") from real zero counts; no fake stats; centered layout; no findings panel. |
| Home — populated | 4 stat cards in 1 row (≥1400px) / 2×2 (640–1279px) / 1 column (<640px); labels never ellipsised; counts equal `/api/dashboard/summary` (**A2**, **A3**). |
| Requests list (All / Needs review / Approved) | Real tabs and counts; rows show client, confirmed/unclear/missing summary, real status badge, real date; empty search state explains what to do. |
| New request (empty / filled) | Analyze disabled until title + brief present (**B2**, **B3**); character counter live; sample chips fill real example text; no dummy defaults. |
| Workspace — Client Brief | Highlights in green/amber/rose by evidence status; click highlight → Requirements tab with the card ringed; click card → back to source with the quote ringed (**B9**). |
| Workspace — Requirements | Cards show status badge, evidence tag, sentence-case type label, quote block, reason + semantic support; no repeated missing-decision chips (**B8**). |
| Workspace — Scope Brief | Tiptap editor opens at the top with the generated brief; section chips; Bold/Italic/List; Save edits persists (**B11**) and survives reload (**B12**); Approve persists (**B13**); checklist lists confirmed items only. |
| Findings — Risk Radar | 4 radar bars with real scores; grouped findings with expandable four-part explanation; Dismiss note persists. |
| Findings — Conflicts | Both statements preserved side by side, separate "Conflict" flag (never a fourth status), "Copy question" and `Mark "ask client"` actions. |
| Findings — Dependencies | Numbered resolution order (Ecommerce → Payments → Notifications → Platform) with reasons. |
| Findings — Questions | Grouped Blocking / Planning / Refinement; answer input + Send persists (**B14**); Copy all questions. |
| Findings — Comments | Empty state "Start the review conversation."; adding a comment persists (**B15**) and shows a real locale timestamp (no "2h ago"). |
| Toolbar | Search combobox with dropdown, keyboard navigation, no-results state (**C1–C4**); Download brief and Export brief/questions produce real `.md` downloads (**C6–C8**); three-dot menu; toggle only when a request is open. |
| Dialogs | Help (Escape closes, **E1**), Settings (values from `/api/config`, **E2**), Rename (persists, **D2**), Delete confirm (cancel keeps, confirm removes, **F1/F2**). |
| Mobile (≤767px) | Mobile nav bar (Home / Requests / New / Help / Settings) replaces rail + sidebar; workspace single column; footer wraps cleanly; findings side sheet. |

---

## 4. Responsive verification summary

| Viewport | Horizontal overflow | Layout result |
|---|---|---|
| 1920×1080 | 0 px | 3-column (rail + sidebar + main + findings) |
| 1440×900 | 0 px | 3-column, 4 stat cards with icons |
| 1366×768 | 0 px | 3-column, 4 stat cards, labels intact, no icon collision |
| 1024×768 | 0 px | rail + sidebar + main; 2×2 stat cards; findings opens as overlay |
| 768×1024 | 0 px | rail + main; 2×2 stat cards; findings overlay; full title |
| 430×932 | 0 px | mobile nav; single column; footer single line |
| 390×844 | 0 px | mobile nav; single column; footer single line |
| 375×812 | 0 px | mobile nav; all toolbar buttons visible; footer two lines, nothing clipped |

Every row was asserted automatically by audit checks **G-1920x1080 … G-375x812** (overflow, stat-label truncation, toolbar button bounds, workspace title clip, footer button text clip, footer inside main card, findings overlay bounds and tab readability), all PASS.
