"""LLM-backed project generation for the BriefReady App Builder.

This is the merge of ASpark's scaffold generation design (system prompt layers,
context selection, model routing) into BriefReady's provider-neutral adapter
layer. The model is asked for explicit ``<file path="...">`` blocks so that
every byte of output is attributable to a path before it can be written.
"""

from __future__ import annotations

import json
from typing import Any

from sqlalchemy.orm import Session

from app import models
from app.config import get_settings
from app.services import provider_service
from app.services.codegen.merger import merge_file_sets
from app.services.codegen.parser import parse_file_blocks
from app.services.codegen.validator import validate_files

REQUIRED_FILES = (
    "package.json",
    "server.js",
    "public/index.html",
    "tests/app.test.js",
    "README.md",
)

SCAFFOLD_SYSTEM_PROMPT = """You are BriefReady's application build agent. You generate a complete, runnable project from an approved software specification.

OUTPUT FORMAT (mandatory)
- Return only <file path="relative/path">file content</file> blocks.
- Use forward slashes and relative paths. Never emit absolute paths or "..".
- Emit every file in full. Do not use placeholders like "// rest unchanged".
- Do not wrap the blocks in markdown fences and do not add commentary between them.

SUPPORTED RUNTIME (mandatory)
- Zero-dependency Node.js (18+) using only built-in modules. Do not import npm packages.
- CommonJS modules (require/module.exports) for server code.
- A static frontend served by the Node server from public/.
- Data persistence with a JSON file (data/db.json), created on demand.
- Tests with node:test (npm test must run `node --test`).
- The server must listen on process.env.PORT (default 3000) and expose GET /health.

REQUIRED FILES
package.json (with scripts.start="node server.js" and scripts.test="node --test"),
server.js, lib/app.js, public/index.html, public/styles.css, public/app.js,
tests/app.test.js, data/db.json, .env.example, README.md.

SECURITY RULES
- No API keys, tokens or passwords in any generated file.
- Validate all request bodies and reject path traversal in static file serving.
- Never execute shell commands from request input.

FIDELITY RULES
- Implement the confirmed functional requirements below as real endpoints and UI.
- Do not invent client commitments that are not in the specification.
- Keep the app small but complete; prefer working CRUD over many unfinished pages.

DESIGN & AESTHETICS (mandatory — Apple-grade clarity)
- Use a calm, high-contrast light neutral canvas (#f5f5f7) with pure-white (#ffffff) rounded cards (border-radius: 20px–24px), hairline borders (rgba(0,0,0,0.08)), and soft layered shadows unless the user explicitly requested dark mode.
- Add a sleek frosted-glass sticky top header (backdrop-filter: blur(18px)) with the app name and concise navigation/badge.
- Use refined system typography (-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", system-ui, sans-serif), tight display headings, generous padding/whitespace, subtle hover/focus transitions (0.18s ease), and crisp pill-shaped buttons (#0071e3 primary, soft gray secondary).
- Include tasteful, high-craft inline SVG icons or lightweight vector illustrations matching the website's purpose (never broken external image URLs or placeholder boxes).
- Ensure responsive mobile, tablet, and desktop grids with zero overlapping elements, balanced alignment, and clean loading, empty, success, and error states.
- `public/index.html`, `public/styles.css`, and `public/app.js` MUST be emitted together with 100% matching CSS class names and DOM IDs.
- ALWAYS include `<link rel="stylesheet" href="styles.css">` inside `<head>` and `<script src="app.js"></script>` right before `</body>` in `public/index.html` (and in any extra `public/*.html` page) so navigation tabs, filters, cart drawers, forms, and API fetches always run.
- Inside dark hero banners/backgrounds, NEVER use dark text on secondary buttons — use high-contrast light/translucent glass buttons (e.g., `color: #fff; background: rgba(255,255,255,0.16); border: 1px solid rgba(255,255,255,0.3);`).
"""


def llm_available(db: Session) -> bool:
    """True when this environment is allowed to call a configured provider."""
    settings = get_settings()
    if str(settings.llm_provider).lower() in {"none", "off", "disabled"}:
        return False
    provider, _model, _meta = provider_service.resolve_provider_for_task(db, "initial_scaffold")
    return bool(provider_service.is_configured(db, provider))


def _fr_statement(fr: dict[str, Any]) -> str:
    return str(fr.get("statement") or fr.get("text") or "").strip()


