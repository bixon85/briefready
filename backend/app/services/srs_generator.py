"""SRS document generation, validation, editing, approval and PDF export.

The generator is deterministic and baseline-driven.  It never invents measured
targets: missing information becomes a synchronized TBD item instead.
"""

from __future__ import annotations

import io
import json
import re
from typing import Any
from xml.sax.saxutils import escape

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app import models
from app.services import project_service as ps

REQUIRED_SECTIONS = [
    ("cover", "Cover Page"),
    ("toc", "Table of Contents"),
    ("revision_history", "Revision History"),
    ("1.1", "1.1 Purpose"),
    ("1.2", "1.2 Document Conventions"),
    ("1.3", "1.3 Intended Audience and Reading Suggestions"),
    ("1.4", "1.4 Product Scope"),
    ("1.5", "1.5 References"),
    ("2.1", "2.1 Product Perspective"),
    ("2.2", "2.2 Product Functions"),
    ("2.3", "2.3 User Classes and Characteristics"),
    ("2.4", "2.4 Operating Environment"),
    ("2.5", "2.5 Design and Implementation Constraints"),
    ("2.6", "2.6 User Documentation"),
    ("2.7", "2.7 Assumptions and Dependencies"),
    ("3.1", "3.1 User Interfaces"),
    ("3.2", "3.2 Hardware Interfaces"),
    ("3.3", "3.3 Software Interfaces"),
    ("3.4", "3.4 Communications Interfaces"),
    ("4", "4. System Features"),
    ("5.1", "5.1 Performance Requirements"),
    ("5.2", "5.2 Safety Requirements"),
    ("5.3", "5.3 Security Requirements"),
    ("5.4", "5.4 Software Quality Attributes"),
    ("5.5", "5.5 Business Rules"),
    ("6", "6. Other Requirements"),
    ("Appendix A", "Appendix A: Glossary"),
    ("Appendix B", "Appendix B: Analysis Models"),
    ("Appendix C", "Appendix C: To Be Determined List"),
]

SECTION_KEYWORDS = {
    "AUTH": ("login", "sign in", "sign up", "register", "account", "password", "authentication", "authorization"),
    "PAY": ("payment", "checkout", "cart", "billing", "invoice", "refund", "order"),
    "MEDIA": ("upload", "video", "image", "photo", "file", "attachment", "media", "audio"),
    "SEARCH": ("search", "filter", "sort", "browse", "catalog", "catalogue", "listing"),
    "NOTIF": ("notification", "alert", "email", "sms", "reminder", "push"),
    "REPORT": ("report", "dashboard", "analytics", "chart", "export", "statistics"),
    "ADMIN": ("admin", "manage", "management", "approve", "role", "permission"),
    "DATA": ("profile", "record", "data", "database", "history", "tracking", "progress"),
}


def _now() -> str:
    return ps.now()


def _category(statement: str) -> str:
    lower = statement.lower()
    for cat, words in SECTION_KEYWORDS.items():
        if any(word in lower for word in words):
            return cat
    return "GEN"


def _text(value: Any) -> str:
    return str(value or "").strip()


def _actor_from(statement: str) -> str | None:
    lower = statement.lower()
    for actor in ("customer", "admin", "administrator", "teacher", "student", "driver", "restaurant", "client", "manager", "user", "member", "patient", "farmer"):
        if actor in lower:
            return actor.capitalize()
    return None


def _find_acceptance(req: dict[str, Any], all_reqs: list[dict[str, Any]]) -> str | None:
    rid = str(req.get("id") or "")
    for other in all_reqs:
        if other.get("type") != "acceptance_criterion":
            continue
        statement = _text(other.get("statement"))
        if not statement:
            continue
        if rid and rid in json.dumps(other):
            return statement
    return None


