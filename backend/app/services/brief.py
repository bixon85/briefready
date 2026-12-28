"""Brief composer: evidence-linked brief with a confirmed-only checklist."""

from typing import Any

from app.services.assumption_firewall import may_enter_scope

APPROVAL_NOTE = "This is a draft. The user and client must confirm open decisions before the scope is final."


def _summarize_scope(client_name: str, confirmed: list[dict[str, Any]]) -> str:
    """Compose a summary only from statements that passed the assumption firewall.

    There is no project-type-specific summary: every word in the summary comes
    from a requirement the client stated and the validator verified.
    """
    if not confirmed:
        return "No confirmed scope yet. The brief contains only open decisions and clarifications."

    owner = client_name.strip() if client_name and client_name.strip() else "the brief"
    statements: list[str] = []
    seen: set[str] = set()
    for req in confirmed:
        text = str(req.get("statement", "")).strip().rstrip(".")
        key = text.lower()
        if not text or key in seen:
            continue
        seen.add(key)
        statements.append(text)

    if not statements:
        return f"No confirmed scope for {owner} yet. The brief contains only open decisions and clarifications."

    shown = statements[:5]
    summary = f"Confirmed scope in {owner}: " + "; ".join(shown)
    if len(statements) > len(shown):
        summary += f"; and {len(statements) - len(shown)} more confirmed items"
    return summary + "."


def compose_brief(
    title: str,
    client_name: str,
    requirements: list[dict[str, Any]],
    questions: list[dict[str, Any]],
    radar: dict[str, int],
) -> dict[str, Any]:
    confirmed = [r for r in requirements if may_enter_scope(r)]
    open_items = [r for r in requirements if r["status"] in {"unclear", "missing"}]

    def _is_answered(q: dict[str, Any]) -> bool:
        ans = str(q.get("answer") or "").strip()
        return bool(q.get("resolved") or str(q.get("status") or "").lower() == "answered" or ans)

    answered_questions = [q for q in questions if _is_answered(q) and str(q.get("answer") or "").strip()]
    open_q_list = [q for q in questions if not _is_answered(q)]
    answered_finding_ids = {str(q.get("finding_id")) for q in answered_questions if q.get("finding_id")}
    answered_texts = {str(q.get("text") or "").strip().lower().rstrip("?") for q in answered_questions if q.get("text")}

    def quote_of(req: dict[str, Any]) -> str:
        return f" “{req['quote']}”" if req.get("quote") else ""

    summary = _summarize_scope(client_name, confirmed)

    scope_lines = [f"- {r['statement']}{quote_of(r)}" for r in confirmed] or ["- No confirmed scope yet."]
    for q in answered_questions:
        ans = str(q.get("answer") or "").strip()
        qtext = str(q.get("text") or "").strip()
        if not ans or ans.lower() in {"decide later", "tbd", "not sure", "not sure yet"}:
            continue
        source = str(q.get("resolution_source") or q.get("source") or "human_answer")
        scope_lines.append(f"- Clarification decision ({source}): {ans}" + (f" [in response to: {qtext}]" if qtext else ""))

    filtered_open_items = [
        r for r in open_items
        if str(r.get("statement") or "").strip().lower().rstrip("?") not in answered_texts
        and not any(fid in answered_finding_ids for fid in (r.get("finding_ids") or []))
    ]
    open_lines = [f"- {r['statement']} — To be confirmed" for r in filtered_open_items] or ["- None."]
    checklist = [f"- [ ] {r['statement']}" for r in confirmed] or ["- [ ] No confirmed deliverables yet."]
    responsibilities = [
        f"- {r['statement']}" for r in requirements if r.get("category") in {"responsibility", "roles", "user_auth"}
    ] or ["- No responsibilities stated by the client."]

    question_lines = [f"- [{q.get('priority', 'planning')}] {q['text']}" for q in open_q_list] or ["- None."]
    answered_lines = [
        f"- {str(q.get('answer') or '').strip()} (Q: {str(q.get('text') or '').strip()})"
        for q in answered_questions
    ]

    content = {
        "title": f"{title} — Scope Brief",
        "project_summary": summary,
        "confirmed_scope": "\n".join(scope_lines),
        "open_decisions": "\n".join(open_lines),
        "deliverables_checklist": "\n".join(checklist),
        "responsibilities": "\n".join(responsibilities),
        "clarification_questions": "\n".join(question_lines),
        "answered_decisions": "\n".join(answered_lines) if answered_lines else "- None recorded yet.",
        "approval_note": APPROVAL_NOTE,
        # Backward-compatible aliases used by the existing UI.
        "overview": summary,
        "goals": "\n".join(scope_lines),
        "scope": "\n".join(scope_lines),
        "out_of_scope": "- Not stated in the client brief.",
        "acceptance": "\n".join(f"- {q['text']}" for q in open_q_list if q.get("priority_num", 2) <= 2),
        "open_questions": "\n".join(f"- [ ] {q['text']}" for q in open_q_list),
        "assumptions": APPROVAL_NOTE,
        "risk_summary": (
            f"Scope confidence {radar.get('scope_confidence', 0)}/100 · Evidence coverage "
            f"{radar.get('evidence_coverage', 0)}/100 · Decision readiness {radar.get('decision_readiness', 0)}/100"
        ),
    }
    return content


SECTION_LABELS = [
    ("project_summary", "Project summary"),
    ("confirmed_scope", "Confirmed scope"),
    ("open_decisions", "Open decisions"),
    ("deliverables_checklist", "Deliverables checklist"),
    ("responsibilities", "Responsibilities"),
    ("clarification_questions", "Clarification questions"),
    ("approval_note", "Approval note"),
    ("risk_summary", "Risk summary"),
]


def brief_to_markdown(content: dict[str, Any]) -> str:
    lines = [f"# {content.get('title', 'Scope Brief')}", ""]
    for key, label in SECTION_LABELS:
        lines += [f"## {label}", str(content.get(key, "")), ""]
    return "\n".join(lines)
