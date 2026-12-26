"""General project-understanding engine: one extractor, configurable domain profiles.

The profiles below are DATA, not twenty separate extraction systems. Every profile
contributes (a) signals that detect the domain, (b) features that map to atomic
requirements, (c) decisions that are only asked when relevant, and (d) directed
dependency recommendations. Unknown domains use a deliberately small generic
fallback and are never assigned a false project type.

Attribution: the ambiguity cue-span idea in ``ambiguity_taxonomy.py`` is adapted
from mansvi22/Ambiguity-Compiler (MIT); see docs/THIRD_PARTY_COMPONENTS.md.
"""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass, field
from typing import Any

from app.services.evidence import make_evidence, verified
from app.services.rules import decision_answered_by_role_or_workflow

FeatureRule = tuple[str, str, str]  # regex, canonical statement, requirement type
DependencyRule = tuple[str, str, str]  # from capability, to decision, why it matters


@dataclass(frozen=True)
class DomainProfile:
    key: str
    label: str
    signals: tuple[str, ...]
    features: tuple[FeatureRule, ...] = field(default_factory=tuple)
    decisions: tuple[str, ...] = field(default_factory=tuple)
    dependencies: tuple[DependencyRule, ...] = field(default_factory=tuple)


DOMAIN_PROFILES: dict[str, DomainProfile] = {
    "web_application": DomainProfile(
        key="web_application",
        label="Web application",
        signals=(r"\b(?:web app(?:lication)?|website|web platform|web portal)\b",),
        features=(
            (r"\b(?:responsive|mobile[- ]friendly)\b", "Responsive layout", "constraint"),
            (r"\b(?:browser support|cross[- ]browser)\b", "Cross-browser support", "constraint"),
        ),
        decisions=(),
        dependencies=(),
    ),
    "mobile_application": DomainProfile(
        key="mobile_application",
        label="Mobile application",
        signals=(r"\b(?:mobile app|mobile application|smartphone app|android|ios|app store|play store)\b",),
        features=(
            (r"\bandroid\b", "Android support", "constraint"),
            (r"\bios\b", "iOS support", "constraint"),
            (r"\b(?:offline[- ]first|offline mode|works offline)\b", "Offline support", "constraint"),
            (r"\b(?:push notifications?|push alerts?)\b", "Push notifications", "feature"),
        ),
        decisions=("Which Android and iOS versions must be supported?", "Who owns the app store accounts?",),
        dependencies=(("Mobile application", "Target OS versions and store accounts", "Store submission and testing cannot start without these."),),
    ),
    "saas_platform": DomainProfile(
        key="saas_platform",
        label="SaaS platform",
        signals=(r"\b(?:saas|multi[- ]tenant|subscription platform|subscription management)\b",),
        features=(
            (r"\b(?:subscription billing|recurring billing|pricing plans?)\b", "Subscription billing", "feature"),
            (r"\b(?:tenant isolation|multi[- ]tenant)\b", "Tenant data isolation", "constraint"),
        ),
        decisions=("What pricing plans and billing cycle are required?", "How must tenant data be isolated?",),
        dependencies=(("SaaS platform", "Tenant isolation model", "Data model and access control depend on this decision."),),
    ),
    "ai_ml": DomainProfile(
        key="ai_ml",
        label="AI / machine learning",
        signals=(
            r"\b(?:machine[- ]learning|ml model|ai model|deep learning|neural network|computer vision|image classification|object detection|nlp|predictive model|drone images?)\b",
        ),
        features=(
            (r"\b(?:training data|training dataset|labelled data|labeled data)\b", "Training data", "deliverable"),
            (r"\b(?:model evaluation|evaluation metrics?|model accuracy|precision and recall|accuracy threshold)\b", "Model evaluation", "acceptance_criterion"),
            (r"\b(?:model deployment|inference api|serving the model|real[- ]time inference)\b", "Model deployment", "deliverable"),
            (r"\b(?:computer vision|image classification|object detection)\b", "Computer-vision capability", "feature"),
        ),
        decisions=(
            "Where does the training data come from, and who owns it?",
            "What evaluation metric and threshold define success?",
            "Where will the model be deployed and monitored?",
        ),
        dependencies=(("AI model", "Training data source and labels", "Training cannot begin without owned, labelled data."),
                      ("AI model", "Evaluation metric and threshold", "Acceptance testing needs a measurable target.")),
    ),
    "data_engineering": DomainProfile(
        key="data_engineering",
        label="Data engineering",
        signals=(r"\b(?:data pipeline|etl|elt|data warehouse|data lake|streaming data|batch processing|data ingestion)\b",),
        features=(
            (r"\b(?:data sources?|data ingestion|ingest data)\b", "Data ingestion", "feature"),
            (r"\b(?:data quality|data validation|schema validation)\b", "Data quality checks", "acceptance_criterion"),
        ),
        decisions=("Which source systems feed the pipeline?", "How often must data be refreshed?", "What retention rules apply?",),
        dependencies=(("Data pipeline", "Source system contracts", "Ingestion code depends on source schemas and access."),),
    ),
    "api_backend": DomainProfile(
        key="api_backend",
        label="API / backend service",
        signals=(r"\b(?:rest(?:ful)? api|graphql api|api service|backend service|microservices?|api endpoints?)\b",),
        features=(
            (r"\b(?:openapi|swagger|request/?response contract)\b", "API contract", "deliverable"),
            (r"\b(?:rate limit(?:ing)?|throttling)\b", "Rate limiting", "constraint"),
        ),
        decisions=("Which authentication method should the API use?", "Which endpoints and contracts are required?",),
        dependencies=(("API service", "Authentication method", "Endpoint security cannot be implemented before the method is chosen."),),
    ),
    "iot_embedded": DomainProfile(
        key="iot_embedded",
        label="IoT / embedded",
        signals=(r"\b(?:iot|internet of things|sensor network|embedded system|esp32|arduino|raspberry pi|lorawan|lora mesh)\b",),
        features=(
            (r"\b(?:sensors?|actuators?|microcontroller|esp32|arduino|raspberry pi)\b", "Sensors and hardware", "deliverable"),
            (r"\b(?:wi-?fi|bluetooth|lorawan|mqtt|zigbee|mesh network)\b", "Device connectivity", "constraint"),
            (r"\b(?:solar[- ]powered|battery[- ]powered|power supply)\b", "Power source", "constraint"),
        ),
        decisions=(
            "Which devices and sensors are used, and who supplies them?",
            "How are the devices powered and connected?",
            "How often must sensor data be collected?",
        ),
        dependencies=(("IoT devices", "Hardware supply and connectivity", "Firmware and gateways depend on the chosen hardware and radio."),),
    ),
    "robotics_automation": DomainProfile(
        key="robotics_automation",
        label="Robotics / automation",
        signals=(r"\b(?:robot(?:ics)?|autonomous (?:vehicle|warehouse|drone)|warehouse robot|drone|motor control|automation system)\b",),
        features=(
            (r"\b(?:autonomous|navigation|path planning|obstacle avoidance)\b", "Autonomous navigation", "feature"),
            (r"\b(?:monitoring platform|fleet dashboard|telemetry)\b", "Monitoring platform", "deliverable"),
            (r"\b(?:safety|emergency stop|interlock)\b", "Safety controls", "constraint"),
        ),
        decisions=(
            "Which robot hardware and sensors are in scope?",
            "What safety envelope and emergency-stop behaviour are required?",
            "Who monitors the fleet and what telemetry is needed?",
        ),
        dependencies=(("Autonomous robot", "Safety envelope and hardware platform", "Motion control cannot be validated without a safety boundary."),),
    ),
    "hardware_software": DomainProfile(
        key="hardware_software",
        label="Hardware + software product",
        signals=(r"\b(?:hardware device|firmware|pcb|custom board|device interface)\b",),
        features=(
            (r"\b(?:firmware|over[- ]the[- ]air|ota updates?)\b", "Firmware update capability", "feature"),
            (r"\b(?:device interface|hardware interface)\b", "Hardware interface", "deliverable"),
        ),
        decisions=("Which hardware revisions must be supported?", "How will firmware updates be delivered?",),
        dependencies=(("Hardware product", "Hardware revision and firmware update path", "Software compatibility depends on the hardware revision."),),
    ),
    "ecommerce": DomainProfile(
        key="ecommerce",
        label="E-commerce",
        signals=(r"\b(?:e[- ]?commerce|online store|web shop|shopping website|product catalogue|product catalog)\b",),
        features=(
            (r"\b(?:shopping cart|basket)\b", "Shopping cart", "feature"),
            (r"\b(?:checkout|order placement)\b", "Checkout flow", "deliverable"),
        ),
        decisions=(),
        dependencies=(),
    ),
    "food_delivery": DomainProfile(
        key="food_delivery",
        label="Food delivery",
        signals=(r"\bfood\s+delivery\s+(?:website|application|app|platform)\b",),
        features=(),
        decisions=(),
        dependencies=(),
    ),
    "real_estate": DomainProfile(
        key="real_estate",
        label="Real estate",
        signals=(r"\breal\s+estate\s+(?:agency|website|platform|app|application)\b|\bproperty\s+(?:listing|search)\b",),
        features=(),
        decisions=(),
        dependencies=(),
    ),
    "productivity": DomainProfile(
        key="productivity",
        label="Notes / productivity",
        signals=(r"\bnotes?\s+(?:app|application)\b",),
        features=(),
        decisions=(),
        dependencies=(),
    ),
    "business": DomainProfile(
        key="business",
        label="Business application",
        signals=(r"\b(?:app|application|website|system|software)\s+for\s+my\s+business\b",),
        features=(),
        decisions=(),
        dependencies=(),
    ),
    "healthcare": DomainProfile(
        key="healthcare",
        label="Healthcare technology",
        signals=(r"\b(?:healthcare|hospital|patient|clinical|medical records?|telemedicine|appointment scheduling)\b",),
        features=(
            (r"\b(?:patient appointments?|appointment scheduling|appointments?)\b", "Appointment scheduling", "feature"),
            (r"\b(?:health records?|medical records?|patient records?)\b", "Patient records", "deliverable"),
        ),
        decisions=(
            "Which health-data regulations must be met?",
            "Which clinical workflows are in scope?",
            "Which external systems must integrate?",
        ),
        dependencies=(("Healthcare system", "Applicable health-data regulations", "Data storage and access controls depend on compliance scope."),),
    ),
    "fintech": DomainProfile(
        key="fintech",
        label="Fintech",
        signals=(
            r"\b(?:fintech|banking apis?|banking platform|payment reconciliation|ledger|kyc|multi[- ]bank|"
            r"mobile\s+banking\s+(?:application|app)|banking\s+(?:application|app)|fingerprint\s+login)\b",
        ),
        features=(
            (r"\b(?:payment reconciliation|reconciliation engine)\b", "Payment reconciliation", "feature"),
            (r"\b(?:ledger|double[- ]entry)\b", "Ledger", "deliverable"),
            (r"\b(?:kyc|known your customer|identity verification)\b", "Identity verification", "constraint"),
        ),
        decisions=(
            "Which payment networks must be supported?",
        ),
        dependencies=(),
    ),
    "personal_finance": DomainProfile(
        key="personal_finance",
        label="Personal finance",
        signals=(
            r"\b(?:expense\s+tracker|expense\s+tracking|expense\s+management|expense\s+app|"
            r"budget\s+(?:app|tracker|tool)|spending\s+tracker|personal\s+finance|money\s+manager|"
            r"track\s+(?:my\s+)?expenses|expense\s+record|daily\s+expense|track\s+expenses)\b",
        ),
        features=(
            (r"\b(?:add\s+expense|record\s+expense|log\s+expense)\b", "Add expense", "feature"),
            (r"\b(?:categorize|categorisation|categorization)\s+(?:expense|spending)\b", "Expense categorization", "feature"),
            (r"\b(?:spending\s+report|expense\s+report|monthly\s+report)\b", "Spending reports", "feature"),
            (r"\b(?:set\s+budget|budget\s+limit|budgeting)\b", "Budget setting", "feature"),
            (r"\b(?:receipt\s+upload|scan\s+receipt|receipt\s+management)\b", "Receipt management", "feature"),
            (r"\b(?:multi[- ]account|multiple\s+accounts|bank\s+account)\b", "Multi-account support", "feature"),
        ),
        decisions=(
            "Should the app be web, mobile, or desktop?",
            "What is the default currency?",
            "Should users be able to upload receipts?",
            "Should data be exportable to CSV or Excel?",
        ),
        dependencies=(
            ("Personal finance", "Target platform (web/mobile/desktop)", "Platform choice determines the technology stack."),
        ),
    ),
    "edtech": DomainProfile(
        key="edtech",
        label="Education technology",
        signals=(
            r"\b(?:education technology|e[- ]?learning|lms|learning platform|school management|student management|"
            r"college management|attendance|timetable|exam results)\b",
        ),
        features=(
            (r"\b(?:course management|courses?)\b", "Course management", "feature"),
            (r"\b(?:student|teacher) (?:roles?|accounts?)\b", "User roles", "constraint"),
        ),
        decisions=(),
        dependencies=(),
    ),
    "enterprise_erp": DomainProfile(
        key="enterprise_erp",
        label="Enterprise / ERP",
        signals=(r"\b(?:erp|enterprise resource planning|enterprise system|inventory management|payroll|procurement|crm)\b",),
        features=(
            (r"\b(?:inventory management|inventory)\b", "Inventory management", "feature"),
            (r"\b(?:payroll|procurement|human resources)\b", "Enterprise module", "feature"),
        ),
        decisions=("Which modules are in scope at launch?", "Which roles and permissions are required?", "What data must be migrated?",),
        dependencies=(("ERP system", "Module list and data migration source", "Schema design depends on the modules and legacy data."),),
    ),
    "cloud_devops": DomainProfile(
        key="cloud_devops",
        label="Cloud / DevOps",
        signals=(r"\b(?:devops|ci/?cd|kubernetes|docker|terraform|cloud infrastructure|deployment pipeline)\b",),
        features=(
            (r"\b(?:ci/?cd|deployment pipeline|automated deploy)\b", "CI/CD pipeline", "deliverable"),
            (r"\b(?:kubernetes|docker|container)\b", "Containerisation", "constraint"),
        ),
        decisions=("Which cloud provider and regions apply?", "Which environments are required?", "What is the release approval process?",),
        dependencies=(("Deployment pipeline", "Target cloud provider and environments", "Infrastructure code needs concrete targets."),),
    ),
    "cybersecurity": DomainProfile(
        key="cybersecurity",
        label="Cybersecurity",
        signals=(r"\b(?:cybersecurity|threat detection|vulnerability management|siem|penetration testing|security platform)\b",),
        features=(
            (r"\b(?:threat detection|anomaly detection)\b", "Threat detection", "feature"),
            (r"\b(?:audit logs?|audit trail)\b", "Audit logging", "constraint"),
        ),
        decisions=("What threat model and assets are in scope?", "Which security standards must be met?",),
        dependencies=(("Security platform", "Threat model and asset inventory", "Detection rules depend on what must be protected."),),
    ),
    "blockchain": DomainProfile(
        key="blockchain",
        label="Blockchain / distributed ledger",
        signals=(r"\b(?:blockchain|smart contract|distributed ledger|web3|tokenisation|traceability system)\b",),
        features=(
            (r"\b(?:smart contracts?)\b", "Smart contracts", "deliverable"),
            (r"\b(?:traceability|provenance|immutable record)\b", "Traceability records", "feature"),
        ),
        decisions=(
            "Which chain and permission model are required?",
            "Which records belong on-chain versus off-chain?",
            "Who operates the nodes or accounts?",
        ),
        dependencies=(("Blockchain system", "Chain choice and on-chain data policy", "Contract design depends on the chain and data placement."),),
    ),
    "desktop_application": DomainProfile(
        key="desktop_application",
        label="Desktop application",
        signals=(r"\b(?:desktop app(?:lication)?|windows app|macos app|native desktop)\b",),
        features=((r"\b(?:offline|local database)\b", "Local/offline operation", "constraint"),),
        decisions=("Which operating systems and versions are required?", "How will the app be distributed and updated?",),
        dependencies=(("Desktop application", "Target operating systems", "Packaging and testing depend on the OS matrix."),),
    ),
    "research_data_science": DomainProfile(
        key="research_data_science",
        label="Research / data science",
        signals=(r"\b(?:research project|data science|statistical model|experiments?|notebooks?|scientific dataset)\b",),
        features=(
            (r"\b(?:experiment|statistical analysis)\b", "Experimentation", "feature"),
            (r"\b(?:notebooks?|reproducib)\w*\b", "Reproducible analysis", "deliverable"),
        ),
        decisions=("Which dataset is used and who owns it?", "How will results be validated and reproduced?", "What compute budget is available?",),
        dependencies=(("Research pipeline", "Dataset and compute budget", "Experiments cannot be planned without data and compute limits."),),
    ),
}

