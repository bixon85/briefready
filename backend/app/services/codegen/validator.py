"""Deterministic validation for generated project files.

Merged design from ASpark's ``validator.ts``, ``compile-checker.ts`` and
``post-gen-validator.ts`` (MIT-licensed design reference), reduced to checks
that are meaningful and testable for BriefReady's supported generated stack.

Every check is deterministic: no LLM is involved, so a validation failure can
be trusted as a real failure.
"""

from __future__ import annotations

import json
import re
from pathlib import PurePosixPath
from typing import Iterable

from pydantic import BaseModel

_JS_SUFFIXES = {".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx"}
_RELATIVE_IMPORT_RE = re.compile(
    r"""(?:require\(\s*|from\s+|import\s*\(\s*)['"]((?:\.{1,2}/)[^'"]+)['"]"""
)
_RESOLVE_SUFFIXES = ("", ".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".json", "/index.js", "/index.ts")


def safe_project_path(path: str) -> str:
    """Return a normalised relative path or raise ``ValueError``.

    This is the single containment rule used before any generated file is
    written to disk or persisted: no absolute paths, no drive letters, no
    ``..`` segments.
    """
    raw = (path or "").replace("\\", "/").strip()
    if not raw:
        raise ValueError("Unsafe generated file path: empty path")
    pure = PurePosixPath(raw)
    if pure.is_absolute() or (len(raw) > 1 and raw[1] == ":"):
        raise ValueError(f"Unsafe generated file path: {path}")
    if any(part in {"", ".", ".."} for part in pure.parts):
        raise ValueError(f"Unsafe generated file path: {path}")
    return pure.as_posix()


def _import_targets_exist(path: str, content: str, all_paths: set[str]) -> list[str]:
    unresolved: list[str] = []
    base = PurePosixPath(path).parent
    for match in _RELATIVE_IMPORT_RE.finditer(content or ""):
        spec = match.group(1)
        joined = (base / spec).as_posix()
        candidates = [f"{joined}{suffix}" for suffix in _RESOLVE_SUFFIXES]
        if not any(candidate in all_paths for candidate in candidates):
            unresolved.append(spec)
    return unresolved


class ValidationReport(BaseModel):
    ok: bool = True
    errors: list[str] = []
    warnings: list[str] = []
    checked_files: int = 0

    def as_dict(self) -> dict[str, object]:
        return self.model_dump()


def validate_files(files: dict[str, str], required: Iterable[str] = ()) -> ValidationReport:
    """Validate a generated file set before it is persisted or executed."""
    errors: list[str] = []
    warnings: list[str] = []
    normalised: dict[str, str] = {}

    for raw_path, content in files.items():
        try:
            path = safe_project_path(raw_path)
        except ValueError as exc:
            errors.append(str(exc))
            continue
        lowered = path.lower()
        if lowered in normalised:
            errors.append(f"Duplicate path (case-insensitive): {path}")
            continue
        normalised[lowered] = path
        text = content if isinstance(content, str) else str(content)
        if not text.strip():
            errors.append(f"Empty file content: {path}")
        if "\x00" in text:
            errors.append(f"Binary content is not allowed in a generated source file: {path}")
        suffix = PurePosixPath(path).suffix.lower()
        if suffix == ".json":
            try:
                json.loads(text)
            except ValueError as exc:
                errors.append(f"Invalid JSON in {path}: {exc}")
        if suffix in _JS_SUFFIXES and text.count("export default") > 1:
            errors.append(f"Multiple default exports in {path}")

    canonical = set(normalised.values())

    for path in canonical:
        suffix = PurePosixPath(path).suffix.lower()
        if suffix in _JS_SUFFIXES:
            for spec in _import_targets_exist(path, files[path], canonical)[:5]:
                warnings.append(f"Unresolved local import {spec!r} referenced from {path}")

    package = files.get("package.json", "")
    if package:
        try:
            parsed = json.loads(package)
            if not parsed.get("name"):
                warnings.append("package.json has no name field")
            scripts = parsed.get("scripts") or {}
            if "test" not in scripts:
                warnings.append("package.json has no test script; generated tests cannot run")
        except ValueError:
            pass  # already reported as invalid JSON

    for path in required:
        if path not in canonical:
            errors.append(f"Required file missing: {path}")

    return ValidationReport(ok=not errors, errors=errors, warnings=warnings, checked_files=len(canonical))
