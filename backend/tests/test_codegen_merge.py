"""Tests for the merged ASpark-inspired codegen engine and provider routing."""

from __future__ import annotations

import json

import pytest
from pydantic import BaseModel

from app.services import codegen
from app.services.codegen.merger import merge_file_sets
from app.services.codegen.parser import normalize_path, parse_file_blocks
from app.services.codegen.validator import safe_project_path, validate_files


# ---------------------------------------------------------------------------
# Parser
# ---------------------------------------------------------------------------

def test_parser_reads_xml_file_blocks():
    raw = 'Intro\n<file path="server.js">\nconsole.log(1)\n</file>\n<file path="./lib/app.js">\nmodule.exports = {}\n</file>'
    result = parse_file_blocks(raw)
    files = {item.path: item.content for item in result.files}
    assert files == {"server.js": "console.log(1)\n", "lib/app.js": "module.exports = {}\n"}
    assert all(item.source_format == "xml" for item in result.files)


def test_parser_falls_back_to_attributed_markdown_fences():
    raw = "```js:src/app.js\nconsole.log('a')\n```\n```css\nbody {}\n```"
    result = parse_file_blocks(raw)
    assert [item.path for item in result.files] == ["src/app.js"]
    assert result.ignored_blocks == 1  # the css fence has no path


def test_parser_deduplicates_last_version_wins():
    raw = '<file path="a.js">old</file><file path="a.js">new</file>'
    result = parse_file_blocks(raw)
    assert len(result.files) == 1
    assert result.files[0].content == "new"
    assert result.deduplicated == 1


def test_normalize_path_strips_prefixes_and_backslashes():
    assert normalize_path("./src\\components/App.tsx") == "src/components/App.tsx"
    assert normalize_path("/public/app.js") == "public/app.js"


# ---------------------------------------------------------------------------
# Validator
# ---------------------------------------------------------------------------

def test_safe_project_path_rejects_traversal_and_absolute_paths():
    for bad in ["../secret.txt", "/etc/passwd", "C:/windows/system32", "a/../../b", ""]:
        with pytest.raises(ValueError):
            safe_project_path(bad)


def test_validator_reports_empty_invalid_json_and_missing_required():
    report = validate_files(
        {"package.json": "{not json", "server.js": "   ", "ok.js": "module.exports = 1;"},
        required=("README.md",),
    )
    assert not report.ok
    joined = " ".join(report.errors)
    assert "Invalid JSON in package.json" in joined
    assert "Empty file content: server.js" in joined
    assert "Required file missing: README.md" in joined


def test_validator_accepts_a_clean_set_and_warns_on_unresolved_import():
    report = validate_files({"server.js": "require('./lib/app')\n", "lib/app.js": "module.exports = {}"})
    assert report.ok
    report2 = validate_files({"server.js": "require('./lib/missing')\n"})
    assert any("Unresolved local import" in warning for warning in report2.warnings)


def test_validator_rejects_duplicate_default_exports():
    report = validate_files({"a.js": "export default 1;\nexport default 2;\n"})
    assert not report.ok


# ---------------------------------------------------------------------------
# Merger
# ---------------------------------------------------------------------------

def test_merger_records_create_update_and_skip():
    merged, changes = merge_file_sets({"a.js": "one\n", "b.js": "same"}, {"a.js": "one\ntwo\n", "b.js": "same", "c.js": "new"})
    actions = {change.path: change.action for change in changes}
    assert actions == {"a.js": "update", "b.js": "skip", "c.js": "create"}
    assert merged["a.js"] == "one\ntwo\n"
    update = next(change for change in changes if change.path == "a.js")
    assert update.added == 1 and update.removed == 0


# ---------------------------------------------------------------------------
# Repair
# ---------------------------------------------------------------------------

class _FakeResult:
    def __init__(self, text: str) -> None:
        self.text = text
        self.ok = True
        self.error = ""
        self.provider = "fake"
        self.model = "fake-model"
        self.structured = None


