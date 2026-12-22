"""Interactive Plan Mode: persistent questions, answers, plan and immutable baseline."""

from __future__ import annotations

import json
from typing import Any

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app import models
from app.services import project_service as ps


def _session(db: Session, session_id: str) -> models.PlanningSession:
    row = db.query(models.PlanningSession).filter(models.PlanningSession.id == session_id).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Planning session not found")
    return row


def _messages(db: Session, session_id: str) -> list[dict[str, Any]]:
    rows = (
        db.query(models.PlanMessage)
        .filter(models.PlanMessage.session_id == session_id)
        .order_by(models.PlanMessage.created_at.asc())
        .all()
    )
    return [
        {"id": m.id, "role": m.role, "kind": m.kind, "content": m.content,
         "question_id": m.question_id, "created_at": m.created_at}
        for m in rows
    ]


def _answers(db: Session, session_id: str) -> list[dict[str, Any]]:
    rows = (
        db.query(models.PlanAnswer)
        .filter(models.PlanAnswer.session_id == session_id)
        .order_by(models.PlanAnswer.created_at.asc())
        .all()
    )
    return [
        {"id": a.id, "question_id": a.question_id, "question": a.question, "answer": a.answer,
         "source": a.source, "created_at": a.created_at}
        for a in rows
    ]


def _plan(db: Session, session: models.PlanningSession) -> dict[str, Any]:
    try:
        value = json.loads(session.plan_json or "{}")
        return value if isinstance(value, dict) else {}
    except ValueError:
        return {}


def _open_questions(db: Session, session: models.PlanningSession) -> list[dict[str, Any]]:
    answers = _answers(db, session.id)
    answered_ids = {str(a.get("question_id")) for a in answers if a.get("question_id")}
    answered_texts = {str(a.get("question") or "").strip().lower() for a in answers if a.get("question")}
    rows = (
        db.query(models.PlanMessage)
        .filter(models.PlanMessage.session_id == session.id, models.PlanMessage.kind == "question")
        .order_by(models.PlanMessage.created_at.asc())
        .all()
    )
    result: list[dict[str, Any]] = []
    seen: set[str] = set()
    for row in rows:
        qid = str(row.question_id or row.id)
        text = (row.content or "").strip()
        if not text or qid in seen or qid in answered_ids or text.lower() in answered_texts:
            continue
        seen.add(qid)
        result.append({"id": qid, "question_id": qid, "text": text, "priority": "planning", "category": "scope"})
    return result


def _session_dict(db: Session, session: models.PlanningSession) -> dict[str, Any]:
    baseline = None
    if session.baseline_id:
        row = db.query(models.ProjectBaseline).filter(models.ProjectBaseline.id == session.baseline_id).first()
        baseline = ps.baseline_dict(row) if row else None
    return {
        "id": session.id,
        "session_id": session.id,
        "project_id": session.project_id,
        "status": session.status,
        "plan_version": session.plan_version,
        "plan": _plan(db, session),
        "baseline_id": session.baseline_id,
        "baseline": baseline,
        "messages": _messages(db, session.id),
        "answers": _answers(db, session.id),
        "open_questions": _open_questions(db, session),
        "created_at": session.created_at,
        "updated_at": session.updated_at,
    }


def list_sessions(db: Session, project_id: str) -> list[dict[str, Any]]:
    ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    rows = (
        db.query(models.PlanningSession)
        .filter(models.PlanningSession.project_id == project_id)
        .order_by(models.PlanningSession.created_at.desc())
        .all()
    )
    return [_session_dict(db, row) for row in rows]


def _initial_questions(payload: dict[str, Any]) -> list[dict[str, Any]]:
    questions: list[dict[str, Any]] = []
    seen: set[str] = set()
    for q in payload.get("questions") or []:
        if q.get("resolved"):
            continue
        qid = str(q.get("id") or "")
        text = str(q.get("text") or "").strip()
        if not text or qid in seen:
            continue
        seen.add(qid)
        questions.append({"id": qid, "text": text, "priority": q.get("priority") or "planning", "category": q.get("category") or "scope"})
    if not questions:
        for f in payload.get("findings") or []:
            text = str(f.get("clarification_question") or "").strip()
            fid = str(f.get("id") or "")
            if not text or fid in seen:
                continue
            seen.add(fid)
            questions.append({"id": fid, "text": text, "priority": f.get("severity") or "planning", "category": f.get("dimension") or "ambiguity"})
    if not questions:
        questions.append({
            "id": "plan-objective",
            "text": "What is the primary outcome this project must deliver, and who is it for?",
            "priority": "must",
            "category": "scope",
        })
    order = {"must": 0, "high": 1, "planning": 2, "medium": 3, "low": 4}
    questions.sort(key=lambda q: order.get(str(q.get("priority")), 2))
    return questions[:5]


