# BriefReady — Icon and Action Mapping

Every icon/button that survives in the rendered UI is listed below with its component, intended action, API integration and verification. Decorative icons are marked as non-interactive. Verified by `frontend_checks/complete_interaction_audit.mjs` (42/42 PASS) and `audit_scratch/frontend_checks.mjs` (F1–F19 PASS).

## Navigation rail — `components/IconRail.tsx`

| Icon | Accessible name | Action | API integration | Test result |
|---|---|---|---|---|
| Sparkles (logo) | BriefReady home | Opens dashboard | `GET /api/dashboard/summary` | S1 PASS |
| House | Home | Opens dashboard | `GET /api/dashboard/summary` | S1 PASS |
| FolderOpen | Requests | Opens saved request list | `GET /api/requests` | S9 PASS |
| CircleHelp | Help | Opens Help dialog | none (static help content) | S12, S13 PASS |
| Settings2 | Settings | Opens Settings dialog | `GET /api/config` | S14, S15 PASS |

Removed from rail: Layers3 (Scope ledger), Clock3 (Activity), BarChart3 (Risk radar) — no corresponding pages exist.

## Sidebar — `components/Sidebar.tsx`

| Icon / control | Accessible name | Action | API integration | Test result |
|---|---|---|---|---|
| MoreHorizontal | Workspace menu | Opens menu: New request, Refresh requests | refresh calls `GET /api/requests` + dashboard | S9 PASS |
| Plus | New request | Opens blank request form | none | T10 PASS |
| Folder row | All Requests / Needs Review / Approved | Filters list, shows real counts | derived from `GET /api/requests` | S6, S8, S9 PASS |
| Request row | request title | Loads request analysis | `GET /api/requests/{id}` + analysis/brief/comments/dependencies | S10 PASS |
| MoreHorizontal per row | Actions for {title} | Menu: Open, Rename, Delete | `PATCH /api/requests/{id}`, `DELETE /api/requests/{id}` | T9, T11 PASS |
| Trash2 | Delete (in row menu) | Opens Delete confirmation dialog | `DELETE /api/requests/{id}` | T11 PASS |

## Top toolbar — `components/TopBar.tsx`

| Icon / control | Accessible name | Action | API integration | Test result |
|---|---|---|---|---|
| Search | Search requests (combobox) | Debounced backend search with dropdown | `GET /api/requests?q=` | T1–T3 PASS |
| X | Clear search | Clears query and closes dropdown | none | T4 PASS |
| ChevronRight (breadcrumb) | Home / Requests | Navigates to dashboard / request list | none | S1, S9 PASS |
| Plus | New | Opens blank request form | none | T10 PASS |
| Download | Download brief | Downloads real Markdown brief | `GET /api/requests/{id}/export?format=md&scope=brief` | T6 PASS |
| MoreHorizontal | Request actions | Menu: Export brief, Export questions, Delete request | export endpoints, `DELETE /api/requests/{id}` | T5, T6, T11 PASS |
| PanelRight | Toggle findings panel | Opens/closes findings panel | none | T7, T8 PASS |

Removed: notification bell/badge, share icon, fake avatars.

## Dashboard and request list — `Dashboard.tsx`, `RequestList.tsx`

| Icon / control | Action | API integration | Test result |
|---|---|---|---|
| Plus / New request | Opens blank form | none | T10 PASS |
| Stat cards | Read-only real counts | `GET /api/dashboard/summary` | S1–S3 PASS |
| Recent request row | Opens request | `GET /api/requests/{id}` | S10 PASS |
| View all | Opens request list | `GET /api/requests` | S9 PASS |
| Filter tabs | All / Needs review / Approved | derived from `GET /api/requests` | S6–S9 PASS |
| Search input | Filters real records | `GET /api/requests` (client-side over real data) | T1 PASS |
| ArrowRight (row) | Decorative indicator inside row button | n/a | — |

