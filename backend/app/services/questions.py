"""Question builder: findings and dependencies become a prioritised queue."""

import re
from typing import Any

PRIORITY = {
    1: "blocking",
    2: "planning",
    3: "refinement",
}
SEVERITY_PRIORITY = {
    "conflict": 1,
    "missing_decision": 2,
    "dependency": 1,
    "vague_term": 3,
    "acceptance_gap": 3,
}


_STOP_QUESTION_WORDS = {
    "which", "should", "what", "when", "that", "with", "this", "have", "from", "must",
    "whose", "where", "about", "please", "confirm", "the", "and", "for", "are", "will",
    "how", "does", "need", "handled", "your", "you",
}


def _question_key(text: str) -> str:
    words = [w for w in re.findall(r"[a-z]{3,}", (text or "").lower()) if w not in _STOP_QUESTION_WORDS]
    return " ".join(sorted(set(words)))


def build_questions(findings: list[dict[str, Any]], dependencies: list[dict[str, Any]]) -> list[dict[str, Any]]:
    questions: list[dict[str, Any]] = []
    seen_text: set[str] = set()
    seen_topics: list[frozenset[str]] = []
    for finding in findings:
        number = SEVERITY_PRIORITY.get(finding["type"], 3)
        question = finding.get("clarification_question") or finding["title"]
        key = _question_key(question)
        if key and key in seen_text:
            continue
        topic = frozenset(w for w in key.split() if len(w) >= 4)
        if topic and any(
            len(topic & existing) / max(1, len(topic | existing)) >= 0.75
            for existing in seen_topics
        ):
            continue
        seen_text.add(key)
        if topic:
            seen_topics.append(topic)
        questions.append(
            {
                "id": f"q_{finding['id']}",
                "text": question,
                "category": finding["dimension"],
                "priority": PRIORITY[number],
                "priority_num": number,
                "finding_id": finding["id"],
                "evidence": finding.get("evidence", []),
                "status": "open",
                "resolved": False,
                "answer": "",
            }
        )
    for dependency in dependencies:
        if dependency.get("ask_question") is False:
            continue
        target = dependency.get("to_decision", "")
        key = _question_key(target)
        if not key or key in seen_text:
            continue
        # Do not add a "Please confirm: X" question when an existing question
        # already asks about the same decision in natural language.
        topic = frozenset(w for w in key.split() if len(w) >= 4)
        if topic and any(len(topic & existing) / max(1, len(topic | existing)) >= 0.5 for existing in seen_topics):
            continue
        seen_text.add(key)
        if topic:
            seen_topics.append(topic)
        questions.append(
            {
                "id": f"q_{dependency['id']}",
                "text": f"Please confirm: {target}",
                "category": "dependencies",
                "priority": "blocking",
                "priority_num": 1,
                "finding_id": "",
                "evidence": [],
                "status": "open",
                "resolved": False,
                "answer": "",
            }
        )
    return sorted(questions, key=lambda q: (q["priority_num"], q["id"]))


def answer_question(questions: list[dict[str, Any]], question_id: str, answer: str) -> list[dict[str, Any]]:
    for question in questions:
        if question["id"] == question_id:
            question["answer"] = answer
            question["status"] = "answered" if answer else "open"
            question["resolved"] = bool(answer)
    return questions


# ---------------------------------------------------------------------------
# Contextual question generation (requirement-gap analysis)
# ---------------------------------------------------------------------------
# Instead of only asking from hardcoded domain profiles, this generates
# questions from the requirements the system actually extracted from the
# user's text. It works for any domain (video player, ecommerce, college,
# streaming, etc.) without needing a pre-written question bank.


def _extract_keywords(text: str) -> set[str]:
    """Extract meaningful content words from the user's request."""
    words = re.findall(r"[a-z]{4,}", (text or "").lower())
    stop = {
        "should", "would", "could", "must", "need", "want", "build", "create",
        "make", "develop", "platform", "application", "website", "app", "system",
        "tool", "service", "solution", "online", "digital", "mobile", "web",
        "an", "the", "and", "for", "with", "from", "this", "that",
        "have", "will", "are", "can", "able", "please", "confirm",
        "your", "you", "i", "my", "our", "we", "it", "its", "simple",
        "just", "only", "really", "very", "really",
    }
    return {w for w in words if w not in stop}


def _relevance_score(question: str, user_keywords: set[str]) -> float:
    """Score how relevant a question is to the user's actual request (0-1)."""
    q_words = _extract_keywords(question)
    if not q_words or not user_keywords:
        return 0.0
    overlap = len(q_words & user_keywords)
    return overlap / max(len(q_words), len(user_keywords))


# Template question bank mapped to requirement types.
# Each template uses {req} as a placeholder for the extracted requirement text.
QUESTION_TEMPLATES: dict[str, list[str]] = {
    "feature": [
        "Which platforms should {req} work on — web, mobile (iOS/Android), or both?",
        "How many concurrent users should {req} support at launch?",
        "Is {req} required for all users or only specific roles?",
    ],
    "responsibility": [
        "Who is responsible for {req} — you (client) or the development team?",
        "Will {req} be handled manually or automatically?",
    ],
    "date": [
        "What is the target launch date for {req}?",
        "Are there intermediate milestones before {req}?",
    ],
    "constraint": [
        "Is {req} a hard requirement or a nice-to-have?",
        "What happens if {req} cannot be met?",
    ],
    "acceptance_criterion": [
        "How will you measure that {req} is met? Any specific numbers or targets?",
        "What would make {req} acceptable to you?",
    ],
    "decision": [
        "What decision do you need to make about {req}?",
        "Who should make the decision about {req}?",
    ],
}


