# BriefReady — Icon / Control Interaction Mapping

Every interactive icon or control in the rendered UI, its accessible name, what it actually does, which backend call it makes, and which automated check proves it. This supersedes the earlier `docs/ICON_ACTION_MAPPING.md` with the changes from the visual audit round (V-01 … V-14 in `docs/MANUAL_VISUAL_AUDIT.md`).

Verification sources:
- **A/B/C/D/E/F/G/H-nn** — `frontend_checks/full_screen_visual_and_interaction_audit.mjs` (50/50 PASS, results in `artifacts/screenshots/after/audit/audit_results.json`)
- **S/W/T/M/I-nn** — `frontend_checks/complete_interaction_audit.mjs` (42/42 PASS, results in `audit_scratch/complete_interaction_results.json`)
- **F1–F19**, **U1–U20** — legacy audit scripts in `audit_scratch/` (all PASS)

## 1. Icon rail — `components/IconRail.tsx` (≥ 768px)

| Icon | Accessible name | Action | Backend | Verified by | Status |
|---|---|---|---|---|---|
| Sparkles (logo tile) | BriefReady home | Opens dashboard | `GET /api/dashboard/summary` | S1, U1 | Working |
| House | Home | Opens dashboard | `GET /api/dashboard/summary` | A1, S1, U7 | Working |
| FolderOpen | Requests | Opens saved request list | `GET /api/requests` | S9, U8, U17 | Working |
| CircleHelp | Help | Opens Help dialog | none (static content) | E1, S12–S13, U10–U11 | Working |
| Settings2 | Settings | Opens Settings dialog | `GET /api/config` | E2, S14–S15, U12 | Working |

Removed in earlier round: Layers3, Clock3, BarChart3 (no pages existed). Hidden below 768px (replaced by the mobile nav bar).

## 2. Sidebar — `components/Sidebar.tsx` (≥ 1024px)

| Control | Accessible name | Action | Backend | Verified by | Status |
|---|---|---|---|---|---|
| MoreHorizontal | Workspace menu | Menu: New request, Refresh requests | refresh → `GET /api/requests` + `GET /api/dashboard/summary` | S9 | Working |
| Plus | New request | Opens blank form | none | T10, B1 | Working |
| Folder rows | `All Requests n` / `Needs Review n` / `Approved n` | Filters the request list; counts derived from real records | `GET /api/requests` | A3, D1, S6–S9, U9 | Working |
| Request row | request title | Loads request + analysis + brief + comments + dependencies | `GET /api/requests/{id}`, `/analysis`, `/brief`, `/comments`, `/dependencies` | D3, S10, B12 | Working |
| MoreHorizontal per row | `Actions for {title}` | Menu: Open, Rename, Delete | — | D2, D3, T9, T11 | Working |
| Trash2 (row menu) | Delete | Opens Delete confirmation | `DELETE /api/requests/{id}` (on confirm) | F1, F2, T11 | Working |
| Pencil (row menu) | Rename | Opens Rename dialog | `PATCH /api/requests/{id}` (on save) | D2, T9 | Working |

## 3. Top toolbar — `components/TopBar.tsx`

| Control | Accessible name | Action | Backend | Verified by | Status |
|---|---|---|---|---|---|
| Search input | Search requests (combobox, `role="combobox"`) | Debounced backend search with listbox dropdown; ↑/↓/Enter/Escape | `GET /api/requests?q=` | C1–C3, T1–T3, U18–U19 | Working |
| X | Clear search | Clears query, closes dropdown | none | C4, T4 | Working |
| Shortcut badge | (decorative hint) | Shows `Ctrl F` on Windows/Linux, `⌘ F` on macOS (V-13) | none | visual `after/desktop/02` | Fixed |
| Breadcrumb buttons | Home / Requests | Navigate to dashboard / list | none | A5, S1, S9 | Working |
| Plus | New | Opens blank request form | none | B1, T10, U13 | Working |
| Download | Download brief | Downloads latest brief as Markdown (disabled when no request) | `GET /api/requests/{id}/export?format=md&scope=brief` | C8, T6 | Working |
| MoreHorizontal | Request actions | Menu: Export brief (.md), Export questions (.md), Delete request | export endpoints, `DELETE /api/requests/{id}` | C5–C7, T5, T6, T11 | Working |
| PanelRight | Toggle findings panel | Opens/closes the findings panel; **hidden when no request is open** (V-02) | none | B6, T7–T8, G-* | Fixed |

