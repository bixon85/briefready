# BriefReady — Final Regression Report (Visual Audit Round)

**Run date:** 2026-12-20
**App state:** FastAPI `127.0.0.1:8000` (SQLite) + Next.js 15 production build `127.0.0.1:3000` (rebuilt after every source change), Chrome via Playwright, local Ollama `qwen3.5:4b`.

## 1. Commands and results

| # | Command | Result | Evidence |
|---|---|---|---|
| 1 | `cd backend && python -m pytest` | **21 passed in 2.83s** | console output (see below) |
| 2 | `python audit_scratch/run_t1_t17.py` | **PASS 17/17** | `audit_scratch/t1_t17_summary.json`, per-case `T*.json` |
| 3 | `cd frontend && npm run lint` (`tsc --noEmit`) | **clean, 0 errors** | console output |
| 4 | `cd frontend && npm run build` | **Compiled successfully**, 5/5 static pages | console output |
| 5 | `frontend_checks/full_screen_visual_and_interaction_audit.mjs` | **50 / 50 PASS**, 0 console errors, 0 failed API calls | `artifacts/screenshots/after/audit/audit_results.json`, `artifacts/audit_full_stdout.txt` |
| 6 | `frontend_checks/complete_interaction_audit.mjs` | **42 / 42 PASS**, 0 console errors, 0 failed API calls | `audit_scratch/complete_interaction_results.json`, `artifacts/audit_complete_stdout.txt` |
| 7 | `audit_scratch/frontend_checks.mjs` (F1–F19) | **19 / 19 PASS**, 0 console errors, 0 non-backend URLs | `artifacts/legacy_frontend_checks_stdout.txt` |
| 8 | `audit_scratch/frontend_ui_audit.mjs` (U1–U20) | **20 / 20 PASS**, 0 console errors | `artifacts/legacy_frontend_ui_audit_stdout.txt` |
| 9 | `frontend_checks/capture_screens.mjs` (before and after, `--fresh`) | 44 + 44 screenshots, 0 console errors, 0 px horizontal overflow at all 8 viewports | `artifacts/screenshots/{before,after}/capture_meta.json` |

**Total automated assertions in this round: 169 checks — 169 passed, 0 failed.**

## 2. Browser suites at a glance

### Full screen visual & interaction audit (50 checks)

| Area | Checks | Result |
|---|---|---|
| Home (render, real counts, sidebar counts, no stray panel, breadcrumb, overflow) | A1–A6 | 6/6 |
| New request → analysis → workspace (validation, immediate workspace, findings tabs, requirements, cross-links, brief edit/save/reload, approve, question answer, comment) | B1–B15 | 15/15 |
| Toolbar (search results/no-results/clear, menu, export brief, export questions, download) | C1–C8 | 8/8 |
| Sidebar (folder filter, rename, open) | D1–D3 | 3/3 |
| Dialogs (Help + Escape, Settings from `/api/config`) | E1–E2 | 2/2 |
| Delete (cancel keeps, confirm removes, dashboard recovers) | F1–F3 | 3/3 |
| Responsive at 1920×1080, 1440×900, 1366×768, 1024×768, 768×1024, 430×932, 390×844, 375×812 (overflow, stat labels, toolbar bounds, title clip, footer button clip, findings overlay, tab readability) | G-* | 8/8 |
| Mobile nav, mobile search dropdown | G-mobile-nav, G-search-mobile | 2/2 |
| Hygiene (no console errors, no failed API responses, no fake "2h ago" timestamps) | H1–H3 | 3/3 |

### Complete interaction audit (42 checks)

S1–S15 (screens/dialogs/settings), W1–W10 (workspace: tabs, highlights, findings tabs, copy questions, comments, brief save/reload, approve), T1–T12 (search, exports, dialogs, rename, delete, accessible names), M1–M3 (mobile nav, overflow, Requests navigation), I1–I2 (console, failed requests) — **42/42 PASS**.

### Legacy audit scripts

- F1–F19: input screen, counter, analysis to UI, original text unchanged, requirement cards, status badges, highlights, requirement → source, four-part finding, conflicts, dependencies, priority groups, copy all, Tiptap editor, confirmed-only checklist, edit saved, reload persists, no external network, no console errors — **19/19 PASS**.
- U1–U20: real dashboard counts, no fake pipeline/names/notification badge, rail navigation, filters, help/settings modals, no dummy form defaults, real engine shown, search filters, empty search, no console errors — **20/20 PASS**.

