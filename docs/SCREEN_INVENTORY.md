# BriefReady — Screen Inventory

Every screen/state reachable in the running app, how it is reached, which component renders it, the before/after evidence, and which states (loading / empty / error / success) exist.

Screenshot paths are relative to `artifacts/screenshots/`. All screens were opened and captured by `frontend_checks/capture_screens.mjs`; interactive behaviour on them was verified by `frontend_checks/full_screen_visual_and_interaction_audit.mjs` (50 checks) and `frontend_checks/complete_interaction_audit.mjs` (42 checks).

| # | Screen / state | Reached by | Rendered by | Before | After | Key controls | States covered |
|---|---|---|---|---|---|---|---|
| 1 | Home — empty workspace | App start with 0 saved requests | `Dashboard.tsx` | `before/desktop/01-home-empty.png` | `after/desktop/01-home-empty.png` | "New request", "Create first request" | Empty (real zero counts) |
| 2 | Home — populated dashboard | App start with saved requests | `Dashboard.tsx` | `before/desktop/02-home-populated.png` | `after/desktop/02-home-populated.png` | 4 stat cards, Recent request rows, "View all", "New request" | Loading, success, error alert |
| 3 | Requests list — All requests | Rail "Requests", breadcrumb "Requests", "View all", mobile nav "Requests" | `RequestList.tsx` | `before/desktop/03-requests-all.png` | `after/desktop/03-requests-all.png` | Filter tabs, list search, rows, "New request" | Loading, empty (no requests), empty (filter/search), success |
| 4 | Requests list — Needs review | Sidebar folder "Needs Review", tab "Needs review" | `RequestList.tsx` | `before/desktop/04-requests-needs-review.png` | `after/desktop/04-requests-needs-review.png` | Same as #3 | Filtered success |
| 5 | Requests list — Approved | Sidebar folder "Approved", tab "Approved" | `RequestList.tsx` | `before/desktop/05-requests-approved.png` | `after/desktop/05-requests-approved.png` | Same as #3 | Filtered success |
| 6 | New request — empty | Toolbar "New", sidebar "+", rail, "New request" buttons, mobile "New" | `Workspace.tsx` (new view) | `before/desktop/06-new-request-empty.png` | `after/desktop/06-new-request-empty.png` | Title, client, brief textarea (counter 0/8000), sample chips, "Analyze request" (disabled), Recent requests | Empty, disabled |
| 7 | New request — filled | Typing / sample chip | `Workspace.tsx` | `before/desktop/07-new-request-filled.png` | `after/desktop/07-new-request-filled.png` | Same as #6, button enabled | Filled, enabled |
| 8 | New request — analysing | Click "Analyze request" | `Workspace.tsx` | — (found as V-12) | `after/audit/audit-01-workspace-source.png` (workspace opens immediately) | Footer "Analysing…" spinner (disabled) | Loading |
| 9 | Workspace — Client Brief (source) | Create or open a request; tab "Client Brief" | `SourceView.tsx`, `Workspace.tsx` | `before/desktop/08-workspace-source.png` | `after/desktop/08-workspace-source.png` | Highlight marks, status legend, tabs, toolbar, footer | Success, loading, error alert |
| 10 | Workspace — Requirements (top) | Tab "Requirements" | `RequirementsView.tsx` | `before/desktop/09-workspace-requirements.png` | `after/desktop/09-workspace-requirements.png` | Requirement cards (click → source), evidence tag, status badge | Success, empty ("No requirements extracted yet.") |
| 11 | Workspace — Requirements (bottom) | Scroll to end | `RequirementsView.tsx` | `before/desktop/10-workspace-requirements-bottom.png` | `after/desktop/10-workspace-requirements-bottom.png` | Missing-decision cards (no quote → explicit notice) | Success |
| 12 | Workspace — Scope Brief (editor) | Tab "Scope Brief" or footer "View brief" | `BriefEditor.tsx` | `before/desktop/11-workspace-brief.png` | `after/desktop/11-workspace-brief.png` | 8 section chips, Bold / Italic / Bullet list, "Save edits", "Approve" | Success, saving, saved/disabled, dirty |
| 13 | Workspace — Scope Brief (checklist) | Scroll to end | `ChecklistPanel.tsx` | `before/desktop/12-workspace-brief-bottom.png` | `after/desktop/12-workspace-brief-bottom.png` | Checklist toggles (confirmed only) | Success, empty ("Unclear and missing items never enter this checklist.") |
| 14 | Findings — Risk Radar | Open request at ≥1280px, or toolbar toggle | `FindingsPanel.tsx` | `before/desktop/13-findings-radar.png` | `after/desktop/13-findings-radar.png` | 4 radar bars, finding rows (expand), Dismiss note + Dismiss | Success, empty ("No findings yet.") |
| 15 | Findings — Conflicts | Tab "Conflicts" | `FindingsPanel.tsx`, `ConflictView.tsx` | `before/desktop/17-findings-conflicts.png` | `after/desktop/17-findings-conflicts.png` | Copy question, `Mark "ask client"` | Success, empty |
| 16 | Findings — Dependencies | Tab "Dependencies" | `FindingsPanel.tsx`, `DependencyView.tsx` | `before/desktop/14-findings-dependencies.png` | `after/desktop/14-findings-dependencies.png` | Ordered resolution list | Success, empty |
| 17 | Findings — Questions | Tab "Questions" | `FindingsPanel.tsx` | `before/desktop/15-findings-questions.png` | `after/desktop/15-findings-questions.png` | Answer input, "Save answer", "Copy all questions" | Success, resolved badge, empty |
| 18 | Findings — Comments | Tab "Comments" | `FindingsPanel.tsx` | `before/desktop/16-findings-comments.png` | `after/desktop/16-findings-comments.png` | Comment input, "Send comment", Enter to send | Empty, success |
| 19 | Toolbar — search with results | Type in search box | `TopBar.tsx` | `before/desktop/18-search-results.png` | `after/desktop/18-search-results.png` | Result options (click/Enter/arrows), Clear | Loading ("Searching..."), results |
| 20 | Toolbar — search no results | Type non-matching query | `TopBar.tsx` | `before/desktop/19-search-empty.png` | `after/desktop/19-search-empty.png` | "No requests match …", Clear | Empty |
| 21 | Toolbar — three-dot menu | Click "Request actions" | `TopBar.tsx` | `before/desktop/20-toolbar-menu.png` | `after/desktop/20-toolbar-menu.png` | Export brief (.md), Export questions (.md), Delete request | Open/closed, disabled when no request |
| 22 | Dialog — Delete confirm | Menu "Delete request" or row menu "Delete" | `Workspace.tsx` | `before/desktop/21-delete-dialog.png` | `after/desktop/21-delete-dialog.png` | Cancel, Delete request, Close, Escape, backdrop | Confirm/cancel |
| 23 | Sidebar — row actions menu | "…" on a request row | `Sidebar.tsx` | `before/desktop/22-sidebar-row-menu.png` | `after/desktop/22-sidebar-row-menu.png` | Open, Rename, Delete | Open/closed |
| 24 | Dialog — Rename | Row menu "Rename" | `Workspace.tsx` | `before/desktop/23-rename-dialog.png` | `after/desktop/23-rename-dialog.png` | Title input, Cancel, Save title (disabled when empty) | Validation, save |
| 25 | Dialog — Help | Rail "Help", mobile "Help" | `Workspace.tsx` | `before/desktop/24-help-dialog.png` | `after/desktop/24-help-dialog.png` | Close, Escape, backdrop | Static content |
| 26 | Dialog — Settings | Rail "Settings", mobile "Settings" | `Workspace.tsx` | `before/desktop/25-settings-dialog.png` | `after/desktop/25-settings-dialog.png` | Close, Escape, backdrop | Live values from `GET /api/config` |
| 27 | Mobile navigation bar | Viewport < 768px | `Workspace.tsx` | `before/responsive/home-430x932.png` | `after/responsive/home-430x932.png` | Home, Requests, New, Help, Settings | Active highlight per view |
| 28 | Responsive layouts (8 viewports) | Resize to 1920×1080 … 375×812 | all | `before/responsive/home-*.png`, `workspace-*.png`, `findings-*.png` (19) | `after/responsive/*.png` (19) + `after/audit/audit-responsive-*.png` (8) | All of the above | Overflow / clipping assertions per viewport |

