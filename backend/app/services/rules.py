"""Deterministic rule modules: vague terms, missing decisions, conflicts,
acceptance gaps and dependencies. Every finding carries a four-part
explanation plus source evidence."""

import re
import uuid
from typing import Any

from app.services.evidence import make_evidence

VAGUE_TERMS: dict[str, tuple[str, str, str]] = {
    "fast": ("Define a measurable target.", "Different owners may interpret speed differently.", "A performance target may be assumed without agreement.", "What load time is acceptable?"),
    "quick": ("Define a measurable target and deadline.", "A vague deadline causes scheduling disputes.", "The agreed launch date is missed.", "What is the target launch date?"),
    "quickly": ("Define a measurable target and deadline.", "A vague deadline causes scheduling disputes.", "The agreed launch date is missed.", "What is the target launch date?"),
    "slow": ("Define the unacceptable threshold.", "No shared definition of slow.", "Performance is rejected at review.", "What response time is unacceptable?"),
    "simple": ("Describe the exact screens and steps.", "Different users call different flows simple.", "A built flow is rejected as too complex.", "Which screens and steps should the flow include?"),
    "easy": ("Name the role and task.", "Ease is subjective without a task.", "The interface fails real users.", "Which user task must be easy, and for whom?"),
    "user-friendly": ("Specify users and usability criteria.", "No measurable usability target.", "Design sign-off is delayed.", "What usability criteria should be met?"),
    "modern": ("List the visual style or references.", "Different people picture different designs.", "A design is built and rejected, causing rework.", "What does modern mean? Any reference sites or brand guidelines?"),
    "attractive": ("Describe specific visual attributes or reference designs.", "Attractiveness is subjective and not testable.", "The design is rejected at review despite best effort.", "Which visual attributes or reference designs define attractive?"),
    "nice": ("Replace with specific attributes.", "Not testable.", "Review is subjective.", "Which specific attributes are required?"),
    "good": ("Replace with specific attributes.", "Not testable.", "Review is subjective.", "Which specific attributes are required?"),
    "better": ("State the baseline and target.", "No comparison point.", "Improvement cannot be verified.", "Better than what, and by how much?"),
    "efficient": ("Define the metric to improve.", "Efficiency has no agreed measure.", "Optimisation targets the wrong thing.", "Which metric should improve?"),
    "as soon as possible": ("Agree a specific date.", "No date can be planned against.", "Delivery expectations diverge.", "What is the binding launch date?"),
    "asap": ("Agree a specific date.", "No date can be planned against.", "Delivery expectations diverge.", "What is the binding launch date?"),
    "sometimes": ("State when the behaviour applies.", "Edge cases are undefined.", "Inconsistent behaviour reported.", "When should this behaviour apply?"),
    "etc": ("List the remaining items explicitly.", "Scope is open-ended.", "Extra work is disputed.", "What are the remaining items?"),
    "and so on": ("List the remaining items explicitly.", "Scope is open-ended.", "Extra work is disputed.", "What are the remaining items?"),
    "several": ("Give an exact number or range.", "Quantity is undefined.", "Estimate is wrong.", "How many exactly?"),
    "a few": ("Give an exact number or range.", "Quantity is undefined.", "Estimate is wrong.", "How many exactly?"),
    "appropriate": ("State who decides and by which rule.", "Decision authority is unclear.", "Approval is blocked.", "Who decides what is appropriate?"),
    "seamless": ("Describe integrations and failure behaviour.", "No failure-path definition.", "Integration breaks in production.", "What integrations and failure states must be handled?"),
    "robust": ("Specify error rates and recovery.", "Reliability is untestable.", "Outages exceed expectations.", "What error rate and recovery behaviour are expected?"),
    "scalable": ("State users, data volume and growth period.", "Capacity has no target.", "System fails at launch.", "What load and growth should be supported?"),
    "clean": ("Describe layout and spacing rules.", "Style is subjective.", "Design is rejected.", "What layout rules define clean?"),
    "soon": ("Agree a specific date.", "No date can be planned.", "Timeline dispute.", "What is the target date?"),
    "accurate": ("State the required accuracy and how it will be measured.", "Accuracy has no threshold or test set.", "The model is judged subjectively at review.", "What accuracy threshold and evaluation dataset should be used?"),
    "reliable": ("Define uptime, failure rates and recovery expectations.", "Reliability is untestable without targets.", "Outages exceed expectations.", "What uptime and recovery targets are required?"),
    "professional": ("Describe the visual and content standards expected.", "Professional is subjective.", "Design is rejected at review.", "What brand or design references define professional?"),
    "affordable": ("State the budget or cost ceiling.", "Affordability has no agreed limit.", "The solution is built outside budget.", "What budget or monthly cost ceiling applies?"),
    "intuitive": ("Name the user, task and success measure.", "Intuition differs by user.", "Users cannot complete the flow.", "Which task must be intuitive, and how will it be tested?"),
    "secure": ("State the security standard, threats and controls required.", "Security is not measurable as written.", "A compliance or security review fails.", "Which security standards and threats must be addressed?"),
    "stable": ("Define error rates and load conditions.", "Stability has no measurable target.", "Failures appear under real load.", "What load and error rate define stable?"),
}