## Workspace and editor — `Workspace.tsx`, `BriefEditor.tsx`, `ChecklistPanel.tsx`

| Icon / control | Action | API integration | Test result |
|---|---|---|---|
| Example buttons | Populate textarea | none | U13 PASS |
| Play / Analyze request | Create + analyze + persist + open workspace | `POST /api/requests`, `POST /api/requests/{id}/analyze` | F3, W2 PASS |
| Tabs: Client Brief / Requirements / Scope Brief | Switch views | saved analysis | W1, W2, W10 PASS |
| Requirement card | Opens source tab with exact highlight | analysis offsets | W3 PASS |
| Source highlight | Opens linked requirement | analysis offsets | F8 PASS |
| Save icon / Save edits | Persists brief edits | `PATCH /api/requests/{id}/brief` | W10 PASS |
| Approve | Persists approval | `POST /api/requests/{id}/approve` | T17 PASS |
| Section buttons | Switch brief sections | local state | F14 PASS |
| Bold / Italic / List icons | Tiptap formatting | local state | F14 PASS |
| Checklist toggle | Persists checked state | `PATCH /api/requests/{id}/brief` | F15 PASS |
| Play / Re-analyze | Re-runs real pipeline | `POST /api/requests/{id}/analyze` | T14 PASS |
| Sparkles / View brief | Opens brief tab (disabled if no brief) | none | F14 PASS |
| Clipboard / Copy brief | Copies latest brief | `GET .../export?format=md` | F16 PASS |

## Findings panel — `FindingsPanel.tsx`, `ConflictView.tsx`, `DependencyView.tsx`

| Icon / control | Action | API integration | Test result |
|---|---|---|---|
| Tabs: Risk Radar / conflicts / dependencies / questions / comments | Switch panels | saved analysis / `GET .../dependencies` | W4–W7 PASS |
| X | Close findings panel | none | T8 PASS |
| ChevronRight / ChevronDown on finding | Expand/collapse four-part explanation | none | F9 PASS |
| Dismiss button | Records dismissal note | `POST .../findings/{id}/dismiss` | F9 PASS |
| Copy all questions | Copies prioritised questions | saved analysis | W8 PASS |
| Send answer | Saves answer | `PATCH .../questions/{id}` | W7 PASS |
| Copy question (conflict) | Copies clarification question | local clipboard | W5 PASS |
| Mark “ask client” | Marks question and copies question | `PATCH .../questions/{id}` | W5 PASS |
| Send comment | Adds comment | `POST .../comments` | W9 PASS |
| Avatar (comment) | Decorative initials only, non-interactive | n/a | — |
| CircleAlert | Decorative severity indicator | n/a | — |

## Dialogs — `Workspace.tsx`

| Icon / control | Action | API integration | Test result |
|---|---|---|---|
| Close dialog (X) | Closes any dialog | none | S15 PASS |
| Backdrop click / Escape | Closes dialog | none | S13 PASS |
| Rename dialog Save title | Renames request | `PATCH /api/requests/{id}` | T9 PASS |
| Delete dialog Delete request | Deletes selected request | `DELETE /api/requests/{id}` | T11 PASS |

## Mobile navigation — `Workspace.tsx`

| Icon / control | Action | API integration | Test result |
|---|---|---|---|
| House / Home | Opens dashboard | `GET /api/dashboard/summary` | M1 PASS |
| FolderOpen / Requests | Opens request list | `GET /api/requests` | M3 PASS |
| Plus / New | Opens blank form | none | M1 PASS |
| CircleHelp / Settings2 | Open dialogs | `GET /api/config` | M1 PASS |

## Decorative-only icons

The following are intentionally non-interactive and have no button semantics or pointer cursor:
- `Quote` in requirement cards (source quote marker).
- `FileText` in request rows / list.
- `CircleAlert` in finding rows and conflict header.
- `Sparkles` in the findings header and workspace heading.
- `Check` / `Loader2` status glyphs.
- `Avatar` initials in comments (display only).
