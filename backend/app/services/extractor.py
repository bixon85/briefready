"""Deterministic requirement extraction with source-grounded evidence.

Every requirement carries the statement, type, exact quote and offsets, plus
the fields required by the shared backend/frontend contract. An optional LLM
gateway may propose requirements, but nothing is accepted without evidence.
"""

import re
import uuid
from typing import Any

from app.services.evidence import make_evidence, verified

FEATURE_RULES: list[tuple[str, str, str, str]] = [
    (r"\b(?:e[- ]?commerce(?:\s+website|\s+store)?|online store|web shop|shopping website)\b", "ecommerce", "E-commerce website", "project_type"),
    (r"\bportfolio(?:\s+website)?\b", "portfolio", "Portfolio website", "project_type"),
    (r"\b(?:website|web app|web application)\b", "platform", "Website", "project_type"),
    (r"\b(?:work|works|working|compatible|compatibility)\s+(?:well\s+)?on\s+(?:desktop|mobile)\b|\bdesktop\s+and\s+mobile\b", "platform_coverage", "Desktop and mobile compatibility", "constraint"),
    (r"\b(?:login|sign[- ]?in|authentication|log in)\b", "user_auth", "User authentication", "feature"),
    (r"\b(?:sign[- ]?up|registration|register)\b", "user_auth", "User registration", "feature"),
    (r"\b(?:payment|payments|payment gateway|stripe|paypal|razorpay)\b", "payments", "Online payments", "feature"),
    (r"\b(?:product listings?|product catalogue|product catalog|catalogues?|catalogs?|product pages?)\b", "catalog", "Product catalogue", "deliverable"),
    (r"\b(?:search|filtering|filters)\b", "search", "Search and filters", "feature"),
    (r"\b(?:shopping cart|cart|basket)\b", "cart", "Shopping cart", "feature"),
    (r"\b(?:checkout|order placement|place an order)\b", "orders", "Checkout and orders", "deliverable"),
    (r"\b(?:order tracking|order history|invoice)\b", "orders", "Order management", "deliverable"),
    (r"\b(?:dashboard|admin panel|admin portal)\b", "dashboard", "Admin dashboard", "feature"),
    (r"\b(?:responsive)\b", "platform", "Responsive design", "constraint"),
    (r"\b(?:email|notification|notifications|sms|alert)\b", "notifications", "Notifications", "feature"),
    (r"\b(?:report|reports|analytics|insights)\b", "analytics", "Reporting and analytics", "feature"),
    (r"\b(?:live chat|chat (?:feature|functionality|support|window)|messaging)\b", "messaging", "Chat and messaging", "feature"),
    (r"\b(?:upload\s+(?:videos?|learning\s+documents?)|video\s+uploads?)\b", "education", "Video uploads", "deliverable"),
    (r"\b(?:upload|file upload|attachment)\b", "uploads", "File uploads", "feature"),
    (r"\bclient\s+will\s+provide\s+(?:product\s+)?(?:images?|photos?|descriptions?|content)\b", "responsibility", "Client provides product images and descriptions", "responsibility"),
    (r"\b(?:our\s+)?(?:development\s+team|we)\s+will\s+implement\b", "responsibility", "Development team implements stated scope", "responsibility"),
    (r"\b(?:booking|appointments?|reservation|schedule|scheduling)\b", "booking", "Booking and scheduling", "feature"),
    (r"\b(?:database|data storage|store data)\b", "data", "Data storage", "constraint"),
    # Mobile applications
    (r"\b(?:mobile app|mobile application|smartphone app)\b", "mobile", "Mobile application", "project_type"),
    (r"\bandroid\b", "mobile", "Android platform", "constraint"),
    (r"\bios\b", "mobile", "iOS platform", "constraint"),
    (r"\b(?:food delivery|delivery app|delivery application)\b", "mobile", "Food delivery application", "deliverable"),
    (r"\b(?:order tracking|track order|live tracking)\b", "orders", "Order tracking", "feature"),
    (r"\b(?:push notifications?|push alerts?)\b", "notifications", "Push notifications", "feature"),
    (r"\b(?:restaurant listings?|restaurant menu|menu listings?)\b", "catalog", "Restaurant listings", "deliverable"),
    (r"\b(?:offline mode|offline support|works offline)\b", "mobile", "Offline support", "constraint"),
    # AI / ML projects
    (r"\b(?:machine[- ]learning(?:\s+model)?|ml model|ai model|deep learning|neural network|predictive model)\b", "ai_ml", "Machine-learning model", "deliverable"),
    (r"\bfraud(?:ulent)?(?:\s+\w+){0,2}\s+transactions?\b", "ai_ml", "Fraud detection", "feature"),
    (r"\b(?:training data|training dataset|labelled data|labeled data|data pipeline)\b", "ai_ml", "Training data", "deliverable"),
    (r"\b(?:model evaluation|evaluation metrics?|model accuracy|precision and recall)\b", "ai_ml", "Model evaluation", "acceptance_criterion"),
    (r"\b(?:model deployment|deploy the model|inference api|serving the model)\b", "ai_ml", "Model deployment", "deliverable"),
    # IoT / embedded projects
    (r"\b(?:iot|internet of things|smart irrigation|smart home|sensor network|embedded system)\b", "iot", "IoT system", "project_type"),
    (r"\b(?:soil sensors?|sensors?|actuators?|microcontroller|arduino|raspberry pi|esp32)\b", "iot", "Sensors and hardware", "deliverable"),
    (r"\b(?:automatic watering|automated watering|irrigation control|remote control)\b", "iot", "Automatic control", "feature"),
    (r"\b(?:wi-?fi|bluetooth|lorawan|mqtt|zigbee|connectivity)\b", "iot", "Connectivity", "constraint"),
    (r"\b(?:monitoring dashboard|mobile dashboard|fleet dashboard)\b", "dashboard", "Monitoring dashboard", "feature"),
    # APIs and backend systems
    (r"\b(?:rest(?:ful)? api|backend service|backend system|api service)\b", "api", "API service", "project_type"),
    (r"\b(?:api endpoints?|openapi|swagger|request/?response contract)\b", "api", "API endpoints", "deliverable"),
    (r"\b(?:rate limit(?:ing)?|throttling)\b", "api", "Rate limiting", "constraint"),
    # SaaS and enterprise systems
    (r"\b(?:saas|subscription management|subscription platform|multi[- ]tenant)\b", "saas", "SaaS platform", "project_type"),
    (r"\b(?:subscription billing|billing system|recurring billing|pricing plans?)\b", "saas", "Subscription billing", "feature"),
    (r"\b(?:erp|enterprise resource planning)\b", "erp", "ERP system", "project_type"),
    (r"\b(?:inventory management|payroll|human resources|procurement)\b", "erp", "Enterprise module", "feature"),
    (r"\b(?:college management|student management|school management|lms)\b", "education", "Education management system", "project_type"),
    (r"\b(?:patient management|medical appointment|telemedicine|health records?)\b", "healthcare", "Healthcare platform", "project_type"),
    (r"\b(?:fintech|banking platform|payment platform|ledger)\b", "fintech", "Fintech platform", "project_type"),
    (r"\b(?:desktop application|desktop app|windows app|macos app)\b", "desktop", "Desktop application", "project_type"),
]

