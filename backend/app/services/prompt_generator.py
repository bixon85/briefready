"""Seven project-specific master development prompt groups with versioning."""

from __future__ import annotations

import io
import json
from typing import Any

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app import models
from app.services import project_service as ps

GROUP_TITLES = [
    (1, "Project Planning & Requirements"),
    (2, "UI/UX Design & Design System"),
    (3, "System Architecture & Database"),
    (4, "Frontend Development"),
    (5, "Backend Development"),
    (6, "Integration, Security & Testing"),
    (7, "Deployment & Production"),
]

GROUP_ROLES = {
    1: "Senior product analyst and delivery lead",
    2: "Senior product designer and design-systems engineer",
    3: "Principal software architect and database designer",
    4: "Senior frontend engineer",
    5: "Senior backend engineer",
    6: "QA automation and application-security engineer",
    7: "DevOps and production-readiness engineer",
}

GROUP_OBJECTIVES = {
    1: "Turn the approved baseline and SRS into an executable delivery plan with explicit scope, roles, journeys, acceptance criteria and open decisions.",
    2: "Define the complete UI/UX system, page inventory, responsive behavior, accessibility and interaction states for the confirmed features.",
    3: "Define the system architecture, data model, API contracts, folder structure, environment configuration and architecture decisions.",
    4: "Implement the user-facing application pages, routing, state management, forms, validation, API integration and accessible states.",
    5: "Implement the backend services, persistence, authorization, validation, error handling and automated tests for the confirmed APIs.",
    6: "Integrate frontend and backend, run security and regression checks, and produce requirement-to-test evidence without fabricating results.",
    7: "Prepare production build, configuration, CI/CD, monitoring, backup, rollback and deployment documentation with explicit approval gates.",
}


def _now() -> str:
    return ps.now()


def _text(value: Any) -> str:
    return str(value or "").strip()


def _load_srs(srs: models.SrsDocument) -> dict[str, Any]:
    try:
        return json.loads(srs.content_json or "{}")
    except ValueError:
        return {}


def _project_context(project: models.Project, srs: models.SrsDocument, content: dict[str, Any]) -> dict[str, Any]:
    meta = content.get("meta") or {}
    frs = content.get("functional_requirements") or []
    tbd_list = content.get("tbd_list") or []
    sections = content.get("sections") or []
    return {
        "project_name": project.name,
        "project_type": project.project_type,
        "description": project.description,
        "baseline_version": meta.get("baseline_version"),
        "srs_version": srs.version,
        "srs_id": srs.id,
        "functional_requirements": frs,
        "tbd_list": tbd_list,
        "section_titles": [f"{s.get('number', '')} {s.get('title', '')}".strip() for s in sections],
    }


def _feature_texts(ctx: dict[str, Any], limit: int = 12) -> list[str]:
    return [f"{fr.get('id')}: {fr.get('statement')}" for fr in ctx["functional_requirements"][:limit]]


def _req_ids(ctx: dict[str, Any]) -> list[str]:
    return [str(fr.get("id")) for fr in ctx["functional_requirements"] if fr.get("id")]


def _base_prompt_text(data: dict[str, Any]) -> str:
    def bullets(items: list[Any]) -> str:
        return "\n".join(f"- {item}" for item in items) if items else "- None confirmed"
    def numbered(items: list[Any]) -> str:
        return "\n".join(f"{idx}. {item}" for idx, item in enumerate(items, 1)) if items else "1. Confirm prerequisites before starting."

    return "\n".join([
        f"# Group {data['group_number']}: {data['title']}",
        "",
        "## 1. Role",
        data["role"],
        "",
        "## 2. Project context",
        f"Project: {data['project_context']['project_name']} ({data['project_context']['project_type']})",
        f"Approved baseline: v{data['project_context']['baseline_version']} · SRS: v{data['project_context']['srs_version']}",
        data["project_context"]["description"] or "No description confirmed.",
        "",
        "## 3. Source SRS sections and requirement IDs",
        "Sections: " + (", ".join(data["source_sections"]) or "SRS document"),
        "Requirement IDs: " + (", ".join(data["source_requirement_ids"]) or "No FR IDs available"),
        "",
        "## 4. Objective",
        data["objective"],
        "",
        "## 5. Scope and exclusions",
        "In scope:",
        bullets(data["scope"]),
        "Out of scope / do not invent:",
        bullets(data["exclusions"]),
        "",
        "## 6. Ordered implementation steps",
        numbered(data["steps"]),
        "",
        "## 7. Technical constraints",
        bullets(data["technical_constraints"]),
        "",
        "## 8. Expected files / deliverables",
        bullets(data["deliverables"]),
        "",
        "## 9. Acceptance criteria",
        bullets(data["acceptance_criteria"]),
        "",
        "## 10. Testing instructions",
        bullets(data["testing_instructions"]),
        "",
        "## 11. Security and privacy constraints",
        bullets(data["security_privacy"]),
        "",
        "## 12. Completion checklist",
        bullets(data["completion_checklist"]),
        "",
        "## 13. Handoff to the next group",
        data["handoff"],
        "",
    ])