## Screen counts

- **Distinct screens / states inventoried:** 28
- **Desktop screens captured per set:** 25 (01–25)
- **Responsive screenshots per set:** 19 (8 home + 8 workspace + 3 findings overlay)
- **Additional audit screenshots:** 12 (`after/audit/audit-01…04`, `audit-responsive-*` × 8)
- **Total screenshots on disk:** 100 (25 + 19 before, 25 + 19 + 12 after)

## Loading / empty / error / success coverage

| State | Where it is visible |
|---|---|
| Loading | Dashboard "Loading workspace...", RequestList "Loading requests...", workspace "Loading request...", "Analysing..." on create and re-analyze, "Searching..." in the search dropdown, "Saving..." on Save edits |
| Empty | Home empty workspace; Requests "No requests yet" / "No requests match this view"; search "No requests match …"; findings "No findings yet."; questions "No questions yet."; comments "Start the review conversation."; checklist footnote; requirements "No requirements extracted yet." |
| Error | Dashboard `role="alert"` panel; workspace error alert above the tab content (e.g. "Analysis failed. Original text is safe. Retry"); form inline error (empty brief / too long); toast for failed export/rename/delete |
| Success | Toast confirmations (saved, copied, renamed, deleted, downloaded, answered, commented), status badges updated from the API response, optimistic list updates reconciled with `GET /api/requests` |