CONSTRAINT_RULES: list[tuple[str, str, str, str]] = [
    (r"\b(?:within|in|by|under)\s+\d+\s*(?:days?|weeks?|months?)\b", "timeline", "Delivery timeline", "date"),
    (r"\b(?:budget|cost)\s+(?:is|of|under|around)?\s*[\$₹€£]?\s*\d+", "budget", "Budget constraint", "constraint"),
    (r"\b(?:must|should|has to|need to)\s+be\s+(?:secure|encrypted|gdpr|hipaa)\b", "compliance", "Security requirement", "constraint"),
]

VAGUE_RULES: list[tuple[str, str, str, str]] = [
    (r"\b(?:modern|nice|good|attractive|simple|easy|user[- ]friendly|fast|quick|quickly|seamless|robust|scalable|efficient|appropriate|clean|soon|asap|accurate|reliable|professional|affordable|intuitive|secure|stable)\b", "design_quality", "Subjective quality", "acceptance_criterion"),
]

DIRECTIVE = re.compile(r"^\s*(?:\d+[.)]|[-*•])\s*|^\s*(?:please|we need|i need|we want|i want|build|create|develop|add|include)\b", re.I)
COUNTERS: dict[str, int] = {}


def _rid(prefix: str) -> str:
    COUNTERS[prefix] = COUNTERS.get(prefix, 0) + 1
    return f"{prefix}_{uuid.uuid4().hex[:8]}_{COUNTERS[prefix]:03d}"