def build_srs_content(
    project: models.Project,
    baseline: models.ProjectBaseline,
    version: int,
    provider: str = "deterministic",
    model: str = "deterministic-v1",
) -> dict[str, Any]:
    try:
        snapshot = json.loads(baseline.snapshot_json or "{}")
    except ValueError:
        snapshot = {}
    reqs: list[dict[str, Any]] = list(snapshot.get("requirements") or [])
    findings: list[dict[str, Any]] = list(snapshot.get("findings") or [])
    answers: list[dict[str, Any]] = list(snapshot.get("answers") or [])
    plan: dict[str, Any] = snapshot.get("plan") or {}
    original = snapshot.get("original_request") or {}
    project_info = snapshot.get("project") or {}
    project_name = _text(project_info.get("name") or project.name or "Untitled project")
    description = _text(project_info.get("description") or original.get("original_text") or "")
    today = _now()[:10]

    tbd_items: list[dict[str, Any]] = []
    tbd_index: dict[str, str] = {}

    def add_tbd(question: str, section: str, source: str = "baseline") -> str:
        key = f"{question.strip().lower()}||{section}"
        if key in tbd_index:
            return tbd_index[key]
        tbd_id = f"TBD-{len(tbd_items) + 1:03d}"
        tbd_index[key] = tbd_id
        tbd_items.append({
            "id": tbd_id, "question": question.strip(), "section": section,
            "source": source, "status": "OPEN", "impact": "Requires client or owner confirmation before it becomes scope.",
        })
        return tbd_id

    sections: list[dict[str, Any]] = []

    def add_section(sid: str, number: str, title: str, status: str, blocks: list[dict[str, Any]]) -> None:
        sections.append({"id": sid, "number": number, "title": title, "status": status, "blocks": blocks})

    # Cover and front matter -------------------------------------------------
    add_section("cover", "", "Cover Page", "CONFIRMED", [
        {"type": "paragraph", "text": f"Software Requirements Specification for {project_name}", "status": "CONFIRMED"},
        {"type": "table", "headers": ["Field", "Value"], "rows": [
            ["Document", "Software Requirements Specification (SRS)"],
            ["Project", project_name],
            ["Version", f"{version}.0"],
            ["Date", today],
            ["Source baseline", f"v{baseline.version} (approved {baseline.approved_at})"],
            ["Approved by", baseline.approved_by],
            ["Status", "DRAFT"],
        ]},
    ])
    add_section("toc", "", "Table of Contents", "CONFIRMED", [
        {"type": "table", "headers": ["Section", "Title"], "rows": []},
    ])
    add_section("revision_history", "", "Revision History", "CONFIRMED", [
        {"type": "table", "headers": ["Name", "Date", "Reason For Changes", "Version"], "rows": [
            [baseline.approved_by, today, f"Generated from approved baseline v{baseline.version}", f"{version}.0"],
        ]},
    ])

    # 1 Introduction ---------------------------------------------------------
    add_section("1.1", "1.1", "1.1 Purpose", "CONFIRMED", [
        {"type": "paragraph", "text": f"This document specifies the requirements for {project_name}. It is derived only from the approved project baseline v{baseline.version} and the original client request.", "status": "CONFIRMED"},
    ])
    add_section("1.2", "1.2", "1.2 Document Conventions", "CONFIRMED", [
        {"type": "paragraph", "text": "Requirement statements use 'shall' for mandatory behaviour. Every item carries a status: CLIENT_CONFIRMED (stated by the client), CONFIRMED (validated against an exact source quote), PROPOSED (team/AI recommendation awaiting approval), TBD (unresolved, tracked in Appendix C) or NOT_APPLICABLE. Functional requirements use stable IDs of the form FR-<CATEGORY>-<NNN>; TBD items use TBD-NNN and are cross-referenced from the section that needs them. Priorities are High, Medium or Low and are inherited by sub-items unless stated otherwise.", "status": "CONFIRMED"},
    ])
    add_section("1.3", "1.3", "1.3 Intended Audience and Reading Suggestions", "CONFIRMED", [
        {"type": "paragraph", "text": "This SRS is written for project owners and business stakeholders (Sections 1 and 2), developers and architects (Sections 3 and 4), testers and QA engineers (Section 4 and Appendix B), and operations/security reviewers (Section 5). Readers new to the project should read Section 1, then Section 2, then the feature requirements in Section 4. Appendix C lists every unresolved item and should be checked before implementation planning.", "status": "CONFIRMED"},
    ])
    add_section("1.4", "1.4", "1.4 Product Scope", "CONFIRMED" if description else "TBD", [
        {"type": "paragraph", "text": description or f"Scope description unavailable ({add_tbd('What is the project scope?', '1.4')}).", "status": "CONFIRMED" if description else "TBD"},
    ])
    add_section("1.5", "1.5", "1.5 References", "CONFIRMED", [
        {"type": "table", "headers": ["Reference", "Description"], "rows": [
            [f"Baseline v{baseline.version}", f"Approved project baseline ({baseline.id})"],
            ["Original request", f"Request {original.get('request_id') or project.request_id or 'n/a'} — immutable source text"],
        ]},
    ])

    # 2 Overall description --------------------------------------------------
    add_section("2.1", "2.1", "2.1 Product Perspective", "PROPOSED" if project_info.get("project_type") else "TBD", [
        {"type": "paragraph", "text": f"{project_name} is a {_text(project_info.get('project_type')) or 'software'} project. {description}".strip(), "status": "PROPOSED" if project_info.get("project_type") else "TBD"},
    ])
    feature_reqs = [r for r in reqs if _text(r.get("statement")) and str(r.get("type")) in {"feature", "deliverable", "project_type"}]
    add_section("2.2", "2.2", "2.2 Product Functions", "CONFIRMED" if feature_reqs else "TBD", [
        {"type": "list", "items": [
            {"text": f"{_text(r.get('statement'))} ({'confirmed' if r.get('status') == 'confirmed' and not r.get('conflict_flag') else 'TBD'})",
             "status": "CONFIRMED" if r.get("status") == "confirmed" and not r.get("conflict_flag") else "TBD"}
            for r in feature_reqs
        ] or [{"text": f"No product functions are confirmed ({add_tbd('Which product functions are in scope?', '2.2')}).", "status": "TBD"}]},
    ])
    roles = snapshot.get("roles") or []
    role_rows = []
    for idx, role in enumerate(roles, 1):
        if isinstance(role, dict):
            role_rows.append([_text(role.get("name")) or f"Role {idx}", _text(role.get("description") or role.get("responsibility") or "Confirmed in client brief"), "CLIENT_CONFIRMED"])
        elif _text(role):
            role_rows.append([_text(role), "Mentioned in client brief", "CLIENT_CONFIRMED"])
    if not role_rows:
        tid = add_tbd("Which user classes/personas must the system support?", "2.3")
        role_rows.append(["TBD", f"User classes are not confirmed ({tid}).", "TBD"])
    add_section("2.3", "2.3", "2.3 User Classes and Characteristics", "CONFIRMED" if roles else "TBD", [
        {"type": "table", "headers": ["User class", "Characteristics", "Status"], "rows": role_rows},
    ])
    add_section("2.4", "2.4", "2.4 Operating Environment", "TBD", [
        {"type": "paragraph", "text": f"Operating environment is not confirmed in the baseline ({add_tbd('Which browsers, devices, operating systems and hosting environments must be supported?', '2.4')}).", "status": "TBD"},
    ])
    constraints = [r for r in reqs if str(r.get("type")) == "constraint" and _text(r.get("statement"))]
    constraint_items = [
        {"text": _text(r.get("statement")), "status": "CONFIRMED" if r.get("status") == "confirmed" and not r.get("conflict_flag") else "TBD"}
        for r in constraints
    ]
    if not constraint_items:
        constraint_items.append({"text": f"No technical constraints are confirmed ({add_tbd('What technical or business constraints apply?', '2.5')}).", "status": "TBD"})
    add_section("2.5", "2.5", "2.5 Design and Implementation Constraints", "CONFIRMED" if constraints else "TBD", [
        {"type": "list", "items": constraint_items},
    ])
    deps = snapshot.get("dependencies") or []
    assumption_items = []
    for idx, dep in enumerate(deps, 1):
        if isinstance(dep, dict):
            text = _text(dep.get("explanation") or dep.get("to_decision") or dep.get("from_requirement"))
            if text:
                assumption_items.append({"text": text, "status": "PROPOSED"})
    for answer in answers:
        q, a = _text(answer.get("question")), _text(answer.get("answer"))
        if a:
            assumption_items.append({"text": f"{q} -> {a}", "status": "CLIENT_CONFIRMED"})
    if not assumption_items:
        assumption_items.append({"text": f"No assumptions or dependencies are confirmed ({add_tbd('What assumptions and external dependencies does the project rely on?', '2.7')}).", "status": "TBD"})
    add_section("2.6", "2.6", "2.6 User Documentation", "TBD", [
        {"type": "paragraph", "text": f"User documentation deliverables are not confirmed ({add_tbd('What user documentation and training materials are required?', '2.6')}).", "status": "TBD"},
    ])
    add_section("2.7", "2.7", "2.7 Assumptions and Dependencies", "CONFIRMED" if assumption_items and any(i["status"] != "TBD" for i in assumption_items) else "TBD", [
        {"type": "list", "items": assumption_items},
    ])

    # 3 External interfaces --------------------------------------------------
    add_section("3.1", "3.1", "3.1 User Interfaces", "PROPOSED", [
        {"type": "paragraph", "text": "User-interface pages are derived from confirmed features and remain proposed until approved by the owner.", "status": "PROPOSED"},
        {"type": "list", "items": [
            {"text": f"Screen for: {_text(r.get('statement'))}", "status": "PROPOSED"} for r in feature_reqs[:12]
        ] or [{"text": "No UI requirements are confirmed.", "status": "TBD"}]},
    ])
    add_section("3.2", "3.2", "3.2 Hardware Interfaces", "TBD", [
        {"type": "paragraph", "text": f"No hardware interfaces are confirmed ({add_tbd('Are any hardware devices or sensors required?', '3.2')}).", "status": "TBD"},
    ])
    add_section("3.3", "3.3", "3.3 Software Interfaces", "TBD", [
        {"type": "paragraph", "text": f"External software integrations are not confirmed ({add_tbd('Which external services or software systems must be integrated?', '3.3')}).", "status": "TBD"},
    ])
    add_section("3.4", "3.4", "3.4 Communications Interfaces", "TBD", [
        {"type": "paragraph", "text": f"Communication protocols, APIs and notification channels are not confirmed ({add_tbd('Which communication interfaces, protocols or notification channels are required?', '3.4')}).", "status": "TBD"},
    ])

    # 4 System features and functional requirements -------------------------
    functional_requirements: list[dict[str, Any]] = []
    feature_blocks: list[dict[str, Any]] = []
    counters: dict[str, int] = {}
    acceptance_reqs = [r for r in reqs if str(r.get("type")) == "acceptance_criterion"]
    for idx, req in enumerate(feature_reqs, 1):
        statement = _text(req.get("statement"))
        if not statement:
            continue
        category = _category(statement)
        counters[category] = counters.get(category, 0) + 1
        fr_id = f"FR-{category}-{counters[category]:03d}"
        confirmed = req.get("status") == "confirmed" and not req.get("conflict_flag")
        status = "CONFIRMED" if confirmed else "TBD"
        actor = _actor_from(statement)
        actor_value = actor or f"TBD ({add_tbd(f'Who is the primary actor for: {statement}?', f'4.{idx}')})"
        acceptance = _find_acceptance(req, acceptance_reqs)
        acceptance_value = acceptance or f"TBD ({add_tbd(f'What measurable acceptance criteria apply to: {statement}?', f'4.{idx}')})"
        trigger_value = f"User or system initiates: {statement}"
        input_value = f"Inputs required to perform: {statement}"
        output_value = f"Expected observable result of: {statement}"
        pre_value = "None confirmed" if confirmed else "TBD"
        post_value = f"Requirement '{statement}' is satisfied and evidenced"
        evidence = []
        if req.get("quote"):
            evidence.append({"quote": req.get("quote"), "start_char": req.get("start_char", -1), "end_char": req.get("end_char", -1)})
        fr = {
            "id": fr_id,
            "feature": statement,
            "title": statement,
            "description": statement,
            "priority": req.get("priority") or "should",
            "actor": actor_value,
            "trigger": trigger_value,
            "input": input_value,
            "output": output_value,
            "preconditions": pre_value,
            "postconditions": post_value,
            "expected_behavior": f"The system shall support: {statement}.",
            "acceptance_criteria": acceptance_value,
            "status": status,
            "approval_state": "APPROVED_BASELINE" if confirmed else "PENDING",
            "source_requirement_ids": [str(req.get("id") or f"REQ-{idx}")],
            "evidence": evidence,
            "section": f"4.{idx}",
        }
        functional_requirements.append(fr)
        feature_blocks.append({
            "type": "subsection",
            "number": f"4.{idx}",
            "title": statement,
            "status": status,
            "blocks": [
                {"type": "table", "caption": "Description and Priority", "headers": ["Attribute", "Value"], "rows": [
                    ["Description", statement],
                    ["Priority", fr["priority"]],
                    ["Status", status],
                    ["Source requirement", ", ".join(fr["source_requirement_ids"])],
                ]},
                {"type": "table", "caption": "Stimulus/Response Sequences", "headers": ["Stimulus / Response", "Value"], "rows": [
                    ["Actor", actor_value],
                    ["Trigger", trigger_value],
                    ["Input", input_value],
                    ["Output", output_value],
                    ["Preconditions", pre_value],
                    ["Postconditions", post_value],
                ]},
                {"type": "table", "caption": "Functional Requirements", "headers": ["Functional requirement", "Specification"], "rows": [
                    [fr_id, fr["expected_behavior"]],
                    ["Acceptance criteria", acceptance_value],
                    ["Approval state", fr["approval_state"]],
                    ["Evidence", evidence[0]["quote"] if evidence else "No exact quote stored"],
                ]},
            ],
        })
    if not feature_blocks:
        tid = add_tbd("Which system features and functional requirements are in scope?", "4")
        feature_blocks.append({"type": "paragraph", "text": f"No system features are confirmed in the baseline ({tid}).", "status": "TBD"})
    add_section("4", "4", "4. System Features", "CONFIRMED" if functional_requirements else "TBD", feature_blocks)

    # 5 Nonfunctional requirements ------------------------------------------
    def nfr_block(label: str, keywords: tuple[str, ...], sid: str, tbd_question: str) -> list[dict[str, Any]]:
        matched = []
        for req in reqs:
            statement = _text(req.get("statement")).lower()
            if any(k in statement for k in keywords):
                confirmed = req.get("status") == "confirmed" and not req.get("conflict_flag")
                matched.append({
                    "text": f"{_text(req.get('statement'))} ({'CONFIRMED' if confirmed else 'TBD'})",
                    "status": "CONFIRMED" if confirmed else "TBD",
                })
        if not matched:
            tid = add_tbd(tbd_question, sid)
            matched.append({"text": f"No measured {label} target is confirmed ({tid}).", "status": "TBD"})
        return matched

    nfr_perf = nfr_block("performance", ("fast", "performance", "speed", "latency", "load", "scalable", "responsive"), "5.1", "What measurable performance targets (latency, throughput, load) are required?")
    nfr_safety = nfr_block("safety", ("safe", "safety", "privacy", "compliance", "backup", "recovery", "availability"), "5.2", "What safety, privacy, backup and recovery requirements apply?")
    nfr_security = nfr_block("security", ("secure", "security", "encrypt", "authentication", "authorization", "role", "access"), "5.3", "What measurable security requirements and access controls are required?")
    nfr_quality = nfr_block("quality", ("quality", "reliable", "maintainable", "accessible", "usability", "easy", "compatible"), "5.4", "What measurable software quality attributes are required?")
    nfr_business = nfr_block("business rules", ("must", "shall", "only", "approval", "policy", "business rule"), "5.5", "Which business rules and approval policies must the system enforce?")
    add_section("5.1", "5.1", "5.1 Performance Requirements", "CONFIRMED" if any(i["status"] == "CONFIRMED" for i in nfr_perf) else "TBD", [{"type": "list", "items": nfr_perf}])
    add_section("5.2", "5.2", "5.2 Safety Requirements", "CONFIRMED" if any(i["status"] == "CONFIRMED" for i in nfr_safety) else "TBD", [{"type": "list", "items": nfr_safety}])
    add_section("5.3", "5.3", "5.3 Security Requirements", "CONFIRMED" if any(i["status"] == "CONFIRMED" for i in nfr_security) else "TBD", [{"type": "list", "items": nfr_security}])
    add_section("5.4", "5.4", "5.4 Software Quality Attributes", "CONFIRMED" if any(i["status"] == "CONFIRMED" for i in nfr_quality) else "TBD", [{"type": "list", "items": nfr_quality}])
    add_section("5.5", "5.5", "5.5 Business Rules", "CONFIRMED" if any(i["status"] == "CONFIRMED" for i in nfr_business) else "TBD", [{"type": "list", "items": nfr_business}])

    # 6 Other requirements ---------------------------------------------------
    add_section("6", "6", "6. Other Requirements", "TBD", [
        {"type": "paragraph", "text": f"No additional requirements beyond the baseline are confirmed ({add_tbd('Are there any additional legal, regulatory, localization or operational requirements?', '6')}).", "status": "TBD"},
    ])

    # Appendices -------------------------------------------------------------
    glossary_terms = [
        ["SRS", "Software Requirements Specification (this document)"],
        ["FR", "Functional Requirement, identified as FR-<CATEGORY>-<NNN>"],
        ["Baseline", f"Immutable approved project snapshot v{baseline.version}"],
        ["Functional requirement", "A testable behaviour the system shall provide"],
        ["TBD", "Unresolved item tracked in Appendix C"],
        ["Proposed", "Team/AI recommendation awaiting owner approval"],
    ]
    for role in roles:
        name = role.get("name") if isinstance(role, dict) else role
        if _text(name):
            glossary_terms.append([_text(name), "User role mentioned in the client brief"])
    add_section("Appendix A", "Appendix A", "Appendix A: Glossary", "CONFIRMED", [
        {"type": "table", "headers": ["Term", "Definition"], "rows": glossary_terms},
    ])
    trace_rows = [
        [fr["id"], ", ".join(fr["source_requirement_ids"]), fr["status"], fr["section"], (fr["evidence"][0]["quote"] if fr["evidence"] else "No exact quote stored")]
        for fr in functional_requirements
    ]
    add_section("Appendix B", "Appendix B", "Appendix B: Analysis Models", "CONFIRMED" if trace_rows else "TBD", [
        {"type": "paragraph", "text": "Requirement-to-SRS traceability table. Diagrams are omitted unless an approved architecture model exists.", "status": "PROPOSED"},
        {"type": "table", "headers": ["SRS ID", "Source requirement", "Status", "Section", "Evidence"], "rows": trace_rows or [["—", "—", "TBD", "—", "No functional requirements confirmed"]]},
    ])
    tbd_rows = [[t["id"], t["question"], t["section"], t["status"]] for t in tbd_items]
    add_section("Appendix C", "Appendix C", "Appendix C: To Be Determined List", "CONFIRMED" if tbd_rows else "CONFIRMED", [
        {"type": "table", "headers": ["TBD ID", "Question / unresolved item", "Section", "Status"], "rows": tbd_rows or [["—", "No TBD items recorded", "—", "—"]]},
    ])

    # Fill the TOC only after every section exists so it lists the full document.
    toc_section = next((s for s in sections if s.get("id") == "toc"), None)
    if toc_section is not None:
        toc_section["blocks"] = [{
            "type": "table",
            "headers": ["Section", "Title"],
            "rows": [[s["number"] or "—", s["title"]] for s in sections],
        }]

    content: dict[str, Any] = {
        "meta": {
            "project_id": project.id,
            "project_name": project_name,
            "baseline_id": baseline.id,
            "baseline_version": baseline.version,
            "version": version,
            "date": today,
            "status": "draft",
            "provider": provider,
            "model": model,
            "generated_at": _now(),
        },
        "sections": sections,
        "functional_requirements": functional_requirements,
        "tbd_list": tbd_items,
        "traceability": [
            {
                "srs_requirement_id": fr["id"],
                "source_requirement_ids": fr["source_requirement_ids"],
                "section": fr["section"],
                "evidence": fr["evidence"],
                "prompt_group": None,
                "test_case_id": f"TC-{fr['id']}",
                "status": "TRACED_TO_SOURCE",
            }
            for fr in functional_requirements
        ],
        "revisions": [{"version": version, "date": today, "description": f"Generated from baseline v{baseline.version}", "author": "BriefReady"}],
    }
    content["validation"] = validate_srs_content(content)
    return content


