"""Application code generation engine.

Design reference: ASpark's ``lib/code-gen`` and ``lib/llm`` modules
(https://github.com/ASparkCoding/ASpark), reimplemented for BriefReady's
Python/FastAPI backend. No ASpark source file is copied verbatim; the
algorithms (XML/fence parsing, path containment, deterministic validation,
bounded repair) are independent Python implementations.
"""

from app.services.codegen.editor import edit_files
from app.services.codegen.generator import generate_project_files, llm_available
from app.services.codegen.merger import merge_file_sets
from app.services.codegen.parser import parse_file_blocks
from app.services.codegen.repair import build_diagnostics, repair_once
from app.services.codegen.validator import safe_project_path, validate_files

__all__ = [
    "build_diagnostics",
    "edit_files",
    "generate_project_files",
    "llm_available",
    "merge_file_sets",
    "parse_file_blocks",
    "repair_once",
    "safe_project_path",
    "validate_files",
]