DECISION_CHECKS: dict[str, list[str]] = {
    "ecommerce": [
        "Which pages should the website include at launch?",
        "Who provides product names, descriptions, images and content?",
        "What are the delivery and shipping requirements?",
    ],
    "payments": [
        "Which payment provider or methods should be supported?",
        "Which currencies and payment methods must be supported?",
        "What is the refund and failed-payment handling policy?",
    ],
    "user_auth": [
        "Will sign-up use email, phone number, or both?",
        "How should password reset and account verification work?",
        "Which roles exist (for example customer vs admin)?",
    ],
    "catalog": [
        "Who can add, edit and delete products?",
        "Can products have variants, images and stock counts?",
        "What happens when a product is out of stock?",
    ],
    "search": [
        "Which fields must be searchable, and are filters required?",
        "How should zero-result searches behave?",
    ],
    "orders": [
        "What order states exist (placed, paid, shipped, delivered, cancelled)?",
        "Who receives order notifications and when?",
    ],
    "platform": [
        "Is this a responsive website, a native app, or both?",
        "Which browsers and OS versions must be supported?",
    ],
    "notifications": [
        "Which events trigger a notification and through which channel?",
    ],
    "mobile": [
        "Which Android and iOS versions must be supported?",
        "Does the app need to work offline?",
        "Who owns the App Store and Play Store accounts?",
        "Which push notification events are required?",
    ],
    "ai_ml": [
        "Where does the training data come from, and who owns it?",
        "What accuracy or evaluation metric must the model meet?",
        "How will the model be evaluated before launch?",
        "Where will the model be deployed and monitored?",
    ],
    "iot": [
        "Which hardware devices and sensors are being used, and who supplies them?",
        "How does the device connect to the internet?",
        "How often must sensor data be collected?",
        "How is the device powered and calibrated?",
    ],
    "api": [
        "Which authentication method should the API use?",
        "Which endpoints and request/response contracts are required?",
        "What rate limits apply?",
        "Which external systems must the API integrate with?",
    ],
    "saas": [
        "What subscription plans and pricing model are required?",
        "Which payment and billing provider should be used?",
        "How should tenants and their data be isolated?",
        "Is a free trial required?",
    ],
    "erp": [
        "Which ERP modules are in scope at launch?",
        "Which roles and permissions are required?",
        "What data must be migrated from existing systems?",
    ],
    "education": [
        "Which user roles are required (student, teacher, admin)?",
        "Which courses, admissions and reporting workflows are in scope?",
        "How should student data be protected?",
    ],
    "healthcare": [
        "Which health data regulations must be met?",
        "Which appointment and patient workflows are in scope?",
        "Which external systems (labs, calendars, records) must integrate?",
    ],
    "fintech": [
        "Which regulatory and KYC requirements apply?",
        "Which banking or payment providers must integrate?",
        "What audit trail and reconciliation requirements exist?",
    ],
    "desktop": [
        "Which operating systems and versions must be supported?",
        "How will the application be distributed and updated?",
    ],
    "data": [
        "Where does the data come from, and who owns it?",
        "How often must data be refreshed?",
        "What retention and access rules apply?",
    ],
}