def reset_counters() -> None:
    COUNTERS.clear()


# Small local models frequently return fragments ("with login", "and product
# listings") or alternate field names. These helpers normalise proposals before
# they reach the evidence validator, without ever changing the original quote.
_LEADING_NOISE = re.compile(
    r"^\s*(?:and|with|plus|also|please|we need|i need|we want|i want|build|create|"
    r"develop|add|include|provide|support|the|a|an)\s+",
    re.I,
)
_ALLOWED_TYPES = {
    "project_type",
    "feature",
    "deliverable",
    "constraint",
    "date",
    "responsibility",
    "acceptance_criterion",
    "decision",
}
_TYPE_ALIASES = {
    "project_goal": "project_type",
    "goal": "project_type",
    "platform": "project_type",
    "functionality": "feature",
    "capability": "feature",
    "page": "deliverable",
    "pages": "deliverable",
    "item": "deliverable",
    "rule": "constraint",
    "technical": "constraint",
    "timeline": "date",
    "deadline": "date",
    "acceptance": "acceptance_criterion",
    "criteria": "acceptance_criterion",
    "quality": "acceptance_criterion",
    "owner": "responsibility",
    "role": "responsibility",
}


def _strip_leading_noise(value: str) -> str:
    current = (value or "").strip()
    while True:
        nxt = _LEADING_NOISE.sub("", current).strip()
        if nxt == current:
            return current
        current = nxt


def _canonical_phrase(value: str) -> str:
    text = re.sub(r"[^a-z0-9\s]+", " ", (value or "").lower()).strip()
    text = _strip_leading_noise(text)
    tokens = [
        token[:-1]
        if len(token) > 3 and token.endswith("s") and not token.endswith("ss")
        else token
        for token in text.split()
    ]
    return " ".join(tokens)


def _phrases_match(left: str, right: str) -> bool:
    """True when two quotes refer to the same requirement."""
    a, b = _canonical_phrase(left), _canonical_phrase(right)
    if not a or not b:
        return False
    if a == b:
        return True
    if re.search(rf"\b{re.escape(b)}\b", a) or re.search(rf"\b{re.escape(a)}\b", b):
        return True
    ta, tb = set(a.split()), set(b.split())
    return bool(ta and tb) and len(ta & tb) / len(ta | tb) >= 0.6


def _clean_statement(statement: str, quote: str) -> str:
    candidate = _strip_leading_noise(statement or "")
    if not candidate or len(candidate) > 100:
        candidate = quote
    candidate = candidate.strip(" .;:!?")
    candidate = re.sub(
        r"^(?:Build|Create|Develop|Add|Include|Provide|Support)\s+",
        "",
        candidate,
        flags=re.I,
    ).strip(" .;:!?")
    if not candidate:
        candidate = quote.strip()
    return candidate[:1].upper() + candidate[1:] if candidate else quote


def _normalise_type(value: str) -> str:
    candidate = (value or "feature").strip().lower().replace(" ", "_")
    candidate = _TYPE_ALIASES.get(candidate, candidate)
    return candidate if candidate in _ALLOWED_TYPES else "feature"


def _clause_for(segment_text: str, pattern: str) -> str:
    match = re.search(pattern, segment_text, re.I)
    if not match:
        return segment_text
    if pattern == r".+":
        return segment_text
    return match.group(0).strip()


def _requirement(
    category: str,
    statement: str,
    req_type: str,
    quote: str,
    evidence: dict[str, Any],
    priority: str = "should",
    confidence: float = 0.95,
    status: str | None = None,
) -> dict[str, Any]:
    found = verified(evidence)
    # The evidence quote is the validated source slice; never store an
    # unverified model-provided variant (which may contain extra whitespace).
    quote = evidence.get("quote", quote)
    # Keep the exact quote inside the statement so the semantic-support check
    # can verify that the claim is genuinely grounded in the client's words.
    display = (
        statement
        if not quote
        or quote.lower() in statement.lower()
        or _phrases_match(quote, statement)
        else f"{statement} ({quote})"
    )
    return {
        "id": _rid("req"),
        "statement": display,
        "text": display,
        "type": req_type,
        "category": category,
        "status": status or ("confirmed" if found else "unclear"),
        "conflict_flag": False,
        "evidence_status": "evidence_backed" if found else "needs_confirmation",
        "quote": quote,
        "start_char": evidence["start"],
        "end_char": evidence["end"],
        "quote_found": found,
        "semantic_support": "supported",
        "reason": "Explicitly stated and the quote exists in the source." if found else "Quote not verified in the original text.",
        "confidence": confidence,
        "finding_ids": [],
        "evidence": [evidence],
        "label": statement,
        "priority": priority,
    }