Removed earlier: notification bell/badge, share icon, fake collaborator avatars. The search field now shrinks below `sm` so this toggle is never pushed off-screen (V-04).

## 4. Dashboard and request list — `Dashboard.tsx`, `RequestList.tsx`

| Control | Action | Backend | Verified by | Status |
|---|---|---|---|---|
| Stat cards (4) | Read-only real counts; layout adapts 1 / 2 / 4 columns, labels never ellipsised (V-06, V-07) | `GET /api/dashboard/summary` | A2, G-* | Fixed |
| "New request" / "Create first request" | Opens blank form | none | T10, U13 | Working |
| Recent request rows | Opens the request | `GET /api/requests/{id}` | S10 | Working |
| "View all" | Opens request list | `GET /api/requests` | S9, U17 | Working |
| Filter tabs (All / Needs review / Approved) | Filters real records, counts from data | `GET /api/requests` | S6–S9, U9 | Working |
| List search input | Filters real records by title, client, text | `GET /api/requests` (client-side over real data) | T1, U18, U19 | Working |
| ArrowRight in rows | Decorative indicator inside the row button | n/a | — | Decorative |

## 5. Workspace — `Workspace.tsx`

| Control | Accessible name | Action | Backend | Verified by | Status |
|---|---|---|---|---|---|
| Sample request chips | Fill title/brief with real example text | none | F1, U13 | Working |
| Play / "Analyze request" | Creates request, opens workspace immediately, runs pipeline, persists analysis + brief (V-12) | `POST /api/requests`, `POST /api/requests/{id}/analyze` | B2–B5, F3, W2 | Fixed |
| Tabs | Client Brief / Requirements / Scope Brief | Switch tab; scroll resets to top on switch (V-11) | saved analysis | B5, B10, W1–W2, W10 | Fixed |
| Requirement card | Jumps to Client Brief and rings the exact source quote | analysis offsets | B9, W3 | Working |
| Source highlight (`<mark>`) | Jumps to Requirements and rings the linked card | analysis offsets | B9, F7–F8 | Working |
| Save edits | Persists edited brief section; disabled until dirty; "Saving…" state | `PATCH /api/requests/{id}/brief` | B11–B12, W10, F16–F17 | Working |
| Approve | Persists approval; badge switches to "Approved" | `POST /api/requests/{id}/approve` | B13, T17 | Working |
| Section chips (8) | Switch brief section in the editor | local state | F14, B10 | Working |
| Bold / Italic / Bullet list | Tiptap formatting | local state | F14 | Working |
| Checklist checkbox | Toggles checked state and persists it | `PATCH /api/requests/{id}/brief` | F15 | Working |
| Play / Re-analyze | Re-runs the real pipeline; "Analysing…" state | `POST /api/requests/{id}/analyze` | T14, G-* | Working |
| Sparkles / View brief | Opens Scope Brief tab (disabled when no brief) | none | F14 | Working |
| Clipboard / Copy brief | Copies latest brief (auto-saves pending edits first) | `GET .../export?format=md` | F16 | Working |
| Footer timestamp | "Last analysed …" real analysis time, wraps on mobile (V-03) | analysis record | G-430/390/375 | Fixed |
| Request title `<h1>` | Wraps instead of truncating on mobile (V-10) | none | G-* title clip | Fixed |