## 3. Build output (final)

```
> briefready-frontend@1.0.0 lint
> tsc --noEmit
(no errors)

   Creating an optimized production build ...
 ✓ Compiled successfully in 3.6s
 ✓ Generating static pages (5/5)
Route (app)                                 Size  First Load JS
┌ ○ /                                     155 kB         258 kB
└ ○ /icon.svg                                0 B            0 B
```

## 4. Files changed in this round

| File | Change |
|---|---|
| `frontend/components/FindingsPanel.tsx` | 3-column tab grid (no clipping), explicit `aria-label` / `aria-pressed` |
| `frontend/components/Workspace.tsx` | Findings panel only for an open request; footer wrap + nowrap buttons; title wraps; scroll reset on tab/request change; created record inserted immediately with `analyzing` set before load |
| `frontend/components/TopBar.tsx` | Responsive search width, breadcrumb shrink rules, platform-aware shortcut hint, findings toggle hidden without a request |
| `frontend/components/Dashboard.tsx` | Stat grid 1 / 2 / 4 columns, label/icon breakpoints, gap + truncate safety |
| `frontend/components/RequirementsView.tsx` | Sentence-case type label, priority only when present |
| `backend/app/services/status.py` | Exclude `missing_decision` findings from per-requirement linking |
| `frontend_checks/capture_screens.mjs` | New capture script (desktop + 8 viewports, `--fresh` reseed, overflow + console metadata) |
| `frontend_checks/full_screen_visual_and_interaction_audit.mjs` | New 50-check interaction audit |

No new pages, no duplicated UI, no mock data added.

## 5. Final summary counts

| Metric | Count |
|---|---|
| Screens / states inventoried | **28** |
| Desktop screens captured per set | **25** (before + after) |
| Responsive screenshots per set | **19** across **8 viewports** (1920×1080, 1440×900, 1366×768, 1024×768, 768×1024, 430×932, 390×844, 375×812) |
| Total screenshots on disk | **100** (44 before, 44 after, 12 audit) |
| Visual / functional issues found | **14** (V-01 … V-14) |
| Issues fixed in real components | **14** (13 frontend, 1 backend) |
| Issues verified fixed (screenshot and/or automated check) | **14** |
| Investigated and cleared as non-issues | **6** |
| Interactive controls mapped | **80** (see `docs/ICON_INTERACTION_MAPPING.md`) |
| Controls asserted directly by the 50-check audit | **50+** (remaining controls covered by the 42-check audit and F/U suites) |
| Controls removed as fake/dead in earlier rounds and still absent | notification bell/badge, share, collaborator avatars, pipeline columns, 3 rail icons |
| Automated checks run this round | **169** (pytest 21, T1–T17 17, full audit 50, complete audit 42, F1–F19 19, U1–U20 20) |
| Checks passed | **169 / 169** |
| Console errors across all browser runs | **0** |
| Failed API requests across all browser runs | **0** |
| Horizontal overflow at all viewports | **0 px** |

## 6. Limitations and notes

1. **LLM dependency:** the strongest extraction uses local Ollama `qwen3.5:4b`; if it is offline the backend reports `deterministic` honestly and quality drops (unchanged behaviour, verified by T13).
2. **Database:** SQLite is the verified database; PostgreSQL via `DATABASE_URL` remains unverified (no Docker daemon available in this environment).
3. **pytest shares the live SQLite file:** running `pytest` inserts one `E-commerce site` record into `backend/briefready.db`. The records created during this round were deleted afterwards; the database is left with the three seeded demonstration requests. Isolating tests in a temporary database is recommended next.
4. **Mobile findings panel:** it is a 320px right-side sheet over the content (inside the viewport, closable), not a full-screen sheet. Accepted as a design choice and verified at 430 / 390 / 375.
5. **Breadcrumb ellipsis:** at 768–1023px a long request title is ellipsised in the last breadcrumb crumb; the full title is always shown as the page `<h1>` (asserted unclipped).
6. **Not implemented by design** (stated in the Help dialog): Ask BriefReady assistant, public sharing, notifications, multi-user auth.
7. **Visual verification method:** manual inspection of every screenshot by the auditor plus programmatic geometry assertions (bounding boxes, `scrollWidth`/`clientWidth`, `scrollHeight`/`clientHeight`). There is no pixel-diff baseline; screenshots are evidence, not a snapshot test.
8. **Screenshots reflect local time** of the machine (2026-12-20) and the local Windows platform (Ctrl F hint).