def build_group_content(group_number: int, title: str, ctx: dict[str, Any], project: models.Project, version: int) -> dict[str, Any]:
    features = _feature_texts(ctx)
    feature_names = [_text(fr.get("statement")) for fr in ctx["functional_requirements"] if fr.get("statement")]
    req_ids = _req_ids(ctx)
    tbds = [f"{t.get('id')}: {t.get('question')}" for t in ctx["tbd_list"]]
    source_sections = ["4. System Features", "5. Other Nonfunctional Requirements", "Appendix C: To Be Determined List"]
    common_exclusions = [
        "Do not invent missing decisions or replace TBD items with unapproved assumptions.",
        "Do not include features not traceable to the approved SRS or an explicitly approved change.",
        "Do not embed real secrets, API keys or production credentials in source or logs.",
    ]
    common_security = [
        "Validate all input and enforce server-side authorization for protected operations.",
        "Keep secrets server-side; provide only placeholder environment variables in .env.example.",
        "Never log credentials, tokens or sensitive personal data.",
    ]
    common_tests = [
        "Run the relevant automated tests and record the exact command, exit code and output.",
        "Map each implemented requirement ID to at least one automated or manual test case.",
        "Report any untested requirement honestly; do not claim READY when tests fail or are missing.",
    ]
    common_done = [
        "All in-scope items for this group are implemented or explicitly marked blocked.",
        "Tests pass, or remaining failures are documented with evidence.",
        "No unresolved TBD item was silently converted into confirmed scope.",
        "Files changed are listed in the handoff notes.",
    ]
    if group_number == 1:
        scope = [f"Confirm scope for: {f}" for f in features[:10]] or ["Confirm scope from the approved baseline."]
        steps = [
            "Read the approved baseline, original request, SRS and every TBD in Appendix C.",
            "Build a requirement traceability table from source requirement -> FR ID -> acceptance criterion.",
            "Define personas, roles/permissions, core journeys, sitemap and scope boundaries.",
            "Prioritize features and mark any unresolved decision as TBD, not as confirmed scope.",
            "Produce the open-decision register and hand off the approved scope to Group 2.",
        ]
        deliverables = ["Approved scope statement", "Role/permission matrix", "User journeys and sitemap", "Acceptance criteria table", "Open-decision register"]
        handoff = "Group 2 receives the approved page inventory, role matrix, journeys and acceptance criteria; any change to scope must be approved before design."
        acceptance = [f"Scope covers {f}" for f in features[:8]] or ["Every confirmed SRS feature has an owner, journey and acceptance criterion."]
        constraints = ["Use only confirmed baseline decisions; label proposals as PROPOSED."]
    elif group_number == 2:
        scope = [f"Design screens and states for: {f}" for f in features[:10]] or ["Design the page inventory for the approved features."]
        steps = [
            "Inventory every screen implied by the confirmed features and roles.",
            "Define layout, navigation, responsive breakpoints and design tokens.",
            "Specify loading, empty, success, error and disabled states for each screen.",
            "Define form validation, keyboard navigation and accessibility behavior.",
            "Review each screen against the SRS acceptance criteria and hand off specifications to Group 4.",
        ]
        deliverables = ["Page inventory", "Wireframe/screen specifications", "Design tokens and component inventory", "Responsive rules", "Accessibility and interaction acceptance tests"]
        handoff = "Group 4 receives component specifications, page states, validation rules and responsive breakpoints; Group 3 receives any UI-driven data needs."
        acceptance = [f"Every screen for {f} has loading, empty, error and success states." for f in features[:6]] or ["All confirmed pages have specified states and accessibility behavior."]
        constraints = ["No fake metrics or placeholder content in production UI.", "All interactive controls must be keyboard accessible and have visible focus states."]
    elif group_number == 3:
        scope = ["Define architecture, database entities, API contracts, folder structure and environment configuration."]
        steps = [
            "Choose a stack consistent with confirmed constraints and record the decision.",
            "Model entities, relationships and migrations for the confirmed features.",
            "Define API endpoints, request/response contracts, validation and error semantics.",
            "Define folder structure, environment variables and integration boundaries.",
            "Record architecture decision records and hand off contracts to Groups 4 and 5.",
        ]
        deliverables = ["Architecture overview", "ERD and data dictionary", "API contract table", "Folder structure", "Environment template", "Architecture decision records"]
        handoff = "Groups 4 and 5 implement against the same API contracts and data dictionary; changes require an updated decision record."
        acceptance = ["Every confirmed feature maps to entities and API operations.", "No service or table exists without a confirmed requirement or approved proposal."]
        constraints = ["Use a single source of truth for requirements and schema.", "Keep secrets out of source control; use placeholder env vars."]
    elif group_number == 4:
        scope = [f"Implement frontend behavior for: {f}" for f in features[:10]] or ["Implement the approved frontend pages."]
        steps = [
            "Set up routing, layout and the typed API client from the Group 3 contracts.",
            "Implement each confirmed page with loading, empty, error and success states.",
            "Implement forms with client validation and server error display.",
            "Wire navigation, role-appropriate views and responsive behavior.",
            "Run typecheck/lint/tests and record which requirement IDs are covered.",
        ]
        deliverables = ["Working pages and components", "Routing and navigation", "Typed API client", "Form validation", "Frontend tests"]
        handoff = "Group 6 receives the integrated frontend, test results and any UI requirement gaps for end-to-end verification."
        acceptance = [f"User can complete the flow for: {f}" for f in features[:8]] or ["All approved pages render without console errors."]
        constraints = ["Do not call provider APIs directly from the browser.", "Do not store API keys in localStorage or NEXT_PUBLIC_* variables."]
    elif group_number == 5:
        scope = [f"Implement backend behavior for: {f}" for f in features[:10]] or ["Implement the approved backend APIs."]
        steps = [
            "Create models/migrations and persistence for the approved data entities.",
            "Implement endpoints with request validation and consistent error responses.",
            "Implement authorization and ownership checks for protected operations.",
            "Add integration tests for success, validation and failure paths.",
            "Document endpoints and hand off test evidence to Group 6.",
        ]
        deliverables = ["Backend modules", "Models and migrations", "API endpoints", "Validation and error handling", "Backend tests"]
        handoff = "Group 6 receives running APIs, contract tests, known limitations and any failing requirement IDs."
        acceptance = [f"API supports: {f}" for f in features[:8]] or ["Every confirmed backend requirement has an automated test or a manual procedure."]
        constraints = ["Validate and authorize on the server, never only in the UI.", "Return explicit errors; never silently swallow failures."]
    elif group_number == 6:
        scope = ["Integrate all layers, test against SRS acceptance criteria, run security checks and report defects truthfully."]
        steps = [
            "Verify frontend/backend integration for each confirmed journey.",
            "Run unit, integration, API and browser tests and capture exact output.",
            "Map every SRS requirement ID to a test result; mark untested items manual/NOT TESTED.",
            "Run security checks for input validation, authorization and secret exposure.",
            "Produce the defect report and hand off verified build evidence to Group 7.",
        ]
        deliverables = ["Integrated build", "Test plan and results", "Requirement traceability report", "Security review", "Defect report"]
        handoff = "Group 7 receives a build with known test results and unresolved defects clearly listed; do not deploy a failing build without approval."
        acceptance = ["No critical defect remains unlisted.", "Traceability shows every requirement as passed, failed, manual or untested."]
        constraints = ["Never fabricate test results.", "Do not mark READY while any required acceptance test fails."]
    else:
        scope = ["Prepare production build, CI/CD, monitoring, backup, rollback and deployment documentation."]
        steps = [
            "Define production environment variables with placeholders only.",
            "Configure build, CI checks and deployment steps behind an explicit approval gate.",
            "Define health checks, logging, monitoring and error tracking.",
            "Document backup/restore and rollback procedures.",
            "Record deployment prerequisites, staging verification and known limitations.",
        ]
        deliverables = ["Production instructions", "Deployment configuration", "CI pipeline", "Monitoring and backup plan", "Rollback procedure"]
        handoff = "Operations receives the verified build, deployment checklist and rollback instructions; production deployment requires explicit owner approval."
        acceptance = ["Build passes in a clean environment.", "Rollback and backup procedures are documented and testable.", "No real secret is committed."]
        constraints = ["Deployment is optional and approval-gated.", "Do not claim deployment works without a real staging run."]

    data: dict[str, Any] = {
        "group_number": group_number,
        "title": title,
        "role": GROUP_ROLES[group_number],
        "project_context": ctx,
        "source_sections": source_sections,
        "source_requirement_ids": req_ids,
        "objective": GROUP_OBJECTIVES[group_number],
        "scope": scope,
        "exclusions": common_exclusions + ([f"Unresolved TBDs: {'; '.join(tbds[:8])}"] if tbds else []),
        "steps": steps,
        "technical_constraints": (["Project type: " + (project.project_type or "software")] + constraints),
        "deliverables": deliverables,
        "acceptance_criteria": acceptance,
        "testing_instructions": common_tests,
        "security_privacy": common_security,
        "completion_checklist": common_done,
        "handoff": handoff,
        "status": "draft",
        "version": version,
        "provider": "deterministic",
        "model": "deterministic-v1",
        "generated_at": _now(),
    }
    data["prompt_text"] = _base_prompt_text(data)
    return data


