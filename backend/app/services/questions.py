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