DIMENSIONS = {
    "vague_term": "ambiguity",
    "missing_decision": "missing_decision",
    "conflict": "conflict",
    "acceptance_gap": "weak_acceptance",
    "dependency": "unclear_responsibility",
}

NUMERIC_DEADLINE = re.compile(r"\b(?:within|in|by|under)\s+(\d+)\s*(days?|weeks?|months?)\b", re.I)
DATE_DEADLINE = re.compile(r"\b(?:by|on|before)\s+([A-Z][a-z]+\s+\d{1,2}(?:,\s*\d{4})?|\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\b")
SUBJECTIVE_ACCEPTANCE = re.compile(
    r"\b(work|working|function|functions|fast|simple|easy|good|nice|smooth|seamless|user[- ]friendly|robust)\b",
    re.I,
)

_counter = 0


def _fid(prefix: str) -> str:
    global _counter
    _counter += 1
    return f"{prefix}_{uuid.uuid4().hex[:8]}_{_counter:03d}"


def reset_counters() -> None:
    global _counter
    _counter = 0


def _finding(
    kind: str,
    title: str,
    hint: str,
    risk: str,
    wrong: str,
    question: str,
    evidence: list[dict[str, Any]],
    severity: str,
    trigger: str = "",
    module: str = "",
    confidence: float = 0.9,
) -> dict[str, Any]:
    return {
        "id": _fid(kind.split("_")[0]),
        "type": kind,
        "dimension": DIMENSIONS.get(kind, "ambiguity"),
        "issue": title,
        "why_it_matters": hint,
        "what_could_go_wrong": wrong,
        "clarification_question": question,
        "title": title,
        "detail": risk,
        "trigger_text": trigger,
        "severity": severity,
        "module": module or kind,
        "evidence": evidence,
        "confidence": confidence,
    }


