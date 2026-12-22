# BRIEFREADY — Phase 0 ASpark / Source ZIP Audit (Agent ASPARK-AUDIT)

## 0. Metadata

| Field | Value |
|---|---|
| Audit date/time | Initial pass 2026-12-22 15:58 +0530; independent re-verification pass 2026-12-22 16:07:36 +0530 (report refreshed 2026-12-22 ~16:08 +0530) |
| Audit mode | Read-only audit. No BriefReady source modified; no commits, pushes, installs, deletions, or execution of downloaded code. |
| BriefReady working directory | `C:/Users/darak/Downloads/wecodecoders` |
| BriefReady git HEAD (observed, not created) | `b561f4ef0f4bffd157794ed7c491f6457d00aba5` (2026-12-22 15:40:42 +0530, "Fix source-grounded extraction, injection guard, intent and verification fixtures") |
| BriefReady untracked files at audit end | `BRIEFREADY_MASTER_INTEGRATION_PLAN.md`, `prompt to proj.zip`, `_aspark_audit/`, `_aspark_audit_arch/`, `artifacts/BRIEFREADY_ASPARK_COMPATIBILITY_MATRIX.md`, `artifacts/BRIEFREADY_ASPARK_SOURCE_AUDIT.md` (no tracked file changed; `git diff` empty) |
| Supplied archive | `C:/Users/darak/Downloads/wecodecoders/prompt to proj.zip` |
| Archive SHA-256 | `45782a11515fa190dbf6de1ee167632929c932ac44b4e7f40d5d403af097625f` |
| Archive size | 14,754,964 bytes (14.07 MiB) |
| Archive Modify time | 2026-12-22 15:46:34.719465500 +0530 (`Access` 2026-12-22 16:06:22, `Birth` 15:46:45) |
| Extracted audit copy | `C:/Users/darak/Downloads/wecodecoders/_aspark_audit/prompt to proj/aspark/` (402 entries / 314 files; verified 0 missing, 0 size mismatches vs ZIP; 0 files written outside `_aspark_audit/`) |
| Embedded repo HEAD | `3f538742534f317eaf704c696a0073c0c2d869c0` (2026-11-18 22:45:53 +0100, "Merge pull request #135 from a-lottes/release/v0.20.0") |
| Embedded repo tree | `235072ae50ee0e3eefe2de381342364d3e48cefc` (398 commits in history; tags present, latest `v0.20.0`) |
| Environment | Windows 11 Home Single Language; Git Bash (PortableGit 1.3.0); Python 3.13.14; Git 2.55.0.windows.3; Node v22.23.4; npm 10.9.9; UnZip 6.00 |
| Missing tools | `pnpm` not found; `claude` CLI not found (confirmed in re-verification pass) |
| Actual model/provider invoked for audited functionality | **None.** No LLM/provider was called; no generated code ran. (WebFetch retrieved GitHub API/raw text for comparison; its internal summarizer is not an audited provider.) |
| Actual database used | **None.** The supplied archive contains no database, schema, migration or runtime; no database was connected or queried. |
| Tests run | **None (NOT TESTED).** No test command was executed; no dependencies installed; no install scripts or binaries executed. |
| Files changed by this audit | **Only this report**: `artifacts/BRIEFREADY_ASPARK_SOURCE_AUDIT.md`. Extraction into `_aspark_audit/` is audit-only scratch, outside BriefReady source. |

## 1. Bottom line (identity verdict)

**FAIL — wrong repository.** The supplied ZIP is **not** `ASparkCoding/ASpark` (the Next.js/pnpm "prompt-to-project" full-stack app generator described in the master plan), and it is **not a fork of it**.

The ZIP contains **`a-lottes/aSPARK` v0.20.0** — a **Markdown-only Claude Code plugin** implementing a gated agile delivery process ("an agile AI product team for Claude Code", Specify → Plan → Act → Review → Keep). It has **zero application source code**: no `package.json`, no lockfile, no `apps/`, `packages/`, `supabase/`, `scripts/`, no API routes, no LLM adapter, no code generator, no preview runner, no generated app template, no database, and no executable files.