def validate_srs_content(content: dict[str, Any]) -> dict[str, Any]:
    sections = content.get("sections") or []
    section_ids = {str(s.get("id")) for s in sections}
    checks: list[dict[str, Any]] = []

    def check(name: str, passed: bool, detail: str = "") -> None:
        checks.append({"name": name, "passed": bool(passed), "detail": detail})

    missing = [sid for sid, _title in REQUIRED_SECTIONS if sid not in section_ids]
    check("all_template_sections_present", not missing, f"missing: {', '.join(missing)}" if missing else "all required sections present")

    frs = content.get("functional_requirements") or []
    ids = [str(fr.get("id")) for fr in frs]
    check("functional_requirement_ids_unique", len(ids) == len(set(ids)), f"{len(ids)} requirements, {len(set(ids))} unique")
    check("functional_requirements_have_source", all(fr.get("source_requirement_ids") for fr in frs), "every FR links to a source requirement")
    check("functional_requirements_have_acceptance", all(fr.get("acceptance_criteria") for fr in frs), "every FR has acceptance criteria or a TBD reference")

    tbd_list = content.get("tbd_list") or []
    tbd_ids = {str(t.get("id")) for t in tbd_list}
    text_blob = json.dumps(content.get("sections") or [], ensure_ascii=False)
    referenced = {tid for tid in tbd_ids if tid in text_blob}
    appendix_c = next((s for s in sections if str(s.get("id")) == "Appendix C"), None)
    appendix_text = json.dumps(appendix_c or {}, ensure_ascii=False)
    appendix_ids = {tid for tid in tbd_ids if tid in appendix_text}
    check("every_tbd_cross_referenced_in_appendix_c", tbd_ids == appendix_ids, f"{len(tbd_ids)} TBDs, {len(appendix_ids)} in Appendix C")
    check("tbd_references_in_body", bool(referenced) or not tbd_ids, f"{len(referenced)} TBD ids referenced in body")

    placeholders = re.findall(r"<Project>|<TBD>|\[insert[^\]]*\]|TODO", text_blob, flags=re.I)
    check("no_accidental_placeholders", not placeholders, f"found: {sorted(set(placeholders))}" if placeholders else "no placeholder tokens")

    empty_tables = []
    for s in sections:
        for block in s.get("blocks") or []:
            if block.get("type") == "table" and not block.get("rows"):
                empty_tables.append(f"{s.get('id')}:{block.get('headers')}")
            for sub in block.get("blocks") or []:
                if sub.get("type") == "table" and not sub.get("rows"):
                    empty_tables.append(f"{s.get('id')}:{sub.get('headers')}")
    check("no_empty_tables", not empty_tables, f"empty: {empty_tables}" if empty_tables else "all tables contain rows")
    check("unique_traceability_ids", len({t.get("srs_requirement_id") for t in content.get("traceability") or []}) == len(frs), "traceability rows match FRs")

    passed = sum(1 for c in checks if c["passed"])
    return {
        "passed": passed == len(checks),
        "checks_total": len(checks),
        "checks_passed": passed,
        "checks": checks,
        "tbd_count": len(tbd_ids),
        "functional_requirement_count": len(frs),
        "note": "Structural completeness can be true while TBD items remain unresolved; TBDs are not confirmed scope.",
    }