GENERIC_PROFILE = DomainProfile(
    key="other_mixed",
    label="Other / mixed domain",
    signals=(),
    decisions=(
        "Should this be a web application, mobile app, or desktop application?",
        "Who are the target users of this application?",
        "How many pages or screens should the application include at launch?",
    ),
    dependencies=(),
)

# Explicit dependency phrases in the client's own words are treated as explicit;
# profile edges are always recommendations, never client commitments.
_EXPLICIT_DEPENDENCY = re.compile(
    r"\b(?:requires?|depends? on|needs? .{0,40}? before|must exist before|prerequisite)\b", re.I
)


def detect_domains(raw_text: str) -> list[dict[str, Any]]:
    """Return detected domain matches with evidence. Never guesses when no signal matches."""
    matches: list[dict[str, Any]] = []
    for key, profile in DOMAIN_PROFILES.items():
        hits: list[str] = []
        for pattern in profile.signals:
            hits.extend(m.group(0) for m in re.finditer(pattern, raw_text, re.I))
        if hits:
            matches.append(
                {
                    "key": key,
                    "label": profile.label,
                    "signals": sorted(set(hits), key=str.lower),
                    "profile": profile,
                }
            )
    return matches


def domain_profile(matches: list[dict[str, Any]]) -> DomainProfile:
    return matches[0]["profile"] if matches else GENERIC_PROFILE


