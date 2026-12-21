# BriefReady — Screenshot Before / After Report

Both sets were captured from the same running app with the same seeded data, at the same 8 viewports, using `frontend_checks/capture_screens.mjs` (the after run used `--fresh` to delete and re-create identical requests so the backend fixes were applied to freshly analysed data).

- Before: `artifacts/screenshots/before/{desktop,responsive}/` — 25 + 19 files, captured 2026-12-20T15:21Z
- After: `artifacts/screenshots/after/{desktop,responsive}/` — 25 + 19 files, captured 2026-12-20T16:08Z
- Audit screens: `artifacts/screenshots/after/audit/` — 12 files + `audit_results.json`
- Metadata for both sets: 0 console errors, 0 px horizontal overflow at all 8 viewports (`capture_meta.json`)

Paths below are relative to `artifacts/screenshots/`.

## 1. Before → after pairs

| Screen | Before | After | Problem found | Component | Fix | Verification |
|---|---|---|---|---|---|---|
| Home — empty | `before/desktop/01-home-empty.png` | `after/desktop/01-home-empty.png` | Empty Findings panel took a third of the screen next to the empty-state card | `Workspace.tsx`, `TopBar.tsx` | Findings panel only rendered for an open request; toggle hidden otherwise | After screenshot; audit **A4** |
| Home — populated | `before/desktop/02-home-populated.png` | `after/desktop/02-home-populated.png` | Empty "Findings 0" column; "REQUIREMENTS" label collided with icon at 1366; "⌘ F" hint on Windows | `Workspace.tsx`, `TopBar.tsx`, `Dashboard.tsx` | Panel removed on Home, stat card typography + breakpoints, platform-aware hint | After 02 + `after/responsive/home-1366x768.png`; **A2, A4** |
| Requests — All | `before/desktop/03-requests-all.png` | `after/desktop/03-requests-all.png` | Empty Findings column on the list view | `Workspace.tsx` | Panel hidden on list view; list card centered `max-w-[900px]` | After 03; **A4** |
| Requests — Needs review / Approved | `before/desktop/04-requests-needs-review.png`, `05-requests-approved.png` | `after/desktop/04-…`, `05-…` | Same empty column | `Workspace.tsx` | Same | After screenshots; **D1** |
| New request — empty / filled | `before/desktop/06-new-request-empty.png`, `07-…` | `after/desktop/06-…`, `07-…` | Empty Findings column squeezed the form | `Workspace.tsx` | Same | After screenshots; **B1–B3** |
| Workspace — Client Brief | `before/desktop/08-workspace-source.png` | `after/desktop/08-workspace-source.png` | Findings tabs clipped ("Com") | `FindingsPanel.tsx` | 3-column tab grid | After 08; **B6** |
| Workspace — Requirements | `before/desktop/09-workspace-requirements.png` | `after/desktop/09-workspace-requirements.png` | Repeated unrelated missing-decision chips on every confirmed card; "Project Type · Should" casing and always-on fake priority; tabs clipped | `backend/app/services/status.py`, `RequirementsView.tsx`, `FindingsPanel.tsx` | Exclude `missing_decision` from requirement linking; sentence-case type label, priority only if present; tab grid | After 09; **B8** (`chipsInConfirmed=0`) |
| Workspace — Requirements bottom | `before/desktop/10-workspace-requirements-bottom.png` | `after/desktop/10-workspace-requirements-bottom.png` | Same chips on confirmed cards above; tab clipping | same | same | After 10 |
| Workspace — Scope Brief | `before/desktop/11-workspace-brief.png` | `after/desktop/11-workspace-brief.png` | Looked like an empty editor — actually scroll offset carried over from the Requirements tab; tabs clipped | `Workspace.tsx`, `FindingsPanel.tsx` | Scroll reset on tab/request change; tab grid | After 11 shows the editor text at the top; **B10–B12** |
| Workspace — Scope Brief bottom | `before/desktop/12-workspace-brief-bottom.png` | `after/desktop/12-workspace-brief-bottom.png` | Tab clipping | `FindingsPanel.tsx` | Tab grid | After 12 |
| Findings — Risk Radar | `before/desktop/13-findings-radar.png` | `after/desktop/13-findings-radar.png` | "Comments" tab clipped to "Com" | `FindingsPanel.tsx` | 3-column tab grid with aria-labels | After 13; **B6, B7** |
| Findings — Dependencies | `before/desktop/14-findings-dependencies.png` | `after/desktop/14-findings-dependencies.png` | Tab clipping / left tabs cut when scrolled | `FindingsPanel.tsx` | Same | After 14 |
| Findings — Questions | `before/desktop/15-findings-questions.png` | `after/desktop/15-findings-questions.png` | Tab clipping | `FindingsPanel.tsx` | Same | After 15; **B14** |
| Findings — Comments | `before/desktop/16-findings-comments.png` | `after/desktop/16-findings-comments.png` | Tab clipping; "k Radar" cut on the left | `FindingsPanel.tsx` | Same | After 16; **B15** |
| Findings — Conflicts | `before/desktop/17-findings-conflicts.png` | `after/desktop/17-findings-conflicts.png` | "k Radar" clipped on the left | `FindingsPanel.tsx` | Same | After 17; **B7** |
| Search — results / no results | `before/desktop/18-search-results.png`, `19-…` | `after/desktop/18-…`, `19-…` | Investigated (dropdown looked cut) — measured as fully rendered and above content | — | No change needed | **C1, C3** |
| Toolbar menu | `before/desktop/20-toolbar-menu.png` | `after/desktop/20-toolbar-menu.png` | Tab clipping visible behind menu | `FindingsPanel.tsx` | Tab grid | After 20; **C5–C7** |
| Delete / Rename / Help / Settings dialogs | `before/desktop/21`, `23`, `24`, `25` | `after/desktop/21`, `23`, `24`, `25` | No defect found; verified functional | — | No change needed | **E1, E2, F1, F2, D2** |
| Sidebar row menu | `before/desktop/22-sidebar-row-menu.png` | `after/desktop/22-sidebar-row-menu.png` | No defect (standard dropdown placement) | — | No change needed | **D2, D3** |
| Home @ 1920×1080 | `before/responsive/home-1920x1080.png` | `after/responsive/home-1920x1080.png` | Empty Findings column | `Workspace.tsx` | Panel hidden on Home | After screenshot; **G-1920x1080** |
| Home @ 1440×900 | `before/responsive/home-1440x900.png` | `after/responsive/home-1440x900.png` | Empty Findings column | `Workspace.tsx` | Same; 4 stat cards keep their icons at ≥ 1400px | After screenshot; **G-1440x900** |
| Home @ 1366×768 | `before/responsive/home-1366x768.png` | `after/responsive/home-1366x768.png` | "REQUIREMENTS" overlapped its icon | `Dashboard.tsx` | 10px label + gap + icon hidden only in the 1280–1399px band | After screenshot; **G-1366x768** |
| Home @ 1024×768 | `before/responsive/home-1024x768.png` | `after/responsive/home-1024x768.png` | Breadcrumb "Overv…" truncated; first fix attempt then ellipsised card labels (V-07) | `TopBar.tsx`, `Dashboard.tsx` | Narrower search at md–lg; 2×2 grid below xl with full labels and icons | After screenshot; **A5, G-1024x768** |
| Home @ 768×1024 | `before/responsive/home-768x1024.png` | `after/responsive/home-768x1024.png` | Empty Findings column (hidden below xl) | `Workspace.tsx` | Panel hidden on Home | After screenshot; **G-768x1024** |
| Home @ 430 / 390 / 375 | `before/responsive/home-430x932.png`, `home-390x844.png`, `home-375x812.png` | `after/responsive/home-430x932.png`, `home-390x844.png`, `home-375x812.png` | Findings toggle clipped off the right edge at 375 | `TopBar.tsx` | Search field `flex-1 min-w-0` below `sm` | After screenshots; **G-430/390/375** |
| Workspace @ 1920 / 1440 / 1366 | `before/responsive/workspace-1920x1080.png`, `-1440x900.png`, `-1366x768.png` | `after/responsive/workspace-…` | Tab clipping ("Com") at all widths | `FindingsPanel.tsx` | Tab grid | After screenshots; **G-1920/1440/1366** |
| Workspace @ 1024 | `before/responsive/workspace-1024x768.png` | `after/responsive/workspace-1024x768.png` | Breadcrumb "Conflicti…" truncated; tab clipping | `TopBar.tsx`, `FindingsPanel.tsx` | Search width at md–lg; tab grid | After screenshot; **G-1024x768** |
| Workspace @ 768 | `before/responsive/workspace-768x1024.png` | `after/responsive/workspace-768x1024.png` | Breadcrumb title ellipsis (kept: full title shown as `<h1>`); tab clipping | `FindingsPanel.tsx` | Tab grid | After screenshot; **G-768x1024** |
| Workspace @ 430 | `before/responsive/workspace-430x932.png` | `after/responsive/workspace-430x932.png` | Footer buttons wrapped/clipped ("Re-" / "analyze") | `Workspace.tsx` | Wrap bar, nowrap buttons, tighter padding | After screenshot; **G-430x932** |
| Workspace @ 390 | `before/responsive/workspace-390x844.png` | `after/responsive/workspace-390x844.png` | Same footer clipping | `Workspace.tsx` | Same | **G-390x844** |
| Workspace @ 375 | `before/responsive/workspace-375x812.png` | `after/responsive/workspace-375x812.png` | Footer clipping; timestamp cut off; title truncated to "Conflicting de…"; toolbar toggle invisible | `Workspace.tsx`, `TopBar.tsx` | Footer wrap + nowrap; title wraps; search flex-1 | After screenshot; **G-375x812** |
| Findings overlay @ 430 / 390 / 375 | `before/responsive/findings-430x932.png`, `-390x844.png`, `-375x812.png` | `after/responsive/findings-…` | "Com" tab clipped | `FindingsPanel.tsx` | Tab grid | After screenshots; **G-430/390/375** |