def _srs_dict(row: models.SrsDocument) -> dict[str, Any]:
    try:
        content = json.loads(row.content_json or "{}")
    except ValueError:
        content = {}
    return {
        "id": row.id,
        "srs_id": row.id,
        "project_id": row.project_id,
        "baseline_id": row.baseline_id,
        "version": row.version,
        "status": row.status,
        "content": content,
        "validation": content.get("validation") or {},
        "tbd_list": content.get("tbd_list") or [],
        "traceability": content.get("traceability") or [],
        "functional_requirements": content.get("functional_requirements") or [],
        "provider": row.provider,
        "model": row.model,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
        "approved_at": row.approved_at,
    }


def list_srs(db: Session, project_id: str) -> list[dict[str, Any]]:
    ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    rows = (
        db.query(models.SrsDocument)
        .filter(models.SrsDocument.project_id == project_id)
        .order_by(models.SrsDocument.version.desc())
        .all()
    )
    return [_srs_dict(r) for r in rows]


def get_srs(db: Session, project_id: str, srs_id: str) -> models.SrsDocument:
    ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    row = db.query(models.SrsDocument).filter(models.SrsDocument.id == srs_id).first()
    if row is None or row.project_id != project_id:
        raise HTTPException(status_code=404, detail="SRS document not found")
    return row