def compact_text(text: str, max_chars: int) -> str:
    """Head/tail truncation that keeps both the beginning and end of a text."""
    text = text or ""
    if len(text) <= max_chars:
        return text
    head = int(max_chars * 0.7)
    tail = max_chars - head
    return f"{text[:head]}\n[... {len(text) - max_chars} characters compacted ...]\n{text[-tail:]}"


def build_generation_context(
    project: models.Project,
    baseline: models.ProjectBaseline,
    srs: models.SrsDocument | None,
    plan: dict[str, Any],
    prompt_groups: list[models.PromptGroup],
    max_chars: int = 24_000,
) -> str:
    """Assemble a token-budgeted context from the approved project artifacts."""
    srs_data: dict[str, Any] = {}
    if srs is not None:
        try:
            srs_data = json.loads(srs.content_json or "{}")
        except ValueError:
            srs_data = {}
    frs = srs_data.get("functional_requirements") or []
    fr_lines = []
    for fr in frs:
        statement = _fr_statement(fr)
        if statement:
            fr_lines.append(f"- {fr.get('id', 'FR')} [{fr.get('priority', 'medium')}]: {statement}")
    tbd = srs_data.get("tbd_list") or []
    tbd_lines = [f"- TBD: {item.get('question') if isinstance(item, dict) else item}" for item in tbd]

    plan_lines = []
    for key in ("pages", "entities", "apis", "integrations"):
        values = plan.get(key) or []
        if values:
            plan_lines.append(f"- {key}: {', '.join(str(v) for v in values[:20])}")

    prompt_sections = []
    for group in sorted(prompt_groups, key=lambda g: g.group_number):
        if group.status != "approved":
            continue
        try:
            group_content = json.loads(group.content_json or "{}")
        except ValueError:
            group_content = {}
        body = str(group_content.get("prompt_text") or group.content_json or "")
        prompt_sections.append(f"### Approved prompt group {group.group_number}: {group.title}\n{compact_text(body, 3000)}")

    context = "\n\n".join(
        section
        for section in [
            f"# Project\n{project.name}\n{project.description or ''}",
            f"# Approved baseline v{baseline.version}",
            "# Functional requirements (SRS)\n" + ("\n".join(fr_lines) or "- No explicit FRs; derive from the baseline."),
            "# Open TBDs (do not invent answers)\n" + ("\n".join(tbd_lines) or "- None recorded."),
            "# Build plan\n" + ("\n".join(plan_lines) or "- No plan detail recorded."),
            "\n\n".join(prompt_sections),
        ]
        if section.strip()
    )
    return compact_text(context, max_chars)


FRONTEND_BUNDLE = ("public/index.html", "public/styles.css", "public/app.js")
BACKEND_BUNDLE = ("server.js", "lib/app.js")


def _ensure_frontend_links(files: dict[str, str]) -> dict[str, str]:
    """Guarantee every generated HTML page links styles.css and app.js when present."""
    import re as _re

    out = dict(files)
    has_css = "public/styles.css" in out
    has_js = "public/app.js" in out
    if not (has_css or has_js):
        return out
    for path, content in list(out.items()):
        if not (path.startswith("public/") and path.endswith(".html")):
            continue
        html_text = content
        if has_css and not _re.search(r"<link[^>]+styles\.css", html_text, _re.IGNORECASE):
            if "</head>" in html_text.lower():
                html_text = _re.sub(
                    r"</head>",
                    '  <link rel="stylesheet" href="styles.css">\n</head>',
                    html_text,
                    count=1,
                    flags=_re.IGNORECASE,
                )
        if has_js and not _re.search(r"<script[^>]+src=['\"][^'\"]*app\.js", html_text, _re.IGNORECASE):
            if "</body>" in html_text.lower():
                html_text = _re.sub(
                    r"</body>",
                    '  <script src="app.js"></script>\n</body>',
                    html_text,
                    count=1,
                    flags=_re.IGNORECASE,
                )
            else:
                html_text = html_text + '\n<script src="app.js"></script>\n'
        out[path] = html_text
    return out


def _base_template_files(fallback_files: dict[str, str], generated: dict[str, str]) -> dict[str, str]:
    """Merge generated files over the template so required files always exist.

    Frontend assets (HTML, CSS, JS) share class names, DOM IDs, and API routes
    with ``server.js`` / ``lib/app.js``. If an LLM output was partial/truncated
    and only included a subset of ``FRONTEND_BUNDLE``, drop those partial
    frontend files AND keep the cohesive fallback backend bundle so every
    button (Add / Complete / Delete) matches its API routes with zero 404s.
    """
    filtered = dict(generated)
    present_frontend = [p for p in FRONTEND_BUNDLE if p in filtered]
    if 0 < len(present_frontend) < len(FRONTEND_BUNDLE):
        for p in present_frontend:
            filtered.pop(p, None)
        for p in BACKEND_BUNDLE:
            filtered.pop(p, None)
    merged, _changes = merge_file_sets(fallback_files, filtered)
    return _ensure_frontend_links(merged)