def extract_domain_requirements(
    raw_text: str, segments: list[dict[str, Any]], matches: list[dict[str, Any]]
) -> tuple[list[dict[str, Any]], set[str]]:
    """Extract atomic requirements from profile feature rules and domain signals."""
    requirements: list[dict[str, Any]] = []
    categories: set[str] = set()
    seen_quotes: set[str] = set()
    seen_project_types: set[str] = set()

    def add(statement: str, req_type: str, quote: str, category: str, segment: dict[str, Any]) -> None:
        normalised = re.sub(r"\W+", " ", quote).strip().lower()
        if not normalised or normalised in seen_quotes:
            return
        if req_type == "project_type":
            key = statement.strip().lower()
            if key in seen_project_types:
                return
            seen_project_types.add(key)
        seen_quotes.add(normalised)
        evidence = make_evidence(raw_text, segment, quote)
        found = verified(evidence)
        requirements.append(
            {
                "id": f"dom_{uuid.uuid4().hex[:8]}",
                "statement": statement,
                "text": statement,
                "type": req_type,
                "category": category,
                "status": "confirmed" if found else "unclear",
                "conflict_flag": False,
                "evidence_status": "evidence_backed" if found else "needs_confirmation",
                "quote": quote,
                "start_char": evidence["start"],
                "end_char": evidence["end"],
                "quote_found": found,
                "semantic_support": "supported",
                "reason": "Explicitly stated in the client text." if found else "Quote could not be verified.",
                "confidence": 0.9 if found else 0.6,
                "finding_ids": [],
                "evidence": [evidence],
                "label": statement,
                "priority": "should",
            }
        )
        categories.add(category)

    for match in matches:
        profile: DomainProfile = match["profile"]
        for segment in segments:
            text = segment["text"]
            for pattern, statement, req_type in profile.features:
                for m in re.finditer(pattern, text, re.I):
                    add(statement, req_type, m.group(0), profile.key, segment)
            # The domain signal itself is the top-level project requirement.
            for pattern in profile.signals:
                for m in re.finditer(pattern, text, re.I):
                    add(profile.label, "project_type", m.group(0), profile.key, segment)

    if not matches:
        # Unknown domains: keep the client's own words as a project statement.
        # We do not assign a false category and do not invent technologies.
        for segment in segments:
            text = segment["text"].strip()
            if len(text) >= 12 and _EXPLICIT_DEPENDENCY.search(text) is None:
                add(text[:160], "project_type", text[:160], "other_mixed", segment)
                break
    return requirements, categories