## 6. Findings panel — `FindingsPanel.tsx`, `ConflictView.tsx`, `DependencyView.tsx`

| Control | Accessible name | Action | Backend | Verified by | Status |
|---|---|---|---|---|---|
| Tab buttons (5) | Risk Radar, Conflicts, Dependencies, Questions, Comments (explicit `aria-label`, `aria-pressed`; 3-column grid so none is clipped) (V-01, V-14) | Switch panel content | saved analysis / `GET .../dependencies` | B6–B7, W4–W7, G-* | Fixed |
| X | Close findings panel | Closes panel; toolbar toggle reopens | none | T8, B6 | Working |
| ChevronRight / ChevronDown on finding | Expand/collapse four-part explanation (issue, why it matters, what could go wrong, ask the client) | none | F9 | Working |
| Dismiss | Records a dismissal note | `POST /api/requests/{id}/findings/{findingId}/dismiss` | F9 | Working |
| Copy all questions | Copies prioritised question list | saved analysis | W8 | Working |
| Save answer (send icon) | Saves the answer and marks the question resolved | `PATCH /api/requests/{id}/questions/{questionId}` | B14, W7 | Working |
| Copy question (conflict) | Copies the clarification question | local clipboard | W5 | Working |
| Mark "ask client" | Marks the question and copies it | `PATCH .../questions/{id}` | W5 | Working |
| Send comment | Adds a comment with author + real timestamp | `POST /api/requests/{id}/comments` | B15, W9 | Working |
| Avatar, CircleAlert, status dots | Decorative only | n/a | — | Decorative |

## 7. Dialogs — `Workspace.tsx`

| Control | Action | Backend | Verified by | Status |
|---|---|---|---|---|
| Close dialog (X) | Closes any dialog | none | E2, S15 | Working |
| Backdrop click / Escape | Closes any dialog | none | E1, S13 | Working |
| Rename → Save title | Renames request (disabled when empty) | `PATCH /api/requests/{id}` | D2, T9 | Working |
| Rename → Cancel | Closes without change | none | S15 | Working |
| Delete → Delete request | Deletes request + analysis + brief + comments | `DELETE /api/requests/{id}` | F2, T11 | Working |
| Delete → Cancel | Keeps the request | none | F1 | Working |

## 8. Mobile navigation bar — `Workspace.tsx` (< 768px)

| Icon / control | Accessible name | Action | Backend | Verified by | Status |
|---|---|---|---|---|---|
| House / Home | Home | Opens dashboard | `GET /api/dashboard/summary` | G-mobile-nav, M1 | Working |
| FolderOpen / Requests | Requests | Opens request list | `GET /api/requests` | G-mobile-nav, M3 | Working |
| Plus / New | New | Opens blank form | none | G-mobile-nav, M1 | Working |
| CircleHelp | Help | Opens Help dialog | none | M1 | Working |
| Settings2 | Settings | Opens Settings dialog | `GET /api/config` | M1 | Working |

## 9. Decorative-only icons (non-interactive by design)

- `Quote` inside requirement cards — marks the verbatim source quote.
- `FileText` in request rows / lists — request glyph.
- `CircleAlert` in finding rows and conflict header — severity marker.
- `Sparkles` in the findings header, new-request heading, "View brief" button glyph.
- `Check` / `Loader2` status glyphs.
- `Avatar` initials in comments — display only.
- `ArrowRight` inside list row buttons — affordance glyph.
- `Search` inside the search field — glyph for the input.
- `Clock3`, `ShieldAlert`, `CheckCircle2` in stat cards — decorative; hidden in the 1280–1399px band where the 4-up row is tightest (V-06).

## 10. Removed controls (not reintroduced)

- Notification bell with fake unread badge, share icon, fake collaborator avatars, fake pipeline columns, dummy history rows, decorative rail icons without pages — all removed in the previous round and absent from the after screenshots.
