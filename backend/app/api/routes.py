import json
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Response, Header
from sqlalchemy.orm import Session, selectinload

from app import models, schemas
from app.config import get_settings
from app.database import get_db
from app.services.ask import answer as answer_about_request
from app.services.auth import (
    add_workspace_member, accept_invitation, authenticate_user, check_workspace_access,
    create_invitation, create_session, create_user, create_workspace, get_user_from_session,
    get_user_role_in_workspace, get_user_workspaces, log_activity, revoke_all_user_sessions,
    revoke_session,
)
from app.services.brief import brief_to_markdown
from app.services.intent import proposed_change_from_text
from app.services.equivalence import compare_analyses
from app.services.pipeline import analyze
from app.services import scope_ledger, scope_comparison, usage_tracking
from app.services.question_loop import QuestionLoopService


router = APIRouter(prefix="/api")
settings = get_settings()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _uid() -> str:
    return uuid.uuid4().hex


def _audit(db: Session, request_id: str, action: str, detail: dict[str, Any] | None = None) -> None:
    db.add(
        models.Audit(
            id=_uid(), request_id=request_id, action=action, detail_json=json.dumps(detail or {})
        )
    )


def _get_request(db: Session, request_id: str) -> models.Request:
    record = db.query(models.Request).filter(models.Request.id == request_id).first()
    if record is None:
        raise HTTPException(status_code=404, detail="Request not found")
    return record


# ---------------------------------------------------------------------------
# Improvement 3: Authentication dependencies
# ---------------------------------------------------------------------------

def get_current_user(
    authorization: str | None = Header(default=None, alias="Authorization"),
    db: Session = Depends(get_db),
) -> models.User | None:
    """Get the current user from a Bearer token. Returns None if not authenticated."""
    if authorization is None or not authorization.startswith("Bearer "):
        return None
    token = authorization[len("Bearer "):]
    return get_user_from_session(db, token)


def require_user(
    authorization: str | None = Header(default=None, alias="Authorization"),
    db: Session = Depends(get_db),
) -> models.User:
    """Require authentication. Raises 401 if not authenticated."""
    user = get_current_user(authorization, db)
    if user is None:
        raise HTTPException(status_code=401, detail="Authentication required")
    return user


def require_workspace_role(
    workspace_id: str, required_roles: set[str],
    authorization: str | None = Header(default=None, alias="Authorization"),
    db: Session = Depends(get_db),
) -> models.User:
    """Require workspace membership with a specific role. Raises 403 if unauthorized."""
    current_user = get_current_user(authorization, db)
    if current_user is None:
        raise HTTPException(status_code=401, detail="Authentication required")
    allowed, role = check_workspace_access(db, current_user, workspace_id, required_roles)
    if not allowed:
        raise HTTPException(status_code=403, detail="Insufficient workspace permissions")
    return current_user


def _latest_analysis(db: Session, request_id: str) -> models.Analysis:
    record = (
        db.query(models.Analysis)
        .filter(models.Analysis.request_id == request_id)
        .order_by(models.Analysis.created_at.desc())
        .first()
    )
    if record is None:
        raise HTTPException(status_code=404, detail="No analysis found. Run analysis first.")
    return record


def _payload(record: models.Analysis) -> dict[str, Any]:
    return json.loads(record.result_json)


def _request_dict(record: models.Request) -> dict[str, Any]:
    latest = max(record.analyses, key=lambda a: a.created_at) if record.analyses else None
    analysis_summary: dict[str, Any] = {}
    if latest is not None:
        try:
            analysis_summary = json.loads(latest.result_json).get("summary", {})
        except (TypeError, ValueError):
            analysis_summary = {}
    return {
        "id": record.id,
        "title": record.title,
        "client_name": record.client_name,
        "original_text": record.original_text,
        "raw_text": record.original_text,
        "status": record.status,
        "analysis_state": record.analysis_state,
        "model_name": record.model_name,
        "model_version": record.model_version,
        "prompt_version": record.prompt_version,
        "created_at": record.created_at,
        "updated_at": record.updated_at,
        "needs_review": record.analysis_state == "done" and record.status != "approved",
        "analysis_summary": analysis_summary,
        "segments": [
            {"id": s.id, "index": s.index, "text": s.text, "start": s.start_char, "end": s.end_char}
            for s in sorted(record.segments, key=lambda s: s.index)
        ],
    }


def _brief_dict(brief: models.Brief) -> dict[str, Any]:
    content = json.loads(brief.sections_json)
    return {
        "id": brief.id,
        "request_id": brief.request_id,
        "content": content,
        "sections": content,
        "version": brief.version,
        "approved": brief.approved,
        "updated_at": brief.updated_at,
    }


def _change_dict(record: models.ProposedChange) -> dict[str, Any]:
    return {
        "id": record.id,
        "request_id": record.request_id,
        "analysis_id": record.analysis_id,
        "source_text": record.source_text,
        "normalized_text": record.normalized_text,
        "intent": record.intent,
        "status": record.status,
        "confidence": record.confidence,
        "signals": json.loads(record.signals_json or "[]"),
        "review_note": record.review_note,
        "reviewed": record.reviewed,
        "created_at": record.created_at,
        "reviewed_at": record.reviewed_at,
    }


@router.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "briefready"}


@router.get("/usage/summary")
def usage_summary(request_id: str | None = Query(None)) -> dict[str, Any]:
    """Real token/latency/cost summary from usage records only."""
    return usage_tracking.summary(request_id)