def _answered(question: str, all_text: str) -> bool:
    if decision_answered_by_role_or_workflow(question, all_text):
        return True
    keywords = {w for w in re.findall(r"[a-z]{4,}", question.lower()) if w not in {"which", "should", "what", "when", "that", "with", "this", "have", "from", "must", "whose", "where", "about"}}
    return sum(1 for k in keywords if k in all_text) >= max(2, len(keywords) // 2)


def domain_decision_specs(matches: list[dict[str, Any]], all_text: str) -> list[dict[str, Any]]:
    """Dynamic missing decisions: only decisions relevant to detected domains."""
    specs: list[dict[str, Any]] = []
    seen: set[str] = set()
    profiles = [m["profile"] for m in matches] or [GENERIC_PROFILE]
    for profile in profiles:
        for question in profile.decisions:
            key = question.lower()
            if key in seen or _answered(question, all_text):
                continue
            seen.add(key)
            specs.append(
                {
                    "statement": question.rstrip("?"),
                    "category": profile.key,
                    "question": question,
                    "why_it_matters": f"Relevant because the request describes a {profile.label.lower()} project.",
                    "source": "domain_profile",
                }
            )
    return specs


def domain_dependencies(matches: list[dict[str, Any]], all_text: str) -> list[dict[str, Any]]:
    """Directed dependency recommendations. Explicit client statements are kept separate."""
    edges: list[dict[str, Any]] = []
    seen: set[tuple[str, str]] = set()
    profiles = [m["profile"] for m in matches] or [GENERIC_PROFILE]
    for profile in profiles:
        for source, target, explanation in profile.dependencies:
            key = (source.lower(), target.lower())
            if key in seen:
                continue
            seen.add(key)
            edges.append(
                {
                    "id": f"dep_dom_{uuid.uuid4().hex[:8]}",
                    "from_requirement": source,
                    "to_decision": target,
                    "requirement": source,
                    "depends_on": target,
                    "explanation": explanation,
                    "kind": "inferred",
                }
            )
    if _EXPLICIT_DEPENDENCY.search(all_text):
        edges.append(
            {
                "id": f"dep_exp_{uuid.uuid4().hex[:8]}",
                "from_requirement": "Explicitly stated dependency",
                "to_decision": "Client-stated prerequisite",
                "requirement": "Explicitly stated dependency",
                "depends_on": "Client-stated prerequisite",
                "explanation": "The client explicitly described a prerequisite relationship.",
                "kind": "explicit",
            }
        )
    return edges