def _group_dict(row: models.PromptGroup) -> dict[str, Any]:
    try:
        content = json.loads(row.content_json or "{}")
    except ValueError:
        content = {}
    return {
        "id": row.id,
        "group_id": row.id,
        "project_id": row.project_id,
        "srs_id": row.srs_id,
        "group_number": row.group_number,
        "title": row.title,
        "version": row.version,
        "status": row.status,
        "content": content,
        "prompt_text": content.get("prompt_text") or "",
        "created_at": row.created_at,
        "updated_at": row.updated_at,
        "approved_at": row.approved_at,
    }


def _approved_srs(db: Session, project_id: str, srs_id: str | None = None) -> models.SrsDocument:
    query = db.query(models.SrsDocument).filter(models.SrsDocument.project_id == project_id)
    if srs_id:
        row = query.filter(models.SrsDocument.id == srs_id).first()
    else:
        row = query.filter(models.SrsDocument.status == "approved").order_by(models.SrsDocument.version.desc()).first()
    if row is None:
        raise HTTPException(status_code=409, detail="Approve an SRS document before generating master development prompts")
    if row.status != "approved":
        raise HTTPException(status_code=409, detail="The selected SRS is not approved")
    return row


def _next_version(db: Session, project_id: str, group_number: int) -> int:
    row = (
        db.query(models.PromptGroup)
        .filter(models.PromptGroup.project_id == project_id, models.PromptGroup.group_number == group_number)
        .order_by(models.PromptGroup.version.desc())
        .first()
    )
    return (row.version + 1) if row else 1


