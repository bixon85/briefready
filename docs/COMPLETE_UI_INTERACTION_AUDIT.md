# BriefReady — Complete UI Interaction Audit

Date: 2026-12-20. Scope: the rendered application at `http://127.0.0.1:3000` with the FastAPI backend at `http://127.0.0.1:8000`.

Method: the app was opened in real Chrome via Playwright, every screen was inspected, and controls were clicked and verified against API/DB state. Automated proof: `frontend_checks/complete_interaction_audit.mjs` (42/42 checks passed, 0 console errors, 0 failed API requests). Raw results: `audit_scratch/complete_interaction_results.json`. Screenshots: `audit_scratch/home-empty.png`, `audit_scratch/ui-final.png`, `audit_scratch/complete-mobile.png`.

## 1. Interaction inventory

| Element | Component | Current behavior | Expected behavior | Backend/API | Status | Test |
|---|---|---|---|---|---|---|
| BriefReady logo | IconRail | Navigates to dashboard | Same | `GET /api/dashboard/summary` | Working | S1 |
| Home rail icon | IconRail | Opens dashboard | Same | Dashboard summary | Working | S1 |
| Requests rail icon | IconRail | Opens saved request list | Same | `GET /api/requests` | Working | S9 |
| Help rail icon | IconRail | Opens Help dialog with statuses and limits | Same | None (static help) | Working | S12 |
| Settings rail icon | IconRail | Opens Settings dialog with live runtime config | Same | `GET /api/config` | Working | S14 |
| Scope Ledger / Activity / Risk Radar rail icons | — | Removed | Must not exist without pages | — | Removed | Source + screenshot |
| Sidebar workspace menu | Sidebar | Dropdown: New request, Refresh requests | Same | `GET /api/requests`, dashboard refresh | Working | U7, S9 |
| Folder: All Requests | Sidebar | Filters list to all records with real count | Same | `GET /api/requests` | Working | S9 |
| Folder: Needs Review | Sidebar | Filters to analysed, non-approved records | Same | Derived from returned records | Working | S6 |
| Folder: Approved | Sidebar | Filters to approved records | Same | Derived from returned records | Working | S8 |
| Folder counts | Sidebar | Real counts from backend records | Same | `GET /api/requests` | Working | S2, S3 |
| Request row | Sidebar | Loads analysis for correct ID, shows date + status | Same | `GET /api/requests/{id}` + analysis/brief/comments/deps | Working | S10 |
| Request row three-dot | Sidebar | Menu: Open, Rename, Delete | Same | `PATCH /api/requests/{id}`, `DELETE /api/requests/{id}` | Working | T9, T11 |
| New request plus | Sidebar | Opens blank form | Same | — | Working | T10 |
| Analysis status counters | Sidebar | Real analysed/pending/failed counts | Same | `GET /api/requests` | Working | S1 |
| Top search box | TopBar | Controlled, debounced backend search, results dropdown, ArrowUp/Down, Enter, Escape, clear | Same | `GET /api/requests?q=` | Working | T1–T4 |
| Search clear button | TopBar | Clears query and closes dropdown | Same | — | Working | T4 |
| Search no-results | TopBar | Shows “No requests match …” | Same | `GET /api/requests?q=` | Working | T3 |
| Breadcrumb Home / Requests | TopBar | Navigates to dashboard / list | Same | — | Working | S1, S9 |
| New button | TopBar | Opens blank form | Same | — | Working | T10 |
| Download brief | TopBar | Downloads real brief Markdown | Same | `GET /api/requests/{id}/export?format=md&scope=brief` | Working | T6 |
| Three-dot menu | TopBar | Export brief, Export questions, Delete request | Same | export + delete endpoints | Working | T5, T6, T11 |
| Findings panel toggle | TopBar | Opens/closes findings panel | Same | — | Working | T7 |
| Notification icon | TopBar | Removed | Must not show fake badge | — | Removed | S5 |
| Share icon | TopBar | Removed | Must not fake sharing | — | Removed | Source |
| Fake avatars | TopBar | Removed | Must not show fake collaborators | — | Removed | S4 |
| Dashboard stat cards | Dashboard | Real DB counts and empty state | Same | `GET /api/dashboard/summary` | Working | S1–S3 |
| Dashboard recent rows | Dashboard | Open correct request | Same | `GET /api/requests` | Working | S10 |
| Request list tabs | RequestList | All / Needs review / Approved with real counts | Same | `GET /api/requests` | Working | S6–S9 |
| Request list search | RequestList | Filters loaded real records | Same | `GET /api/requests` | Working | T1 |
| Request list row | RequestList | Opens request workspace | Same | `GET /api/requests/{id}` | Working | S10 |
| Example request buttons | Workspace | Populate textarea | Same | — | Working | U13 |
| Analyze request | Workspace | Validates, creates, analyzes, persists, loads workspace | Same | `POST /api/requests`, `POST /api/requests/{id}/analyze` | Working | F3, W2 |
| Client Brief tab | Workspace | Shows immutable source with highlights | Same | Analysis segments/offsets | Working | W1 |
| Requirements tab | Workspace | Shows requirement cards | Same | Analysis requirements | Working | W2 |
| Scope Brief tab | Workspace | Shows Tiptap brief editor + checklist | Same | `GET/PATCH /api/requests/{id}/brief` | Working | W10 |
| Requirement card | RequirementsView | Opens source and highlights exact quote | Same | Analysis offsets | Working | W3 |
| Source highlight | SourceView | Opens linked requirement | Same | Analysis offsets | Working | F8 |
| Risk Radar tab | FindingsPanel | Real radar scores and findings | Same | Saved analysis | Working | W4 |
| Finding row | FindingsPanel | Expands four-part explanation; dismiss with note | Same | `POST .../findings/{id}/dismiss` | Working | F9 |
| Conflicts tab | ConflictView | Side-by-side quotes, copy question, mark ask client | Same | Saved analysis + question PATCH | Working | W5 |
| Dependencies tab | DependencyView | Ordered dependency list | Same | `GET /api/requests/{id}/dependencies` | Working | W6 |
| Questions tab | FindingsPanel | Priority groups, save answer, copy all | Same | `PATCH .../questions/{id}` | Working | W7, W8 |
| Comments tab | FindingsPanel | Lists real comments with real timestamps; sends new comment | Same | `GET/POST .../comments` | Working | W9 |
| Findings close (X) | FindingsPanel | Closes panel | Same | — | Working | T8 |
| Brief section tabs | BriefEditor | Switch editable sections | Same | Local editor state | Working | F14 |
| Bold / Italic / Bullet list | BriefEditor | Tiptap formatting commands | Same | Local editor state | Working | F14 |
| Save edits | BriefEditor | Persists brief; survives reload | Same | `PATCH /api/requests/{id}/brief` | Working | W10 |
| Approve | BriefEditor | Persists approval state | Same | `POST /api/requests/{id}/approve` | Working | T17 |
| Checklist item | ChecklistPanel | Toggles and saves checked state | Same | `PATCH /api/requests/{id}/brief` | Working | F15 |
| View brief | Workspace footer | Opens brief tab (disabled without brief) | Same | — | Working | F14 |
| Copy brief | Workspace footer | Copies latest saved/edited brief | Same | `GET .../export?format=md` | Working | F16 |
| Re-analyze | Workspace footer | Re-runs real pipeline | Same | `POST /api/requests/{id}/analyze` | Working | T14 |
| Rename dialog | Workspace modal | Renames via backend, persists | Same | `PATCH /api/requests/{id}` | Working | T9 |
| Delete dialog | Workspace modal | Deletes only the selected record after confirm | Same | `DELETE /api/requests/{id}` | Working | T11 |
| Dialog close (X) / backdrop / Escape | Workspace modal | Closes dialog | Same | — | Working | S13, S15 |
| Mobile nav (Home / Requests / New / Help / Settings) | Workspace | Visible under `md`, navigates correctly | Same | Same as desktop | Working | M1, M3 |
| Findings panel on mobile | FindingsPanel | Closed by default; overlay only when toggled | Same | — | Working | M1–M3 |