def generate_srs(db: Session, project_id: str, provider: str = "deterministic", model: str = "deterministic-v1") -> dict[str, Any]:
    project = ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    baseline = ps.latest_baseline(db, project.id)
    if baseline is None:
        raise HTTPException(status_code=409, detail="Approve a project baseline in Plan Mode before generating an SRS")
    latest = (
        db.query(models.SrsDocument)
        .filter(models.SrsDocument.project_id == project.id)
        .order_by(models.SrsDocument.version.desc())
        .first()
    )
    version = (latest.version + 1) if latest else 1
    content = build_srs_content(project, baseline, version, provider=provider, model=model)
    row = models.SrsDocument(
        id=ps.uid(), project_id=project.id, baseline_id=baseline.id, version=version,
        status="draft", content_json=json.dumps(content, ensure_ascii=False),
        provider=provider, model=model, created_at=_now(), updated_at=_now(),
    )
    db.add(row)
    if project.request_id:
        db.add(models.Audit(
            id=ps.uid(), request_id=project.request_id, action="srs_generated", actor="BriefReady",
            detail_json=json.dumps({"srs_id": row.id, "version": version, "baseline_id": baseline.id}),
            created_at=_now(),
        ))
    db.commit()
    db.refresh(row)
    return _srs_dict(row)


