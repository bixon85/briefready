"""Chat-driven incremental edits over an existing generated project.

This is BriefReady's equivalent of ASpark's Chat panel + ``/api/generate`` in
iterate mode (MIT-licensed design reference; independent implementation).
A user instruction is turned into a set of complete replacement files, which
are validated before they can be persisted as new file versions.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.services import provider_service
from app.services.codegen.generator import llm_available
from app.services.codegen.parser import parse_file_blocks
from app.services.codegen.repair import select_context_files
from app.services.codegen.validator import safe_project_path

EDIT_SYSTEM_PROMPT = """You are BriefReady's incremental code editor. You change an existing generated project according to one user instruction.

RULES
- Return only <file path="relative/path">complete updated file content</file> blocks for files you change.
- Every returned file must be complete, not a diff or a fragment.
- Do not delete files. Do not rename files unless the instruction explicitly asks.
- Keep the project zero-dependency (Node.js built-ins only) and keep `npm test` working.
- Preserve existing behaviour that the instruction does not ask to change.
- Never add secrets, dependency installs or shell execution of request input.
"""


def edit_files(
    db: Session,
    files: dict[str, str],
    instruction: str,
    max_tokens: int = 6000,
) -> dict[str, Any] | None:
    """Apply one chat instruction; returns validated candidate patches or None."""
    instruction = (instruction or "").strip()
    if not instruction or not llm_available(db):
        return None
    context_files = select_context_files(files, instruction)
    file_blocks = "\n".join(
        f'<file path="{path}">\n{content}\n</file>' for path, content in context_files.items()
    )
    prompt = (
        "# Requested change\n"
        f"{instruction}\n\n"
        "# Current project files (may be truncated)\n"
        f"{file_blocks}\n\n"
        "# Task\nReturn the complete updated files that implement the requested change."
    )
    result = provider_service.generate_for_task(db, "incremental_edit", EDIT_SYSTEM_PROMPT, prompt, max_tokens=max_tokens)
    if not result.ok:
        return {
            "ok": False, "error": result.error, "provider": result.provider,
            "model": result.model, "patches": {}, "rejected_paths": [],
        }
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
        "error": "" if patches else "The model returned no valid file patches",
        "provider": result.provider,
        "model": result.model,
        "patches": patches,
        "rejected_paths": rejected,
        "raw_chars": len(result.text or ""),
    }