## 2. Defects found in this pass and fixed

| # | Defect | Fix |
|---|---|---|
| 1 | Top-bar search had no results dropdown, no keyboard navigation, no clear button, and did not call a backend search endpoint | Added `GET /api/requests?q=` and controlled combobox with debounce, Arrow keys, Enter, Escape, clear and no-results state |
| 2 | No rename endpoint or UI action | Added `PATCH /api/requests/{id}` and Rename dialog |
| 3 | Delete used a browser `confirm()` and had no row-level action | Added in-app Delete dialog and sidebar row actions |
| 4 | Three-dot menu lacked questions export | Added `scope=questions` to export and menu action |
| 5 | Comments showed a fake “2h ago” timestamp for the first comment | Replaced with real `created_at` formatting |
| 6 | Brief editor claimed edits “autosave” when a Save button is required | Corrected the copy |
| 7 | AI sparkle icon toggled the findings panel, implying an assistant | Replaced with `PanelRight` and accurate label |
| 8 | Mobile findings overlay covered navigation and blocked clicks | Findings panel starts closed below `xl`, offset below mobile nav, opens only on toggle |
| 9 | No mobile navigation | Added compact mobile nav bar with working Home/Requests/New/Help/Settings |
| 10 | No Escape-to-close for dialogs | Added global Escape handler for dialogs |

## 3. What was intentionally removed

- Scope Ledger, Activity, Analytics and Risk Radar rail icons (no global pages exist).
- Notification bell and unread badge (no notification backend).
- Share icon (no secure share backend).
- Fake collaborators, avatars, pipeline status and dummy client/form defaults.

## 4. Residual limitations

- Ask BriefReady contextual Q&A is not implemented; no assistant icon is shown.
- Notifications and secure public share links are not implemented and are not shown.
- Findings dismissals are audited server-side but do not hide permanently after reload.
- The verified runtime is SQLite; PostgreSQL/Alembic and public deployment remain unverified.