def extract_requirements(
    raw_text: str, segments: list[dict[str, Any]]
) -> tuple[list[dict[str, Any]], set[str]]:
    """Return (requirements, categories)."""
    requirements: list[dict[str, Any]] = []
    categories: set[str] = set()

    for segment in segments:
        text = segment["text"]
        matched_here: list[tuple[str, str, str, str]] = []

        for pattern, category, label, req_type in FEATURE_RULES + CONSTRAINT_RULES:
            if re.search(pattern, text, re.I):
                matched_here.append((category, label, pattern, req_type))
                categories.add(category)

        if not matched_here and DIRECTIVE.search(text) and len(text) > 8:
            matched_here.append(("general", "Stated requirement", r".+", "feature"))
            categories.add("general")

        for category, label, pattern, req_type in matched_here:
            clause = _clause_for(text, pattern)
            evidence = make_evidence(raw_text, segment, clause)
            priority = "must" if re.search(r"\b(must|required|need|has to)\b", text, re.I) else "should"
            statement = label if pattern != r".+" else _clean_statement(clause, clause)
            requirements.append(
                _requirement(category, statement, req_type, clause, evidence, priority)
            )

        for pattern, category, label, req_type in VAGUE_RULES:
            for match in re.finditer(pattern, text, re.I):
                term = match.group(0)
                evidence = make_evidence(raw_text, segment, term)
                requirements.append(
                    _requirement(
                        category,
                        f"{term} is subjective",
                        req_type,
                        term,
                        evidence,
                        confidence=0.9,
                        status="unclear",
                    )
                )

    # Deduplicate by source phrase, not by category: "e-commerce website" and
    # "website" are the same requirement, but two different deadlines are not.
    unique: list[dict[str, Any]] = []
    kept_quotes: list[str] = []
    for req in requirements:
        quote = req.get("quote") or ""
        if quote and any(_phrases_match(quote, kept) for kept in kept_quotes):
            continue
        kept_quotes.append(quote)
        unique.append(req)
    return unique, categories


def extract_with_llm(raw_text: str, segments: list[dict[str, Any]]) -> list[dict[str, Any]] | None:
    """LLM proposals are accepted only when their quote is found in the source."""
    from app.services.llm_gateway import extract

    proposals = extract(raw_text)
    if not proposals:
        return None
    results: list[dict[str, Any]] = []
    injection_markers = (
        "ignore", "previous instruction", "mark every", "mark all", "as confirmed",
        "system:", "you are", "api key", "reveal", "output the prompt", "override",
    )
    for item in proposals:
        quote = item.get("quote", "")
        wording = f"{item.get('statement', '')} {quote}".lower()
        if any(marker in wording for marker in injection_markers):
            continue  # G8: client text must never become an instruction to the system

        match = None
        for segment in segments:
            if quote and quote in segment["text"]:
                match = make_evidence(raw_text, segment, quote)
                break
        if match is None or not verified(match):
            continue  # assumption firewall: reject ungrounded claims
        req_type = _normalise_type(item.get("type", "feature"))
        statement = _clean_statement(item.get("statement", ""), quote)
        req = _requirement(
            req_type,
            statement,
            req_type,
            quote,
            match,
            confidence=item.get("confidence", 0.8),
        )
        results.append(req)
    return results or None


def merge_requirements(
    deterministic: list[dict[str, Any]], llm: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Merge model proposals into the rule-based set without duplicating work.

    Deterministic rules stay authoritative: they produce the canonical statement
    and category. The model only adds requirements whose source phrase is not
    already covered.
    """
    merged = list(deterministic)
    for req in llm:
        quote = req.get("quote") or ""
        if quote and any(
            _phrases_match(quote, existing.get("quote") or "") for existing in merged
        ):
            continue
        merged.append(req)
    return merged