def create_session(db: Session, project_id: str, request_id: str | None = None) -> dict[str, Any]:
    project = ps.ensure_project(db, project_id=project_id, request_id=request_id)
    payload = ps.latest_analysis_payload(db, project)
    session = models.PlanningSession(
        id=ps.uid(), project_id=project.id, status="active", plan_version=0,
        plan_json="{}", created_at=ps.now(), updated_at=ps.now(),
    )
    db.add(session)
    db.flush()
    questions = _initial_questions(payload)
    db.add(models.PlanMessage(
        id=ps.uid(), session_id=session.id, role="assistant", kind="message",
        content="Let's turn the request into an approved plan. Answer the highest-impact open questions first; every answer is saved with its source.",
        created_at=ps.now(),
    ))
    for q in questions:
        db.add(models.PlanMessage(
            id=ps.uid(), session_id=session.id, role="assistant", kind="question",
            content=q["text"], question_id=q["id"], created_at=ps.now(),
        ))
    db.commit()
    db.refresh(session)
    return _session_dict(db, session)


def get_session(db: Session, project_id: str, session_id: str) -> dict[str, Any]:
    ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    session = _session(db, session_id)
    if session.project_id != project_id:
        raise HTTPException(status_code=404, detail="Planning session not found for this project")
    return _session_dict(db, session)


def add_message(db: Session, project_id: str, session_id: str, content: str, role: str = "user", kind: str = "message") -> dict[str, Any]:
    ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    session = _session(db, session_id)
    if session.project_id != project_id:
        raise HTTPException(status_code=404, detail="Planning session not found for this project")
    content = (content or "").strip()
    if not content:
        raise HTTPException(status_code=422, detail="Message content is required")
    message = models.PlanMessage(
        id=ps.uid(), session_id=session.id, role=role, kind=kind,
        content=content, created_at=ps.now(),
    )
    db.add(message)
    session.updated_at = ps.now()
    db.commit()
    db.refresh(message)
    return {"id": message.id, "role": message.role, "kind": message.kind, "content": message.content, "question_id": None, "created_at": message.created_at}


def add_answer(
    db: Session, project_id: str, session_id: str, question_id: str | None,
    question: str, answer: str, source: str = "user",
) -> dict[str, Any]:
    ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    session = _session(db, session_id)
    if session.project_id != project_id:
        raise HTTPException(status_code=404, detail="Planning session not found for this project")
    answer = (answer or "").strip()
    if not answer:
        raise HTTPException(status_code=422, detail="Answer is required")
    question = (question or "").strip()
    if not question and question_id:
        message = (
            db.query(models.PlanMessage)
            .filter(models.PlanMessage.session_id == session.id, models.PlanMessage.question_id == question_id)
            .order_by(models.PlanMessage.created_at.desc())
            .first()
        )
        question = message.content if message else ""
    row = models.PlanAnswer(
        id=ps.uid(), session_id=session.id, question_id=question_id or None,
        question=question, answer=answer, source=source or "user", created_at=ps.now(),
    )
    db.add(row)
    db.add(models.PlanMessage(
        id=ps.uid(), session_id=session.id, role="user", kind="answer",
        content=answer, question_id=question_id or None, created_at=ps.now(),
    ))
    # Keep the requirement-analysis Question row in sync when it exists.
    if question_id:
        db_question = db.query(models.Question).filter(models.Question.id == question_id).first()
        if db_question is not None:
            db_question.answer = answer
            db_question.resolved = True
    session.updated_at = ps.now()
    db.commit()
    db.refresh(row)
    return {"id": row.id, "question_id": row.question_id, "question": row.question, "answer": row.answer, "source": row.source, "created_at": row.created_at}


def _item(item_id: str, text: str, status: str, source_ids: list[str] | None = None) -> dict[str, Any]:
    return {"id": item_id, "text": text, "status": status, "source_requirement_ids": source_ids or []}