def detect_vague_terms(segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    findings: list[dict[str, Any]] = []
    seen: set[tuple[str, str]] = set()
    for segment in segments:
        lower = segment["text"].lower()
        for term, (hint, risk, wrong, question) in VAGUE_TERMS.items():
            if re.search(rf"\b{re.escape(term)}\b", lower):
                key = (segment["id"], term)
                if key in seen:
                    continue
                seen.add(key)
                findings.append(
                    _finding(
                        "vague_term",
                        f"Vague term: “{term}”",
                        hint,
                        risk,
                        wrong,
                        question,
                        [make_evidence("", segment, term)],
                        "medium",
                        term,
                        "vague_terms",
                        0.95,
                    )
                )
    return findings


def _decision_answered(question: str, all_text: str) -> bool:
    # An explicit "not decided" is an open decision, not an answer.
    if re.search(r"\b(?:not|haven't|have not|has not|never)\s+(?:yet\s+)?decided\b|\bundecided\b", all_text, re.I):
        return False
    # A list of named pages answers "which pages must exist at launch".
    if "pages" in question.lower():
        named_pages = sum(
            1 for phrase in ("home page", "about page", "contact form", "gallery", "product page")
            if phrase in all_text
        )
        if named_pages >= 2:
            return True
    # Some decisions are answered by naming a concrete value rather than by
    # repeating the question's vocabulary (e.g. "Stripe" answers "which provider").
    explicit_values = {
        "payment provider": ["stripe", "paypal", "razorpay", "payu", "square", "checkout.com"],
        "authentication method": ["oauth", "email", "phone", "passwordless", "google"],
    }
    for key, values in explicit_values.items():
        if key in question.lower() and any(value in all_text for value in values):
            return True
    keywords = set(re.findall(r"[a-z]{4,}", question.lower())) - {
        "which", "should", "would", "could", "what", "when", "that", "with", "this", "have", "from",
    }
    hits = sum(1 for k in keywords if k in all_text)
    return hits >= max(2, len(keywords) // 2)


def missing_requirement_specs(segments: list[dict[str, Any]], categories: set[str]) -> list[dict[str, Any]]:
    """Missing items are rule-produced, never LLM-produced. quote = null."""
    all_text = " ".join(s["text"].lower() for s in segments)
    specs: list[dict[str, Any]] = []
    if re.search(r"\b(?:purchase|purchases|purchasing|buy|buying|checkout|order placement)\b", all_text):
        categories = set(categories) | {"payments"}
    for category in sorted(categories):
        for question in DECISION_CHECKS.get(category, []):
            if _decision_answered(question, all_text):
                continue
            specs.append(
                {
                    "statement": question.rstrip("?"),
                    "category": category,
                    "question": question,
                }
            )
    return specs


def detect_missing_decisions(segments: list[dict[str, Any]], categories: set[str]) -> list[dict[str, Any]]:
    findings: list[dict[str, Any]] = []
    for spec in missing_requirement_specs(segments, categories):
        anchor = next((s for s in segments if spec["category"] in s["text"].lower()), segments[0] if segments else None)
        if anchor is None:
            continue
        findings.append(
            _finding(
                "missing_decision",
                spec["statement"],
                "This decision is not stated in the client brief.",
                "Confirm before drafting the final scope.",
                "An assumption is built into scope and later rejected.",
                spec["question"],
                [make_evidence("", anchor, anchor["text"])],
                "high",
                "",
                "missing_decisions",
                0.8,
            )
        )
    return findings


def detect_conflicts(segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    findings: list[dict[str, Any]] = []
    deadlines: list[tuple[int, str, dict[str, Any]]] = []
    for segment in segments:
        for match in NUMERIC_DEADLINE.finditer(segment["text"]):
            deadlines.append((int(match.group(1)), match.group(2).lower(), segment))
        for match in DATE_DEADLINE.finditer(segment["text"]):
            deadlines.append((-1, match.group(1), segment))

    by_unit: dict[str, list[tuple[int, str, dict[str, Any]]]] = {}
    for value, unit, segment in deadlines:
        by_unit.setdefault(unit.rstrip("s"), []).append((value, unit, segment))

    for unit, items in by_unit.items():
        values = {v for v, _, _ in items if v > 0}
        if len(values) > 1:
            first_value = items[0][0]
            first, second = items[0], next(i for i in items if i[0] != first_value)
            findings.append(
                _finding(
                    "conflict",
                    f"Conflicting {unit} estimates",
                    "Two different values are stated for the same subject.",
                    "The binding deadline is ambiguous.",
                    "One team builds to 15 days, another to 30 days.",
                    f"Which {unit} timeline is correct?",
                    [make_evidence("", first[2], first[2]["text"]), make_evidence("", second[2], second[2]["text"])],
                    "high",
                    f"{first[0]} {unit} / {second[0]} {unit}",
                    "conflicts",
                    0.9,
                )
            )

    # General capability contradiction: one segment asks for a capability while
    # another negates or removes the same capability. Both quotes are preserved.
    capabilities = {
        "login": r"login|sign[- ]?in|authentication",
        "payment": r"payment|payments",
        "chat": r"chat|messaging",
        "notifications": r"notification|alerts?",
        "offline access": r"offline",
        "search": r"search|filtering",
        "about page": r"about page",
        "security": r"secure|security",
        "safety checks": r"safety checks?|safe",
        "reliability": r"reliab\w*",
    }
    for label, pattern in capabilities.items():
        positive = negative = None
        for segment in segments:
            text = segment["text"]
            open_decision = bool(re.search(
                r"\b(?:not|haven't|have not|has not|never)\s+(?:yet\s+)?decided\b|\bundecided\b",
                text, re.I,
            ))
            negated = None if open_decision else (
                re.search(
                    rf"\b(?:no|without|remove[sd]?|removing|disable[sd]?|exclude[sd]?|not|never)\s+(?:\w+\s+){{0,3}}(?:{pattern})\b",
                    text, re.I,
                )
                or re.search(
                    rf"\b(?:{pattern})\b(?:\s+\w+){{0,2}}\s+(?:removed|disabled|excluded|no longer|not important|not needed|not required)",
                    text, re.I,
                )
                or re.search(rf"\b(?:skip|drop|remove)\s+(?:\w+\s+){{0,2}}(?:{pattern})\b", text, re.I)
            )
            requested = re.search(rf"\b(?:{pattern})\b", text, re.I)
            if negated and negative is None:
                negative = segment
            elif requested and positive is None and not negated:
                positive = segment
        if positive and negative:
            findings.append(
                _finding(
                    "conflict",
                    f"Contradictory {label} requirement",
                    f"The brief both requires and excludes {label}.",
                    "Scope cannot be resolved.",
                    f"A {label} capability could be built and then removed.",
                    f"Which {label} statement is authoritative?",
                    [make_evidence("", positive, positive["text"]), make_evidence("", negative, negative["text"])],
                    "high",
                    label,
                    "conflicts",
                    0.95,
                )
            )
    return findings


def detect_acceptance_gaps(segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    findings: list[dict[str, Any]] = []
    for segment in segments:
        if SUBJECTIVE_ACCEPTANCE.search(segment["text"]) and not re.search(
            r"\b\d+\s*(s|sec|second|%|minute|hour)\b", segment["text"], re.I
        ):
            findings.append(
                _finding(
                    "acceptance_gap",
                    "Acceptance criteria are subjective",
                    "The statement cannot be tested as written.",
                    "A measurable target is required.",
                    "The deliverable is rejected at review with no objective rule.",
                    "What measurable acceptance criterion should replace this statement?",
                    [make_evidence("", segment, segment["text"])],
                    "medium",
                    segment["text"][:60],
                    "acceptance",
                    0.75,
                )
            )
    return findings


def detect_dependencies(segments: list[dict[str, Any]], categories: set[str]) -> list[dict[str, Any]]:
    from app.services.dependencies import DEPENDENCY_MAP

    findings: list[dict[str, Any]] = []
    all_text = " ".join(s["text"].lower() for s in segments)
    for category in sorted(categories & {source for source, _, _ in DEPENDENCY_MAP}):
        for source, decision, explanation in DEPENDENCY_MAP:
            if source != category:
                continue
            if decision.lower() in all_text:
                continue
            anchor = next((s for s in segments if category in s["text"].lower()), None)
            if anchor is None:
                continue
            findings.append(
                _finding(
                    "dependency",
                    f"Missing dependency: {decision}",
                    "A prerequisite decision is not defined.",
                    explanation,
                    "Work starts before the prerequisite exists and is reworked.",
                    f"How should {decision} be handled?",
                    [make_evidence("", anchor, anchor["text"])],
                    "medium",
                    "",
                    "dependencies",
                    0.7,
                )
            )
    return findings


def run_all_rules(segments: list[dict[str, Any]], categories: set[str]) -> list[dict[str, Any]]:
    findings: list[dict[str, Any]] = []
    findings += detect_vague_terms(segments)
    findings += detect_missing_decisions(segments, categories)
    findings += detect_conflicts(segments)
    findings += detect_acceptance_gaps(segments)
    findings += detect_dependencies(segments, categories)
    return findings