## 2. Issues that only the interaction audit could see (no static screenshot)

| Issue | Evidence | Fix | Verified |
|---|---|---|---|
| New request stayed on the form with a button spinner for the whole model run | Audit run 1: `B4` timed out waiting for the workspace heading after 15 s | Insert created record into the list immediately, set `analyzing` before loading | Audit run 3: **B4** workspace heading appears within 15 s, analysis completes (`ollama/qwen3.5:4b+deterministic`, 13 requirements, 6 findings) |
| Findings tab accessible names were lowercase | Audit run 1: tab buttons could not be found by visible label | Explicit `aria-label` + `aria-pressed` | **B6, B7, B14, B15** |

## 3. Final verification status

| Suite | Result | Evidence |
|---|---|---|
| `frontend_checks/full_screen_visual_and_interaction_audit.mjs` | **50 / 50 PASS** | `artifacts/screenshots/after/audit/audit_results.json`, `artifacts/audit_full_stdout.txt` |
| `frontend_checks/complete_interaction_audit.mjs` | **42 / 42 PASS** | `audit_scratch/complete_interaction_results.json`, `artifacts/audit_complete_stdout.txt` |
| `audit_scratch/frontend_checks.mjs` (F1–F19) | **19 / 19 PASS** | `artifacts/legacy_frontend_checks_stdout.txt` |
| `audit_scratch/frontend_ui_audit.mjs` (U1–U20) | **20 / 20 PASS** | `artifacts/legacy_frontend_ui_audit_stdout.txt` |
| `python -m pytest` (backend) | **21 passed** | `docs/FINAL_REGRESSION_REPORT.md` |
| `audit_scratch/run_t1_t17.py` | **17 / 17 PASS** | `audit_scratch/t1_t17_summary.json` |
| `npm run lint` (`tsc --noEmit`) | clean | `docs/FINAL_REGRESSION_REPORT.md` |
| `npm run build` | compiled successfully | `docs/FINAL_REGRESSION_REPORT.md` |
