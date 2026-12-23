"""Merge generated files into an existing file set with change records.

Independent Python implementation of the merge semantics in ASpark's
``lib/code-gen/file-merger.ts`` (MIT-licensed design reference): last write
wins per path, unchanged content is skipped, and every change is recorded
with create/update/skip plus real line statistics computed with
``difflib`` instead of a set-based approximation.
"""

from __future__ import annotations

import difflib
from dataclasses import dataclass


@dataclass
class FileChange:
    path: str
    action: str  # create | update | skip
    old_lines: int = 0
    new_lines: int = 0
    added: int = 0
    removed: int = 0

    def as_dict(self) -> dict[str, object]:
        return {
            "path": self.path,
            "action": self.action,
            "old_lines": self.old_lines,
            "new_lines": self.new_lines,
            "added": self.added,
            "removed": self.removed,
        }


def _line_stats(old: str, new: str) -> tuple[int, int]:
    old_lines = old.splitlines()
    new_lines = new.splitlines()
    matcher = difflib.SequenceMatcher(a=old_lines, b=new_lines, autojunk=False)
    added = removed = 0
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag in {"replace", "delete"}:
            removed += i2 - i1
        if tag in {"replace", "insert"}:
            added += j2 - j1
    return added, removed


def merge_file_sets(existing: dict[str, str], incoming: dict[str, str]) -> tuple[dict[str, str], list[FileChange]]:
    """Return the merged file map and one change record per incoming path."""
    merged = dict(existing)
    changes: list[FileChange] = []
    for path, content in incoming.items():
        old = merged.get(path)
        if old is None:
            merged[path] = content
            changes.append(
                FileChange(path=path, action="create", new_lines=len(content.splitlines()))
            )
        elif old == content:
            changes.append(
                FileChange(path=path, action="skip", old_lines=len(old.splitlines()), new_lines=len(content.splitlines()))
            )
        else:
            added, removed = _line_stats(old, content)
            merged[path] = content
            changes.append(
                FileChange(
                    path=path,
                    action="update",
                    old_lines=len(old.splitlines()),
                    new_lines=len(content.splitlines()),
                    added=added,
                    removed=removed,
                )
            )
    return merged, changes