def _status_for(req: dict[str, Any]) -> str:
    return "CLIENT_CONFIRMED" if req.get("status") == "confirmed" and not req.get("conflict_flag") else "TBD"


def build_plan(db: Session, project: models.Project) -> dict[str, Any]:
    snapshot = ps.build_snapshot(db, project)
    reqs = snapshot.get("requirements") or []
    findings = snapshot.get("findings") or []
    answers = snapshot.get("answers") or []
    answers_by_q = {str(a.get("question_id")): a.get("answer") for a in answers if a.get("question_id")}
    overview = snapshot.get("project_overview") or {}
    plan: dict[str, Any] = {
        "version": 0,
        "generated_at": ps.now(),
        "project": snapshot.get("project"),
        "source": {
            "original_request": snapshot.get("original_request"),
            "requirements_snapshot": len(reqs),
            "answers_recorded": len(answers),
        },
        "items": {},
        "answers": answers,
        "summary": {},
    }
    items: dict[str, list[dict[str, Any]]] = {
        "problem_objective": [], "target_users": [], "roles_permissions": [],
        "core_journeys": [], "features": [], "exclusions": [],
        "functional_requirements": [], "nonfunctional_requirements": [],
        "ui_pages": [], "data_entities": [], "external_integrations": [],
        "technical_constraints": [], "assumptions_dependencies": [], "risks": [],
        "acceptance_criteria": [], "unresolved_tbd": [], "implementation_phases": [],
    }
    description = str((snapshot.get("project") or {}).get("description") or "").strip()
    if description:
        items["problem_objective"].append(_item("OBJ-001", description, "CLIENT_CONFIRMED"))
    else:
        items["problem_objective"].append(_item("OBJ-001", "Primary problem and objective need confirmation from the client.", "TBD"))
    roles = snapshot.get("roles") or []
    for idx, role in enumerate(roles, 1):
        text = role.get("name") if isinstance(role, dict) else str(role)
        if text:
            items["target_users"].append(_item(f"USER-{idx:03d}", str(text), "CLIENT_CONFIRMED" if isinstance(role, dict) and role.get("quote") else "TEAM_PROPOSED"))
    for idx, req in enumerate(reqs, 1):
        statement = str(req.get("statement") or "").strip()
        if not statement:
            continue
        rid = str(req.get("id") or f"REQ-{idx}")
        rtype = str(req.get("type") or "feature")
        status = _status_for(req)
        entry = _item(f"PLAN-REQ-{idx:03d}", statement, status, [rid])
        if rtype == "project_type":
            items["problem_objective"].append(entry)
        elif rtype == "feature":
            items["features"].append(entry)
            items["functional_requirements"].append(entry)
        elif rtype == "constraint":
            items["technical_constraints"].append(entry)
            items["nonfunctional_requirements"].append(entry)
        elif rtype == "date":
            items["technical_constraints"].append(entry)
        elif rtype == "responsibility":
            items["roles_permissions"].append(entry)
            items["assumptions_dependencies"].append(entry)
        elif rtype == "acceptance_criterion":
            items["acceptance_criteria"].append(entry)
        elif rtype == "decision":
            items["assumptions_dependencies"].append(entry)
        else:
            items["features"].append(entry)
        if status == "TBD":
            items["unresolved_tbd"].append(_item(f"TBD-{idx:03d}", f"Confirm: {statement}", "TBD", [rid]))
    # Answered questions become confirmed decisions.
    for idx, answer in enumerate(answers, 1):
        q = str(answer.get("question") or "Open question").strip()
        a = str(answer.get("answer") or "").strip()
        if a:
            items["assumptions_dependencies"].append(
                _item(f"DEC-{idx:03d}", f"{q} -> {a}", "CLIENT_CONFIRMED")
            )
    # Unanswered questions remain TBD.
    answered_ids = set(answers_by_q)
    for idx, q in enumerate(snapshot.get("questions") or [], 1):
        if q.get("resolved") or str(q.get("id")) in answered_ids:
            continue
        text = str(q.get("text") or "").strip()
        if text:
            items["unresolved_tbd"].append(_item(f"TBD-Q-{idx:03d}", text, "TBD"))
    # Risks come from real analysis findings, never invented.
    for idx, f in enumerate(findings, 1):
        text = str(f.get("issue") or f.get("title") or "").strip()
        if text:
            items["risks"].append(_item(f"RISK-{idx:03d}", text, "TBD" if f.get("type") == "ambiguity" else "TEAM_PROPOSED"))
            if f.get("clarification_question"):
                items["unresolved_tbd"].append(_item(f"TBD-F-{idx:03d}", str(f.get("clarification_question")), "TBD"))
    # Team-proposed implementation structure derived from real features.
    feature_texts = [f["text"] for f in items["features"]]
    for idx, text in enumerate(feature_texts[:10], 1):
        items["ui_pages"].append(_item(f"PAGE-{idx:03d}", f"Screen for: {text}", "TEAM_PROPOSED"))
        items["core_journeys"].append(_item(f"JOURNEY-{idx:03d}", f"User completes: {text}", "TEAM_PROPOSED"))
    items["data_entities"].append(_item("ENT-001", "Project records and user-created items required by the confirmed features.", "TEAM_PROPOSED"))
    items["implementation_phases"] = [
        _item("PHASE-1", "Approve baseline and resolve blocking TBD decisions.", "TEAM_PROPOSED"),
        _item("PHASE-2", "Implement confirmed core features and data model.", "TEAM_PROPOSED"),
        _item("PHASE-3", "Integrate, test against acceptance criteria, and fix defects.", "TEAM_PROPOSED"),
        _item("PHASE-4", "Package, document, and review deployment readiness.", "TEAM_PROPOSED"),
    ]
    if not items["target_users"]:
        items["target_users"].append(_item("USER-TBD", "Target users/personas are not yet confirmed.", "TBD"))
    if not items["acceptance_criteria"]:
        items["acceptance_criteria"].append(_item("AC-TBD", "Acceptance criteria are not yet confirmed for the core features.", "TBD"))
    plan["items"] = items
    plan["summary"] = {
        "confirmed": sum(1 for group in items.values() for i in group if i["status"] == "CLIENT_CONFIRMED"),
        "proposed": sum(1 for group in items.values() for i in group if i["status"] == "TEAM_PROPOSED"),
        "tbd": sum(1 for group in items.values() for i in group if i["status"] == "TBD"),
        "unresolved_tbd": len(items["unresolved_tbd"]),
    }
    return plan