@router.get("/requests/{request_id}/usage")
def request_usage(request_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    _get_request(db, request_id)
    return usage_tracking.summary(request_id)


@router.get("/config")
def public_config() -> dict[str, Any]:
    """Non-secret runtime configuration for the Settings screen."""
    return {
        "llm_provider": settings.llm_provider,
        "llm_model": settings.llm_model,
        "max_input_chars": settings.max_input_chars,
        "prompt_version": settings.prompt_version,
        "model_version": settings.model_version,
        "database": "postgresql" if settings.database_url.startswith("postgresql") else "sqlite",
    }


@router.get("/dashboard/summary")
def dashboard_summary(db: Session = Depends(get_db)) -> dict[str, Any]:
    """Every number here is computed from the database — nothing is hardcoded."""
    requests = db.query(models.Request).order_by(models.Request.updated_at.desc()).all()
    requirements = db.query(models.Requirement).all()
    analyzed = [r for r in requests if r.analysis_state == "done"]
    approved = [r for r in requests if r.status == "approved"]
    needs_review = [r for r in analyzed if r.status != "approved"]
    return {
        "total_requests": len(requests),
        "analyzed_requests": len(analyzed),
        "needs_review_requests": len(needs_review),
        "approved_requests": len(approved),
        "pending_requests": sum(1 for r in requests if r.analysis_state == "pending"),
        "failed_requests": sum(1 for r in requests if r.analysis_state == "failed"),
        "total_requirements": len(requirements),
        "confirmed_requirements": sum(1 for r in requirements if r.status == "confirmed"),
        "unclear_requirements": sum(1 for r in requirements if r.status == "unclear"),
        "missing_requirements": sum(1 for r in requirements if r.status == "missing"),
        "total_findings": db.query(models.Finding).count(),
        "recent_requests": [_request_dict(r) for r in requests[:5]],
    }


@router.post("/analyze", response_model=schemas.AnalysisOut)
def analyze_text(payload: schemas.CreateRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Preview an analysis without persisting it."""
    result = analyze(payload.text, payload.title, payload.client_name, db=db)
    return {"id": "preview", "request_id": "preview", "created_at": _now(), **result}


@router.post("/compare", response_model=schemas.CompareOut)
def compare_texts(payload: schemas.CompareIn) -> dict[str, Any]:
    """Compare two client briefs by canonical requirement concepts.

    The comparison runs the real analysis pipeline for both texts, then aligns
    confirmed requirements semantically. Original quotes are preserved and never
    rewritten to match.
    """
    left = analyze(payload.left_text, payload.left_title)
    right = analyze(payload.right_text, payload.right_title)
    return compare_analyses(left, right)


@router.post("/requests", response_model=schemas.RequestOut, status_code=201)
def create_request(payload: schemas.CreateRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    if not (payload.text or "").strip():
        raise HTTPException(status_code=422, detail="The client request cannot be empty or whitespace")
    record = models.Request(
        id=_uid(),
        title=(payload.title or "").strip() or "Untitled request",
        client_name=(payload.client_name or "").strip(),
        original_text=payload.text,
        model_name=settings.model_name,
        model_version=settings.model_version,
        prompt_version=settings.prompt_version,
    )
    db.add(record)
    _audit(db, record.id, "request_created", {"title": payload.title})
    db.commit()
    db.refresh(record)
    return _request_dict(record)


@router.get("/requests", response_model=list[schemas.RequestOut])
def list_requests(
    q: str | None = Query(None, max_length=200),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    needle = (q or "").strip().lower()
    query = db.query(models.Request).options(
        selectinload(models.Request.analyses),
        selectinload(models.Request.segments),
    )
    if needle:
        query = query.options(selectinload(models.Request.requirements))
    records = query.order_by(models.Request.updated_at.desc()).all()
    if needle:
        records = [
            r
            for r in records
            if needle in (r.title or "").lower()
            or needle in (r.client_name or "").lower()
            or needle in (r.original_text or "").lower()
            or any(
                needle in (req.statement or "").lower() or needle in (req.quote or "").lower()
                for req in r.requirements
            )
        ]
    return [_request_dict(r) for r in records]


@router.patch("/requests/{request_id}", response_model=schemas.RequestOut)
def update_request(
    request_id: str,
    payload: schemas.RequestUpdate,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    record = _get_request(db, request_id)
    if payload.title is not None:
        title = payload.title.strip()
        if not title:
            raise HTTPException(status_code=422, detail="Title cannot be empty")
        record.title = title[:300]
    if payload.client_name is not None:
        record.client_name = payload.client_name.strip()[:120]
    record.updated_at = _now()
    _audit(db, request_id, "request_updated", {"title": record.title})
    db.commit()
    db.refresh(record)
    return _request_dict(record)


@router.get("/requests/{request_id}", response_model=schemas.RequestOut)
def get_request(request_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return _request_dict(_get_request(db, request_id))


@router.delete("/requests/{request_id}", status_code=204)
def delete_request(request_id: str, db: Session = Depends(get_db)) -> Response:
    db.delete(_get_request(db, request_id))
    db.commit()
    return Response(status_code=204)


@router.post("/requests/{request_id}/analyze", response_model=schemas.AnalysisOut)
def analyze_request(request_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    record = _get_request(db, request_id)
    record.analysis_state = "pending"
    db.commit()
    analysis_id = _uid()
    usage_tracking.set_context(request_id=request_id, analysis_id=analysis_id)
    try:
        result = analyze(record.original_text, record.title, record.client_name, db=db)
    except Exception as exc:
        record.analysis_state = "failed"
        db.commit()
        usage_tracking.clear_context()
        raise HTTPException(status_code=500, detail=f"Analysis failed: {exc}") from exc

    for index, segment in enumerate(result["segments"]):
        db.add(
            models.Segment(
                id=_uid(), request_id=request_id, index=index, text=segment["text"],
                start_char=segment["start"], end_char=segment["end"],
            )
        )

    analysis = models.Analysis(
        id=analysis_id, request_id=request_id, engine=result["engine"],
        status=result.get("status", "complete"), result_json=json.dumps(result),
    )
    db.add(analysis)
    db.flush()

    for req in result["requirements"]:
        evidence = req.get("evidence") or []
        db.add(
            models.Requirement(
                id=req["id"], request_id=request_id, segment_id=evidence[0]["segment_id"] if evidence else "",
                statement=req["statement"], type=req["type"], quote=req.get("quote"),
                start_char=req.get("start_char", -1), end_char=req.get("end_char", -1),
                quote_found=req.get("quote_found", False), semantic_support=req.get("semantic_support", "supported"),
                status=req["status"], conflict_flag=req.get("conflict_flag", False),
                evidence_status=req.get("evidence_status", "needs_confirmation"),
                reason=req.get("reason", ""), llm_confidence=req.get("confidence", 0.0),
            )
        )

    for finding in result["findings"]:
        evidence = finding.get("evidence") or []
        db.add(
            models.Finding(
                id=finding["id"], request_id=request_id, analysis_id=analysis.id, type=finding["type"],
                dimension=finding["dimension"], issue=finding["issue"],
                why_it_matters=finding["why_it_matters"], what_could_go_wrong=finding["what_could_go_wrong"],
                clarification_question=finding["clarification_question"], trigger_text=finding["trigger_text"],
                start_char=evidence[0]["start"] if evidence else -1,
                end_char=evidence[0]["end"] if evidence else -1,
                severity=finding["severity"], evidence_json=json.dumps(evidence),
            )
        )

    for question in result["questions"]:
        db.add(
            models.Question(
                id=question["id"], analysis_id=analysis.id, finding_id=question.get("finding_id", ""),
                text=question["text"], priority=question["priority"], resolved=False,
                answer="", evidence_json=json.dumps(question.get("evidence", [])),
            )
        )

    for dependency in result["dependencies"]:
        db.add(
            models.Dependency(
                id=dependency["id"], request_id=request_id, from_requirement=dependency["from_requirement"],
                to_decision=dependency["to_decision"], explanation=dependency["explanation"],
            )
        )

    change = proposed_change_from_text(record.original_text)
    approved_brief = (
        db.query(models.Brief)
        .filter(models.Brief.request_id == request_id, models.Brief.approved.is_(True))
        .order_by(models.Brief.version.desc())
        .first()
    )
    # A modification is recorded as a proposal. It must not supersede an
    # approved brief; an approved brief stays the latest visible version.
    if change is None or approved_brief is None:
        db.add(
            models.Brief(
                id=_uid(), request_id=request_id, analysis_id=analysis.id, version=1,
                sections_json=json.dumps(result["brief"]), approved=False,
            )
        )
    if change is not None:
        db.add(
            models.ProposedChange(
                id=_uid(), request_id=request_id, analysis_id=analysis.id,
                source_text=change["source_text"], normalized_text=change["normalized_text"],
                intent=change["intent"], status=change["status"], confidence=change["confidence"],
                signals_json=json.dumps(change["signals"]),
            )
        )
        _audit(db, request_id, "modification_recorded", {"analysis_id": analysis.id})
    record.analysis_state = "done"
    record.model_name = result["model_name"]
    record.model_version = result["model_version"]
    record.prompt_version = result["prompt_version"]
    record.updated_at = _now()
    _audit(
        db,
        request_id,
        "analysis_run",
        {
            "engine": result["engine"],
            "analysis_id": analysis.id,
            "status": result.get("status", "complete"),
            "validation_mode": result.get("validation_mode", "deterministic_overlap"),
            "masked_spans": len((result.get("input_guard") or {}).get("masked_spans") or []),
        },
    )
    db.commit()
    usage_tracking.clear_context()

    # Generate 15 topic-specific questions in ONE single LLM call (no looping!).
    question_loop_info = None
    try:
        from app.services.question_loop import QuestionLoopService

        loop_result = QuestionLoopService.start_session(
            db=db,
            request_id=request_id,
            analysis_id=analysis.id,
            raw_text=record.original_text,
            extracted_requirements=result["requirements"],
            existing_questions=result.get("questions", []),
        )
        question_loop_info = loop_result
        # Persist enriched question metadata (options, rationale, batch, source)
        # in analysis.result_json so Plan Mode and GET /analysis reuse it with
        # ZERO extra LLM calls.
        try:
            persisted_payload = json.loads(analysis.result_json)
            persisted_payload["question_loop"] = question_loop_info
            analysis.result_json = json.dumps(persisted_payload)
            db.commit()
        except Exception:
            pass
    except Exception as exc:
        question_loop_info = {
            "session_id": "",
            "status": "skipped",
            "round": 1,
            "batch_size": 5,
            "required_count": 5,
            "questions": [],
            "total_asked": 0,
            "max_questions": 15,
            "categories_covered": [],
            "missing_categories": [],
            "srs_ready": False,
            "can_generate_srs": False,
            "error": str(exc)[:200] or "question_loop_unavailable",
        }

    return {
        "id": analysis.id, "request_id": request_id, "created_at": analysis.created_at,
        **result, "question_loop": question_loop_info,
    }


@router.get("/requests/{request_id}/analysis", response_model=schemas.AnalysisOut)
def get_analysis(request_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    _get_request(db, request_id)
    analysis = _latest_analysis(db, request_id)
    result = _payload(analysis)
    saved_loop = result.get("question_loop") if isinstance(result.get("question_loop"), dict) else {}
    saved_meta_by_id = {
        str(q.get("id")): q
        for q in (saved_loop.get("questions") or [])
        if isinstance(q, dict) and q.get("id")
    }

    # Include question session info if a session exists
    session = (
        db.query(models.QuestionSession)
        .filter(models.QuestionSession.request_id == request_id)
        .order_by(models.QuestionSession.created_at.desc())
        .first()
    )
    if session:
        all_qs = (
            db.query(models.Question)
            .filter(models.Question.analysis_id == session.analysis_id)
            .order_by(models.Question.created_at.asc())
            .all()
        )
        # Prefer the 15 ordered generated questions when stored in saved_loop.
        saved_order = [str(q.get("id")) for q in (saved_loop.get("questions") or []) if isinstance(q, dict) and q.get("id")]
        by_id = {q.id: q for q in all_qs}
        if saved_order:
            ordered_rows = [by_id[qid] for qid in saved_order if qid in by_id]
        else:
            ordered_rows = all_qs

        questions_list = []
        answered_count = 0
        for idx, q in enumerate(ordered_rows):
            meta = saved_meta_by_id.get(q.id, {})
            is_answered = bool(q.answer and q.resolved)
            if is_answered:
                answered_count += 1
            questions_list.append(
                {
                    "id": q.id,
                    "text": q.text,
                    "category": meta.get("category") or q.category or "general",
                    "priority": meta.get("priority") or q.priority or "planning",
                    "priority_num": meta.get("priority_num", 1 if idx < 5 else (2 if idx < 10 else 3)),
                    "source": meta.get("source") or ("llm" if str(q.id).startswith("llm_") else "contextual"),
                    "rationale": meta.get("rationale", ""),
                    "options": meta.get("options", []),
                    "batch": meta.get("batch", (idx // 5) + 1),
                    "position": meta.get("position", idx + 1),
                    "required": meta.get("required", idx < 5),
                    "evidence": json.loads(q.evidence_json or "[]"),
                    "status": "answered" if is_answered else "open",
                    "resolved": is_answered,
                    "answer": q.answer or "",
                }
            )
        covered = set(json.loads(session.categories_covered_json or "[]"))
        missing = set(["platform", "users", "functionality", "constraints", "acceptance"]) - covered
        required_count = min(5, len(questions_list)) if questions_list else 0
        result["question_loop"] = {
            "session_id": session.id,
            "status": session.status,
            "round": session.current_round,
            "batch_size": 5,
            "required_count": required_count,
            "answered_count": answered_count,
            "questions": questions_list,
            "total_asked": len(questions_list),
            "max_questions": 15,
            "categories_covered": sorted(covered),
            "missing_categories": sorted(missing),
            "srs_ready": answered_count >= required_count,
            "can_generate_srs": answered_count >= required_count or session.status == "completed",
        }

    return {"id": analysis.id, "request_id": request_id, "created_at": analysis.created_at, **result}


@router.get("/requests/{request_id}/findings", response_model=list[schemas.FindingOut])
def get_findings(request_id: str, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    _get_request(db, request_id)
    return _payload(_latest_analysis(db, request_id))["findings"]


@router.post("/requests/{request_id}/findings/{finding_id}/dismiss")
def dismiss_finding(
    request_id: str, finding_id: str, payload: dict[str, str], db: Session = Depends(get_db)
) -> dict[str, str]:
    """Record a finding dismissal with a note in the audit trail."""
    _get_request(db, request_id)
    _audit(db, request_id, "finding_dismissed", {"finding_id": finding_id, "note": payload.get("note", "")})
    db.commit()
    return {"status": "dismissed", "finding_id": finding_id}


@router.get("/requests/{request_id}/dependencies", response_model=list[schemas.DependencyOut])
def get_dependencies(request_id: str, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    _get_request(db, request_id)
    return _payload(_latest_analysis(db, request_id))["dependencies"]


@router.get("/requests/{request_id}/questions", response_model=list[schemas.QuestionOut])
def get_questions(request_id: str, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    _get_request(db, request_id)
    return _payload(_latest_analysis(db, request_id))["questions"]


_GRAMMAR_FIXES = (
    (re.compile(r"\bi\b"), "I"),
    (re.compile(r"\bim\b", re.IGNORECASE), "I'm"),
    (re.compile(r"\bi'm\b", re.IGNORECASE), "I'm"),
    (re.compile(r"\bdont\b", re.IGNORECASE), "don't"),
    (re.compile(r"\bcant\b", re.IGNORECASE), "can't"),
    (re.compile(r"\bwont\b", re.IGNORECASE), "won't"),
    (re.compile(r"\bdidnt\b", re.IGNORECASE), "didn't"),
    (re.compile(r"\bdoesnt\b", re.IGNORECASE), "doesn't"),
    (re.compile(r"\bisnt\b", re.IGNORECASE), "isn't"),
    (re.compile(r"\barent\b", re.IGNORECASE), "aren't"),
    (re.compile(r"\bshouldnt\b", re.IGNORECASE), "shouldn't"),
    (re.compile(r"\bwouldnt\b", re.IGNORECASE), "wouldn't"),
    (re.compile(r"\bcouldnt\b", re.IGNORECASE), "couldn't"),
    (re.compile(r"\bu\b", re.IGNORECASE), "you"),
    (re.compile(r"\bur\b", re.IGNORECASE), "your"),
    (re.compile(r"\bpls\b|\bplz\b", re.IGNORECASE), "please"),
    (re.compile(r"\bthru\b", re.IGNORECASE), "through"),
    (re.compile(r"\balot\b", re.IGNORECASE), "a lot"),
    (re.compile(r"\bteh\b", re.IGNORECASE), "the"),
    (re.compile(r"\brecieve\b", re.IGNORECASE), "receive"),
    (re.compile(r"\bseperate\b", re.IGNORECASE), "separate"),
    (re.compile(r"\bcoustom\b", re.IGNORECASE), "custom"),
    (re.compile(r"\bmsg\b", re.IGNORECASE), "message"),
    (re.compile(r"\bauth\b", re.IGNORECASE), "authentication"),
    (re.compile(r"\s+([,.;:!?])"), r"\1"),
    (re.compile(r"([,;:])([^\s])"), r"\1 \2"),
)


def _clean_custom_answer(text: str) -> str:
    """Fast deterministic grammar and formatting cleanup for free-text answers."""
    raw = re.sub(r"\s+", " ", (text or "").strip())
    if not raw or raw.lower() in {"decide later", "tbd", "not sure"}:
        return raw
    for pat, repl in _GRAMMAR_FIXES:
        raw = pat.sub(repl, raw)
    # Capitalize the first alphabetic character.
    raw = raw[0].upper() + raw[1:] if len(raw) > 1 else raw.upper()
    if raw[-1] not in ".!?":
        raw = raw + "."
    return raw


@router.post("/requests/{request_id}/questions/polish-answers")
def polish_custom_answers(
    request_id: str,
    payload: dict[str, Any],
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Polish a batch of custom user answers in ONE LLM call (with rule fallback)."""
    _get_request(db, request_id)
    items = payload.get("items") or []
    if not isinstance(items, list) or not items:
        return {"items": [], "method": "none"}

    from pydantic import BaseModel as _BM, Field as _Field

    class _PolishedItem(_BM):
        question_id: str
        polished: str = _Field(min_length=1, max_length=600)

    class _PolishedBatch(_BM):
        items: list[_PolishedItem]

    normalized_input = [
        {
            "question_id": str(it.get("question_id") or ""),
            "question": str(it.get("question_text") or "").strip(),
            "answer": str(it.get("answer") or "").strip(),
        }
        for it in items
        if str(it.get("question_id") or "").strip() and str(it.get("answer") or "").strip()
    ]
    if not normalized_input:
        return {"items": [], "method": "none"}

    by_id_llm: dict[str, str] = {}
    try:
        from app.services.llm_gateway import call_llm

        system_msg = (
            "You are a technical editor for software requirements. Rewrite each user answer "
            "so it is clear, concise, professional, properly capitalized, punctuated, and "
            "grammatically accurate. PRESERVE the exact meaning and facts—never invent new "
            "features, technologies, deadlines, or numbers. Return JSON matching the schema."
        )
        user_msg = json.dumps({"answers": normalized_input}, ensure_ascii=False)
        parsed = call_llm(
            system=system_msg,
            user=user_msg,
            schema=_PolishedBatch,
            db=db,
            task="summaries_chat",
            max_tokens=800,
            temperature=0.1,
        )
        if parsed is not None and getattr(parsed, "items", None):
            for entry in parsed.items:
                val = str(entry.polished or "").strip()
                if val:
                    by_id_llm[str(entry.question_id)] = val
    except Exception:  # noqa: BLE001 - fall back to deterministic cleanup cleanly
        pass

    out: list[dict[str, str]] = []
    used_llm = False
    for it in normalized_input:
        qid = it["question_id"]
        orig = it["answer"]
        if qid in by_id_llm:
            out.append({"question_id": qid, "original": orig, "polished": by_id_llm[qid], "method": "llm"})
            used_llm = True
        else:
            out.append({"question_id": qid, "original": orig, "polished": _clean_custom_answer(orig), "method": "rules"})
    return {"items": out, "method": "llm" if used_llm else "rules"}


@router.post("/requests/{request_id}/questions/batch-answer")
def batch_answer_questions(
    request_id: str,
    payload: dict[str, Any],
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Save multiple question answers (and optional Plan Mode mirrors) in ONE DB transaction."""
    _get_request(db, request_id)
    raw_items = payload.get("items") or []
    if not isinstance(raw_items, list) or not raw_items:
        return {"saved": [], "count": 0, "follow_ups_added": []}

    analysis = _latest_analysis(db, request_id)
    result = _payload(analysis)

    normalized: list[dict[str, Any]] = []
    for raw in raw_items:
        if not isinstance(raw, dict):
            continue
        qid = str(raw.get("question_id") or "").strip()
        if not qid:
            continue
        answer_text = str(raw.get("answer") or "")
        if raw.get("polish") and answer_text.strip():
            answer_text = _clean_custom_answer(answer_text)
        normalized.append({
            "question_id": qid,
            "question_text": str(raw.get("question_text") or "").strip(),
            "answer": answer_text,
        })
    if not normalized:
        return {"saved": [], "count": 0, "follow_ups_added": []}

    q_by_id: dict[str, dict[str, Any]] = {}
    for q in result.get("questions") or []:
        if isinstance(q, dict) and q.get("id") is not None:
            q_by_id[str(q["id"])] = q

    ql = result.get("question_loop") if isinstance(result.get("question_loop"), dict) else None
    ql_by_id: dict[str, dict[str, Any]] = {}
    if ql and isinstance(ql.get("questions"), list):
        for q in ql["questions"]:
            if isinstance(q, dict) and q.get("id") is not None:
                ql_by_id[str(q["id"])] = q

    qids = [item["question_id"] for item in normalized]
    db_questions = {
        str(row.id): row
        for row in db.query(models.Question).filter(models.Question.id.in_(qids)).all()
    }

    saved: list[dict[str, Any]] = []
    for item in normalized:
        qid = item["question_id"]
        answer_text = item["answer"]
        is_answered = bool(answer_text)
        found = False
        if qid in q_by_id:
            q_by_id[qid]["answer"] = answer_text
            q_by_id[qid]["status"] = "answered" if is_answered else "open"
            q_by_id[qid]["resolved"] = is_answered
            found = True
        if qid in ql_by_id:
            ql_by_id[qid]["answer"] = answer_text
            ql_by_id[qid]["status"] = "answered" if is_answered else "open"
            ql_by_id[qid]["resolved"] = is_answered
            found = True
        db_q = db_questions.get(qid)
        if db_q is not None:
            db_q.answer = answer_text
            db_q.resolved = is_answered
            found = True
        if found:
            saved.append({
                "question_id": qid,
                "question": item["question_text"] or (ql_by_id.get(qid, {}).get("text") or q_by_id.get(qid, {}).get("text") or ""),
                "answer": answer_text,
                "status": "answered" if is_answered else "open",
                "resolved": is_answered,
            })

    if not saved:
        raise HTTPException(status_code=404, detail="No matching questions found")

    analysis.result_json = json.dumps(result)

    # Mirror all non-empty answers into the active PlanningSession in the SAME commit.
    follow_ups_added: list[dict[str, Any]] = []
    session_id = str(payload.get("session_id") or "").strip()
    project_id = str(payload.get("project_id") or "").strip()
    if session_id:
        from app.services import plan_mode as _pm
        from app.services import project_service as _ps

        session = db.query(models.PlanningSession).filter(models.PlanningSession.id == session_id).first()
        if session is not None and (not project_id or session.project_id == project_id):
            now_ts = _ps.now()
            non_empty = [row for row in saved if row["answer"].strip()]
            for row in non_empty:
                db.add(models.PlanAnswer(
                    id=_ps.uid(),
                    session_id=session.id,
                    question_id=row["question_id"],
                    question=row["question"],
                    answer=row["answer"],
                    source="user",
                    created_at=now_ts,
                ))
                db.add(models.PlanMessage(
                    id=_ps.uid(),
                    session_id=session.id,
                    role="user",
                    kind="answer",
                    content=row["answer"],
                    question_id=row["question_id"],
                    created_at=now_ts,
                ))
            session.updated_at = now_ts

            # Run declined-topic follow-up rules ONCE across the whole batch (no 5x re-queries).
            all_candidates = list((ql_by_id or q_by_id).values())
            answered_ids = {row["question_id"] for row in non_empty}
            retired_ids: set[str] = set()
            for row in non_empty:
                lower = row["answer"].lower()
                for rule in _pm._FOLLOW_UP_RULES:
                    topic = rule["topic"]
                    positive = rule["positive"]
                    negative = rule["negative"]
                    if not isinstance(topic, tuple) or not isinstance(positive, tuple):
                        continue
                    if not any(word in lower for word in positive):
                        continue
                    if not (isinstance(negative, tuple) and any(phrase in lower for phrase in negative)):
                        continue
                    for cand in all_candidates:
                        cid = str(cand.get("id") or "")
                        ctext = str(cand.get("text") or "")
                        if (
                            not cid
                            or cid in answered_ids
                            or cid in retired_ids
                            or cand.get("answer")
                            or not any(word in ctext.lower() for word in topic)
                        ):
                            continue
                        retired_ids.add(cid)
                        fu_answer = f"Not applicable - the client answered: {row['answer'][:300]}"
                        fu_id = _ps.uid()
                        db.add(models.PlanAnswer(
                            id=fu_id,
                            session_id=session.id,
                            question_id=cid,
                            question=ctext,
                            answer=fu_answer,
                            source="follow_up_rule",
                            created_at=now_ts,
                        ))
                        follow_ups_added.append({
                            "id": fu_id,
                            "question_id": cid,
                            "question": ctext,
                            "answer": fu_answer,
                            "source": "follow_up_rule",
                            "created_at": now_ts,
                        })

    _audit(db, request_id, "questions_batch_answered", {
        "count": len(saved),
        "question_ids": [row["question_id"] for row in saved],
    })
    db.commit()
    return {"saved": saved, "count": len(saved), "follow_ups_added": follow_ups_added}


@router.patch("/requests/{request_id}/questions/{question_id}", response_model=schemas.QuestionOut)
def answer_question(
    request_id: str, question_id: str, payload: dict[str, Any], db: Session = Depends(get_db)
) -> dict[str, Any]:
    _get_request(db, request_id)
    analysis = _latest_analysis(db, request_id)
    result = _payload(analysis)
    answer_text = payload.get("answer", "")
    if payload.get("polish") and isinstance(answer_text, str) and answer_text.strip():
        answer_text = _clean_custom_answer(answer_text)
    updated = None
    for question in result["questions"]:
        if question["id"] == question_id:
            question["answer"] = answer_text
            question["status"] = "answered" if answer_text else "open"
            question["resolved"] = bool(answer_text)
            updated = question
            break
    ql = result.get("question_loop") if isinstance(result.get("question_loop"), dict) else None
    if ql and isinstance(ql.get("questions"), list):
        for question in ql["questions"]:
            if str(question.get("id")) == question_id:
                question["answer"] = answer_text
                question["status"] = "answered" if answer_text else "open"
                question["resolved"] = bool(answer_text)
                if updated is None:
                    updated = question
                break
    db_q = db.query(models.Question).filter(models.Question.id == question_id).first()
    if db_q is not None:
        db_q.answer = answer_text
        db_q.resolved = bool(answer_text)
        if updated is None:
            updated = {
                "id": db_q.id,
                "text": db_q.text,
                "priority": db_q.priority or "planning",
                "priority_num": 2,
                "category": db_q.category or "scope",
                "finding_id": db_q.finding_id or "",
                "evidence": json.loads(db_q.evidence_json or "[]"),
                "status": "answered" if answer_text else "open",
                "resolved": bool(answer_text),
                "answer": answer_text,
            }
    if updated is None:
        raise HTTPException(status_code=404, detail="Question not found")
    analysis.result_json = json.dumps(result)
    _audit(db, request_id, "question_answered", {"question_id": question_id})
    db.commit()
    return updated


@router.patch("/requirements/{requirement_id}", response_model=schemas.RequirementOut)
def update_requirement(requirement_id: str, payload: schemas.RequirementUpdate, db: Session = Depends(get_db)) -> dict[str, Any]:
    record = db.query(models.Requirement).filter(models.Requirement.id == requirement_id).first()
    if record is None:
        raise HTTPException(status_code=404, detail="Requirement not found")
    if payload.statement is not None:
        record.statement = payload.statement
    if payload.status is not None:
        if payload.status not in {"confirmed", "unclear", "missing"}:
            raise HTTPException(status_code=400, detail="Invalid status")
        record.status = payload.status
    if payload.evidence_status is not None:
        record.evidence_status = payload.evidence_status
    _audit(db, record.request_id, "requirement_updated", {"requirement_id": requirement_id})
    db.commit()

    analysis = _latest_analysis(db, record.request_id)
    result = _payload(analysis)
    for req in result["requirements"]:
        if req["id"] == requirement_id:
            if payload.statement is not None:
                req["statement"] = payload.statement
                req["text"] = payload.statement
            if payload.status is not None:
                req["status"] = payload.status
            if payload.evidence_status is not None:
                req["evidence_status"] = payload.evidence_status
            break
    analysis.result_json = json.dumps(result)
    db.commit()
    return next(r for r in result["requirements"] if r["id"] == requirement_id)


@router.get("/requests/{request_id}/brief", response_model=schemas.BriefOut)
def get_brief(request_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    _get_request(db, request_id)
    brief = (
        db.query(models.Brief)
        .filter(models.Brief.request_id == request_id)
        .order_by(models.Brief.version.desc())
        .first()
    )
    if brief is None:
        raise HTTPException(status_code=404, detail="No brief found. Run analysis first.")
    return _brief_dict(brief)


def _save_brief(request_id: str, payload: schemas.BriefUpdate, db: Session) -> dict[str, Any]:
    latest = (
        db.query(models.Brief)
        .filter(models.Brief.request_id == request_id)
        .order_by(models.Brief.version.desc())
        .first()
    )
    if latest is None:
        raise HTTPException(status_code=404, detail="No brief found. Run analysis first.")
    approved = bool(payload.approved) if payload.approved is not None else False
    try:
        unchanged = json.loads(latest.sections_json) == payload.content and bool(latest.approved) == approved
    except ValueError:
        unchanged = False
    if unchanged:
        return _brief_dict(latest)
    # Briefs are append-only: a save creates a new immutable version so the
    # Living Scope Ledger can diff any two versions side by side.
    existing_versions = [
        row.version
        for row in db.query(models.Brief).filter(models.Brief.request_id == request_id).all()
    ]
    version = (max(existing_versions) if existing_versions else 0) + 1
    brief = models.Brief(
        id=_uid(), request_id=request_id, analysis_id=latest.analysis_id,
        version=version, sections_json=json.dumps(payload.content),
        approved=approved, updated_at=_now(),
    )
    db.add(brief)
    _audit(db, request_id, "brief_edited", {"version": version})
    db.commit()
    db.refresh(brief)
    return _brief_dict(brief)


@router.get("/requests/{request_id}/brief/versions")
def brief_versions(request_id: str, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    """Every stored brief version, oldest first, for side-by-side comparison."""
    _get_request(db, request_id)
    rows = (
        db.query(models.Brief)
        .filter(models.Brief.request_id == request_id)
        .order_by(models.Brief.version.asc())
        .all()
    )
    versions = []
    for row in rows:
        try:
            section_count = len(json.loads(row.sections_json or "{}"))
        except ValueError:
            section_count = 0
        versions.append({
            "version": row.version, "approved": row.approved,
            "updated_at": row.updated_at, "sections": section_count,
        })
    return versions


@router.get("/requests/{request_id}/brief/versions/{version}")
def brief_version(request_id: str, version: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    _get_request(db, request_id)
    row = (
        db.query(models.Brief)
        .filter(models.Brief.request_id == request_id, models.Brief.version == version)
        .first()
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Brief version not found")
    return {
        "version": row.version, "approved": row.approved,
        "updated_at": row.updated_at, "content": json.loads(row.sections_json or "{}"),
    }


@router.put("/requests/{request_id}/brief", response_model=schemas.BriefOut)
def update_brief(request_id: str, payload: schemas.BriefUpdate, db: Session = Depends(get_db)) -> dict[str, Any]:
    _get_request(db, request_id)
    return _save_brief(request_id, payload, db)


@router.patch("/requests/{request_id}/brief", response_model=schemas.BriefOut)
def patch_brief(request_id: str, payload: schemas.BriefUpdate, db: Session = Depends(get_db)) -> dict[str, Any]:
    _get_request(db, request_id)
    return _save_brief(request_id, payload, db)


@router.post("/requests/{request_id}/approve", response_model=schemas.BriefOut)
def approve_brief(request_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    record = _get_request(db, request_id)
    brief = (
        db.query(models.Brief)
        .filter(models.Brief.request_id == request_id)
        .order_by(models.Brief.version.desc())
        .first()
    )
    if brief is None:
        raise HTTPException(status_code=404, detail="No brief found. Run analysis first.")
    brief.approved = True
    brief.updated_at = _now()
    record.status = "approved"
    record.updated_at = _now()
    _audit(db, request_id, "brief_approved")
    db.commit()
    return _brief_dict(brief)


@router.get("/requests/{request_id}/export")
def export_brief(
    request_id: str,
    format: str = Query("md", pattern="^(md|txt)$"),
    scope: str = Query("brief", pattern="^(brief|questions)$"),
    db: Session = Depends(get_db),
) -> Response:
    record = _get_request(db, request_id)
    if scope == "questions":
        analysis = (
            db.query(models.Analysis)
            .filter(models.Analysis.request_id == request_id)
            .order_by(models.Analysis.created_at.desc())
            .first()
        )
        if analysis is None:
            raise HTTPException(status_code=404, detail="No analysis found. Run analysis first.")
        payload = json.loads(analysis.result_json)
        questions = payload.get("questions", [])
        lines = [f"# Clarification questions — {record.title}", ""]
        for index, question in enumerate(questions, start=1):
            lines.append(f"{index}. [{question.get('priority', 'planning').upper()}] {question.get('text', '')}")
        markdown = "\n".join(lines).strip() + "\n"
        _audit(db, request_id, "questions_exported", {"format": format, "count": len(questions)})
        db.commit()
        filename = f"questions-{request_id[:8]}.{format}"
        media = "text/plain; charset=utf-8" if format == "txt" else "text/markdown; charset=utf-8"
        return Response(
            content=markdown,
            media_type=media,
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )

    brief = (
        db.query(models.Brief)
        .filter(models.Brief.request_id == request_id)
        .order_by(models.Brief.version.desc())
        .first()
    )
    if brief is None:
        raise HTTPException(status_code=404, detail="No brief found. Run analysis first.")
    markdown = brief_to_markdown(json.loads(brief.sections_json))
    _audit(db, request_id, "brief_exported", {"format": format})
    db.commit()
    if format == "txt":
        return Response(
            content=markdown, media_type="text/plain; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="brief-{request_id[:8]}.txt"'},
        )
    return Response(
        content=markdown, media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="brief-{request_id[:8]}.md"'},
    )


@router.get("/requests/{request_id}/audit", response_model=list[schemas.AuditOut])
def get_audit(request_id: str, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    _get_request(db, request_id)
    events = (
        db.query(models.Audit)
        .filter(models.Audit.request_id == request_id)
        .order_by(models.Audit.created_at.asc())
        .all()
    )
    return [
        {"id": e.id, "action": e.action, "actor": e.actor, "detail": json.loads(e.detail_json), "created_at": e.created_at}
        for e in events
    ]


def _feedback_dict(record: models.Feedback) -> dict[str, Any]:
    return {
        "id": record.id,
        "request_id": record.request_id,
        "target_id": record.target_id,
        "category": record.category,
        "note": record.note,
        "correction": record.correction,
        "model_name": record.model_name,
        "prompt_version": record.prompt_version,
        "reviewed": record.reviewed,
        "created_at": record.created_at,
    }


@router.post("/requests/{request_id}/ask", response_model=schemas.AskOut)
def ask_briefready(request_id: str, payload: schemas.AskRequest, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Answer a question using only the selected request's saved analysis."""
    record = _get_request(db, request_id)
    analysis = _latest_analysis(db, request_id)
    saved = _payload(analysis)
    saved["raw_text"] = record.original_text
    result = answer_about_request(payload.question, saved, request_id)
    _audit(db, request_id, "ask_answered", {"topic": result["topic"]})
    db.commit()
    return result


@router.post("/requests/{request_id}/feedback", response_model=schemas.FeedbackOut, status_code=201)
def add_feedback(
    request_id: str, payload: schemas.FeedbackIn, db: Session = Depends(get_db)
) -> dict[str, Any]:
    """Record a poor-result report with the exact model output that produced it."""
    record = _get_request(db, request_id)
    analysis = _latest_analysis(db, request_id)
    saved = _payload(analysis)
    feedback = models.Feedback(
        id=_uid(),
        request_id=request_id,
        target_id=payload.target_id,
        category=payload.category,
        note=payload.note,
        correction=payload.correction,
        original_output_json=json.dumps(saved),
        model_name=f"{record.model_name}/{settings.llm_model}",
        prompt_version=settings.prompt_version,
    )
    db.add(feedback)
    _audit(db, request_id, "feedback_added", {"category": payload.category, "feedback_id": feedback.id})
    db.commit()
    db.refresh(feedback)
    return _feedback_dict(feedback)


@router.get("/requests/{request_id}/feedback", response_model=list[schemas.FeedbackOut])
def list_feedback(request_id: str, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    _get_request(db, request_id)
    rows = (
        db.query(models.Feedback)
        .filter(models.Feedback.request_id == request_id)
        .order_by(models.Feedback.created_at.asc())
        .all()
    )
    return [_feedback_dict(row) for row in rows]


@router.post("/feedback/{feedback_id}/review", response_model=schemas.FeedbackOut)
def review_feedback(
    feedback_id: str, payload: schemas.FeedbackReview, db: Session = Depends(get_db)
) -> dict[str, Any]:
    """Mark feedback reviewed; optionally export a labelled evaluation fixture.

    Unreviewed feedback is NEVER used to modify production requirements or to
    train a model. Only an explicit human review can promote an example.
    """
    row = db.query(models.Feedback).filter(models.Feedback.id == feedback_id).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Feedback not found")
    row.reviewed = payload.reviewed
    if payload.reviewed and payload.add_to_eval_fixtures and row.correction:
        from pathlib import Path

        fixture = {
            "id": f"reviewed_{row.id[:8]}",
            "category": row.category,
            "source": "human_reviewed_feedback",
            "text": _get_request(db, row.request_id).original_text,
            "expected_correction": row.correction,
            "target_id": row.target_id,
        }
        path = Path(__file__).resolve().parents[2] / "evaluations" / "datasets" / "reviewed_examples.jsonl"
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(fixture, ensure_ascii=False) + "\n")
    _audit(db, row.request_id, "feedback_reviewed", {"feedback_id": feedback_id, "reviewed": payload.reviewed})
    db.commit()
    return _feedback_dict(row)


@router.post("/requests/{request_id}/proposed-changes", response_model=schemas.ProposedChangeOut, status_code=201)
def add_proposed_change(
    request_id: str, payload: schemas.ProposedChangeIn, db: Session = Depends(get_db)
) -> dict[str, Any]:
    """Record a follow-up change without altering the original brief or scope."""
    _get_request(db, request_id)
    change = proposed_change_from_text(payload.text)
    if change is None:
        raise HTTPException(status_code=422, detail="Text was not classified as a modification request")
    analysis = (
        db.query(models.Analysis)
        .filter(models.Analysis.request_id == request_id)
        .order_by(models.Analysis.created_at.desc())
        .first()
    )
    row = models.ProposedChange(
        id=_uid(), request_id=request_id, analysis_id=analysis.id if analysis else None,
        source_text=change["source_text"], normalized_text=change["normalized_text"],
        intent=change["intent"], status=change["status"], confidence=change["confidence"],
        signals_json=json.dumps(change["signals"]),
    )
    db.add(row)
    _audit(db, request_id, "proposed_change_added", {"change_id": row.id})
    db.commit()
    db.refresh(row)
    return _change_dict(row)


@router.get("/requests/{request_id}/proposed-changes", response_model=list[schemas.ProposedChangeOut])
def list_proposed_changes(request_id: str, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    _get_request(db, request_id)
    rows = (
        db.query(models.ProposedChange)
        .filter(models.ProposedChange.request_id == request_id)
        .order_by(models.ProposedChange.created_at.asc())
        .all()
    )
    return [_change_dict(row) for row in rows]


@router.post("/proposed-changes/{change_id}/review", response_model=schemas.ProposedChangeOut)
def review_proposed_change(
    change_id: str, payload: schemas.ProposedChangeReview, db: Session = Depends(get_db)
) -> dict[str, Any]:
    """Human review of a proposed change. Acceptance never auto-edits the brief."""
    row = db.query(models.ProposedChange).filter(models.ProposedChange.id == change_id).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Proposed change not found")
    if payload.decision not in {"accepted", "rejected", "needs_info"}:
        raise HTTPException(status_code=422, detail="Decision must be accepted, rejected or needs_info")
    row.status = payload.decision
    row.review_note = payload.note
    row.reviewed = True
    row.reviewed_at = _now()
    _audit(db, row.request_id, "proposed_change_reviewed", {"change_id": change_id, "decision": payload.decision})
    db.commit()
    db.refresh(row)
    return _change_dict(row)


@router.get("/requests/{request_id}/scope-ledger")
def get_scope_ledger(request_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Living Scope Ledger derived from real stored analysis, briefs, changes and audits."""
    _get_request(db, request_id)
    analysis = (
        db.query(models.Analysis)
        .filter(models.Analysis.request_id == request_id)
        .order_by(models.Analysis.created_at.desc())
        .first()
    )
    payload: dict[str, Any] | None = None
    if analysis is not None:
        payload = _payload(analysis)
        payload.setdefault("created_at", analysis.created_at)
    briefs = (
        db.query(models.Brief)
        .filter(models.Brief.request_id == request_id)
        .order_by(models.Brief.version.asc())
        .all()
    )
    changes = (
        db.query(models.ProposedChange)
        .filter(models.ProposedChange.request_id == request_id)
        .order_by(models.ProposedChange.created_at.asc())
        .all()
    )
    audits = (
        db.query(models.Audit)
        .filter(models.Audit.request_id == request_id)
        .order_by(models.Audit.created_at.asc())
        .all()
    )
    scope_changes = (
        db.query(models.ScopeChange)
        .filter(models.ScopeChange.request_id == request_id)
        .order_by(models.ScopeChange.created_at.asc())
        .all()
    )
    return scope_ledger.build_ledger(request_id, payload, briefs, changes, scope_changes, audits)


@router.post("/requests/{request_id}/client-replies", response_model=schemas.ClientReplyOut, status_code=201)
def add_client_reply(
    request_id: str, payload: schemas.ClientReplyIn, db: Session = Depends(get_db)
) -> dict[str, Any]:
    """Add a new client message to an existing project. The original text is
    preserved exactly and linked to the request. The reply is analyzed
    immediately so it can be compared against the approved baseline without
    overwriting it."""
    record = _get_request(db, request_id)
    reply = models.ClientReply(
        id=_uid(), request_id=request_id, original_text=payload.text, compared_to_version=0,
    )
    db.add(reply)
    db.flush()

    # Analyze the client reply text and persist results linked to this request.
    analysis_id = _uid()
    usage_tracking.set_context(request_id=request_id, analysis_id=analysis_id)
    try:
        result = analyze(payload.text, f"Client reply ({reply.id[:8]})", record.client_name, db=db)
    except Exception as exc:
        usage_tracking.clear_context()
        raise HTTPException(status_code=500, detail=f"Analysis failed: {exc}") from exc

    for index, segment in enumerate(result["segments"]):
        db.add(
            models.Segment(
                id=_uid(), request_id=request_id, index=index, text=segment["text"],
                start_char=segment["start"], end_char=segment["end"],
            )
        )

    analysis = models.Analysis(
        id=analysis_id, request_id=request_id, engine=result["engine"],
        status=result.get("status", "complete"), result_json=json.dumps(result),
    )
    db.add(analysis)
    db.flush()

    for req in result["requirements"]:
        evidence = req.get("evidence") or []
        db.add(
            models.Requirement(
                id=req["id"], request_id=request_id,
                segment_id=evidence[0]["segment_id"] if evidence else "",
                statement=req["statement"], type=req["type"], quote=req.get("quote"),
                start_char=req.get("start_char", -1), end_char=req.get("end_char", -1),
                quote_found=req.get("quote_found", False), semantic_support=req.get("semantic_support", "supported"),
                status=req["status"], conflict_flag=req.get("conflict_flag", False),
                evidence_status=req.get("evidence_status", "needs_confirmation"),
                reason=req.get("reason", ""), llm_confidence=req.get("confidence", 0.0),
            )
        )

    for finding in result["findings"]:
        evidence = finding.get("evidence") or []
        db.add(
            models.Finding(
                id=finding["id"], request_id=request_id, analysis_id=analysis.id, type=finding["type"],
                dimension=finding["dimension"], issue=finding["issue"],
                why_it_matters=finding["why_it_matters"], what_could_go_wrong=finding["what_could_go_wrong"],
                clarification_question=finding["clarification_question"], trigger_text=finding["trigger_text"],
                start_char=evidence[0]["start"] if evidence else -1,
                end_char=evidence[0]["end"] if evidence else -1,
                severity=finding["severity"], evidence_json=json.dumps(evidence),
            )
        )

    for question in result["questions"]:
        evidence = question.get("evidence") or []
        db.add(
            models.Question(
                id=question["id"], analysis_id=analysis.id,
                finding_id=question.get("finding_id", ""), text=question["text"],
                priority=question.get("priority", "planning"), resolved=False,
                answer="", evidence_json=json.dumps(evidence),
            )
        )

    for dep in result.get("dependencies", []):
        db.add(
            models.Dependency(
                id=_uid(), request_id=request_id,
                from_requirement=dep.get("from_requirement", ""), to_decision=dep.get("to_decision", ""),
                explanation=dep.get("explanation", ""),
            )
        )

    reply.analysis_id = analysis_id
    _audit(db, request_id, "client_reply_added", {"reply_id": reply.id, "analysis_id": analysis_id, "chars": len(payload.text)})
    usage_tracking.clear_context()
    db.commit()
    db.refresh(reply)
    return {
        "id": reply.id,
        "request_id": reply.request_id,
        "original_text": reply.original_text,
        "analysis_id": reply.analysis_id,
        "compared_to_version": reply.compared_to_version,
        "created_at": reply.created_at,
    }


@router.get("/requests/{request_id}/client-replies", response_model=list[schemas.ClientReplyOut])
def list_client_replies(request_id: str, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    _get_request(db, request_id)
    rows = (
        db.query(models.ClientReply)
        .filter(models.ClientReply.request_id == request_id)
        .order_by(models.ClientReply.created_at.asc())
        .all()
    )
    return [
        {
            "id": r.id,
            "request_id": r.request_id,
            "original_text": r.original_text,
            "analysis_id": r.analysis_id,
            "compared_to_version": r.compared_to_version,
            "created_at": r.created_at,
        }
        for r in rows
    ]


@router.post("/requests/{request_id}/scope-comparison", response_model=schemas.ScopeComparisonOut, status_code=201)
def create_scope_comparison(
    request_id: str, payload: schemas.ScopeComparisonIn, db: Session = Depends(get_db)
) -> dict[str, Any]:
    """Compare a new client reply analysis against the previous approved brief
    version and produce scope change records (added / removed / modified /
    unchanged requirements, decision changes, conflicts)."""
    _get_request(db, request_id)

    # Load the new analysis.
    new_analysis = (
        db.query(models.Analysis)
        .filter(models.Analysis.id == payload.new_analysis_id, models.Analysis.request_id == request_id)
        .first()
    )
    if new_analysis is None:
        raise HTTPException(status_code=404, detail="New analysis not found")
    right = _payload(new_analysis)
    right.setdefault("created_at", new_analysis.created_at)

    # Load the baseline brief version.
    baseline = (
        db.query(models.Brief)
        .filter(models.Brief.request_id == request_id, models.Brief.version == payload.baseline_brief_version)
        .first()
    )
    if baseline is None:
        raise HTTPException(status_code=404, detail="Baseline brief version not found")
    baseline_content = json.loads(baseline.sections_json or "{}")

    # Load the baseline analysis for the left side (the approved scope).
    left_analysis = None
    if baseline.analysis_id:
        left_analysis = (
            db.query(models.Analysis)
            .filter(models.Analysis.id == baseline.analysis_id)
            .first()
        )
    if left_analysis is None:
        raise HTTPException(status_code=404, detail="No baseline analysis found")
    left = _payload(left_analysis)
    left.setdefault("created_at", left_analysis.created_at)

    # Match the client reply that produced this analysis (fall back to latest).
    client_reply = (
        db.query(models.ClientReply)
        .filter(
            models.ClientReply.request_id == request_id,
            models.ClientReply.analysis_id == payload.new_analysis_id,
        )
        .first()
    )
    if client_reply is None:
        client_reply = (
            db.query(models.ClientReply)
            .filter(models.ClientReply.request_id == request_id)
            .order_by(models.ClientReply.created_at.desc())
            .first()
        )

    result = scope_comparison.compare_scope(
        request_id=request_id,
        left_analysis=left,
        right_analysis=right,
        baseline_version=payload.baseline_brief_version,
        new_version=(baseline.version + 1),
        client_reply_text=client_reply.original_text if client_reply else None,
    )

    # Persist scope change records.
    change_records = scope_comparison.build_scope_changes_from_comparison(
        result, client_reply_id=client_reply.id if client_reply else None
    )
    for cr in change_records:
        row = models.ScopeChange(
            id=_uid(),
            request_id=request_id,
            client_reply_id=cr.get("client_reply_id"),
            change_type=cr["change_type"],
            requirement_id=cr.get("requirement_id", ""),
            old_statement=cr.get("old_statement", ""),
            new_statement=cr.get("new_statement", ""),
            old_quote=cr.get("old_quote"),
            new_quote=cr.get("new_quote"),
            old_start_char=cr.get("old_start_char", -1),
            old_end_char=cr.get("old_end_char", -1),
            new_start_char=cr.get("new_start_char", -1),
            new_end_char=cr.get("new_end_char", -1),
            explanation=cr.get("explanation", ""),
            impact=cr.get("impact", ""),
            status=cr.get("status", "pending"),
        )
        db.add(row)
    _audit(
        db,
        request_id,
        "scope_comparison_created",
        {
            "comparison_id": result["comparison_id"],
            "baseline_version": payload.baseline_brief_version,
            "added": result["summary"]["added"],
            "removed": result["summary"]["removed"],
            "modified": result["summary"]["modified"],
        },
    )
    db.commit()
    return result


@router.get("/requests/{request_id}/scope-changes", response_model=list[schemas.ScopeChangeOut])
def list_scope_changes(request_id: str, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    _get_request(db, request_id)
    rows = (
        db.query(models.ScopeChange)
        .filter(models.ScopeChange.request_id == request_id)
        .order_by(models.ScopeChange.created_at.asc())
        .all()
    )
    return [_scope_change_dict(r) for r in rows]


@router.post("/scope-changes/{change_id}/review", response_model=schemas.ScopeChangeOut)
def review_scope_change(
    change_id: str,
    payload: schemas.ScopeChangeReview,
    current_user: models.User | None = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Approve or reject a proposed scope change. Approval creates a new brief
    version; rejection keeps the change in history as rejected."""
    if payload.decision not in {"approved", "rejected"}:
        raise HTTPException(status_code=422, detail="Decision must be approved or rejected")
    row = db.query(models.ScopeChange).filter(models.ScopeChange.id == change_id).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Scope change not found")
    actor = current_user.email if current_user else "project owner"
    row.status = payload.decision
    row.reviewed = True
    row.review_note = payload.note
    row.reviewed_at = _now()
    row.reviewed_by = actor
    _audit(db, row.request_id, "scope_change_reviewed", {"change_id": change_id, "decision": payload.decision, "actor": actor})
    if current_user:
        req_row = db.query(models.Request).filter(models.Request.id == row.request_id).first()
        ws_id = getattr(req_row, "workspace_id", None) if req_row else None
        if ws_id:
            log_activity(
                db, current_user.id, "scope_change_reviewed",
                workspace_id=ws_id, project_id=row.request_id,
                detail={"change_id": change_id, "decision": payload.decision, "change_type": row.change_type},
            )

    # If approved and this is a requirement change, create a new brief version.
    if payload.decision == "approved" and row.change_type in {"added", "removed", "modified"}:
        latest_brief = (
            db.query(models.Brief)
            .filter(models.Brief.request_id == row.request_id)
            .order_by(models.Brief.version.desc())
            .first()
        )
        if latest_brief is not None:
            new_version = latest_brief.version + 1
            content = json.loads(latest_brief.sections_json or "{}")
            # Apply the change to the brief content (append a scope-change note).
            scope_notes_key = "Scope Changes"
            note = f"[{_now()}] {row.change_type}: {row.new_statement or row.old_statement}"
            existing = content.get(scope_notes_key, "")
            content[scope_notes_key] = (existing + "\n" + note).strip() if existing else note
            new_brief = models.Brief(
                id=_uid(),
                request_id=row.request_id,
                analysis_id=latest_brief.analysis_id,
                version=new_version,
                sections_json=json.dumps(content),
                approved=False,
                updated_at=_now(),
            )
            db.add(new_brief)
            _audit(db, row.request_id, "brief_version_created", {"version": new_version, "trigger": "scope_change_approved"})

    db.commit()
    db.refresh(row)
    return _scope_change_dict(row)


def _scope_change_dict(record: models.ScopeChange) -> dict[str, Any]:
    return {
        "id": record.id,
        "request_id": record.request_id,
        "client_reply_id": record.client_reply_id,
        "change_type": record.change_type,
        "requirement_id": record.requirement_id,
        "old_statement": record.old_statement,
        "new_statement": record.new_statement,
        "old_quote": record.old_quote,
        "new_quote": record.new_quote,
        "old_start_char": record.old_start_char,
        "old_end_char": record.old_end_char,
        "new_start_char": record.new_start_char,
        "new_end_char": record.new_end_char,
        "explanation": record.explanation,
        "impact": record.impact,
        "status": record.status,
        "reviewed_by": record.reviewed_by,
        "review_note": record.review_note,
        "reviewed_at": record.reviewed_at,
        "created_at": record.created_at,
    }


@router.get("/requests/{request_id}/comments", response_model=list[schemas.CommentOut])
def get_comments(request_id: str, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    _get_request(db, request_id)
    comments = (
        db.query(models.Comment)
        .filter(models.Comment.request_id == request_id)
        .order_by(models.Comment.created_at.asc())
        .all()
    )
    return [
        {"id": c.id, "author": c.author, "body": c.body, "created_at": c.created_at} for c in comments
    ]


@router.post("/requests/{request_id}/comments", response_model=schemas.CommentOut, status_code=201)
def add_comment(request_id: str, payload: schemas.CommentIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    _get_request(db, request_id)
    comment = models.Comment(id=_uid(), request_id=request_id, author=payload.author, body=payload.body)
    db.add(comment)
    _audit(db, request_id, "comment_added", {"author": payload.author})
    db.commit()
    db.refresh(comment)
    return {"id": comment.id, "author": comment.author, "body": comment.body, "created_at": comment.created_at}


# ---------------------------------------------------------------------------
# Improvement 3: Authentication routes
# ---------------------------------------------------------------------------

@router.post("/auth/register", response_model=schemas.UserRegisterOut, status_code=201)
def register_user(payload: schemas.UserRegisterIn, db: Session = Depends(get_db)):
    try:
        user = create_user(db, payload.email, payload.password, payload.name)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    log_activity(db, user.id, "user_registered", detail={"email": user.email})
    return {
        "id": user.id, "email": user.email, "name": user.name, "created_at": user.created_at,
    }


@router.post("/auth/login", response_model=schemas.UserLoginOut)
def login_user(payload: schemas.UserLoginIn, db: Session = Depends(get_db)):
    user = authenticate_user(db, payload.email, payload.password)
    if user is None:
        raise HTTPException(status_code=401, detail="Invalid email or password")
    token, _ = create_session(db, user.id)
    log_activity(db, user.id, "user_logged_in", detail={"email": user.email})
    return {
        "id": user.id, "email": user.email, "name": user.name,
        "token": token,
        "expires_at": (datetime.now(timezone.utc) + timedelta(hours=24)).isoformat(),
    }


@router.post("/auth/logout")
def logout_user(
    authorization: str | None = Header(default=None, alias="Authorization"),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    if authorization and authorization.startswith("Bearer "):
        token = authorization[len("Bearer "):].strip()
        revoke_session(db, token)
    return {"status": "logged out"}


@router.get("/auth/me", response_model=schemas.UserOut)
def get_current_user_info(
    current_user: models.User | None = Depends(get_current_user)
):
    if current_user is None:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return {
        "id": current_user.id, "email": current_user.email, "name": current_user.name,
        "is_active": current_user.is_active, "created_at": current_user.created_at,
    }


# ---------------------------------------------------------------------------
# Improvement 3: Workspace routes
# ---------------------------------------------------------------------------

@router.post("/workspaces", response_model=schemas.WorkspaceOut, status_code=201)
def create_workspace_api(
    payload: schemas.WorkspaceCreateIn,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
):
    workspace = create_workspace(
        db, current_user, payload.name, payload.slug, payload.description
    )
    log_activity(
        db, current_user.id, "workspace_created",
        workspace_id=workspace.id, detail={"name": workspace.name},
    )
    return {
        "id": workspace.id, "name": workspace.name, "slug": workspace.slug,
        "owner_id": workspace.owner_id, "description": workspace.description,
        "created_at": workspace.created_at, "updated_at": workspace.updated_at,
    }


@router.get("/workspaces", response_model=list[schemas.WorkspaceOut])
def list_workspaces_api(
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
):
    workspaces = get_user_workspaces(db, current_user)
    return workspaces


@router.get("/workspaces/{workspace_id}/members", response_model=list[schemas.WorkspaceMembershipOut])
def list_workspace_members_api(
    workspace_id: str,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
):
    allowed, _ = check_workspace_access(db, current_user, workspace_id)
    if not allowed:
        raise HTTPException(status_code=403, detail="Workspace access denied")
    memberships = (
        db.query(models.WorkspaceMembership)
        .filter(models.WorkspaceMembership.workspace_id == workspace_id)
        .all()
    )
    enriched = []
    for m in memberships:
        user = db.query(models.User).filter(models.User.id == m.user_id).first()
        enriched.append({
            "id": m.id,
            "workspace_id": m.workspace_id,
            "user_id": m.user_id,
            "role": m.role,
            "created_at": m.created_at,
            "email": user.email if user else None,
            "name": user.name if user else None,
        })
    return enriched


@router.post("/workspaces/{workspace_id}/members", response_model=schemas.WorkspaceMembershipOut, status_code=201)
def add_workspace_member_api(
    workspace_id: str,
    payload: schemas.UserOut,  # reuse: expects id/email/name
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
):
    allowed, role = check_workspace_access(
        db, current_user, workspace_id, {"owner", "admin"}
    )
    if not allowed:
        raise HTTPException(status_code=403, detail="Only workspace owners/admins can add members")
    user = db.query(models.User).filter(models.User.id == payload.id).first()
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    workspace = db.query(models.Workspace).filter(models.Workspace.id == workspace_id).first()
    if workspace is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    membership = add_workspace_member(db, workspace, user, payload.name or "viewer")
    log_activity(
        db, current_user.id, "workspace_member_added",
        workspace_id=workspace_id,
        detail={"user_id": user.id, "role": membership.role},
    )
    return membership


@router.post("/workspaces/{workspace_id}/invitations", response_model=schemas.InvitationOut, status_code=201)
def create_workspace_invitation_api(
    workspace_id: str,
    payload: schemas.InvitationCreateIn,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
):
    allowed, role = check_workspace_access(
        db, current_user, workspace_id, {"owner", "admin"}
    )
    if not allowed:
        raise HTTPException(status_code=403, detail="Only workspace owners/admins can invite")
    workspace = db.query(models.Workspace).filter(models.Workspace.id == workspace_id).first()
    if workspace is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    invitation = create_invitation(db, workspace, current_user, payload.email, payload.role)
    log_activity(
        db, current_user.id, "invitation_created",
        workspace_id=workspace_id,
        detail={"email": invitation.email, "role": invitation.role},
    )
    return {
        "id": invitation.id, "workspace_id": invitation.workspace_id, "email": invitation.email,
        "role": invitation.role, "accepted": invitation.accepted, "revoked": invitation.revoked,
        "expires_at": invitation.expires_at, "created_at": invitation.created_at,
        "token": invitation.token,
    }


@router.post("/invitations/accept", response_model=schemas.WorkspaceMembershipOut)
def accept_workspace_invitation_api(
    payload: schemas.InvitationAcceptIn,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
):
    membership = accept_invitation(db, payload.token, current_user)
    if membership is None:
        raise HTTPException(status_code=404, detail="Invalid or expired invitation")
    return membership


@router.get("/workspaces/{workspace_id}/invitations", response_model=list[schemas.InvitationOut])
def list_workspace_invitations_api(
    workspace_id: str,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
):
    allowed, _ = check_workspace_access(db, current_user, workspace_id, {"owner", "admin"})
    if not allowed:
        raise HTTPException(status_code=403, detail="Only workspace owners/admins can view invitations")
    rows = (
        db.query(models.Invitation)
        .filter(models.Invitation.workspace_id == workspace_id)
        .order_by(models.Invitation.created_at.desc())
        .all()
    )
    return [
        {
            "id": r.id, "workspace_id": r.workspace_id, "email": r.email,
            "role": r.role, "accepted": r.accepted, "revoked": r.revoked,
            "expires_at": r.expires_at, "created_at": r.created_at, "token": None,
        }
        for r in rows
    ]


@router.get("/workspaces/{workspace_id}/activity", response_model=list[schemas.ActivityLogOut])
def list_workspace_activity_api(
    workspace_id: str,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
):
    allowed, _ = check_workspace_access(db, current_user, workspace_id)
    if not allowed:
        raise HTTPException(status_code=403, detail="Workspace access denied")
    logs = (
        db.query(models.ActivityLog)
        .filter(models.ActivityLog.workspace_id == workspace_id)
        .order_by(models.ActivityLog.created_at.desc())
        .limit(100)
        .all()
    )
    result = []
    for entry in logs:
        try:
            detail = json.loads(entry.detail_json or "{}")
            if not isinstance(detail, dict):
                detail = {"value": detail}
        except ValueError:
            detail = {}
        result.append({
            "id": entry.id,
            "workspace_id": entry.workspace_id,
            "project_id": entry.project_id,
            "user_id": entry.user_id,
            "action": entry.action,
            "detail": detail,
            "created_at": entry.created_at,
        })
    return result


# ---------------------------------------------------------------------------
# Improvement 3: Project access control (workspace-scoped)
# ---------------------------------------------------------------------------

@router.get("/workspaces/{workspace_id}/projects", response_model=list[schemas.ProjectWithAccess])
def list_workspace_projects_api(
    workspace_id: str,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
):
    """List projects belonging to one workspace. Requires workspace membership."""
    allowed, role = check_workspace_access(db, current_user, workspace_id)
    if not allowed:
        raise HTTPException(status_code=403, detail="Workspace access denied")
    workspace = db.query(models.Workspace).filter(models.Workspace.id == workspace_id).first()
    if workspace is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    projects = (
        db.query(models.Project)
        .filter(models.Project.workspace_id == workspace_id)
        .order_by(models.Project.updated_at.desc())
        .all()
    )
    return [
        {
            "id": p.id,
            "workspace_id": p.workspace_id,
            "request_id": p.request_id,
            "name": p.name,
            "slug": p.slug,
            "description": p.description,
            "project_type": p.project_type,
            "lifecycle_status": p.lifecycle_status,
            "created_at": p.created_at,
            "updated_at": p.updated_at,
            "workspace_name": workspace.name,
            "user_role": role or "viewer",
        }
        for p in projects
    ]


@router.post("/workspaces/{workspace_id}/projects/{project_id}")
def assign_project_to_workspace_api(
    workspace_id: str,
    project_id: str,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
):
    """Attach an existing project to a workspace (requires editor+ role)."""
    allowed, role = check_workspace_access(db, current_user, workspace_id, {"owner", "admin", "editor"})
    if not allowed:
        raise HTTPException(status_code=403, detail="Only editors or above can assign projects")
    project = db.query(models.Project).filter(models.Project.id == project_id).first()
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    if project.workspace_id and project.workspace_id != workspace_id:
        raise HTTPException(status_code=409, detail="Project already belongs to another workspace")
    project.workspace_id = workspace_id
    project.updated_at = _now()
    log_activity(
        db, current_user.id, "project_assigned_to_workspace",
        workspace_id=workspace_id, project_id=project_id,
    )
    db.commit()
    return {"status": "assigned", "project_id": project_id, "workspace_id": workspace_id}


# ---------------------------------------------------------------------------
# Question Loop API: adaptive question-asking with stopping criteria
# ---------------------------------------------------------------------------

@router.post("/requests/{request_id}/question-loop/start", response_model=schemas.QuestionLoopStartOut, status_code=201)
def start_question_loop(
    request_id: str,
    payload: schemas.QuestionLoopStartIn,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
):
    """Start a question-asking loop for an analysed request.

    Generates contextual questions from the extracted requirements and
    returns the first batch. The loop will auto-stop based on:
    - user requesting SRS generation
    - max total questions (default 10)
    - max rounds (default 3)
    - SRS-readiness gate (core categories covered)
    """
    _get_request(db, request_id)

    # Load the latest analysis and its requirements
    analysis = (
        db.query(models.Analysis)
        .filter(models.Analysis.request_id == request_id)
        .order_by(models.Analysis.created_at.desc())
        .first()
    )
    if analysis is None:
        raise HTTPException(status_code=404, detail="No analysis found. Run analysis first.")

    payload_data = json.loads(analysis.result_json)
    requirements = payload_data.get("requirements", [])
    existing_questions = payload_data.get("questions", [])

    record = _get_request(db, request_id)
    result = QuestionLoopService.start_session(
        db=db,
        request_id=request_id,
        analysis_id=analysis.id,
        raw_text=record.original_text or payload_data.get("raw_text", ""),
        extracted_requirements=requirements,
        existing_questions=existing_questions,
    )
    try:
        payload_data["question_loop"] = result
        analysis.result_json = json.dumps(payload_data)
        db.commit()
    except Exception:
        pass
    return result


@router.get("/requests/{request_id}/question-loop/next", response_model=schemas.QuestionLoopNextOut)
def get_next_loop_questions(
    request_id: str,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
):
    """Get the next batch of questions for the active question loop."""
    _get_request(db, request_id)

    analysis = (
        db.query(models.Analysis)
        .filter(models.Analysis.request_id == request_id)
        .order_by(models.Analysis.created_at.desc())
        .first()
    )
    if analysis is None:
        raise HTTPException(status_code=404, detail="No analysis found")

    session = (
        db.query(models.QuestionSession)
        .filter(models.QuestionSession.request_id == request_id)
        .order_by(models.QuestionSession.created_at.desc())
        .first()
    )
    if session is None:
        raise HTTPException(status_code=404, detail="No question loop session found. Start one first.")

    return QuestionLoopService.get_next_questions(db, session.id)


@router.post("/requests/{request_id}/question-loop/answer", response_model=schemas.QuestionLoopAnswerOut)
def submit_loop_answer(
    request_id: str,
    payload: schemas.QuestionLoopAnswerIn,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
):
    """Submit an answer to a question in the active loop."""
    _get_request(db, request_id)

    session = (
        db.query(models.QuestionSession)
        .filter(models.QuestionSession.request_id == request_id)
        .order_by(models.QuestionSession.created_at.desc())
        .first()
    )
    if session is None:
        raise HTTPException(status_code=404, detail="No question loop session found")

    return QuestionLoopService.submit_answer(
        db=db, session_id=session.id, question_id=payload.question_id, answer=payload.answer
    )


@router.get("/requests/{request_id}/question-loop/status", response_model=schemas.QuestionLoopStatusOut)
def get_loop_status(
    request_id: str,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
):
    """Check the current loop status and SRS readiness."""
    _get_request(db, request_id)

    session = (
        db.query(models.QuestionSession)
        .filter(models.QuestionSession.request_id == request_id)
        .order_by(models.QuestionSession.created_at.desc())
        .first()
    )
    if session is None:
        raise HTTPException(status_code=404, detail="No question loop session found")

    return QuestionLoopService.get_status(db, session.id)


@router.get("/requests/{request_id}/question-loop/srs-data", response_model=schemas.QuestionLoopSRSOut)
def get_loop_srs_data(
    request_id: str,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
):
    """Get all collected Q&A formatted for SRS generation.

    Unanswered items are marked "TBD — not specified". Use this output
    to feed the SRS generator.
    """
    _get_request(db, request_id)

    session = (
        db.query(models.QuestionSession)
        .filter(models.QuestionSession.request_id == request_id)
        .order_by(models.QuestionSession.created_at.desc())
        .first()
    )
    if session is None:
        raise HTTPException(status_code=404, detail="No question loop session found")

    return QuestionLoopService.get_qa_for_srs(db, session.id)


@router.post("/requests/{request_id}/question-loop/stop", response_model=schemas.QuestionLoopStatusOut)
def stop_question_loop(
    request_id: str,
    payload: schemas.QuestionLoopStopIn,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
):
    """Stop the loop on the user's request ("Generate SRS now").

    Unanswered questions remain unresolved and are exported as
    "TBD — not specified" by the srs-data endpoint.
    """
    _get_request(db, request_id)

    session = (
        db.query(models.QuestionSession)
        .filter(models.QuestionSession.request_id == request_id)
        .order_by(models.QuestionSession.created_at.desc())
        .first()
    )
    if session is None:
        raise HTTPException(status_code=404, detail="No question loop session found")

    result = QuestionLoopService.stop_session(db, session.id, payload.reason or "Stopped by user")
    if result.get("requires_minimum"):
        raise HTTPException(status_code=400, detail=result["error"])
    if "error" in result:
        raise HTTPException(status_code=404, detail=result["error"])
    return result