def generate_project_files(
    db: Session,
    project: models.Project,
    baseline: models.ProjectBaseline,
    srs: models.SrsDocument | None,
    plan: dict[str, Any],
    prompt_groups: list[models.PromptGroup],
    fallback_files: dict[str, str],
) -> dict[str, Any] | None:
    """Generate a project with the routed LLM, or return None when unavailable."""
    if not llm_available(db):
        return None
    context = build_generation_context(project, baseline, srs, plan, prompt_groups)
    prompt = (
        f"{context}\n\n# Task\nGenerate the complete project now. Every confirmed functional requirement "
        "must map to real code. Use only the supported zero-dependency Node.js runtime. "
        "Keep every file concise, clean, and complete so no file block is ever truncated. "
        "OUTPUT ORDER (critical): emit `public/index.html`, `public/styles.css`, `public/app.js`, "
        "`lib/app.js`, and `server.js` FIRST, then `package.json`, `data/db.json`, `tests/app.test.js`, "
        "`project.config.json`, `.env.example`, `README.md`, and `srs_traceability.json`. "
        "Generate `public/index.html`, `public/styles.css`, and `public/app.js` together as a cohesive, "
        "aesthetically aligned bundle whose CSS selectors and DOM IDs match exactly."
    )
    result = provider_service.generate_for_task(
        db, "initial_scaffold", SCAFFOLD_SYSTEM_PROMPT, prompt, max_tokens=24000
    )
    if not result.ok:
        return {
            "ok": False,
            "error": result.error or "Provider generation failed",
            "provider": result.provider,
            "model": result.model,
            "files": {},
            "meta": result.meta,
        }
    parsed = parse_file_blocks(result.text or "")
    generated = {item.path: item.content for item in parsed.files}

    # If the model wrote part of FRONTEND_BUNDLE (e.g. HTML + CSS) but ran out of
    # tokens before closing public/app.js, do ONE targeted completion call so the
    # entire custom app is preserved instead of silently reverting to the CRUD template.
    missing_frontend = [p for p in FRONTEND_BUNDLE if p not in generated]
    if 0 < len(missing_frontend) < len(FRONTEND_BUNDLE):
        existing_fe = "\n\n".join(
            f'<file path="{p}">\n{compact_text(generated[p], 8000)}\n</file>'
            for p in FRONTEND_BUNDLE
            if p in generated
        )
        completion_prompt = (
            f"Project: {project.name}\n{project.description or ''}\n\n"
            f"You already generated these frontend file(s):\n{existing_fe}\n\n"
            f"Now output ONLY the missing file(s): {', '.join(missing_frontend)}. "
            "Wrap each in <file path=\"...\">...</file>. Every DOM ID, class name, event handler, "
            "and interactive feature must match the HTML/CSS above exactly and work cleanly in the browser."
        )
        retry_res = provider_service.generate_for_task(
            db, "initial_scaffold", SCAFFOLD_SYSTEM_PROMPT, completion_prompt, max_tokens=8000
        )
        if retry_res.ok:
            retry_parsed = parse_file_blocks(retry_res.text or "")
            for item in retry_parsed.files:
                if item.path in missing_frontend and item.content.strip():
                    generated[item.path] = item.content

    if not generated:
        return {
            "ok": False,
            "error": "The model returned no attributable <file path=...> blocks",
            "provider": result.provider,
            "model": result.model,
            "files": {},
            "raw_chars": len(result.text or ""),
            "meta": result.meta,
        }
    files = _base_template_files(fallback_files, generated)
    validation = validate_files(files, required=REQUIRED_FILES)
    return {
        "ok": validation.ok,
        "error": "" if validation.ok else "; ".join(validation.errors[:5]),
        "provider": result.provider,
        "model": result.model,
        "files": files,
        "generated_paths": sorted(generated),
        "validation": validation.as_dict(),
        "raw_chars": len(result.text or ""),
        "ignored_blocks": parsed.ignored_blocks,
        "deduplicated": parsed.deduplicated,
        "meta": result.meta,
    }
