"""Parse model output into project files.

The primary format is explicit XML file blocks::

    <file path="server.js">
    ...
    </file>

Markdown code fences are accepted as a fallback when the fence header names a
path (`````ts:src/App.tsx``, `````ts src/App.tsx``, `````src/App.tsx``).
Parsing is deliberately strict about attribution: a fence without a path is
ignored rather than guessed, because guessing would silently place code in the
wrong file.

Independent Python implementation of the algorithm described in ASpark's
``lib/code-gen/parser.ts`` (MIT-licensed design reference).
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import PurePosixPath

FILE_BLOCK_RE = re.compile(r'<file\s+path="([^"]+)"\s*>\n?([\s\S]*?)</file>', re.IGNORECASE)
FENCE_RE = re.compile(r"```([^\n`]*)\n([\s\S]*?)```")

KNOWN_EXTENSIONS = {
    ".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".json", ".html", ".htm",
    ".css", ".scss", ".md", ".py", ".sql", ".txt", ".env", ".yml", ".yaml",
    ".toml", ".ini", ".sh", ".xml", ".svg", ".gitignore",
}


@dataclass
class ParsedFile:
    path: str
    content: str
    source_format: str = "xml"  # xml | fence
    duplicates: int = 0


@dataclass
class ParseResult:
    files: list[ParsedFile] = field(default_factory=list)
    ignored_blocks: int = 0
    deduplicated: int = 0

    def as_dict(self) -> dict[str, object]:
        return {
            "files": [f.path for f in self.files],
            "ignored_blocks": self.ignored_blocks,
            "deduplicated": self.deduplicated,
        }


def normalize_path(path: str) -> str:
    """Normalise a model-provided path into a clean POSIX relative path."""
    cleaned = path.strip().replace("\\", "/")
    while cleaned.startswith("./") or cleaned.startswith("/"):
        cleaned = cleaned[2:] if cleaned.startswith("./") else cleaned[1:]
    parts = [part for part in cleaned.split("/") if part not in {"", "."}]
    return "/".join(parts)


def _has_known_extension(path: str) -> bool:
    suffix = PurePosixPath(path).suffix.lower()
    if suffix:
        return suffix in KNOWN_EXTENSIONS
    return PurePosixPath(path).name in {".gitignore", ".env", "Dockerfile"}


def _path_from_fence_header(header: str) -> str:
    """Extract an attributed path from a fence info string, or ''."""
    header = header.strip()
    if not header:
        return ""
    if ":" in header:
        candidate = header.split(":", 1)[1].strip()
        return candidate if candidate and _looks_like_path(candidate) else ""
    tokens = header.split()
    if len(tokens) >= 2 and _looks_like_path(tokens[-1]):
        return tokens[-1]
    if len(tokens) == 1 and _looks_like_path(tokens[0]):
        return tokens[0]
    return ""


def _looks_like_path(token: str) -> bool:
    token = token.strip()
    if not token or " " in token:
        return False
    if "/" in token or "\\" in token:
        return _has_known_extension(token)
    return _has_known_extension(token) and "." in token


def parse_file_blocks(raw: str) -> ParseResult:
    """Extract files from XML blocks, falling back to attributed fences."""
    result = ParseResult()
    ordered: list[ParsedFile] = []

    for match in FILE_BLOCK_RE.finditer(raw or ""):
        path = normalize_path(match.group(1))
        content = match.group(2)
        if content.startswith("\n"):
            content = content[1:]
        if not path:
            result.ignored_blocks += 1
            continue
        ordered.append(ParsedFile(path=path, content=content, source_format="xml"))

    if not ordered:
        for match in FENCE_RE.finditer(raw or ""):
            header, content = match.group(1), match.group(2)
            path = normalize_path(_path_from_fence_header(header))
            if not path:
                result.ignored_blocks += 1
                continue
            ordered.append(ParsedFile(path=path, content=content, source_format="fence"))

    # Last version of a path wins, matching how iterative model output works.
    by_path: dict[str, ParsedFile] = {}
    for item in ordered:
        if item.path in by_path:
            item.duplicates = by_path[item.path].duplicates + 1
            result.deduplicated += 1
        by_path[item.path] = item
    result.files = list(by_path.values())
    return result


def files_as_dict(raw: str) -> dict[str, str]:
    return {item.path: item.content for item in parse_file_blocks(raw).files}
