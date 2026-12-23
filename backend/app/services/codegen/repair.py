"""Bounded AI-assisted repair for generated projects.

Merged from ASpark's ``lib/prompts/fix-prompt.ts`` + ``hooks/useAutoFix.ts``
design (MIT-licensed design reference) into BriefReady's provider layer.
The repair function performs exactly one cycle; the caller re-runs validation
and tests after every patch and stops at a configured cycle limit, so a repair
can never be reported as fixed without a passing re-run.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.services import provider_service
from app.services.codegen.generator import llm_available
from app.services.codegen.parser import parse_file_blocks
from app.services.codegen.validator import safe_project_path

REPAIR_SYSTEM_PROMPT = """You are BriefReady's repair agent. You fix a generated Node.js project that failed validation or tests.

RULES
- Return only <file path="relative/path">complete corrected file content</file> blocks.
- Every returned file must be complete, not a diff or a fragment.
- Only fix the reported errors. Do not rename or delete unrelated files.
- Keep the project zero-dependency (Node.js built-ins only) and keep `npm test` working.
- If a required file is missing, add it.
- Never add secrets, network installs or shell execution of request input.
"""


def build_diagnostics(validation: dict[str, Any] | None = None, tests: dict[str, Any] | None = None, smoke: dict[str, Any] | None = None) -> str:
    """Human-readable, size-capped diagnostics from validation/test output."""
    parts: list[str] = []
    if validation:
        for check in validation.get("checks", []):
            if check.get("ok"):
                continue
            parts.append(f"[validation] {check.get('name', 'check')} exited {check.get('exit_code')}")
            stderr = (check.get("stderr") or "").strip()
            stdout = (check.get("stdout") or "").strip()
            if stderr:
                parts.append(stderr[-3000:])
            if stdout:
                parts.append(stdout[-1000:])
    if tests and not tests.get("ok"):
        parts.append(f"[tests] {tests.get('command', 'npm test')} exited {tests.get('exit_code')}")
        if (tests.get("stdout") or "").strip():
            parts.append(tests["stdout"][-4000:])
        if (tests.get("stderr") or "").strip():
            parts.append(tests["stderr"][-2000:])
    if smoke and not smoke.get("ok"):
        parts.append("[startup] node server.js did not answer GET /health")
        if (smoke.get("logs") or "").strip():
            parts.append(smoke["logs"][-4000:])
    return "\n".join(parts).strip()


def select_context_files(files: dict[str, str], diagnostics: str, max_files: int = 12, max_file_chars: int = 6000) -> dict[str, str]:
    """Prefer files named in the diagnostics, then small core files."""
    named = [path for path in files if path in diagnostics]
    core = [path for path in ("server.js", "lib/app.js", "public/app.js", "tests/app.test.js", "package.json") if path in files]
    others = sorted((p for p in files if p not in named and p not in core), key=lambda p: len(files[p]))
    selected: list[str] = []
    for path in named + core + others:
        if path not in selected:
            selected.append(path)
        if len(selected) >= max_files:
            break
    return {path: files[path][:max_file_chars] for path in selected}


def repair_once(
    db: Session,
    files: dict[str, str],
    diagnostics: str,
    max_tokens: int = 6000,
) -> dict[str, Any] | None:
    """Ask the routed model for one repair patch; return parsed patches or None."""
    if not diagnostics.strip() or not llm_available(db):
        return None
    context_files = select_context_files(files, diagnostics)
    file_blocks = "\n".join(
        f'<file path="{path}">\n{content}\n</file>' for path, content in context_files.items()
    )
    prompt = (
        "# Errors to fix\n"
        f"{diagnostics}\n\n"
        "# Current project files (may be truncated)\n"
        f"{file_blocks}\n\n"
        "# Task\nReturn the corrected complete files that fix the errors."
    )
    result = provider_service.generate_for_task(db, "auto_fix", REPAIR_SYSTEM_PROMPT, prompt, max_tokens=max_tokens)
    if not result.ok:
        return {"ok": False, "error": result.error, "provider": result.provider, "model": result.model, "patches": {}}
    parsed = parse_file_blocks(result.text or "")
    patches: dict[str, str] = {}
    rejected: list[str] = []
    for item in parsed.files:
        try:
            path = safe_project_path(item.path)
        except ValueError:
            rejected.append(item.path)
            continue
        if not item.content.strip():
            rejected.append(item.path)
            continue
        patches[path] = item.content
    return {
        "ok": bool(patches),
        "error": "" if patches else "No valid repair patches were returned",
        "provider": result.provider,
        "model": result.model,
        "patches": patches,
        "rejected_paths": rejected,
        "raw_chars": len(result.text or ""),
    }