def update_srs(db: Session, project_id: str, srs_id: str, patch: dict[str, Any]) -> dict[str, Any]:
    row = get_srs(db, project_id, srs_id)
    if row.status == "approved" and not patch.get("allow_approved_edit"):
        raise HTTPException(status_code=409, detail="Approved SRS is immutable. Generate a new version to make changes.")
    try:
        content = json.loads(row.content_json or "{}")
    except ValueError:
        content = {}
    changed = False
    for key in ("sections", "functional_requirements", "tbd_list", "traceability", "meta", "revisions"):
        if key in patch and patch[key] is not None:
            content[key] = patch[key]
            changed = True
    if not changed:
        raise HTTPException(status_code=422, detail="No editable SRS content supplied")
    content.setdefault("revisions", []).append({
        "version": row.version, "date": _now()[:10],
        "description": patch.get("note") or "Manual edit saved", "author": patch.get("author") or "project owner",
    })
    content["validation"] = validate_srs_content(content)
    row.content_json = json.dumps(content, ensure_ascii=False)
    row.updated_at = _now()
    db.commit()
    db.refresh(row)
    return _srs_dict(row)


def approve_srs(db: Session, project_id: str, srs_id: str) -> dict[str, Any]:
    row = get_srs(db, project_id, srs_id)
    if row.status == "approved":
        return _srs_dict(row)
    content = json.loads(row.content_json or "{}")
    validation = validate_srs_content(content)
    if not validation.get("passed"):
        raise HTTPException(status_code=409, detail={"message": "SRS validation failed", "validation": validation})
    row.status = "approved"
    row.approved_at = _now()
    row.updated_at = _now()
    content.setdefault("meta", {})["status"] = "approved"
    content["validation"] = validation
    row.content_json = json.dumps(content, ensure_ascii=False)
    if row.project_id:
        project = ps.get_project(db, row.project_id)
        if project.request_id:
            db.add(models.Audit(
                id=ps.uid(), request_id=project.request_id, action="srs_approved", actor="project owner",
                detail_json=json.dumps({"srs_id": row.id, "version": row.version}),
                created_at=_now(),
            ))
    db.commit()
    db.refresh(row)
    return _srs_dict(row)


def traceability(db: Session, project_id: str, srs_id: str) -> dict[str, Any]:
    row = get_srs(db, project_id, srs_id)
    content = json.loads(row.content_json or "{}")
    groups = db.query(models.PromptGroup).filter(models.PromptGroup.srs_id == srs_id).all()
    prompt_by_group = {g.group_number: g for g in groups}
    rows = []
    for item in content.get("traceability") or []:
        entry = dict(item)
        group = prompt_by_group.get(1)
        entry["prompt_group"] = group.group_number if group else None
        entry["prompt_group_id"] = group.id if group else None
        rows.append(entry)
    return {
        "project_id": project_id,
        "srs_id": srs_id,
        "baseline_id": row.baseline_id,
        "rows": rows,
        "tbd_list": content.get("tbd_list") or [],
    }


