"""Ask BriefReady: answer questions about ONE selected analysis.

Rules:
- only the supplied request's saved analysis is readable;
- factual statements cite real quotes from that analysis;
- recommendations are labelled and never become client scope;
- unanswered information is named explicitly;
- no cross-project lookup, no invented commitments.
"""

from __future__ import annotations

import re
from typing import Any

TOPICS: list[tuple[str, re.Pattern[str]]] = [
    ("provider", re.compile(r"\b(?:payment gateway|payment provider|which provider|gateway|which bank|which framework|which database)\b", re.I)),
    ("missing", re.compile(r"\b(?:missing|not specified|open decision|what (?:else )?do we need)\b", re.I)),
    ("confirmed", re.compile(r"\b(?:confirmed|explicit|stated|which requirements)\b", re.I)),
    ("why_unclear", re.compile(r"\bwhy\b.*\bunclear\b|\bunclear\b.*\bwhy\b", re.I)),
    ("risks", re.compile(r"\b(?:risk|priority|danger|highest|critical|worry)\b", re.I)),
    ("ask_client", re.compile(r"\b(?:ask the client|what should i ask|question to ask|clarif)\b", re.I)),
    ("conflicts", re.compile(r"\bconflict|contradic|disagree|inconsistent\b", re.I)),
    ("dependencies", re.compile(r"\b(?:depend\w*|prerequisite|what needs|before we can|impact of)\b", re.I)),
    ("handover", re.compile(r"\b(?:handover|handoff|developer|implementation plan)\b", re.I)),
    ("architecture", re.compile(r"\b(?:architecture|tech stack|which framework|which database|recommend|suggest)\b", re.I)),
    ("simplify", re.compile(r"\b(?:non[- ]technical|simple terms|explain to (?:the )?client|plain english)\b", re.I)),
    ("summary", re.compile(r"\bsummar|overview|entire project|whole project|tell me about\b", re.I)),
]


def _source(quote: str | None, start: int, end: int) -> dict[str, Any] | None:
    if not quote:
        return None
    return {"quote": quote, "start": start, "end": end}


def _list_lines(items: list[str], limit: int = 8) -> str:
    if not items:
        return "- None found in the saved analysis."
    return "\n".join(f"- {item}" for item in items[:limit])