Classification: **modified copy of `a-lottes/aSPARK`** — the entire tracked tree is byte-identical to official commit `3f538742534f317eaf704c696a0073c0c2d869c0` (tree `235072ae50ee0e3eefe2de381342364d3e48cefc`, PGP-verified upstream, `verification.verified: true`), plus **one untracked user-added file `QUICK_START.md`** (698 bytes, references a local Windows path `c:\Users\darak\Downloads\prompt to proj\aspark`), and the full `.git/` directory is included in the ZIP.

Consequence for master plan §0.2 step 10: **stop the ASpark-source reuse phase for code.** There is no ASpark application code to integrate into BriefReady. Only prompt/design ideas can be referenced. If the user intended the full-stack generator `ASparkCoding/ASpark`, the correct archive was not supplied.

## 2. ZIP listing and safety checks (before extraction)

Independent Python `zipfile` inspection of all 402 entries without extraction (re-run in the verification pass; results identical to first pass):

| Check | Result | Evidence |
|---|---|---|
| Absolute paths (`/`, `\`, drive letter) | **PASS** (0 found) | scan of `i.filename` |
| `..` path traversal | **PASS** (0 found) | `'..' in name.split('/')` |
| Symlinks | **PASS** (0 found) | `stat.S_ISLNK(i.external_attr>>16)` |
| Nested archives (`.zip/.tar/.gz/.7z/...`) | **PASS** (0 found) | regex on entry names |
| Secret-like filenames (`.env`, key, token, credential, `id_rsa`, `.pem`) | **PASS** (0 found) | regex on entry names |
| Secret-like file contents (`sk-...`, `ghp_...`, `github_pat_...`, `AKIA...`, `xox...`, private key headers, `AIza...`) | **PASS** (0 matches outside binary/pack files) | content regex scan; `.git/config` has no credentials |
| Unexpectedly large files | **PASS (noted)** — largest is the embedded `.git` pack (8,753,041 B), then a 2,013,907 B `.docx` handbook and 4 PNG assets (997,610 / 814,719 / 283,783 / 126,193 B); largest text file 105,942 B | size sort |
| Archive totals | 402 entries (314 files + 88 dirs); 17,306,114 B uncompressed; 14,656,288 B compressed | `zipfile.ZipFile.infolist()` |
| Top-level layout | `prompt to proj/` → empty `prompt to proj/-p/` directory + `prompt to proj/aspark/` (the entire repo) | prefix counts |

Entry distribution under `prompt to proj/aspark/` (314 files): 212 `.spark/`, 28 `.git/`, 12 `skills/`, 11 `lenses/` (README + 10 lens docs), 10 `docs/`, 8 `templates/`, 8 root files, 7 `agents/`, 6 `.github/`, 4 `assets/`, 2 `.claude-plugin/`, 2 `campaigns/`, 2 `standards/`, 2 `tools/`.

Extraction used a per-entry `os.path.realpath` containment check against `_aspark_audit/` and rejected any absolute path, `..` segment, or symlink. All 402 entries extracted cleanly; re-verification confirmed every ZIP file exists at the same relative path with identical byte size.

## 3. Discovered repository identity and structure

Root of extracted repo: `C:/Users/darak/Downloads/wecodecoders/_aspark_audit/prompt to proj/aspark/`

**File-type census (286 files excluding `.git`):**

| Extension | Count |
|---|---|
| `.md` | 268 |
| `.yml` | 5 |
| `.json` | 5 |
| `.png` | 4 |
| `.yaml` | 1 |
| `.gitignore` | 1 |
| `.docx` | 1 |
| `LICENSE` (no extension) | 1 |
| Executable files | **0** |

**Manifest / identity evidence:**
- `.claude-plugin/plugin.json`: `name: aspark`, `version: 0.20.0`, author `Andreas Lottes <andreas@lottes.dev>`, description "An agile AI product team for Claude Code — Specify, Plan, Act, Review, Keep..."
- `.claude-plugin/marketplace.json`: marketplace `aspark`, plugins `aspark` (source `./`) and optional `aspark-guard` (external `a-lottes/aSPARK-guard`).
- `.git/config`: `remote "origin" = https://github.com/a-lottes/aspark.git`, branch `main`.
- `README.md:11`: "aSPARK is a Claude Code plugin. No service, no account, no runtime: it is Markdown that installs into your project and leaves a reviewable paper trail in `.spark/`." License line (`README.md:205-207`): `[MIT](LICENSE) © 2026 Andreas Lottes`.
- `agent.yaml`: config for the separate "aSPARK Factory" runner (labels, `mode: supervised`, `dark:` merge policy, `tools.allow` list). Documentation/config only.
- `docs/repo-layout.md`: `agents/` = 7 personas; `skills/` = slash-command ceremonies; `templates/` = artifact blueprints; `lenses/` = situational checklists; `campaigns/`, `standards/`, `tools/`, `.claude-plugin/`, `docs/`.
- `skills/` (12): `backlog`, `campaign`, `charter`, `demo-day`, `go-live`, `increment`, `look-and-feel`, `next-steps`, `peer-review`, `spark`, `sprint-plan`, `story-time`.
- `agents/` (7): `designer`, `engineering-manager`, `facilitator`, `product-owner`, `qa-tester`, `release-manager`, `reviewer`.
- `lenses/` (10 lens docs + `README.md`): `accessibility`, `api`, `cli`, `data`, `i18n`, `library`, `observability`, `security`, `seo`, `ux`.
- `templates/` (8): `campaign.md`, `constitution.md`, `plan.md`, `qa-report.md`, `release-notes.md`, `releases-index.md`, `review-report.md`, `spec.md`.
- `standards/` (2): `anti-generosity.md`, `open-findings.md`. `tools/` (2): `aspark-graph.md`, `README.md`. `campaigns/` (2): `migration-campaign.md`, `README.md`.
- `.spark/`: 212 Markdown files, the project's own spec→plan→review→qa→release evidence trails plus `constitution.md`, `releases.md`.
- `docs/` (10): `workflow.md`, `status.md`, `metrics.md`, `family.md`, `repo-layout.md`, `aSPARK_Enterprise_Architecture_Handbook.docx`, `reports/README.md` + 3 report JSON files.

**Master plan §2.2 expected paths — presence check:**

| Path | Status |
|---|---|
| `README.md`, `LICENSE`, `.claude-plugin/` | PRESENT |
| `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `turbo.json` | **ABSENT** |
| `apps/`, `packages/`, `supabase/`, `scripts/` | **ABSENT** |
| `apps/web/app/` and all `apps/web/lib/*` (`llm`, `code-gen`, `preview`, `prompts`, `build`, `deploy`, `db`, `agents`, `automations`, `templates`), `apps/web/components/editor/`, `apps/web/components/ui/`, `apps/web/hooks/` | **ABSENT** |
| `packages/shared-types/`, `packages/generated-app-template/`, `supabase/migrations/` | **ABSENT** |

## 4. Feature verification from source (not README)

Status meanings: **PASS** = prompt-defined and evidenced in skill/agent/template source; **PARTIAL** = prompt-defined with explicit documented limits/no code enforcement; **NOT IMPLEMENTED** = no implementation in archive; **NOT TESTED** = cannot be executed in this audit.

| Claimed capability | Status | Source-grounded evidence |
|---|---|---|
| Spec → Plan → Act → Review → Keep loop with explicit approval gates | **PARTIAL** (prompt-enforced only) | `skills/spark/SKILL.md:155-161,226-229`, `skills/increment/SKILL.md:20-24,68-73`, `skills/go-live/SKILL.md:20-27,74-79,101-109`. Gates are Markdown instructions; `README.md:110-112` states they are "instructions: likely, not certain" and delegates code-level denial to optional `aspark-guard` 0.3.0+ (not in ZIP). `CLAUDE.md:93-107` says "Core is Markdown with no runtime, so any check it asks an agent to perform is an instruction, not an enforcement." |
| Stable ID traceability (US-n / AC-n.m / NFR-n) across artifacts | **PASS** (design + templates); **NOT TESTED** (runtime) | `README.md:41-54`, `templates/spec.md`, `templates/plan.md`, `templates/review-report.md`, `templates/qa-report.md`, `docs/workflow.md`. |
| Plan-before-code / no source write before approved plan | **PARTIAL** (prompt-enforced) | `skills/spark/SKILL.md:21`, `skills/increment/SKILL.md:22-23` ("`plan.md` must exist with status `approved`. If not, STOP"); `README.md:110` notes code-level denial requires separate `aspark-guard`. |
| Bounded review/QA rounds, light path, anti-generosity verdict rules | **PASS** (prompt-defined); **NOT TESTED** (effect unmeasured) | `README.md:99-112`, `skills/spark/SKILL.md:89-99,178`, `standards/anti-generosity.md:1-40` (explicitly "Prompt material: it makes a strict verdict likely, not certain; effect unmeasured"), `standards/open-findings.md`, `.spark/light-path/evidence.md`. |
| Security review of generated/target code (checklist + lenses) | **PASS** (prompt-level); **NOT TESTED** | `lenses/security.md` (triggered by auth/public/payments/PII characteristics; hardening, lifecycle, privacy/PII), `agents/reviewer.md`, `skills/demo-day/SKILL.md:53-62`. |
| Archive itself free of secrets / malicious install scripts | **PASS** | §2 scan; no executable files, no `package.json` scripts, no `.env`, no secret literals. |
| Multi-provider LLM router (Ollama / OpenAI / xAI / Gemini / DeepSeek / Kimi / Doubao) | **NOT IMPLEMENTED** | 0 file mentions of Ollama, Gemini, DeepSeek, Kimi, Doubao, Grok, "API key". "OpenAI" appears only inside 2 binary PNGs (`assets/aspark-logo.png`, `assets/aspark-loop.png`); "xAI" matches are case-insensitive substrings in PNGs and the `.docx` binary, not code. Only Claude Code agent model selection (`sonnet` default, optional `opus` via constitution §11) appears in `README.md:107` and `skills/*.md`. No adapter code exists. |
| Interactive Plan Mode UI, provider settings UI, Ollama/OpenAI/xAI/Gemini adapters | **NOT IMPLEMENTED** | No frontend code, no `apps/`, no UI components. |
| Code generation engine, streaming parser, safe file merger, generated app template | **NOT IMPLEMENTED** | No `lib/code-gen/`, no `packages/generated-app-template/`, no TypeScript/JavaScript source files. |
| Web IDE (Monaco, file tree, code panel), file version history/rollback | **NOT IMPLEMENTED** | No editor code or component files. |
| Isolated preview runner, Vite dev server, HMR, sandbox | **NOT IMPLEMENTED** | `skills/demo-day/SKILL.md:17-20,53-62` requires the user to supply an already-running app URL and browser tooling; no runner code. "Vercel"/"next.js" appear only as target-project examples inside `.spark/website-lens-seo-ux-run/*` and `lenses/README.md`. |
| Auto-fix (bounded LLM runtime/build error repair, up to 3 cycles) | **NOT IMPLEMENTED** | 0 file mentions of `auto-fix`/`autofix`. `skills/increment/SKILL.md:50-63` "fix-mode" is manual/prompt-driven repair of review/QA findings, not runtime error auto-fix. |
| ZIP export of generated project | **NOT IMPLEMENTED** | "zip" mentions refer to `.docx` packaging or target-project assets in `.spark/` evidence; no project export feature. |
| One-click deployment (Vercel SDK / deploy code) | **NOT IMPLEMENTED** (approval-gated release *procedure* exists) | `skills/go-live/SKILL.md:20-27,74-79` prepares tag/PR/deploy commands and forbids outward-facing action without explicit user go; no deployment SDK or code. |
| Supabase / PostgreSQL / migrations / RLS / CRUD | **NOT IMPLEMENTED** | 0 file mentions of Supabase or PostgreSQL; "SQLite"/"Prisma" appear only as example text (1 file each, e.g. `lenses/README.md`, `templates/constitution.md`). |
| Test suite for the ZIP itself | **NOT TESTED** | No test files, no test runner, no package manager manifest. Upstream `.spark/release-0.20.0/release.md` itself records "Test suite: none by constitution §4". |

**Error handling & security assessment of the plugin prompts:** the ceremonies define explicit STOP conditions on missing/unapproved gates, missing browser tooling, failed pre-flight, and caps on review/QA rounds (`skills/spark/SKILL.md`, `skills/increment/SKILL.md`, `skills/peer-review/SKILL.md`, `skills/demo-day/SKILL.md:53-62`, `skills/go-live/SKILL.md:101-109`). They are instructions, not enforced code; the project's own `CLAUDE.md:93-107`, `README.md:110-112` and `docs/status.md` candidly document prompt-material compliance rates and limitations. This is unusually honest, but it is **not** a runnable application implementation.

## 5. Comparison with official reference repositories

Method: GitHub REST API + raw file fetches via WebFetch; embedded `.git` inspection locally. No upstream clone was made; `git ls-remote` was not run.

### 5.1 Official reference `https://github.com/ASparkCoding/ASpark` (from master plan §0.2)

| Attribute | `ASparkCoding/ASpark` | Supplied ZIP (`a-lottes/aSPARK`) |
|---|---|---|
| Description | "Empower every developer to build a complete full-stack project in 10 minutes." | "A gated agile delivery process for Claude Code: an AI product team (PO, Designer, EM, Reviewer, QA, Release) where every feature must pass a quality gate before it moves on — including real-browser QA." |
| Purpose | AI full-stack app generator (Next.js 14 + React 18 + Supabase + Turborepo + pnpm) | Claude Code plugin: Markdown prompt ceremonies + `.spark/` paper trail |
| Root files | `.claude/`, `.gitignore`, `README.md`, `apps/`, `aspark-app-icon.svg`, `aspark-logo-horizontal.svg`, `docs/`, `package.json`, `packages/`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `scripts/`, `supabase/`, `turbo.json`, `ui-designs/` | `.claude-plugin/`, `.git/`, `.github/`, `.gitignore`, `.spark/`, `README.md`, `LICENSE`, `QUICK_START.md`, `ROADMAP.md`, `CONTRIBUTING.md`, `CLAUDE.md`, `agent.yaml`, `agents/`, `skills/`, `lenses/`, `templates/`, `standards/`, `tools/`, `campaigns/`, `docs/`, `assets/` |
| Language | TypeScript | `null` (Markdown + docs) |
| Created / last push | 2026-03-17 / 2026-04-01 | 2026-07-13 / 2026-11-18 |
| Stars / forks | 3 / 0 | 26 / 2 |
| License | README claims MIT, but `LICENSE` returns **404** (`{"message":"Not Found","status":"404"}`) and GitHub API `license: null` | MIT, `LICENSE` present and matches upstream verbatim |
| Repo id | 1184420826 | 1299650759 |

**Verdict vs `ASparkCoding/ASpark`: DIFFERENT PROJECT (NOT a fork, NOT a modified copy, NOT a clean snapshot).** Zero shared root artifacts other than a generic `README.md`, `.gitignore`, and `docs/`.

### 5.2 Actual upstream `https://github.com/a-lottes/aSPARK`

| Evidence | Finding |
|---|---|
| Embedded `.git/config` origin | `https://github.com/a-lottes/aspark.git` |
| Embedded HEAD commit | `3f538742534f317eaf704c696a0073c0c2d869c0`; GitHub API confirms the same SHA, message ("Merge pull request #135 from a-lottes/release/v0.20.0"), author A. Lottes, date 2026-11-18T21:45:53Z, `verification.verified: true` ("valid") |
| Embedded HEAD tree | `235072ae50ee0e3eefe2de381342364d3e48cefc` — matches GitHub API commit tree SHA exactly |
| Working tree vs HEAD | `git status --porcelain=v1 -uall` → only `?? QUICK_START.md`; `git diff --stat`, `git diff --cached --stat` → empty |
| Version | `.claude-plugin/plugin.json` `0.20.0` = upstream release v0.20.0 |
| Upstream metadata | `a-lottes/aSPARK` id 1299650759, MIT, homepage `https://aspark.lottes.dev`, language `null`, topics `agentic-workflow`, `ai-agents`, `anthropic`, `claude-code`, `claude-code-plugin`, `code-review`, `developer-tools`, `llm`, `qa-automation`, `sdlc` |

**Verdict vs `a-lottes/aSPARK`: MODIFIED COPY** — clean tracked snapshot at v0.20.0 plus one untracked local file `QUICK_START.md` (SHA-256 `b34d1d766effa2ce5d76692a15769509eed47a4d6d7abd3684cc5164a0b4ab77`) and inclusion of `.git/` history/tags.

## 6. License review (master plan §2.4)

**Correction to master plan §2.4 premise:** the statement "The ASpark README states that its project is MIT licensed" is true of `ASparkCoding/ASpark` (its README has a `## License` section linking `[MIT License](LICENSE)`), **but that repository has no `LICENSE` file** (`GET /repos/ASparkCoding/ASpark/contents/LICENSE` → 404; `license: null`). Conversely, the supplied ZIP's repository `a-lottes/aSPARK` has a real MIT `LICENSE` file, verbatim identical to `https://raw.githubusercontent.com/a-lottes/aSPARK/main/LICENSE` (fetched in verification pass).

**Exact `LICENSE` text in the archive** (`prompt to proj/aspark/LICENSE`, 1,092 bytes, SHA-256 `e7a22e60d240a72ca95c0f4cf638f3c3ed61ac0883a808e919de80413968cf17`):

```text
MIT License

Copyright (c) 2026 Andreas Lottes

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Attribution notice to preserve if any text/design is copied: **MIT License © 2026 Andreas Lottes**. The `QUICK_START.md` addition carries no separate license header; treat it as part of the supplied copy.

**Dependency / template licenses:** no dependency manifests or bundled third-party code exist in the archive (Markdown + 4 PNGs + 1 DOCX). Optional companions referenced by `marketplace.json`/`tools/README.md` (`a-lottes/aSPARK-guard`, `a-lottes/aSPARK-graph`, `pip install aspark-graph`) are external and **NOT INSPECTED**; their licenses are not covered by this MIT notice.

## 7. Reuse guidance (per master plan §2.3 categories)

| Capability | BriefReady equivalent | Source project implementation | Reuse strategy | Risks | Decision |
|---|---|---|---|---|---|
| Gated spec→plan→build→review→QA→release workflow | Plan Mode, SRS, app builder, verification | Prompt-defined `.spark/` ceremony chain with stable IDs and explicit gates | **REFERENCE ONLY** (process design, gate wording, anti-generosity honesty rules) | Prompt-only enforcement; no code | REFERENCE ONLY |
| Provider adapters, LLM router, code-gen, preview, auto-fix, ZIP export, DB, deploy | Core BriefReady integration targets | **NOT IMPLEMENTED** | **REJECT** (nothing to reuse) | Wrong repository | REJECT |
| `aspark-guard` / `aspark-graph` code-level enforcement | Security/gating controls | External optional companions, not in ZIP | **NOT TESTED** (separate repos) | Unverified licenses/behavior | DEFER |

## 8. Exact commands run

**Initial pass (2026-12-22 ~15:56-16:00 +0530):**
1. `ls -la "C:/Users/darak/Downloads/wecodecoders/prompt to proj.zip" && stat "prompt to proj.zip" && sha256sum "prompt to proj.zip"`
2. `cd "C:/Users/darak/Downloads/wecodecoders" && git log -1 --format="%H %ci %s"; git status --short | head -30`
3. `ls -la artifacts | head -20; ls -la _aspark_audit | head -5; node -v; npm -v; python --version; git --version; unzip -v | head -2`
4. Grep on `BRIEFREADY_MASTER_INTEGRATION_PLAN.md` for `^#{1,4} `; Read sections 0.2, 2.2, 2.4, 21, 22, 23, 24.
5. Python `zipfile` listing + security scan (absolute/traversal/symlinks/nested archives/largest/secret-like names/prefixes) and full 402-entry listing.
6. Python safe extraction with `realpath` containment into `_aspark_audit/` (402 entries; 0 rejected).
7. Embedded git inspection: `cat .git/HEAD .git/refs/heads/main .git/config; git log -5; git status --short; git remote -v`.
8. Path-presence checks for §2.2 expected paths; extension census; executable scan; keyword census (`Ollama`, `OpenAI`, `Gemini`, `DeepSeek`, `Kimi`, `Doubao`, `Grok`, `xAI`, `Supabase`, `PostgreSQL`, `Prisma`, `SQLite`, `API key`, `code-gen`, `codegen`, `Monaco`, `auto-fix`, `autofix`, `Vercel`, `preview`, `next.js`, `vite`, `zip`, `sandbox`, `Docker`, `RLS`); secret regex scan.
9. `git rev-parse HEAD^{tree}; git status --porcelain=v1 -uall; git diff --stat; git rev-list --count HEAD; git diff --cached --stat; git tag | tail -5`.
10. Source reads: `README.md`, `CLAUDE.md`, `docs/status.md`, `skills/*/SKILL.md` (spark, increment, go-live, demo-day), `standards/anti-generosity.md`, `lenses/security.md`, `templates/*`, `.claude-plugin/*.json`, `agent.yaml`.
11. `sha256sum` on archive, `LICENSE`, `QUICK_START.md`; grep `.git/config` for credential-like keys.
12. WebFetch (read-only): `https://api.github.com/repos/ASparkCoding/ASpark`, `https://api.github.com/repos/a-lottes/aSPARK`, `https://raw.githubusercontent.com/a-lottes/aSPARK/main/LICENSE`, `https://api.github.com/repos/ASparkCoding/ASpark/contents/LICENSE`, `https://api.github.com/repos/a-lottes/aSPARK/commits/3f538742534f317eaf704c696a0073c0c2d869c0`.

**Independent re-verification pass (2026-12-22 16:06-16:08 +0530):**
13. `ls -la` repo root; `git rev-parse HEAD`; `git status --short`; `stat` + `sha256sum` archive.
14. `ls -la artifacts`, `_aspark_audit/prompt to proj`, `_aspark_audit_arch`; `node -v`, `npm -v`, `python --version`, `git --version`, `unzip -v`.
15. `unzip -l "prompt to proj.zip"` (first 40 / last 5 lines).
16. `ls -la` extracted repo; `find . -path ./.git -prune -o -type f -print | wc -l`; directory list.
17. `cat .claude-plugin/plugin.json`, `marketplace.json`, `.git/config`, `.git/HEAD`, `.git/refs/heads/main`; `git log -5 --format=...`.
18. `git rev-parse 'HEAD^{tree}'; git status --porcelain=v1 -uall; git diff --stat; git diff --cached --stat; git rev-list --count HEAD; git tag | tail -5; git remote -v`.
19. Directory counts: `ls skills`, `ls agents`, `ls lenses`, `ls templates`, `find .spark -type f | wc -l`; extension census via `awk`; `find ... -perm -u+x`; `ls package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json apps packages supabase scripts`.
20. `sha256sum LICENSE QUICK_START.md`; `cat QUICK_START.md`; `head -5 LICENSE`; grep README for MIT/license/Claude Code plugin.
21. `ls lenses standards tools campaigns docs docs/reports assets`; keyword file-count census + secret regex grep.
22. Python re-scan of all 402 ZIP entries (absolute/traversal/symlinks/nested/secret names/largest/prefixes, content secret regex, `.git/config` dump).
23. Grep files for `OpenAI`, `xAI`, `Vercel`, `next.js`; `sed -n '95,115p' README.md`; `grep -n -iE "partial|not implemented|not tested|proof state" docs/status.md | head -20`.
24. `sed` source spot-checks: `skills/spark/SKILL.md` (19-24, 87-100, 155-161, 176-180, 224-230), `skills/increment/SKILL.md` (20-25, 50-63, 66-74), `skills/go-live/SKILL.md` (18-28, 74-80, 101-110), `standards/anti-generosity.md` (1-40), `lenses/security.md` (1-25), `CLAUDE.md` (90-108), `skills/demo-day/SKILL.md` (15-20, 53-62).
25. Python extraction-integrity check (every ZIP file present with matching `file_size`; distribution by top-level dir); `date "+%Y-%m-%d %H:%M:%S %z"`.
26. `pnpm --version` / `claude --version` (both not found); `git status --short`; `git log -1`.
27. WebFetch (read-only): `https://api.github.com/repos/ASparkCoding/ASpark`, `https://api.github.com/repos/a-lottes/aSPARK`, `https://api.github.com/repos/a-lottes/aSPARK/commits/3f538742534f317eaf704c696a0073c0c2d869c0`, `https://raw.githubusercontent.com/a-lottes/aSPARK/main/LICENSE`, `https://api.github.com/repos/ASparkCoding/ASpark/contents/LICENSE`.
28. `sed -n '52,100p;193,248p;1801,1830p;1917,1951p;2047,2081p' BRIEFREADY_MASTER_INTEGRATION_PLAN.md` (plan sections 0.2, 2.2-2.4, 21, 22, 24).

## 9. Failures and fixes

| Failure | Fix |
|---|---|
| First-pass Python security-scan one-liner had a stray indented `tops = {}` line → `IndentationError` | Removed the stray line and re-ran the scan; no audit data affected. |
| Prior report revision contained count errors: skills stated 13 (actual 12), `.claude-plugin/` stated 3 (actual 2), `.spark/` stated 256 (actual 212), `lenses/` stated 10 without noting `README.md` (11 files), templates stated 7/8 ambiguously (actual 8) | Corrected in this revision against independent `ls`/`find`/Python counts; verification pass also confirmed extraction integrity (314/314 files, 0 size mismatches). |
| `pnpm --version` and `claude --version` → `command not found` | Recorded as environment limitation; no package manager or Claude plugin validation was attempted. |
| No test failures — no tests were run | Recorded as `NOT TESTED`. |

## 10. Limitations and untested items

- **NOT TESTED:** no `claude plugin validate .`, no `pnpm install`, no `npm test`, no TypeScript build, no pytest, no browser E2E, no CLI execution, no generated-app build, no preview start, no provider calls, no database operations. Nothing was installed or executed from the ZIP.
- **Author-reported metrics not verified:** `README.md` and `docs/status.md` claim 77 features / 429 role-agent runs / 377 human gate decisions, 25/30 live criteria, one-loop cost of 42,307,448 tokens / $35.52, and n=1 public lens runs. These are the upstream author's own evidence claims; this audit did not re-run or validate them.
- **Upstream comparison method:** GitHub REST API + raw file fetches; full byte-by-byte diff against a fresh upstream clone was not performed. However, the embedded tree SHA matches the upstream commit tree SHA (`235072ae...`) and `git status` shows only one untracked file, which is strong cryptographic evidence of a clean tracked tree.
- **Keyword census caveat:** counts are case-insensitive substring matches per file, so short tokens (e.g. `xAI`, `RLS`, `vite`) match inside unrelated words or binary assets; each notable hit was inspected or attributed above.
- **Not inspected:** licenses/contents of external optional companions (`aspark-guard`, `aspark-graph`), the 2.01 MB `.docx` handbook binary contents, and the 4 PNG assets beyond filename/size and keyword hits.
- **BriefReady host:** only HEAD commit/status and the plan sections were inspected; no BriefReady source file was read or modified in this audit.
- **Shared scratch directories:** `_aspark_audit/` and `_aspark_audit_arch/` pre-existed from other audit passes; this audit wrote only this report and did not modify or delete them.

## 11. Evidence / artifact paths

- Archive: `C:/Users/darak/Downloads/wecodecoders/prompt to proj.zip`
- Safe extraction: `C:/Users/darak/Downloads/wecodecoders/_aspark_audit/prompt to proj/aspark/` (and empty `prompt to proj/-p/`)
- Identity files: `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `.git/config`, `.git/HEAD`, `.git/refs/heads/main`, `README.md`, `LICENSE`, `QUICK_START.md`, `docs/repo-layout.md`, `docs/status.md`, `CLAUDE.md`, `agent.yaml`
- Feature sources: `skills/*/SKILL.md`, `agents/*.md`, `lenses/security.md`, `standards/anti-generosity.md`, `standards/open-findings.md`, `tools/README.md`, `templates/*`
- This report: `C:/Users/darak/Downloads/wecodecoders/artifacts/BRIEFREADY_ASPARK_SOURCE_AUDIT.md`