def generate_prompt_groups(db: Session, project_id: str, srs_id: str | None = None) -> list[dict[str, Any]]:
    project = ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    srs = _approved_srs(db, project.id, srs_id)
    content = _load_srs(srs)
    ctx = _project_context(project, srs, content)
    created: list[dict[str, Any]] = []
    for number, title in GROUP_TITLES:
        version = _next_version(db, project.id, number)
        group_content = build_group_content(number, title, ctx, project, version)
        row = models.PromptGroup(
            id=ps.uid(), project_id=project.id, srs_id=srs.id, group_number=number, title=title,
            version=version, status="draft", content_json=json.dumps(group_content, ensure_ascii=False),
            created_at=_now(), updated_at=_now(),
        )
        db.add(row)
        created.append(row)
    db.commit()
    for row in created:
        db.refresh(row)
    return [_group_dict(r) for r in created]


def list_prompt_groups(db: Session, project_id: str, include_history: bool = False) -> list[dict[str, Any]]:
    ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    rows = (
        db.query(models.PromptGroup)
        .filter(models.PromptGroup.project_id == project_id)
        .order_by(models.PromptGroup.group_number.asc(), models.PromptGroup.version.desc())
        .all()
    )
    if include_history:
        return [_group_dict(r) for r in rows]
    latest: dict[int, models.PromptGroup] = {}
    for row in rows:
        latest.setdefault(row.group_number, row)
    return [_group_dict(latest[n]) for n in sorted(latest)]