def _styles():
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib import colors

    base = getSampleStyleSheet()
    return {
        "title": ParagraphStyle("BRTitle", parent=base["Title"], fontSize=22, leading=27, textColor=colors.HexColor("#1e1b4b"), spaceAfter=10),
        "h1": ParagraphStyle("BRH1", parent=base["Heading1"], fontSize=15, leading=19, textColor=colors.HexColor("#312e81"), spaceBefore=12, spaceAfter=6),
        "h2": ParagraphStyle("BRH2", parent=base["Heading2"], fontSize=12, leading=15, textColor=colors.HexColor("#3730a3"), spaceBefore=9, spaceAfter=4),
        "h3": ParagraphStyle("BRH3", parent=base["Heading3"], fontSize=10, leading=13, textColor=colors.HexColor("#4338ca"), spaceBefore=7, spaceAfter=3),
        "body": ParagraphStyle("BRBody", parent=base["BodyText"], fontName="Times-Roman", fontSize=9.5, leading=12.5, spaceAfter=4),
        "small": ParagraphStyle("BRSmall", parent=base["BodyText"], fontSize=7.5, leading=9.5),
        "cell": ParagraphStyle("BRCell", parent=base["BodyText"], fontName="Times-Roman", fontSize=8, leading=10),
        "cellhead": ParagraphStyle("BRCellHead", parent=base["BodyText"], fontName="Times-Bold", fontSize=8, leading=10, textColor=colors.white),
        "cover_title_right": ParagraphStyle("BRCoverTitleRight", parent=base["Title"], fontName="Helvetica-Bold", fontSize=22, leading=28, alignment=2, textColor=colors.black, spaceAfter=6),
        "cover_for_right": ParagraphStyle("BRCoverForRight", parent=base["BodyText"], fontName="Helvetica", fontSize=12, leading=16, alignment=2, spaceAfter=6),
        "cover_project_right": ParagraphStyle("BRCoverProjectRight", parent=base["BodyText"], fontName="Helvetica-Bold", fontSize=22, leading=28, alignment=2),
        "cover_meta_right": ParagraphStyle("BRCoverMetaRight", parent=base["BodyText"], fontName="Helvetica", fontSize=10, leading=26, alignment=2),
        "toc0": ParagraphStyle("BRToc0", parent=base["BodyText"], fontName="Times-Bold", fontSize=9.5, leading=10.5),
        "toc1": ParagraphStyle("BRToc1", parent=base["BodyText"], fontName="Times-Roman", fontSize=9, leading=10, leftIndent=16),
    }


def _roman(number: int) -> str:
    values = ((10, "x"), (9, "ix"), (5, "v"), (4, "iv"), (1, "i"))
    result = ""
    for value, symbol in values:
        while number >= value:
            result += symbol
            number -= value
    return result


