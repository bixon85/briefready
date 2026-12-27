"""Question Loop Service: manages the adaptive question-asking loop.

The loop asks questions based on extracted requirements,
processes user answers, generates follow-ups, and decides when to stop
based on:
  1. User explicitly requesting SRS generation
  2. Maximum total questions reached (default 10)
  3. Maximum rounds reached (default 3)
  4. SRS-readiness gate (all core categories covered)

When the loop stops, the collected Q&A is returned in a format ready for
SRS generation, with unanswered items marked as TBD.
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any

from app import models
from app.database import SessionLocal
from app.services.questions import (
    categorize_question,
    generate_contextual_questions,
    generate_follow_up_question,
)
from app.services.questions import generate_llm_questions


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _uid() -> str:
    return uuid.uuid4().hex


def _question_category(question) -> str:
    """Return the stored SRS category, classifying legacy 'general' rows."""
    if question.category and question.category != "general":
        return question.category
    q_lower = (question.text or "").lower()
    if any(w in q_lower for w in ["platform", "web", "mobile", "ios", "android", "desktop", "browser"]):
        return "platform"
    if any(w in q_lower for w in ["concurrent", "load", "scale", "performance", "capacity"]):
        return "performance"
    if any(w in q_lower for w in ["date", "milestone", "deadline", "timeline", "when"]):
        return "timeline"
    if any(w in q_lower for w in ["hard requirement", "nice-to-have", "constraint", "must-have", "cannot be met"]):
        return "constraints"
    if any(w in q_lower for w in ["payment", "pay", "subscription", "money", "price", "gateway", "stripe", "paypal", "razorpay"]):
        return "payments"
    if any(w in q_lower for w in ["quality", "resolution", "4k", "1080", "720p", "bitrate"]):
        return "quality"
    if any(w in q_lower for w in ["offline", "download", "save", "local"]):
        return "offline"
    if any(w in q_lower for w in ["auth", "login", "sign in", "sign up", "register", "password"]):
        return "authentication"
    if any(w in q_lower for w in ["user", "role", "admin", "customer", "who", "responsible", "persona", "audience"]):
        return "users"
    if any(w in q_lower for w in ["measure", "accept", "target", "criterion", "success", "acceptable"]):
        return "acceptance"
    if any(w in q_lower for w in ["feature", "function", "module", "workflow", "flow", "screen", "page", "capability", "should", "do for the user"]):
        return "functionality"
    return "general"


# ---------------------------------------------------------------------------
# Stopping criteria constants
# ---------------------------------------------------------------------------

MAX_TOTAL_QUESTIONS = 10
MAX_ROUNDS = 3

# Categories that must be covered before the system considers the SRS ready
SRS_READY_CATEGORIES = {
    "platform",
    "users",
    "functionality",
    "constraints",
    "acceptance",
}


class QuestionLoopService:
    """Manages the full question-asking loop for one analysis."""

    # ------------------------------------------------------------------
    # Session lifecycle
    # ------------------------------------------------------------------

    @staticmethod
    def start_session(
        db,
        request_id: str,
        analysis_id: str | None,
        raw_text: str,
        extracted_requirements: list[dict[str, Any]],
        existing_questions: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        """Create a new question loop session and return the first batch."""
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

        # Generate initial questions: 80% LLM-generated (project-specific),
        # 20% contextual (fallback without LLM key).
        # This ensures important structure/summary questions via LLM when key is available,
        # while always having contextual questions as baseline.
        num_llm = MAX_TOTAL_QUESTIONS * 80 // 100  # 80% of max questions
        num_ctx = MAX_TOTAL_QUESTIONS - num_llm     # 20% contextual questions

        llm_questions = None
        try:
            llm_questions = generate_llm_questions(
                user_text=raw_text,
                extracted_requirements=extracted_requirements,
                already_asked=existing_questions,
                max_questions=num_llm,
            )
        except Exception as e:
            print(f"LLM question generation failed: {e}")
            llm_questions = None

        if llm_questions is None or len(llm_questions) == 0:
            # No LLM questions; use all contextual
            contextual = generate_contextual_questions(
                user_text=raw_text,
                extracted_requirements=extracted_requirements,
                existing_questions=existing_questions,
                max_questions=num_ctx,
            )
        else:
            # Mix LLM and contextual questions
            try:
                contextual = generate_contextual_questions(
                    user_text=raw_text,
                    extracted_requirements=extracted_requirements,
                    existing_questions=existing_questions,
                    max_questions=num_ctx,
                )
            except Exception:
                contextual = []
            # Prepend LLM questions, then contextual
            combined = llm_questions + contextual
            # Trim to exactly MAX_TOTAL_QUESTIONS
            contextual = combined[:MAX_TOTAL_QUESTIONS]

        # Persist questions as Question rows so they can be
        # answered and tracked through the loop. Only persist when we have a
        # real analysis to attach them to (the FK requires it).
        persisted: list[dict[str, Any]] = []
        if analysis_id:
            for q in contextual:
                category = q.get("category") or categorize_question(q["text"])
                if category == "general":
                    category = "general"
                row = models.Question(
                    id=q["id"],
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
                persisted.append({**q, "category": category})

        # Mark round 1 as started. Count every question attached to this
        # analysis (including the analysis pipeline's own questions), not just
        # the LLM-generated ones added above.
        db.flush()
        total_for_analysis = (
            db.query(models.Question)
            .filter(models.Question.analysis_id == analysis_id)
            .count()
            if analysis_id
            else len(persisted)
        )
        session.current_round = 1
        session.total_questions_asked = max(len(persisted), total_for_analysis)
        session.updated_at = _now()
        db.commit()

        return QuestionLoopService._session_summary(db, session, contextual)

    # ------------------------------------------------------------------
    # Get next batch of questions (follow-ups from previous answers)
    # ------------------------------------------------------------------

    @staticmethod
    def get_next_questions(
        db,
        session_id: str,
        limit: int = 4,
    ) -> dict[str, Any]:
        """Return the next batch of questions for the session.

        If the session is complete/stopped, returns an empty list with
        the stop reason.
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

        # Check hard stops before generating more
        should_stop, reason = QuestionLoopService._check_stops(db, session)
        if should_stop:
            session.status = "completed"
            session.stopped_reason = reason
            session.updated_at = _now()
            db.commit()
            return {"questions": [], "stopped": True, "reason": reason}

        # Find unanswered questions from this session
        unanswered = (
            db.query(models.Question)
            .filter(
                models.Question.analysis_id == session.analysis_id,
                models.Question.answer == "",
                models.Question.resolved.is_(False),
            )
            .order_by(models.Question.created_at.asc())
            .limit(limit)
            .all()
        )

        if not unanswered:
            # No unanswered questions; try to generate follow-ups from recent
            # answers. This opens a new round, bounded by MAX_ROUNDS and the
            # remaining question budget.
            if session.current_round >= MAX_ROUNDS:
                reason = f"Maximum {MAX_ROUNDS} rounds reached"
                session.status = "completed"
                session.stopped_reason = reason
                session.updated_at = _now()
                db.commit()
                return {"questions": [], "stopped": True, "reason": reason}

            remaining = MAX_TOTAL_QUESTIONS - session.total_questions_asked
            if remaining <= 0:
                reason = f"Maximum {MAX_TOTAL_QUESTIONS} questions reached"
                session.status = "completed"
                session.stopped_reason = reason
                session.updated_at = _now()
                db.commit()
                return {"questions": [], "stopped": True, "reason": reason}

            recent = (
                db.query(models.Question)
                .filter(
                    models.Question.analysis_id == session.analysis_id,
                    models.Question.answer != "",
                )
                .order_by(models.Question.created_at.desc())
                .limit(3)
                .all()
            )

            followups: list[dict[str, Any]] = []
            raw_text = session.request.original_text if session.request else ""
            for q in recent:
                if len(followups) >= remaining:
                    break
                fu = generate_follow_up_question(
                    previous_answer=q.answer,
                    previous_question=q.text,
                    user_text=raw_text,
                )
                if not fu:
                    continue
                if fu.strip().lower() in {
                    (text or "").strip().lower()
                    for (text,) in db.query(models.Question.text)
                    .filter(models.Question.analysis_id == session.analysis_id)
                    .all()
                }:
                    continue
                followups.append(
                    {
                        "id": f"fu_{uuid.uuid4().hex[:8]}",
                        "text": fu,
                        "category": categorize_question(fu),
                        "priority": "planning",
                        "priority_num": 2,
                        "source": "followup",
                        "evidence": [],
                        "status": "open",
                        "resolved": False,
                        "answer": "",
                    }
                )

            if followups:
                # Persist follow-up questions
                for fq in followups:
                    row = models.Question(
                        id=fq["id"],
                        analysis_id=session.analysis_id or "",
                        finding_id="",
                        text=fq["text"],
                        priority=fq.get("priority", "planning"),
                        category=fq.get("category", "general"),
                        resolved=False,
                        answer="",
                        evidence_json=json.dumps(fq.get("evidence", [])),
                        created_at=_now(),
                    )
                    db.add(row)
                session.current_round += 1
                session.total_questions_asked += len(followups)
                session.updated_at = _now()
                db.commit()
                return {
                    "questions": followups,
                    "stopped": False,
                    "round": session.current_round,
                    "total_asked": session.total_questions_asked,
                }

            # No follow-ups either; check readiness and stop
            should_stop, reason = QuestionLoopService._check_stops(db, session)
            final_reason = (
                reason
                if should_stop and reason
                else "No more questions to ask — generate the SRS with unanswered items as TBD"
            )
            session.status = "completed"
            session.stopped_reason = final_reason
            session.updated_at = _now()
            db.commit()
            return {"questions": [], "stopped": True, "reason": final_reason}

        # Return the unanswered questions
        q_list = [
            {
                "id": q.id,
                "text": q.text,
                "category": _question_category(q),
                "priority": q.priority or "planning",
                "source": "contextual",
                "evidence": json.loads(q.evidence_json or "[]"),
                "status": "open",
                "resolved": False,
                "answer": "",
            }
            for q in unanswered
        ]
        return {
            "questions": q_list,
            "stopped": False,
            "round": session.current_round,
            "total_asked": session.total_questions_asked,
        }

    # ------------------------------------------------------------------
    # Submit an answer
    # ------------------------------------------------------------------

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

        # Track which SRS categories this answer covers. Prefer the stored
        # category (assigned when the question was generated) and fall back
        # to classifying the question text.
        cat = question.category if question.category and question.category != "general" else _question_category(question)
        question.category = cat
        covered = json.loads(session.categories_covered_json or "[]")
        if answer_text and cat and cat not in covered:
            covered.append(cat)
            session.categories_covered_json = json.dumps(covered)

        answered_count = (
            db.query(models.Question)
            .filter(
                models.Question.analysis_id == session.analysis_id,
                models.Question.answer != "",
            )
            .count()
        )
        # Never let the "asked" counter go backwards: it drives the
        # max-questions stopping criterion.
        session.total_questions_asked = max(session.total_questions_asked, answered_count)
        session.updated_at = _now()
        db.commit()

        # Check if we should stop now
        should_stop, reason = QuestionLoopService._check_stops(db, session)
        stopped = False
        if should_stop:
            session.status = "completed"
            session.stopped_reason = reason
            session.updated_at = _now()
            db.commit()
            stopped = True

        return {
            "question_id": question_id,
            "answer": question.answer,
            "category": cat,
            "stopped": stopped,
            "reason": reason if stopped else "",
            "total_asked": session.total_questions_asked,
            "round": session.current_round,
        }

    # ------------------------------------------------------------------
    # Explicit user stop ("Generate SRS now")
    # ------------------------------------------------------------------

    @staticmethod
    def stop_session(db, session_id: str, reason: str = "Stopped by user") -> dict[str, Any]:
        """Stop the loop on the user's request (e.g. 'Generate SRS now')."""
        session = (
            db.query(models.QuestionSession)
            .filter(models.QuestionSession.id == session_id)
            .first()
        )
        if session is None:
            return {"error": "Session not found"}
        if session.status == "active":
            session.status = "completed"
            session.stopped_reason = reason
            session.updated_at = _now()
            db.commit()
        return QuestionLoopService.get_status(db, session_id)

    # ------------------------------------------------------------------
    # Status / readiness check
    # ------------------------------------------------------------------

    @staticmethod
    def get_status(db, session_id: str) -> dict[str, Any]:
        """Return the current loop status and SRS readiness."""
        session = (
            db.query(models.QuestionSession)
            .filter(models.QuestionSession.id == session_id)
            .first()
        )
        if session is None:
            return {"error": "Session not found"}

        questions = (
            db.query(models.Question)
            .filter(models.Question.analysis_id == session.analysis_id)
            .all()
        )
        answered = [q for q in questions if q.answer and q.resolved]
        unanswered = [q for q in questions if not q.answer and not q.resolved]

        covered = set(json.loads(session.categories_covered_json or "[]"))
        missing_categories = SRS_READY_CATEGORIES - covered

        should_stop, reason = QuestionLoopService._check_stops(db, session)

        return {
            "session_id": session_id,
            "status": session.status,
            "round": session.current_round,
            "total_asked": session.total_questions_asked,
            "max_questions": MAX_TOTAL_QUESTIONS,
            "max_rounds": MAX_ROUNDS,
            "answered_count": len(answered),
            "unanswered_count": len(unanswered),
            "categories_covered": sorted(covered),
            "missing_categories": sorted(missing_categories),
            # srs_ready means every core category has an answer. The SRS can
            # still be generated once the loop is stopped (can_generate_srs)
            # with any unanswered gaps marked as TBD.
            "srs_ready": len(missing_categories) == 0,
            "can_generate_srs": len(missing_categories) == 0 or session.status == "completed",
            "stop_reason": reason if should_stop else "",
            "stopped": should_stop,
        }

    # ------------------------------------------------------------------
    # Collect all Q&A for SRS generation
    # ------------------------------------------------------------------

    @staticmethod
    def get_qa_for_srs(db, session_id: str) -> dict[str, Any]:
        """Return all questions and answers collected in this session,
        formatted for SRS generation. Unanswered items are marked TBD."""
        session = (
            db.query(models.QuestionSession)
            .filter(models.QuestionSession.id == session_id)
            .first()
        )
        if session is None:
            return {"error": "Session not found"}

        questions = (
            db.query(models.Question)
            .filter(models.Question.analysis_id == session.analysis_id)
            .order_by(models.Question.created_at.asc())
            .all()
        )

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

        return {
            "session_id": session_id,
            "request_id": session.request_id,
            "analysis_id": session.analysis_id,
            "status": session.status,
            "stop_reason": session.stopped_reason,
            "total_questions": len(qa_list),
            "answered_count": sum(1 for q in qa_list if q["answered"]),
            "categories_covered": sorted(covered),
            "missing_categories": sorted(missing),
            "questions_and_answers": qa_list,
            "srs_ready": len(missing) == 0,
            "can_generate_srs": len(missing) == 0 or session.status == "completed",
        }

    # ------------------------------------------------------------------
    # Internal: stopping criteria
    # ------------------------------------------------------------------

    @staticmethod
    def _check_stops(db, session: models.QuestionSession) -> tuple[bool, str]:
        """Return (should_stop, reason). Checks all stopping criteria."""
        # User already stopped
        if session.status != "active":
            return True, session.stopped_reason or f"Session {session.status}"

        # Max total questions
        if session.total_questions_asked >= MAX_TOTAL_QUESTIONS:
            return True, f"Maximum {MAX_TOTAL_QUESTIONS} questions reached"

        # Max rounds
        if session.current_round >= MAX_ROUNDS:
            return True, f"Maximum {MAX_ROUNDS} rounds reached"

        # SRS readiness: all core categories covered
        covered = set(json.loads(session.categories_covered_json or "[]"))
        missing = SRS_READY_CATEGORIES - covered
        if not missing:
            return True, "Core SRS categories covered — ready to generate"

        return False, ""

    @staticmethod
    def _session_summary(
        db, session: models.QuestionSession, questions: list[dict[str, Any]]
    ) -> dict[str, Any]:
        """Build the initial session response."""
        covered = set(json.loads(session.categories_covered_json or "[]"))
        missing = SRS_READY_CATEGORIES - covered
        return {
            "session_id": session.id,
            "status": session.status,
            "round": session.current_round,
            "questions": questions,
            "total_asked": session.total_questions_asked,
            "categories_covered": sorted(covered),
            "missing_categories": sorted(missing),
            "srs_ready": len(missing) == 0,
            "can_generate_srs": len(missing) == 0 or session.status == "completed",
        }