def _get_row(db: Session, project_id: str, group_id: str) -> models.PromptGroup:
    ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    row = db.query(models.PromptGroup).filter(models.PromptGroup.id == group_id).first()
    if row is None or row.project_id != project_id:
        raise HTTPException(status_code=404, detail="Prompt group not found")
    return row


def get_prompt_group(db: Session, project_id: str, group_id: str) -> dict[str, Any]:
    return _group_dict(_get_row(db, project_id, group_id))


def update_prompt_group(db: Session, project_id: str, group_id: str, patch: dict[str, Any]) -> dict[str, Any]:
    row = _get_row(db, project_id, group_id)
    if row.status == "approved":
        raise HTTPException(status_code=409, detail="Approved prompt groups are immutable. Regenerate to create a new version.")
    try:
        content = json.loads(row.content_json or "{}")
    except ValueError:
        content = {}
    editable = {
        "prompt_text", "objective", "scope", "exclusions", "steps", "technical_constraints",
        "deliverables", "acceptance_criteria", "testing_instructions", "security_privacy",
        "completion_checklist", "handoff",
    }
    changed = False
    for key, value in patch.items():
        if key in editable and value is not None:
            content[key] = value
            changed = True
    if not changed:
        raise HTTPException(status_code=422, detail="No editable prompt fields supplied")
    if "prompt_text" not in patch or patch.get("prompt_text") is None:
        content["prompt_text"] = _base_prompt_text({**content, "group_number": row.group_number, "title": row.title, "role": content.get("role", GROUP_ROLES[row.group_number]), "project_context": content.get("project_context") or {}})
    content["edited_at"] = _now()
    row.content_json = json.dumps(content, ensure_ascii=False)
    row.updated_at = _now()
    db.commit()
    db.refresh(row)
    return _group_dict(row)


def approve_prompt_group(db: Session, project_id: str, group_id: str) -> dict[str, Any]:
    row = _get_row(db, project_id, group_id)
    if row.status == "approved":
        return _group_dict(row)
    row.status = "approved"
    row.approved_at = _now()
    row.updated_at = _now()
    db.commit()
    db.refresh(row)
    return _group_dict(row)


def regenerate_prompt_group(db: Session, project_id: str, group_id: str) -> dict[str, Any]:
    row = _get_row(db, project_id, group_id)
    project = ps.get_project(db, project_id)
    srs = _approved_srs(db, project.id, row.srs_id)
    ctx = _project_context(project, srs, _load_srs(srs))
    version = _next_version(db, project.id, row.group_number)
    title = dict(GROUP_TITLES).get(row.group_number, row.title)
    content = build_group_content(row.group_number, title, ctx, project, version)
    new_row = models.PromptGroup(
        id=ps.uid(), project_id=project.id, srs_id=srs.id, group_number=row.group_number,
        title=title, version=version, status="draft",
        content_json=json.dumps(content, ensure_ascii=False), created_at=_now(), updated_at=_now(),
    )
    db.add(new_row)
    db.commit()
    db.refresh(new_row)
    return _group_dict(new_row)


def render_prompt_groups_pdf(groups: list[dict[str, Any]]) -> bytes:
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer
    from xml.sax.saxutils import escape

    base = getSampleStyleSheet()
    title_style = ParagraphStyle("PromptTitle", parent=base["Title"], fontSize=18, leading=22)
    body = ParagraphStyle("PromptBody", parent=base["BodyText"], fontSize=8.5, leading=11.5, spaceAfter=3)
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=18 * mm, bottomMargin=18 * mm, title="BriefReady Master Development Prompts")
    story: list[Any] = [Paragraph("Master Development Prompt Groups", title_style), Spacer(1, 3 * mm)]
    for idx, group in enumerate(groups):
        if idx:
            story.append(PageBreak())
        story.append(Paragraph(escape(f"Group {group['group_number']}: {group['title']} (v{group['version']})"), title_style))
        story.append(Spacer(1, 2 * mm))
        text = escape(str(group.get("prompt_text") or "")).replace("\n", "<br/>")
        story.append(Paragraph(text, body))
    doc.build(story)
    return buffer.getvalue()