def test_diagnostics_include_validation_and_test_output():
    text = codegen.build_diagnostics(
        validation={"checks": [{"name": "node --check server.js", "ok": False, "exit_code": 1, "stderr": "SyntaxError: x", "stdout": ""}]},
        tests={"ok": False, "command": "npm test", "exit_code": 1, "stdout": "1 failing", "stderr": ""},
    )
    assert "node --check server.js" in text
    assert "SyntaxError: x" in text
    assert "1 failing" in text


def test_repair_once_parses_patches_and_rejects_unsafe_paths(monkeypatch):
    from app.services import provider_service
    from app.services.codegen import repair as repair_module

    monkeypatch.setattr(repair_module, "llm_available", lambda db: True)
    monkeypatch.setattr(
        provider_service, "generate_for_task",
        lambda *a, **k: _FakeResult('<file path="server.js">fixed</file><file path="../evil.js">x</file>'),
    )
    patch = repair_module.repair_once(object(), {"server.js": "broken"}, "SyntaxError")
    assert patch is not None and patch["ok"]
    assert patch["patches"] == {"server.js": "fixed"}
    assert patch["rejected_paths"] == ["../evil.js"]


def test_repair_once_returns_none_without_diagnostics():
    assert codegen.repair_once(object(), {"a.js": "x"}, "   ") is None


# ---------------------------------------------------------------------------
# Generator
# ---------------------------------------------------------------------------

class _Req(BaseModel):
    value: int


def test_llm_unavailable_in_deterministic_test_environment():
    assert codegen.llm_available(object()) is False


def test_generate_project_files_returns_none_when_unavailable():
    assert codegen.generate_project_files(object(), None, None, None, {}, [], {}) is None


def test_call_llm_routes_through_provider_layer_when_db_given(monkeypatch):
    from app.services import llm_gateway, provider_service

    class _Settings:
        llm_provider = "ollama"
        llm_model = "test-model"
        model_version = "test"
        prompt_version = "v2"
        llm_base_url = ""
        llm_api_key = ""

    class _Structured:
        ok = True
        error = ""
        provider = "ollama"
        model = "routed-model"
        structured = {"value": 7}
        text = ""

    monkeypatch.setattr(llm_gateway, "get_settings", lambda: _Settings())
    monkeypatch.setattr(provider_service, "generate_for_task", lambda *a, **k: _Structured())
    result = llm_gateway.call_llm("system", "user", _Req, db=object())
    assert result is not None and result.value == 7
    assert llm_gateway._LAST_CALL_META["model"] == "routed-model"


def test_call_llm_returns_none_when_provider_disabled(monkeypatch):
    from app.services import llm_gateway

    class _Settings:
        llm_provider = "none"
        llm_model = ""
        model_version = ""
        prompt_version = ""
        llm_base_url = ""
        llm_api_key = ""

    monkeypatch.setattr(llm_gateway, "get_settings", lambda: _Settings())
    assert llm_gateway.call_llm("s", "u", _Req) is None


# ---------------------------------------------------------------------------
# App builder integration helpers
# ---------------------------------------------------------------------------

def test_app_builder_validation_covers_all_generated_js(tmp_path):
    from app.services.app_builder import _validate_generated_project

    (tmp_path / "server.js").write_text("const x = 1;\n", encoding="utf-8")
    (tmp_path / "public").mkdir()
    (tmp_path / "public" / "app.js").write_text("console.log('ok')\n", encoding="utf-8")
    (tmp_path / "data").mkdir()
    (tmp_path / "data" / "db.json").write_text(json.dumps({"items": []}), encoding="utf-8")
    result = _validate_generated_project(tmp_path)
    assert result["ok"], result
    assert {check["name"] for check in result["checks"]} >= {"node --check server.js", "node --check public/app.js", "json parse data/db.json"}


def test_app_builder_validation_fails_on_bad_syntax(tmp_path):
    from app.services.app_builder import _validate_generated_project

    (tmp_path / "broken.js").write_text("function ( {\n", encoding="utf-8")
    result = _validate_generated_project(tmp_path)
    assert not result["ok"]
