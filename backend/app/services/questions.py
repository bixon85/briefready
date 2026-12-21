"""Question builder: findings and dependencies become a prioritised queue."""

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


def build_questions(findings: list[dict[str, Any]], dependencies: list[dict[str, Any]]) -> list[dict[str, Any]]:
    questions: list[dict[str, Any]] = []
    for finding in findings:
        number = SEVERITY_PRIORITY.get(finding["type"], 3)
        question = finding.get("clarification_question") or finding["title"]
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
        questions.append(
            {
                "id": f"q_{dependency['id']}",
                "text": f"Please confirm: {dependency['to_decision']}",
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