def generate_plan(db: Session, project_id: str, session_id: str) -> dict[str, Any]:
    project = ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    session = _session(db, session_id)
    if session.project_id != project_id:
        raise HTTPException(status_code=404, detail="Planning session not found for this project")
    plan = build_plan(db, project)
    session.plan_version = (session.plan_version or 0) + 1
    plan["version"] = session.plan_version
    session.plan_json = json.dumps(plan, ensure_ascii=False)
    session.updated_at = ps.now()
    db.add(models.PlanMessage(
        id=ps.uid(), session_id=session.id, role="assistant", kind="plan",
        content=f"Plan v{session.plan_version} generated. Review each item; approve to create an immutable baseline.",
        created_at=ps.now(),
    ))
    db.commit()
    db.refresh(session)
    return _session_dict(db, session)


def approve_session(db: Session, project_id: str, session_id: str, approved_by: str = "project owner") -> dict[str, Any]:
    project = ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    session = _session(db, session_id)
    if session.project_id != project_id:
        raise HTTPException(status_code=404, detail="Planning session not found for this project")
    plan = _plan(db, session)
    if not plan or not plan.get("items"):
        raise HTTPException(status_code=409, detail="Generate a plan before approving the baseline")
    baseline = ps.create_baseline(
        db, project, approved_by=approved_by,
        extra={"approved_plan": plan, "planning_session_id": session.id},
    )
    session.baseline_id = baseline.id
    session.status = "approved"
    session.updated_at = ps.now()
    project.lifecycle_status = "approved"
    project.updated_at = ps.now()
    db.add(models.PlanMessage(
        id=ps.uid(), session_id=session.id, role="assistant", kind="baseline",
        content=f"Baseline v{baseline.version} approved and frozen. Later changes must be reviewed as proposed changes.",
        created_at=ps.now(),
    ))
    if project.request_id:
        db.add(models.Audit(
            id=ps.uid(), request_id=project.request_id, action="baseline_approved",
            actor=approved_by or "project owner",
            detail_json=json.dumps({"baseline_id": baseline.id, "version": baseline.version, "session_id": session.id}),
            created_at=ps.now(),
        ))
    db.commit()
    db.refresh(session)
    result = _session_dict(db, session)
    result["baseline"] = ps.baseline_dict(baseline)
    return result
