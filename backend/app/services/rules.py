"""Deterministic rule modules: vague terms, missing decisions, conflicts,
acceptance gaps and dependencies. Every finding carries a four-part
explanation plus source evidence."""

import re
import uuid
from typing import Any

from app.services.evidence import make_evidence

VAGUE_TERMS: dict[str, tuple[str, str, str, str]] = {
    "fast": ("Define a measurable target.", "Different owners may interpret speed differently.", "A performance target may be assumed without agreement.", "What load time is acceptable?"),
    "quick": ("Define a measurable target and deadline.", "A vague deadline causes scheduling disputes.", "The agreed launch date is missed.", "What is the target launch date?"),
    "quickly": ("Define a measurable target and deadline.", "A vague deadline causes scheduling disputes.", "The agreed launch date is missed.", "What is the target launch date?"),
    "slow": ("Define the unacceptable threshold.", "No shared definition of slow.", "Performance is rejected at review.", "What response time is unacceptable?"),
    "simple": ("Describe the exact screens and steps.", "Different users call different flows simple.", "A built flow is rejected as too complex.", "Which screens and steps should the flow include?"),
    "easy": ("Name the role and task.", "Ease is subjective without a task.", "The interface fails real users.", "Which user task must be easy, and for whom?"),
    "easily": ("Name the role, task and success measure.", "Ease is subjective without a task.", "The interface fails real users.", "Which user task must be easy, and for whom?"),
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
    "premium": ("Describe the visual and content standard expected.", "Premium is subjective without a reference.", "Design is rejected at review despite best effort.", "What visual, brand or content standards define premium?"),
    "affordable": ("State the budget or cost ceiling.", "Affordability has no agreed limit.", "The solution is built outside budget.", "What budget or monthly cost ceiling applies?"),
    "intuitive": ("Name the user, task and success measure.", "Intuition differs by user.", "Users cannot complete the flow.", "Which task must be intuitive, and how will it be tested?"),
    "secure": ("State the security standard, threats and controls required.", "Security is not measurable as written.", "A compliance or security review fails.", "Which security standards and threats must be addressed?"),
    "stable": ("Define error rates and load conditions.", "Stability has no measurable target.", "Failures appear under real load.", "What load and error rate define stable?"),
    "instant": ("State the maximum latency and test conditions.", "Instant is not a measurable performance target.", "Performance is judged subjectively or fails in real conditions.", "What maximum response or transfer time defines instant, under what load?"),
    "instantly": ("State the maximum latency and test conditions.", "Instantly is not a measurable performance target.", "Performance is judged subjectively or fails in real conditions.", "What maximum load or response time defines instantly, under what load?"),
    "perfect": ("Define the measurable behaviour and test conditions.", "Perfect is not testable as written.", "Acceptance is subjective.", "What measurable behaviour and test conditions define perfect?"),
    "perfectly": ("Define the measurable behaviour and test conditions.", "Perfectly is not testable as written.", "Acceptance is subjective.", "What measurable behaviour and test conditions define working perfectly?"),
    "every device": ("List the exact devices, browsers and versions.", "Every device is unbounded and untestable.", "Some devices fail and acceptance is disputed.", "Which devices, browsers and versions must be supported?"),
    "beautiful": ("Describe specific visual attributes or reference designs.", "Beauty is subjective and not testable.", "The design is rejected at review.", "Which visual attributes or reference designs define beautiful?"),
    "easy to use": ("Name the user, task and success measure.", "Usability is subjective without a task.", "The interface fails real users.", "Which user task must be easy to use, and how will it be tested?"),
    "easy to understand": ("Name the audience and the information to understand.", "Clarity is subjective without an audience.", "Users misunderstand the interface.", "Which audience and information must be easy to understand?"),
    "user friendly": ("Specify users and usability criteria.", "No measurable usability target.", "Design sign-off is delayed.", "What usability criteria should be met?"),
    "high performance": ("State latency, throughput and test conditions.", "Performance has no agreed target.", "The system fails under expected load.", "What latency and throughput targets define high performance?"),
    "highly secure": ("State the security standard, threats and controls required.", "Security is not measurable as written.", "A compliance or security review fails.", "Which security standards and threats must be addressed?"),
    "completely secure": ("State the security standard, threats and controls required.", "Absolute security is not measurable.", "A compliance or security review fails.", "Which security standards and threats must be addressed?"),
    "safe": ("State the safety or security standard required.", "Safety is not measurable as written.", "A review fails because no standard was agreed.", "Which safety or security standard applies?"),
    "always available": ("Define uptime, maintenance windows and recovery targets.", "Availability has no measurable target.", "Outages exceed expectations.", "What uptime and recovery targets are required?"),
    "error-free": ("Define acceptable error rates and test coverage.", "Zero errors is not a testable acceptance rule.", "Defects are disputed at release.", "What error rate and test coverage are acceptable?"),
    "smooth": ("Define the measurable interaction or performance target.", "Smoothness is subjective.", "The experience is rejected at review.", "What measurable behaviour defines smooth?"),
    "smoothly": ("Define the measurable interaction or performance target.", "Smoothness is subjective.", "The experience is rejected at review.", "What measurable behaviour defines smooth?"),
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
    "catalog": [],
    "search": [],
    "orders": [],
    "user_auth": [],
    "platform": [],
    "notifications": [
        "Which notification channel(s) should be used (in-app, email, SMS, push)?",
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
    "education": [],
    "healthcare": [
        "Which health data regulations must be met?",
        "Which appointment and patient workflows are in scope?",
        "Which external systems (labs, calendars, records) must integrate?",
    ],
    "fintech": [
        "Which payment networks must be supported?",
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

# Source-kind labels keep client-stated facts separate from AI interpretation,
# missing information and suggested dependencies (used by the API and UI).
SOURCE_KIND_BY_TYPE = {
    "conflict": "client_stated",
    "vague_term": "ai_interpretation",
    "missing_decision": "missing_information",
    "acceptance_gap": "ai_interpretation",
    "dependency": "suggested",
}

NUMERIC_DEADLINE = re.compile(r"\b(?:within|in|by|under)\s+(\d+)\s*(days?|weeks?|months?)\b", re.I)
CHANGED_DEADLINE = re.compile(
    r"\b(?:changed|updated|moved|extended|revised|pushed|set)\b[^.!?\n]{0,60}?\bto\s+(\d+)\s*(days?|weeks?|months?)\b",
    re.I,
)
DATE_DEADLINE = re.compile(
    r"\b(?:by|on|before|is)\s+("
    r"\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}"
    r"|(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:,\s*\d{4})?"
    r"|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}"
    r")\b",
    re.I,
)
_LAUNCH_DATE_CONTEXT = re.compile(r"\b(?:launch|deadline|release|go[- ]?live|deliver|delivery|due)\b", re.I)
_SCHEDULE_UPDATE_CUE = re.compile(r"\b(?:changed|updated|moved|postponed|extended|revised|instead of)\b[^.!?\n]{0,40}\b(?:to|from)\b", re.I)
SUBJECTIVE_ACCEPTANCE = re.compile(
    r"\b(work|working|function|functions|fast|quick|quickly|soon|modern|attractive|beautiful|simple|easy|easily|good|nice|smooth|smoothly|seamless|user[- ]friendly|robust|premium|perfect|perfectly|instant|instantly|secure)\b",
    re.I,
)

_OPEN_DECISION = re.compile(
    r"\b(?:not|haven't|have not|has not|never)\s+(?:yet\s+)?(?:decided|selected|chosen|picked|confirmed|"
    r"agreed|settled|finali[sz]ed|final|determined)\b|\bundecided\b|\bto be (?:decided|confirmed|finali[sz]ed)\b|"
    r"\bstill\s+(?:being\s+)?(?:decid\w+|finali[sz]\w+|confirm\w+)\b",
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


def is_open_decision(text: str) -> bool:
    return bool(_OPEN_DECISION.search(text or ""))


def strip_open_decisions(text: str) -> str:
    """Remove sentences that explicitly leave a decision open.

    Keyword matching must not treat words inside "we have not finalised the
    payment networks" as if the question had been answered.
    """
    sentences = re.split(r"(?<=[.!?])\s+|\n+", text or "")
    return " ".join(sentence for sentence in sentences if not is_open_decision(sentence))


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
    source_kind: str | None = None,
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
        "source_kind": source_kind or SOURCE_KIND_BY_TYPE.get(kind, "ai_interpretation"),
        "requires_human_review": kind in {"conflict", "missing_decision"} or (
            kind == "vague_term" and (trigger or "").lower() in {"secure", "instant", "instantly", "premium"}
        ),
    }


def detect_vague_terms(segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    findings: list[dict[str, Any]] = []
    # Longest phrase first so "every device" is one finding, not "device".
    ordered_terms = sorted(VAGUE_TERMS.items(), key=lambda item: len(item[0]), reverse=True)
    for segment in segments:
        lower = segment["text"].lower()
        claimed: list[tuple[int, int]] = []
        for term, (hint, risk, wrong, question) in ordered_terms:
            for match in re.finditer(rf"\b{re.escape(term)}\b", lower):
                start, end = match.span()
                if any(s <= start and end <= e for s, e in claimed):
                    continue
                claimed.append((start, end))
                canonical_trigger = "secure" if term in {"secure", "completely secure", "highly secure"} else match.group(0)
                findings.append(
                    _finding(
                        "vague_term",
                        f"Vague term: “{canonical_trigger}”",
                        hint,
                        risk,
                        wrong,
                        question,
                        [make_evidence("", segment, segment["text"][start:end])],
                        "medium",
                        canonical_trigger,
                        "vague_terms",
                        0.95,
                    )
                )
    return findings


ROLE_STEMS = (
    "student", "teacher", "admin", "administrator", "parent", "customer", "manager", "owner",
    "staff", "instructor", "learner", "employer", "seller", "vendor", "driver", "patient",
    "doctor", "nurse", "agent", "guest", "member", "operator", "supervisor", "employee",
    "supplier", "buyer", "user",
)
WORKFLOW_CUES = (
    "register", "sign up", "log in", "login", "upload", "download", "quiz", "lesson",
    "material", "course", "manage", "purchase", "checkout", "order", "book", "appointment",
    "notification", "report", "dashboard", "search", "enrol", "enroll", "assignment",
    "attendance", "timetable", "results", "balance", "transfer",
)


def named_role_count(all_text: str) -> int:
    """Count distinct user roles explicitly named in the brief."""
    count = 0
    for stem in ROLE_STEMS:
        if re.search(rf"\b{re.escape(stem)}s?\b", all_text):
            count += 1
    return count


def decision_answered_by_role_or_workflow(question: str, all_text: str) -> bool:
    """Role and workflow questions are answered when the brief names concrete
    roles or several concrete user workflows."""
    lowered = question.lower()
    if "role" in lowered and named_role_count(all_text) >= 2:
        return True
    if "workflow" in lowered:
        hits = sum(1 for cue in WORKFLOW_CUES if re.search(rf"\b{re.escape(cue)}\b", all_text))
        if hits >= 3:
            return True
    return False


def _content_owner_assigned(all_text: str) -> bool:
    return bool(
        re.search(
            r"\b(?:client|we|our|team|agency|business|company)\b[^.]{0,50}\b(?:will\s+|to\s+)?"
            r"(?:provide|supply|deliver|write|create)\b[^.]{0,60}\b(?:images?|videos?|descriptions?|content|photos?)\b",
            all_text,
            re.I,
        )
    )


def decision_answered(question: str, all_text: str) -> bool:
    """True when the client's text already resolves this decision."""
    lowered = question.lower()
    effective = strip_open_decisions(all_text)
    if is_open_decision(all_text) and any(
        subject in lowered for subject in ("payment network", "provider", "network")
    ):
        # A negated/open sentence about this subject is not an answer.
        if re.search(r"\b(?:not|haven't|have not|has not|never)\s+(?:yet\s+)?(?:decided|selected|chosen|picked|confirmed|agreed|settled|finali[sz]ed|final)\b", all_text, re.I):
            return False
    if decision_answered_by_role_or_workflow(question, effective):
        return True
    if ("link" in lowered and ("parent" in lowered or "children" in lowered)) or "parent-child" in lowered:
        return bool(
            re.search(
                r"\b(?:link(?:ed|ing)?|associate[ds]?|connect(?:ed)?)\b[^.]{0,50}\b(?:child|children|parent|parents)\b"
                r"|\b(?:child|children|parent|parents)\b[^.]{0,50}\b(?:link(?:ed|ing)?|associate[ds]?|connect(?:ed)?)\b",
                effective,
                re.I,
            )
        )
    if any(token in lowered for token in ("content", "images", "descriptions")) and _content_owner_assigned(all_text):
        return True
    # A list of named pages answers "which pages must exist at launch".
    if "pages" in lowered:
        named_pages = sum(
            1
            for phrase in (
                "home page", "homepage", "about page", "contact form", "gallery",
                "product page", "property listing", "listing page", "enquiry form",
            )
            if phrase in effective
        )
        if named_pages >= 2:
            return True
    # Admin product management answers "who can add, edit and delete products".
    if "add, edit" in lowered and re.search(r"\badmin(?:istrator)?\b[^.]{0,40}\bmanage\s+products?\b", effective):
        return True
    explicit_values = {
        "payment provider": ["stripe", "paypal", "razorpay", "payu", "square", "checkout.com"],
        "authentication method": ["oauth", "email", "phone", "passwordless", "google"],
        "payment networks": ["visa", "mastercard", "upi", "sepa", "ach", "swift", "ideal", "paypal", "stripe"],
    }
    for key, values in explicit_values.items():
        if key in lowered and any(value in effective for value in values):
            return True
    keywords = set(re.findall(r"[a-z]{4,}", lowered)) - {
        "which", "should", "would", "could", "what", "when", "that", "with", "this", "have", "from",
        "must", "will", "they", "their", "does", "need", "into", "only", "both", "each", "been",
    }
    hits = sum(1 for k in keywords if k in effective)
    return hits >= max(2, len(keywords) // 2)


# Backwards-compatible alias used by domains.py.
_decision_answered = decision_answered


def missing_requirement_specs(segments: list[dict[str, Any]], categories: set[str]) -> list[dict[str, Any]]:
    """Missing items are rule-produced, never LLM-produced. quote = null."""
    all_text = " ".join(s["text"].lower() for s in segments)
    effective = strip_open_decisions(all_text)
    specs: list[dict[str, Any]] = []
    if re.search(r"\b(?:purchase|purchases|purchasing|buy|buying|checkout|order placement)\b", all_text):
        categories = set(categories) | {"payments"}

    def add(statement: str, category: str, question: str, why: str | None = None) -> None:
        if decision_answered(question, all_text):
            return
        if any(spec["question"].lower() == question.lower() for spec in specs):
            return
        specs.append(
            {
                "statement": statement.rstrip("?"),
                "category": category,
                "question": question,
                "why_it_matters": why or "This decision affects scope, cost or delivery.",
                "source": "rule",
            }
        )

    for category in sorted(categories):
        for question in DECISION_CHECKS.get(category, []):
            lowered = question.lower()
            # Shipping is only a decision when the request could involve a
            # physical delivery; a digital product must not inherit it.
            if "shipping" in lowered and not re.search(r"\b(?:ship|shipping|delivery|courier|physical|dispatch)\b", all_text):
                continue
            # A brief that already names three or more concrete user flows has
            # answered the page-list question in substance.
            if "pages" in lowered and _concrete_flow_count(all_text) >= 3:
                continue
            # Explicit "pay online" fixes the payment channel; currencies and
            # refund policy are still useful for generic purchase/checkout
            # wording but are not the primary gap for an explicit online payment.
            if ("currencies" in lowered or "refund" in lowered) and re.search(r"\bpay\s+online\b", effective):
                continue
            add(question.rstrip("?"), category, question)

    # Bare business requests need discovery questions, never invented scope.
    if _has_business_stub(all_text):
        add(
            "What does the business do",
            "business",
            "What does your business do, and what services or products does it offer?",
            "The request names no domain or business model, so requirements cannot be derived safely.",
        )
        add(
            "Who will use the app",
            "business",
            "Who will use the app (customers, staff, managers)?",
            "User roles determine the workflows and permissions that are in scope.",
        )
        add(
            "What should users be able to do",
            "business",
            "What should users be able to do in the app?",
            "No concrete capability has been stated yet.",
        )
        add(
            "Which platform should the app target",
            "business",
            "Should the app be mobile, web, or both?",
            "Platform choice affects design, testing and delivery.",
        )
        return specs

    # Contextual missing decisions: only asked when the brief creates the
    # corresponding gap (rather than dumping a universal checklist).
    if re.search(r"\b(?:browser|cross[- ]browser|every device|responsive|desktop and mobile|devices?)\b", effective):
        add(
            "Which devices and browsers must be supported",
            "platform",
            "Which devices and browsers must be supported?",
            "The brief mentions device or browser coverage but does not list the targets.",
        )
    if re.search(r"\bpassword\b", effective):
        add(
            "How should password reset and account verification work",
            "user_auth",
            "How should password reset and account verification work?",
        )
    if re.search(r"\b(?:sign[- ]?up|signup)\b", effective):
        add(
            "Will sign-up use email, phone number, or both",
            "user_auth",
            "Will sign-up use email, phone number, or both?",
        )
    # Parent-child visibility needs an explicit account-linking rule.
    if re.search(r"\bparents?\b", effective) and re.search(r"\b(?:children|child)\b", effective):
        add(
            "How will parents be linked to their children's accounts",
            "education",
            "How will parents be linked to their children's accounts?",
            "Parent visibility cannot be implemented safely without a verified parent–child relationship.",
        )
    # Concurrency targets need an agreed test environment and load profile.
    if re.search(
        r"\b\d[\d,]*\s+(?:active\s+)?(?:students?|users?|customers?|concurrent\s+users?)\b"
        r"[^.]{0,60}\b(?:same time|simultaneously|concurrently|concurrent)\b|\b\d[\d,]*\s+concurrent\s+(?:users?|students?|customers?)\b",
        effective,
    ):
        add(
            "What test environment and load profile will validate the concurrency target",
            "performance",
            "What test environment and load profile will validate the concurrency target?",
            "A concurrency figure can only be accepted with an agreed test environment and workload.",
        )
    # Notification threshold condition: channel is still a decision.
    if re.search(r"\bnotifications?\b", effective):
        add(
            "Which notification channel(s) should be used",
            "notifications",
            "Which notification channel(s) should be used (in-app, email, SMS, push)?",
            "The trigger event is stated but the delivery channel is not.",
        )
    # Explicitly open payment-network decisions must be surfaced as missing.
    if re.search(r"\bpayment networks?\b", all_text) and re.search(r"\b(?:not|haven't|have not|has not)\s+(?:yet\s+)?finali[sz]ed\b", all_text):
        add(
            "Which payment networks must be supported",
            "fintech",
            "Which payment networks must be supported?",
            "The client explicitly said the supported payment networks are not finalised.",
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
                source_kind="missing_information",
            )
        )
    return findings


def _deadline_mentions(segment_text: str) -> list[tuple[int, str, int, int]]:
    mentions: list[tuple[int, str, int, int]] = []
    spans: list[tuple[int, int]] = []
    for pattern in (NUMERIC_DEADLINE, CHANGED_DEADLINE):
        for match in pattern.finditer(segment_text):
            start, end = match.span()
            if any(s <= start and end <= e for s, e in spans):
                continue
            spans.append((start, end))
            mentions.append((int(match.group(1)), match.group(2).lower(), start, end))
    return mentions


def detect_conflicts(segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    findings: list[dict[str, Any]] = []
    deadlines: list[tuple[int, str, dict[str, Any]]] = []
    for segment in segments:
        for value, unit, _start, _end in _deadline_mentions(segment["text"]):
            deadlines.append((value, unit, segment))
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
                    f"Conflicting {unit} estimates ({first[0]} vs {second[0]} {unit})",
                    "Two different values are stated for the same subject.",
                    "The binding deadline is ambiguous.",
                    f"One team builds to {first[0]} {unit}, another to {second[0]} {unit}.",
                    f"Which {unit} timeline is correct?",
                    [make_evidence("", first[2], first[2]["text"]), make_evidence("", second[2], second[2]["text"])],
                    "high",
                    f"{first[0]} {unit} / {second[0]} {unit}",
                    "conflicts",
                    0.9,
                    source_kind="client_stated",
                )
            )

    # Calendar-date contradiction for launch/deadline dates (ignore explicit updates "changed from X to Y").
    launch_dates: list[tuple[str, dict[str, Any]]] = []
    for segment in segments:
        seg_text = segment["text"]
        if not _LAUNCH_DATE_CONTEXT.search(seg_text):
            continue
        if _SCHEDULE_UPDATE_CUE.search(seg_text):
            continue
        for match in DATE_DEADLINE.finditer(seg_text):
            raw_date = re.sub(r"\s+", " ", match.group(1).strip())
            launch_dates.append((raw_date, segment))
    distinct_dates: list[tuple[str, dict[str, Any]]] = []
    seen_date_keys: set[str] = set()
    for raw_date, seg in launch_dates:
        key = raw_date.lower().replace(",", "")
        if key in seen_date_keys:
            continue
        seen_date_keys.add(key)
        distinct_dates.append((raw_date, seg))
    if len(distinct_dates) >= 2:
        first_d, first_seg = distinct_dates[0]
        second_d, second_seg = distinct_dates[1]
        findings.append(
            _finding(
                "conflict",
                f"Conflicting launch dates ({first_d} vs {second_d})",
                "Two different calendar dates are stated for the same launch or deadline without clarifying which one applies.",
                "The target delivery date is contradictory.",
                f"One milestone targets {first_d} while another targets {second_d}.",
                f"Which launch/deadline date should apply ({first_d} or {second_d})?",
                [make_evidence("", first_seg, first_seg["text"]), make_evidence("", second_seg, second_seg["text"])],
                "high",
                f"{first_d} / {second_d}",
                "conflicts",
                0.9,
                source_kind="client_stated",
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
            open_decision = is_open_decision(text)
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
            elif requested and positive is None and not negated and not open_decision:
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
                    source_kind="client_stated",
                )
            )
    return findings


# Phrases that count as concrete user flows when deciding whether a page list
# is still an open decision. A brief that already names three or more concrete
# flows has answered "which pages?" in substance, even without using the word
# "page"; a sparse brief with only one or two flows still needs the page list.
_CONCRETE_FLOW_PATTERNS = (
    r"\blog\s?in\b|\blogin\b|\bsign\s?in\b",
    r"\bregister\b|\bsign[- ]?up\b|\baccounts?\b",
    r"\b(?:see|view|browse|search|find)\s+(?:for\s+)?(?:the\s+)?(?:products?|items?|restaurants?|properties|listings?)\b|\bproduct\s+search\b|\bproperty\s+search\b",
    r"\badd\s+(?:products?|items?)\s+(?:in|to)\s+(?:the\s+)?(?:shopping\s+)?cart\b|\badd\s+to\s+cart\b",
    r"\bpay\s+online\b|\bonline\s+payments?\b|\bcheckout\b|\bcomplete\s+purchases?\b|\bpurchase\b|\bbuy\b",
    r"\badmin(?:istrator)?s?\s+(?:should\s+|can\s+)?manage\s+products?\b",
    r"\bplace\s+(?:an?\s+)?orders?\b|\border\s+placement\b",
    r"\b(?:view|check)\s+(?:their\s+|the\s+)?(?:attendance|results?|timetable|balances?|transaction\s+history)\b",
    r"\bupload\s+attendance\b",
)


def _concrete_flow_count(all_text: str) -> int:
    return sum(1 for pattern in _CONCRETE_FLOW_PATTERNS if re.search(pattern, all_text, re.I))


def _has_business_stub(all_text: str) -> bool:
    """True for a bare "app for my business" request with no stated capability."""
    if not re.search(r"\b(?:app|application|website|system|software)\s+for\s+my\s+business\b", all_text, re.I):
        return False
    # "manage everything" is not a capability; remove it before the check.
    scrubbed = re.sub(r"\bmanage\s+(?:everything|all|stuff|it\s+all|anything)\b", " ", all_text, flags=re.I)
    concrete = re.search(
        r"\b(?:login|register|payment|pay|order|booking|dashboard|notification|report|search|"
        r"upload|download|attendance|timetable|results?|inventory|invoice|customer|product|"
        r"staff|employee|schedule|manage|track|chat|message|map|delivery)\b",
        scrubbed,
        re.I,
    )
    return concrete is None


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
    content_owner_assigned = _content_owner_assigned(all_text)
    explicit_auth_work = bool(re.search(r"\b(?:sign[- ]?up|signup|register|password|oauth|sso|account)\b", all_text))
    for category in sorted(categories & {source for source, _, _ in DEPENDENCY_MAP}):
        if category in {"user_auth", "notifications"}:
            # Login and notification mechanics are surfaced by the contextual
            # decision and workflow-dependency rules; avoid duplicate findings.
            continue
        if category == "platform" and not re.search(
            r"\b(?:browser|cross[- ]browser|responsive|desktop and mobile|every device)\b", all_text
        ):
            continue
        if category == "catalog" and not (
            re.search(r"\b(?:ecommerce|e-commerce)\b", all_text)
            or re.search(r"\b(?:products?|catalogue|catalog)\b", all_text)
        ):
            continue
        if category == "ecommerce":
            # Only recommend a page list when the page-list decision is open.
            if not any(
                "pages" in spec["question"].lower()
                for spec in missing_requirement_specs(segments, {"ecommerce"})
            ):
                continue
        for source, decision, explanation in DEPENDENCY_MAP:
            if source != category:
                continue
            if decision.lower() in all_text:
                continue
            if content_owner_assigned and re.search(r"content owner|content source|product data owner", decision, re.I):
                continue
            if category == "catalog" and content_owner_assigned:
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
                    source_kind="suggested",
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