def generate_contextual_questions(
    user_text: str,
    extracted_requirements: list[dict[str, Any]],
    existing_questions: list[dict[str, Any]] | None = None,
    max_questions: int = 8,
) -> list[dict[str, Any]]:
    """
    Generate questions from the actual extracted requirements + user text.
    Domain-agnostic — works for video player, ecommerce, college, streaming,
    or anything else without needing a pre-written question bank.
    """
    import uuid as _uuid

    user_keywords = _extract_keywords(user_text)
    questions: list[dict[str, Any]] = []
    seen: set[str] = set()

    # Skip questions that duplicate existing ones: exact text duplicates, and
    # questions asking the same topic category as an existing question (for
    # example don't ask "which platforms..." when the analysis already asks
    # "web, mobile or desktop?").
    existing_questions = existing_questions or []
    existing_texts = {q.get("text", "").strip().lower() for q in existing_questions}
    existing_categories = {
        categorize_question(q.get("text", "")) for q in existing_questions
    }
    seen_categories: set[str] = set()

    for req in extracted_requirements:
        req_type = req.get("type", "feature")
        statement = req.get("statement", "")
        quote = req.get("quote", "") or statement

        templates = QUESTION_TEMPLATES.get(req_type, QUESTION_TEMPLATES["feature"])
        for template in templates:
            q_text = template.format(req=statement)
            key = q_text.strip().lower()
            if key in seen or key in existing_texts:
                continue
            cat = categorize_question(q_text)
            if cat != "general" and (cat in existing_categories or cat in seen_categories):
                continue
            score = _relevance_score(q_text, user_keywords)
            if score < 0.15:
                continue
            seen.add(key)
            seen_categories.add(cat)
            questions.append({
                "id": f"ctx_{_uuid.uuid4().hex[:8]}",
                "text": q_text,
                "category": cat,
                "priority": "planning",
                "priority_num": 2,
                "source": "contextual",
                "evidence": [{"quote": quote}],
                "status": "open",
                "resolved": False,
                "answer": "",
            })

    questions.sort(key=lambda q: _relevance_score(q["text"], user_keywords), reverse=True)
    return questions[:max_questions]


def generate_follow_up_question(
    previous_answer: str,
    previous_question: str,
    user_text: str,
) -> str | None:
    """
    Generate a follow-up question based on the user's previous answer —
    like a human conversation. Returns None if no follow-up is needed.
    """
    answer_lower = (previous_answer or "").lower()
    q_lower = (previous_question or "").lower()

    # Payment/subscription -> ask payment gateway
    if any(w in answer_lower for w in ["pay", "payment", "paid", "subscription", "money", "charge", "premium", "cost"]):
        if "payment gateway" not in q_lower and "stripe" not in q_lower and "paypal" not in q_lower:
            return "Which payment gateway should we integrate — Stripe, PayPal, Razorpay, or another?"

    # Mobile -> ask platforms
    if any(w in answer_lower for w in ["mobile", "ios", "android", "phone", "app"]):
        if "platform" not in q_lower and "ios" not in q_lower and "android" not in q_lower:
            return "Should the mobile app support both iOS and Android, or just one?"

    # Video/streaming -> ask quality/CDN
    if any(w in answer_lower for w in ["video", "stream", "streaming", "watch", "play", "movie", "series"]):
        if "quality" not in q_lower and "resolution" not in q_lower and "4k" not in q_lower and "1080" not in q_lower:
            return "What video quality tiers do you need — 720p, 1080p, 4K, or adaptive bitrate?"

    # Users/accounts -> ask auth
    if any(w in answer_lower for w in ["user", "account", "login", "sign", "register", "member", "customer"]):
        if "authentication" not in q_lower and "login" not in q_lower and "sign in" not in q_lower:
            return "How should users sign in — email/password, social login (Google/Facebook), or both?"

    # Offline/download -> ask scope
    if any(w in answer_lower for w in ["download", "offline", "save", "local"]):
        if "offline" not in q_lower and "device" not in q_lower:
            return "Should offline downloads work on mobile only, or on desktop too?"

    # Roles/permissions -> ask admin
    if any(w in answer_lower for w in ["admin", "role", "permission", "access", "moderator"]):
        if "admin" not in q_lower and "role" not in q_lower:
            return "What admin roles do you need, and what can each role do?"

    # No clear follow-up trigger
    return None


def categorize_question(question_text: str) -> str:
    """Categorize a question into an SRS category for readiness checking.

    Order matters: more specific topics are checked before broad ones (for
    example "concurrent users" is a performance question, not a generic users
    question, and "video quality" is a quality question).
    """
    q_lower = (question_text or "").lower()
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