def render_srs_pdf(content: dict[str, Any]) -> bytes:
    """Render the SRS as a PDF that follows the IEEE ``srs_template`` structure.

    Cover page, table of contents with real page numbers, revision history,
    hierarchical section headings and a running page header.
    """
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import mm
    from reportlab.platypus import (
        BaseDocTemplate, Frame, PageTemplate, PageBreak, Paragraph, Spacer,
        Table, TableStyle,
    )
    from reportlab.platypus.tableofcontents import TableOfContents

    styles = _styles()
    meta = content.get("meta") or {}
    project_name = str(meta.get("project_name") or "Project")
    buffer = io.BytesIO()
    page_w, page_h = A4

    class SrsDoc(BaseDocTemplate):
        """Doc template that feeds displaced page numbers to the TOC."""

        _body_start_guess: int | None = None

        def beforeDocument(self):  # noqa: N802 - ReportLab API
            # multiBuild re-lays out the document; the previous pass's front
            # matter length drives this pass's running header, then the body
            # start is recomputed.
            self.body_start_page = self._body_start_guess
            self._first_body_page = None

        def afterFlowable(self, flowable):  # noqa: N802 - ReportLab API
            entry = getattr(flowable, "_toc_entry", None)
            if not entry:
                return
            if self._first_body_page is None:
                self._first_body_page = self.page
                self._body_start_guess = self.page
            base = self.body_start_page or self._first_body_page or self.page
            # Front matter (TOC, revision history) uses roman numerals, so
            # the body restarts at page 1 like the IEEE template.
            self.notify("TOCEntry", (entry[0], entry[1], self.page - base + 1))

    doc = SrsDoc(
        buffer, pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm,
        topMargin=24 * mm, bottomMargin=18 * mm,
        title=f"Software Requirements Specification for {project_name}",
        author="BriefReady",
    )
    frame = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id="body")

    def display_page(page_no: int) -> str:
        guess = doc._body_start_guess
        if guess and page_no >= guess:
            return str(page_no - guess + 1)
        return _roman(page_no) if page_no > 1 else ""

    def on_page(canvas, doc):  # noqa: A002 - ReportLab API
        canvas.saveState()
        if doc.page == 1:
            # Cover page: only the rule above the title, like the template.
            canvas.setLineWidth(1.2)
            canvas.setStrokeColor(colors.black)
            canvas.line(doc.leftMargin, page_h - 28 * mm, page_w - doc.rightMargin, page_h - 28 * mm)
        else:
            canvas.setFont("Times-Italic", 8)
            canvas.setFillColor(colors.HexColor("#334155"))
            canvas.drawString(doc.leftMargin, page_h - 13 * mm, f"Software Requirements Specification for {project_name}")
            canvas.drawRightString(page_w - doc.rightMargin, page_h - 13 * mm, f"Page {display_page(doc.page)}")
        canvas.restoreState()

    doc.addPageTemplates([PageTemplate(id="main", frames=[frame], onPage=on_page)])

    story: list[Any] = []

    def heading(text: str, style: str, level: int | None = None) -> None:
        paragraph = Paragraph(escape(text), styles[style])
        if level is not None:
            paragraph._toc_entry = (level, text)  # consumed by SrsDoc.afterFlowable
        story.append(paragraph)

    def render_table(block: dict[str, Any]) -> Any:
        headers = [str(h) for h in block.get("headers") or []]
        rows = [[str(cell) for cell in row] for row in block.get("rows") or []]
        if not headers:
            return None
        data = [[Paragraph(escape(h), styles["cellhead"]) for h in headers]]
        for row in rows:
            data.append([Paragraph(escape(cell), styles["cell"]) for cell in row])
        ncols = len(headers)
        avail = A4[0] - 40 * mm
        if ncols == 2:
            widths = [avail * 0.32, avail * 0.68]
        elif ncols == 3:
            widths = [avail * 0.24, avail * 0.52, avail * 0.24]
        elif ncols == 4:
            widths = [avail * 0.18, avail * 0.37, avail * 0.18, avail * 0.27]
        elif ncols == 5:
            widths = [avail * 0.17, avail * 0.23, avail * 0.14, avail * 0.12, avail * 0.34]
        else:
            widths = [avail / max(1, ncols)] * ncols
        table = Table(data, colWidths=widths, repeatRows=1)
        table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#312e81")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
            ("LEFTPADDING", (0, 0), (-1, -1), 4),
            ("RIGHTPADDING", (0, 0), (-1, -1), 4),
            ("TOPPADDING", (0, 0), (-1, -1), 3),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ]))
        return table

    def render_blocks(blocks: list[dict[str, Any]]) -> None:
        for block in blocks or []:
            btype = block.get("type")
            if btype == "paragraph":
                story.append(Paragraph(escape(str(block.get("text") or "")), styles["body"]))
            elif btype == "list":
                for item in block.get("items") or []:
                    text = item.get("text") if isinstance(item, dict) else str(item)
                    status = item.get("status") if isinstance(item, dict) else ""
                    suffix = f" [{status}]" if status else ""
                    story.append(Paragraph(escape(f"• {text}{suffix}"), styles["body"]))
            elif btype == "table":
                table = render_table(block)
                if table is not None:
                    story.append(table)
                    story.append(Spacer(1, 2.5 * mm))
            elif btype == "subsection":
                number = str(block.get("number") or "")
                story.append(Paragraph(escape(f"{number} {block.get('title', '')}".strip()), styles["h2"]))
                sub = 0
                for inner in block.get("blocks") or []:
                    if inner.get("type") == "table" and inner.get("caption"):
                        sub += 1
                        story.append(Paragraph(escape(f"{number}.{sub} {inner['caption']}"), styles["h3"]))
                    render_blocks([inner])

    # ---- Cover page (IEEE template layout, right-aligned block) -----------
    story.append(Spacer(1, 38 * mm))
    heading("Software Requirements Specification", "cover_title_right")
    heading("for", "cover_for_right")
    heading(project_name, "cover_project_right")
    story.append(Spacer(1, 22 * mm))
    heading("Version 1.0 approved", "cover_meta_right")
    heading(f"Prepared by {meta.get('approved_by') or 'project owner'}", "cover_meta_right")
    heading("Team Calfus", "cover_meta_right")
    heading(str(meta.get("date") or ""), "cover_meta_right")
    story.append(PageBreak())

    # ---- Table of contents + revision history (front matter, page ii) -----
    def leader_row(title: str, page_label: str) -> Table:
        from reportlab.pdfbase.pdfmetrics import stringWidth

        font, size = "Times-Bold", 9.5
        label_width = 28
        column = doc.width - label_width
        dot_width = stringWidth(". ", font, size) or 1
        dots = max(0, int((column - stringWidth(title, font, size) - 4) / dot_width))
        table = Table(
            [[Paragraph(escape(title + " " + ". " * dots), styles["toc0"]), Paragraph(escape(page_label), styles["toc0"])]],
            colWidths=[column, label_width],
        )
        table.setStyle(TableStyle([
            ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0),
            ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
        ]))
        return table

    revision_section = next((s for s in content.get("sections") or [] if s.get("id") == "revision_history"), None)
    heading("Table of Contents", "h1")
    story.append(leader_row("Table of Contents", "ii"))
    story.append(leader_row("Revision History", "ii"))
    toc = TableOfContents()
    toc.levelStyles = [styles["toc0"], styles["toc1"]]
    toc.dotsMinLevel = 0
    toc.tableStyle = TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 0),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
    ])
    story.append(toc)
    story.append(Spacer(1, 6 * mm))
    heading("Revision History", "h1")
    if revision_section is not None:
        render_blocks(revision_section.get("blocks") or [])
    story.append(PageBreak())

    # ---- Sections ---------------------------------------------------------
    parent_titles = {
        "1": "1. Introduction",
        "2": "2. Overall Description",
        "3": "3. External Interface Requirements",
        "4": "4. System Features",
        "5": "5. Other Nonfunctional Requirements",
        "6": "6. Other Requirements",
    }
    seen_parents: set[str] = set()
    for section in content.get("sections") or []:
        sid = str(section.get("id") or "")
        title = str(section.get("title") or "")
        if sid in {"cover", "toc", "revision_history"}:
            continue
        parent = sid.split(".")[0] if "." in sid and sid.split(".")[0].isdigit() else ""
        if parent and parent in parent_titles:
            if parent not in seen_parents:
                seen_parents.add(parent)
                heading(parent_titles[parent], "h1", 0)
            heading(title, "h2", 1)
        else:
            heading(title, "h1", 0)
        render_blocks(section.get("blocks") or [])

    doc.multiBuild(story)
    return buffer.getvalue()
