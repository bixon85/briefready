"""Canonical project helpers shared by Plan Mode, SRS, prompts and the builder."""

from __future__ import annotations

import json
import re
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import models


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def uid() -> str:
    return uuid.uuid4().hex


def slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", (value or "project").lower()).strip("-")
    return slug[:120] or "project"


def _analysis_payload(db: Session, request_id: str | None) -> dict[str, Any]:
    if not request_id:
        return {}
    analysis = (
        db.query(models.Analysis)
        .filter(models.Analysis.request_id == request_id)
        .order_by(models.Analysis.created_at.desc())
        .first()
    )
    if analysis is None:
        return {}
    try:
        payload = json.loads(analysis.result_json or "{}")
        payload.setdefault("id", analysis.id)
        payload.setdefault("created_at", analysis.created_at)
        return payload
    except ValueError:
        return {}


def ensure_project(
    db: Session,
    project_id: str | None = None,
    request_id: str | None = None,
    create_if_missing: bool = True,
) -> models.Project:
    """Resolve a project by project id or request id; create a 1:1 project lazily."""
    lookup_id = project_id or request_id
    if not lookup_id:
        raise HTTPException(status_code=404, detail="Project not found")
    project = db.query(models.Project).filter(models.Project.id == lookup_id).first()
    if project is None and request_id:
        project = db.query(models.Project).filter(models.Project.request_id == request_id).first()
    if project is not None:
        return project
    request = db.query(models.Request).filter(models.Request.id == lookup_id).first()
    if request is None:
        raise HTTPException(status_code=404, detail="Project not found")
    if not create_if_missing:
        raise HTTPException(status_code=404, detail="Project not found")
    payload = _analysis_payload(db, request.id)
    overview = payload.get("project_overview") or {}
    project_type = "software"
    for req in payload.get("requirements") or []:
        if req.get("type") == "project_type" and req.get("statement"):
            project_type = str(req.get("statement"))[:120]
            break
    project = models.Project(
        id=request.id,
        request_id=request.id,
        workspace_id=getattr(request, "workspace_id", None),
        name=request.title or "Untitled project",
        slug=slugify(request.title or request.id),
        description=str(overview.get("summary") or request.original_text or "")[:4000],
        project_type=project_type,
        lifecycle_status="requirements",
        created_at=now(),
        updated_at=now(),
    )
    db.add(project)
    try:
        db.commit()
    except IntegrityError:
        # Two parallel requests can lazily create the same 1:1 project; the
        # loser of the race reads the winner's row instead of returning 500.
        db.rollback()
        project = db.query(models.Project).filter(models.Project.id == request.id).first()
        if project is None:
            raise
        return project
    db.refresh(project)
    return project


def get_project(db: Session, project_id: str) -> models.Project:
    return ensure_project(db, project_id=project_id, create_if_missing=False)


def project_dict(project: models.Project) -> dict[str, Any]:
    return {
        "id": project.id,
        "project_id": project.id,
        "request_id": project.request_id,
        "workspace_id": getattr(project, "workspace_id", None),
        "name": project.name,
        "slug": project.slug,
        "description": project.description,
        "project_type": project.project_type,
        "lifecycle_status": project.lifecycle_status,
        "created_at": project.created_at,
        "updated_at": project.updated_at,
    }


def latest_analysis_payload(db: Session, project: models.Project) -> dict[str, Any]:
    return _analysis_payload(db, project.request_id)


def latest_baseline(db: Session, project_id: str) -> models.ProjectBaseline | None:
    return (
        db.query(models.ProjectBaseline)
        .filter(models.ProjectBaseline.project_id == project_id)
        .order_by(models.ProjectBaseline.version.desc())
        .first()
    )


def baseline_dict(baseline: models.ProjectBaseline) -> dict[str, Any]:
    try:
        snapshot = json.loads(baseline.snapshot_json or "{}")
    except ValueError:
        snapshot = {}
    return {
        "id": baseline.id,
        "baseline_id": baseline.id,
        "project_id": baseline.project_id,
        "version": baseline.version,
        "approval_state": baseline.approval_state,
        "approved_by": baseline.approved_by,
        "approved_at": baseline.approved_at,
        "created_at": baseline.created_at,
        "snapshot": snapshot,
    }


def build_snapshot(db: Session, project: models.Project) -> dict[str, Any]:
    payload = latest_analysis_payload(db, project)
    request = (
        db.query(models.Request).filter(models.Request.id == project.request_id).first()
        if project.request_id else None
    )
    session = (
        db.query(models.PlanningSession)
        .filter(models.PlanningSession.project_id == project.id)
        .order_by(models.PlanningSession.created_at.desc())
        .first()
    )
    answers: list[dict[str, Any]] = []
    plan: dict[str, Any] = {}
    if session is not None:
        answers = [
            {"question_id": a.question_id, "question": a.question, "answer": a.answer, "source": a.source, "created_at": a.created_at}
            for a in db.query(models.PlanAnswer)
            .filter(models.PlanAnswer.session_id == session.id)
            .order_by(models.PlanAnswer.created_at.asc())
            .all()
        ]
        try:
            plan = json.loads(session.plan_json or "{}")
        except ValueError:
            plan = {}
    requirements = []
    for req in payload.get("requirements") or []:
        requirements.append({
            "id": req.get("id") or uid(),
            "statement": req.get("statement") or req.get("text") or "",
            "type": req.get("type") or req.get("category") or "feature",
            "status": req.get("status") or "unclear",
            "conflict_flag": bool(req.get("conflict_flag")),
            "quote": req.get("quote"),
            "start_char": req.get("start_char", -1),
            "end_char": req.get("end_char", -1),
            "evidence_status": req.get("evidence_status") or "needs_confirmation",
            "semantic_support": req.get("semantic_support") or "supported",
            "priority": req.get("priority") or "should",
            "reason": req.get("reason") or "",
        })
    brief = (
        db.query(models.Brief)
        .filter(models.Brief.request_id == project.request_id)
        .order_by(models.Brief.version.desc())
        .first()
        if project.request_id else None
    )
    brief_content: dict[str, Any] = {}
    if brief is not None:
        try:
            brief_content = json.loads(brief.sections_json or "{}")
        except ValueError:
            brief_content = {}
    return {
        "project": project_dict(project),
        "original_request": {
            "request_id": request.id if request else None,
            "original_text": request.original_text if request else "",
            "title": request.title if request else project.name,
            "client_name": request.client_name if request else "",
            "created_at": request.created_at if request else "",
        },
        "requirements": requirements,
        "findings": payload.get("findings") or [],
        "questions": payload.get("questions") or [],
        "dependencies": payload.get("dependencies") or [],
        "roles": payload.get("roles") or [],
        "project_overview": payload.get("project_overview") or {},
        "brief": brief_content,
        "answers": answers,
        "plan": plan,
        "captured_at": now(),
    }


def create_baseline(
    db: Session,
    project: models.Project,
    approved_by: str = "project owner",
    extra: dict[str, Any] | None = None,
) -> models.ProjectBaseline:
    previous = latest_baseline(db, project.id)
    version = (previous.version + 1) if previous else 1
    snapshot = build_snapshot(db, project)
    if extra:
        snapshot.update(extra)
    baseline = models.ProjectBaseline(
        id=uid(),
        project_id=project.id,
        version=version,
        snapshot_json=json.dumps(snapshot, ensure_ascii=False),
        approval_state="approved",
        approved_by=approved_by or "project owner",
        approved_at=now(),
        created_at=now(),
    )
    db.add(baseline)
    db.commit()
    db.refresh(baseline)
    return baseline
