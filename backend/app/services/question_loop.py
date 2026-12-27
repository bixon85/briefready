"""Single-shot 15-question session service (5-per-batch, NO LLM looping).

To respect API rate limits and deliver fast, consistent discovery:
  - Generates up to 15 deeply relevant questions in ONE single LLM call.
  - Serves them in batches of 5 (Batch 1: Q1–Q5 required, Batch 2: Q6–Q10,
    Batch 3: Q11–Q15).
  - Never calls the LLM in a follow-up loop.
  - First 5 questions must be answered; after that the user can stop at any
    point and generate the plan/SRS with remaining items marked TBD.
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any

from app import models
from app.services.questions import (
    BATCH_SIZE,
    MIN_REQUIRED_ANSWERS,
    TOTAL_TARGET_QUESTIONS,
    categorize_question,
    generate_llm_questions,
)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _uid() -> str:
    return uuid.uuid4().hex


def _question_category(question) -> str:
    """Return the stored SRS category, classifying legacy 'general' rows."""
    if question.category and question.category != "general":
        return question.category
    return categorize_question(question.text or "")


def _session_questions(db, session: models.QuestionSession) -> list[models.Question]:
    """Return ONLY the ordered questions belonging to this session (max 15)."""
    if not session.analysis_id:
        return []
    all_rows = (
        db.query(models.Question)
        .filter(models.Question.analysis_id == session.analysis_id)
        .order_by(models.Question.created_at.asc())
        .all()
    )
    # Prefer the exact ordered IDs saved in analysis.result_json["question_loop"].
    analysis = (
        db.query(models.Analysis)
        .filter(models.Analysis.id == session.analysis_id)
        .first()
    )
    if analysis and analysis.result_json:
        try:
            payload = json.loads(analysis.result_json)
            ql = payload.get("question_loop") if isinstance(payload, dict) else None
            saved_ids = [
                str(q.get("id"))
                for q in ((ql or {}).get("questions") or [])
                if isinstance(q, dict) and q.get("id")
            ]
            if saved_ids:
                by_id = {r.id: r for r in all_rows}
                ordered = [by_id[qid] for qid in saved_ids if qid in by_id]
                if ordered:
                    return ordered[:MAX_TOTAL_QUESTIONS]
        except (TypeError, ValueError):
            pass
    # Fallback: prefer generated llm_ questions over rule-only finding rows
    llm_rows = [r for r in all_rows if str(r.id).startswith("llm_")]
    if llm_rows:
        return llm_rows[:MAX_TOTAL_QUESTIONS]
    return all_rows[:MAX_TOTAL_QUESTIONS]


MAX_TOTAL_QUESTIONS = TOTAL_TARGET_QUESTIONS
MAX_ROUNDS = 1  # No repeated LLM looping!

SRS_READY_CATEGORIES = {
    "platform",
    "users",
    "functionality",
    "constraints",
    "acceptance",
}


class QuestionLoopService:
    """Manages the single-shot 15-question discovery session (5 per batch)."""

    @staticmethod
    def start_session(
        db,
        request_id: str,
        analysis_id: str | None,
        raw_text: str,
        extracted_requirements: list[dict[str, Any]],
        existing_questions: list[dict[str, Any]] | None = None,
        pregenerated_questions: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        """Create a question session with all 15 questions prepared in ONE call."""
        session = models.QuestionSession(
            id=_uid(),
            request_id=request_id,
            analysis_id=analysis_id,
            current_round=0,
            total_questions_asked=0,
            status="active",
            categories_covered_json="[]",
            created_at=_now(),
            updated_at=_now(),
        )
        db.add(session)
        db.commit()
        db.refresh(session)

        # Reuse pre-generated 15 questions from pipeline analysis if available
        # so we NEVER make a duplicate LLM API call for the same request.
        generated: list[dict[str, Any]] = []
        if pregenerated_questions:
            generated = [
                q for q in pregenerated_questions
                if str(q.get("text") or "").strip()
            ][:MAX_TOTAL_QUESTIONS]

        if not generated:
            generated = generate_llm_questions(
                user_text=raw_text,
                extracted_requirements=extracted_requirements,
                already_asked=None,
                max_questions=MAX_TOTAL_QUESTIONS,
                db=db,
            )

        persisted: list[dict[str, Any]] = []
        existing_ids: set[str] = set()
        if analysis_id:
            existing_rows = (
                db.query(models.Question)
                .filter(models.Question.analysis_id == analysis_id)
                .all()
            )
            existing_ids = {r.id for r in existing_rows}

        if analysis_id:
            for idx, q in enumerate(generated):
                qid = str(q.get("id") or f"llm_{uuid.uuid4().hex[:8]}")
                category = q.get("category") or categorize_question(q.get("text", ""))
                if qid not in existing_ids:
                    row = models.Question(
                        id=qid,
                        analysis_id=analysis_id,
                        finding_id=q.get("finding_id", ""),
                        text=q["text"],
                        priority=q.get("priority", "planning"),
                        category=category,
                        resolved=False,
                        answer="",
                        evidence_json=json.dumps(q.get("evidence", [])),
                        created_at=_now(),
                    )
                    db.add(row)
                    existing_ids.add(qid)
                persisted.append(
                    {
                        **q,
                        "id": qid,
                        "category": category,
                        "batch": (idx // BATCH_SIZE) + 1,
                        "position": idx + 1,
                        "required": idx < MIN_REQUIRED_ANSWERS,
                    }
                )
        else:
            persisted = generated

        db.flush()
        session.current_round = 1
        session.total_questions_asked = len(persisted)
        session.updated_at = _now()
        db.commit()

        return QuestionLoopService._session_summary(db, session, persisted)

    @staticmethod
    def get_next_questions(
        db,
        session_id: str,
        limit: int = BATCH_SIZE,
    ) -> dict[str, Any]:
        """Return the next batch of up to 5 unanswered pre-generated questions.

        Never triggers additional LLM calls / follow-up loops.
        """
        session = (
            db.query(models.QuestionSession)
            .filter(models.QuestionSession.id == session_id)
            .first()
        )
        if session is None:
            return {"questions": [], "stopped": True, "reason": "Session not found"}

        if session.status != "active":
            return {
                "questions": [],
                "stopped": True,
                "reason": session.stopped_reason or f"Session {session.status}",
            }

        session_qs = _session_questions(db, session)
        unanswered = [q for q in session_qs if not q.answer and not q.resolved][:limit]

        if not unanswered:
            reason = f"All {len(session_qs) or session.total_questions_asked} questions answered"
            session.status = "completed"
            session.stopped_reason = reason
            session.updated_at = _now()
            db.commit()
            return {"questions": [], "stopped": True, "reason": reason}

        answered_count = sum(1 for q in session_qs if q.answer and q.resolved)
        current_batch = (answered_count // BATCH_SIZE) + 1

        q_list = [
            {
                "id": q.id,
                "text": q.text,
                "category": _question_category(q),
                "priority": q.priority or "planning",
                "source": "llm" if str(q.id).startswith("llm_") else "contextual",
                "evidence": json.loads(q.evidence_json or "[]"),
                "status": "open",
                "resolved": False,
                "answer": "",
                "batch": current_batch,
            }
            for q in unanswered
        ]
        return {
            "questions": q_list,
            "stopped": False,
            "round": current_batch,
            "total_asked": session.total_questions_asked,
        }

    @staticmethod
    def submit_answer(
        db,
        session_id: str,
        question_id: str,
        answer: str,
    ) -> dict[str, Any]:
        """Record an answer to a question and update session state."""
        session = (
            db.query(models.QuestionSession)
            .filter(models.QuestionSession.id == session_id)
            .first()
        )
        if session is None:
            return {"error": "Session not found"}

        question = (
            db.query(models.Question)
            .filter(models.Question.id == question_id)
            .first()
        )
        if question is None:
            return {"error": "Question not found"}

        answer_text = (answer or "").strip()
        question.answer = answer_text
        question.resolved = bool(answer_text)

        cat = question.category if question.category and question.category != "general" else _question_category(question)
        question.category = cat
        covered = json.loads(session.categories_covered_json or "[]")
        if answer_text and cat and cat not in covered:
            covered.append(cat)
            session.categories_covered_json = json.dumps(covered)

        session_qs = _session_questions(db, session)
        answered_count = sum(1 for q in session_qs if q.answer and q.resolved)
        total_count = len(session_qs)
        session.total_questions_asked = total_count
        session.current_round = min(3, (answered_count // BATCH_SIZE) + 1)
        session.updated_at = _now()
        db.commit()

        stopped = False
        reason = ""
        if total_count > 0 and answered_count >= total_count:
            session.status = "completed"
            reason = f"All {total_count} questions answered"
            session.stopped_reason = reason
            session.updated_at = _now()
            db.commit()
            stopped = True

        return {
            "question_id": question_id,
            "answer": question.answer,
            "category": cat,
            "stopped": stopped,
            "reason": reason,
            "total_asked": session.total_questions_asked,
            "round": session.current_round,
        }

    @staticmethod
    def stop_session(
        db,
        session_id: str,
        reason: str = "Stopped by user",
        require_minimum: bool = True,
    ) -> dict[str, Any]:
        """Stop after answering at least the first 5 questions."""
        session = (
            db.query(models.QuestionSession)
            .filter(models.QuestionSession.id == session_id)
            .first()
        )
        if session is None:
            return {"error": "Session not found"}

        if require_minimum and session.status == "active":
            questions = _session_questions(db, session)
            answered_count = sum(1 for q in questions if q.answer and q.resolved)
            required = min(MIN_REQUIRED_ANSWERS, len(questions)) if questions else 0
            if answered_count < required:
                return {
                    "error": f"Please answer the first {required} questions before stopping ({answered_count}/{required} answered).",
                    "requires_minimum": True,
                    "answered_count": answered_count,
                    "required_count": required,
                }

        if session.status == "active":
            session.status = "completed"
            session.stopped_reason = reason
            session.updated_at = _now()
            db.commit()
        return QuestionLoopService.get_status(db, session_id)

    @staticmethod
    def get_status(db, session_id: str) -> dict[str, Any]:
        session = (
            db.query(models.QuestionSession)
            .filter(models.QuestionSession.id == session_id)
            .first()
        )
        if session is None:
            return {"error": "Session not found"}

        questions = _session_questions(db, session)
        answered = [q for q in questions if q.answer and q.resolved]
        unanswered = [q for q in questions if not q.answer and not q.resolved]
        required = min(MIN_REQUIRED_ANSWERS, len(questions)) if questions else 0
        can_stop = len(answered) >= required or session.status != "active"

        covered = set(json.loads(session.categories_covered_json or "[]"))
        missing_categories = SRS_READY_CATEGORIES - covered
        stopped = session.status != "active"

        return {
            "session_id": session_id,
            "status": session.status,
            "round": session.current_round,
            "total_asked": len(questions),
            "max_questions": MAX_TOTAL_QUESTIONS,
            "max_rounds": 3,  # 3 batches of 5 questions
            "answered_count": len(answered),
            "unanswered_count": len(unanswered),
            "categories_covered": sorted(covered),
            "missing_categories": sorted(missing_categories),
            "srs_ready": len(answered) >= required,
            "can_generate_srs": can_stop,
            "stop_reason": session.stopped_reason if stopped else "",
            "stopped": stopped,
        }

    @staticmethod
    def get_qa_for_srs(db, session_id: str) -> dict[str, Any]:
        session = (
            db.query(models.QuestionSession)
            .filter(models.QuestionSession.id == session_id)
            .first()
        )
        if session is None:
            return {"error": "Session not found"}

        questions = _session_questions(db, session)

        qa_list = []
        for q in questions:
            qa_list.append({
                "id": q.id,
                "question": q.text,
                "category": _question_category(q),
                "answer": q.answer or "TBD — not specified",
                "answered": bool(q.answer and q.resolved),
                "evidence": json.loads(q.evidence_json or "[]"),
            })

        covered = set(json.loads(session.categories_covered_json or "[]"))
        missing = SRS_READY_CATEGORIES - covered
        answered_count = sum(1 for q in qa_list if q["answered"])
        required = min(MIN_REQUIRED_ANSWERS, len(qa_list)) if qa_list else 0

        return {
            "session_id": session_id,
            "request_id": session.request_id,
            "analysis_id": session.analysis_id,
            "status": session.status,
            "stop_reason": session.stopped_reason,
            "total_questions": len(qa_list),
            "answered_count": answered_count,
            "categories_covered": sorted(covered),
            "missing_categories": sorted(missing),
            "questions_and_answers": qa_list,
            "srs_ready": answered_count >= required,
            "can_generate_srs": answered_count >= required or session.status == "completed",
        }

    @staticmethod
    def _session_summary(
        db, session: models.QuestionSession, questions: list[dict[str, Any]]
    ) -> dict[str, Any]:
        covered = set(json.loads(session.categories_covered_json or "[]"))
        missing = SRS_READY_CATEGORIES - covered
        return {
            "session_id": session.id,
            "status": session.status,
            "round": session.current_round,
            "batch_size": BATCH_SIZE,
            "required_count": min(MIN_REQUIRED_ANSWERS, len(questions)),
            "questions": questions,
            "total_asked": len(questions),
            "max_questions": MAX_TOTAL_QUESTIONS,
            "categories_covered": sorted(covered),
            "missing_categories": sorted(missing),
            "srs_ready": False,
            "can_generate_srs": False,
        }