def answer(question: str, analysis: dict[str, Any], request_id: str) -> dict[str, Any]:
    """Return a structured answer. *analysis* is the selected request's payload."""
    reqs = analysis.get("requirements", [])
    findings = analysis.get("findings", [])
    questions = analysis.get("questions", [])
    deps = analysis.get("dependencies", [])
    brief = analysis.get("brief", {})
    raw = analysis.get("raw_text", "") or " ".join(s["text"] for s in analysis.get("segments", []))

    topic = "summary"
    for name, pattern in TOPICS:
        if pattern.search(question or ""):
            topic = name
            break

    facts: list[str] = []
    inferences: list[str] = []
    recommendations: list[str] = []
    sources: list[dict[str, Any]] = []

    def add_fact(line: str, quote: str | None = None, start: int = -1, end: int = -1) -> None:
        facts.append(line)
        source = _source(quote, start, end)
        if source and source not in sources:
            sources.append(source)

    confirmed = [r for r in reqs if r.get("status") == "confirmed"]
    unclear = [r for r in reqs if r.get("status") == "unclear"]
    missing = [r for r in reqs if r.get("status") == "missing"]

    if topic == "provider":
        # A named provider is only a fact if the client actually said it.
        mentioned = [p for p in ("stripe", "paypal", "razorpay", "payu", "square", "checkout.com")
                     if p in raw.lower()]
        if mentioned:
            for req in reqs:
                if req.get("status") == "confirmed" and any(p in (req.get("statement", "") + (req.get("quote") or "")).lower() for p in mentioned):
                    add_fact(req.get("statement", ""), req.get("quote"), req.get("start_char", -1), req.get("end_char", -1))
        else:
            anchor = next((r for r in confirmed if "payment" in (r.get("quote") or "").lower()), None)
            if anchor:
                add_fact(
                    "The client requested online payments but did not name a payment gateway.",
                    anchor.get("quote"),
                    anchor.get("start_char", -1),
                    anchor.get("end_char", -1),
                )
            else:
                add_fact("The saved analysis does not mention online payments or a named payment gateway.")
            inferences.append("No provider was inferred from the brief.")
            recommendations.append("Ask the client which payment provider or payment methods they want.")
    elif topic == "missing":
        for req in missing:
            why = req.get("why_it_matters") or req.get("reason") or "This decision affects scope."
            add_fact(f"{req.get('statement','')} — {why}")
        unresolved = [q for q in questions if not q.get("resolved")]
        inferences.append("These are open decisions, not client commitments.")
        recommendations.append("Ask the client: " + "; ".join(q["text"] for q in unresolved[:3]) if unresolved else "No open questions require an answer right now.")
    elif topic == "confirmed":
        for req in confirmed:
            add_fact(req.get("statement", ""), req.get("quote"), req.get("start_char", -1), req.get("end_char", -1))
        if not confirmed:
            inferences.append("No requirements are evidence-confirmed in this analysis.")
    elif topic == "why_unclear":
        for req in unclear[:6]:
            add_fact(f"{req.get('statement','')} — {req.get('reason','unclear wording')}",
                     req.get("quote"), req.get("start_char", -1), req.get("end_char", -1))
        inferences.append("Unclear items are not confirmed scope; they need client clarification.")
    elif topic == "risks":
        high = [f for f in findings if f.get("severity") == "high"]
        for finding in (high or findings)[:6]:
            add_fact(f"{finding.get('issue','')} — {finding.get('why_it_matters','')}")
        recommendations.append("Resolve high-severity findings before approving the brief.")
    elif topic == "ask_client":
        blocking = [q for q in questions if q.get("priority") == "blocking" and not q.get("resolved")]
        for q in (blocking or questions)[:8]:
            add_fact(q.get("text", ""))
        recommendations.append("Ask these before scoping or estimating work.")
    elif topic == "conflicts":
        conflicts = [f for f in findings if f.get("type") == "conflict"]
        if not conflicts:
            add_fact("No conflicts were detected in the saved analysis.")
        for finding in conflicts:
            quotes = [e.get("quote", "") for e in finding.get("evidence", []) if e.get("quote")]
            add_fact(finding.get("issue", ""), quotes[0] if quotes else None)
            for quote in quotes[1:]:
                add_fact("Conflicting statement: " + quote, quote)
        inferences.append("Both original statements are preserved; neither was chosen automatically.")
    elif topic == "dependencies":
        needle = re.sub(r"[^\w\s]", " ", question).lower()
        keywords = [w for w in needle.split() if len(w) > 3 and w not in {"which", "what", "about", "depends", "dependency", "requirements", "project"}]
        matched = [
            d for d in deps
            if not keywords or any(k in f"{d.get('from_requirement','')} {d.get('to_decision','')}".lower() for k in keywords)
        ]
        for dep in matched[:8]:
            label = "Client-stated" if dep.get("kind") == "explicit" else "Suggested (not client-confirmed)"
            add_fact(f"{dep.get('from_requirement','')} → {dep.get('to_decision','')} [{label}]")
        inferences.append("Dependency edges marked Suggested are recommendations, not agreed scope.")
        if "deadline" in needle or "date" in needle or "time" in needle:
            inferences.append("Changing a deadline affects planning and sequencing only; no technical commitment was inferred.")
    elif topic == "handover":
        for req in confirmed[:10]:
            add_fact(req.get("statement", ""), req.get("quote"), req.get("start_char", -1), req.get("end_char", -1))
        for dep in deps[:6]:
            add_fact(f"Prerequisite: {dep.get('to_decision','')}")
        recommendations.append("Treat open decisions and unclear requirements as handover questions, not instructions.")
    elif topic == "architecture":
        add_fact("The client's saved brief describes: " + (brief.get("project_summary", "") or "the requirements in this analysis."))
        recommendations.append("Architecture suggestion only — not client-approved scope: choose components after the open decisions are answered.")
        inferences.append("No framework, database or provider was selected by the client unless quoted above.")
    elif topic == "simplify":
        add_fact(str(brief.get("project_summary", "")))
        add_fact("Confirmed: " + ", ".join(r.get("statement", "") for r in confirmed[:5]))
        inferences.append("Open decisions still need the client's answers.")
    else:
        add_fact(str(brief.get("project_summary", "")) or "This project has no confirmed summary yet.")
        add_fact("Confirmed scope: " + ", ".join(r.get("statement", "") for r in confirmed[:6]))
        add_fact("Open decisions: " + ", ".join(r.get("statement", "") for r in missing[:5]))

    unanswered = []
    if not confirmed:
        unanswered.append("No evidence-confirmed requirements")
    if missing:
        unanswered.append(f"{len(missing)} open decision(s)")
    if any(not q.get("resolved") for q in questions):
        unanswered.append(f"{sum(1 for q in questions if not q.get('resolved'))} unanswered clarification question(s)")

    followups = []
    if missing:
        followups.append("What are the biggest missing decisions?")
    if unclear:
        followups.append("Why is a requirement unclear?")
    if any(f.get("type") == "conflict" for f in findings):
        followups.append("Which requirements conflict?")
    if deps:
        followups.append("What depends on the selected feature?")

    body = "\n".join(
        [
            "Facts from this project:",
            _list_lines(facts),
            "",
            "Inferences / limitations:",
            _list_lines(inferences),
        ]
    )
    if recommendations:
        body += "\n\nRecommendations (not client-approved):\n" + _list_lines(recommendations)
    if unanswered:
        body += "\n\nStill unanswered:\n" + _list_lines(unanswered)

    return {
        "request_id": request_id,
        "topic": topic,
        "answer": body,
        "facts": facts,
        "inferences": inferences,
        "recommendations": recommendations,
        "sources": sources,
        "unanswered": unanswered,
        "followups": followups,
        "mode": "context_grounded",
        "note": "Only this request's saved analysis was used. No other project was read.",
        "raw_available": bool(raw),
    }
