"""Create a fully annotated gold dataset from implementer-authored cases.

This is deliberately NOT described as independent human annotation. Every case
carries explicit requirements, exact quotes, character offsets, missing
decisions, ambiguity categories, conflicts, dependencies and review questions.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

HERE = Path(__file__).parent
OUTPUT = HERE / "briefready_gold_v1.json"

# (domain, text, quotes, missing decisions, ambiguity categories, conflict pair, dependencies)
RAW: list[tuple[str, str, list[str], list[str], list[str], list[str] | None, list[tuple[str, str]]]] = [
    ("web_application", "Build a website with customer login and a contact form.", ["customer login", "contact form"], ["hosting provider"], [], None, [("contact form", "hosting provider")]),
    ("web_application", "Create a fast company website with an about page. Later the client asked to remove the about page.", ["about page"], ["performance target"], ["vague"], ["about page", "remove the about page"], []),
    ("web_application", "The website should load quickly and support 1000 users.", ["support 1000 users"], ["hosting capacity"], ["quantitative", "vague"], None, []),
    ("web_application", "Build a site with a searchable knowledge base.", ["searchable knowledge base"], ["content owner"], [], None, [("searchable knowledge base", "content owner")]),
    ("web_application", "Launch the website by 15 March 2026 with a blog.", ["blog"], ["CMS choice"], ["temporal"], None, []),
    ("mobile_application", "Create an Android app with offline access.", ["Android app", "offline access"], ["sync conflict policy"], [], None, [("offline access", "sync conflict policy")]),
    ("mobile_application", "Build an iOS application with push notifications.", ["iOS application", "push notifications"], ["notification provider"], [], None, []),
    ("mobile_application", "The mobile app must be intuitive and secure. Later the client said it does not need to be secure.", ["intuitive and secure"], ["security standard"], ["vague"], ["intuitive and secure", "does not need to be secure"], []),
    ("mobile_application", "Build a food delivery app with order tracking and driver chat.", ["order tracking", "driver chat"], ["chat retention policy"], [], None, [("driver chat", "chat retention policy")]),
    ("mobile_application", "Create a cross-platform app for Android and iOS in 30 days.", ["Android and iOS"], ["release checklist"], ["temporal"], None, []),
    ("saas_platform", "Build a SaaS dashboard with team invitations.", ["team invitations"], ["billing model"], [], None, [("team invitations", "billing model")]),
    ("saas_platform", "Create a multi-tenant platform with role-based access.", ["multi-tenant platform", "role-based access"], ["tenant isolation SLA"], [], None, []),
    ("saas_platform", "The dashboard should be highly scalable.", ["highly scalable"], ["scale target"], ["vague"], None, []),
    ("saas_platform", "Add subscription billing with monthly plans.", ["subscription billing"], ["payment gateway"], [], None, [("subscription billing", "payment gateway")]),
    ("saas_platform", "Provide a free trial for 14 days.", ["free trial for 14 days"], ["trial conversion rule"], ["temporal"], None, []),
    ("ai_ml", "Build a machine-learning model to detect fraud.", ["detect fraud"], ["labelled training data"], [], None, [("detect fraud", "labelled training data")]),
    ("ai_ml", "Create a recommendation engine for products.", ["recommendation engine"], ["evaluation metric"], [], None, []),
    ("ai_ml", "The model must be accurate and explainable.", ["accurate and explainable"], ["accuracy threshold"], ["vague"], None, []),
    ("ai_ml", "Train on 50000 historical transactions.", ["50000 historical transactions"], ["data retention policy"], ["quantitative"], None, []),
    ("ai_ml", "Deploy the model as an API by June 2026.", ["Deploy the model as an API"], ["monitoring owner"], ["temporal"], None, []),
    ("data_engineering", "Build a daily ETL pipeline for customer orders.", ["daily ETL pipeline"], ["failure alerting"], ["temporal"], None, [("daily ETL pipeline", "failure alerting")]),
    ("data_engineering", "Create a warehouse schema for sales data.", ["warehouse schema"], ["data retention"], [], None, []),
    ("data_engineering", "The pipeline must be reliable.", ["reliable"], ["reliability SLA"], ["vague"], None, []),
    ("data_engineering", "Process 2 million events per day.", ["2 million events per day"], ["peak capacity"], ["quantitative"], None, []),
    ("data_engineering", "Sync data from the legacy CRM.", ["legacy CRM"], ["credential owner"], ["referential"], None, []),
    ("api_backend", "Create a REST API for orders.", ["REST API for orders"], ["authentication method"], [], None, [("REST API for orders", "authentication method")]),
    ("api_backend", "Expose endpoints for customer lookup.", ["customer lookup"], ["rate limit"], [], None, []),
    ("api_backend", "The API must be fast.", ["fast"], ["latency target"], ["vague"], None, []),
    ("api_backend", "Support 500 requests per second.", ["500 requests per second"], ["burst policy"], ["quantitative"], None, []),
    ("api_backend", "Add API documentation by next Friday.", ["API documentation"], ["documentation owner"], ["temporal"], None, []),
    ("iot_embedded", "Build a smart irrigation system with soil sensors.", ["soil sensors"], ["watering threshold"], [], None, [("soil sensors", "watering threshold")]),
    ("iot_embedded", "Use ESP32 nodes for a LoRa mesh network.", ["ESP32 nodes", "LoRa mesh network"], ["gateway owner"], [], None, []),
    ("iot_embedded", "The sensors should be low cost.", ["low cost"], ["budget"], ["comparative"], None, []),
    ("iot_embedded", "Send telemetry every 5 minutes.", ["every 5 minutes"], ["offline buffer"], ["temporal"], None, []),
    ("iot_embedded", "Farmers need a mobile dashboard.", ["mobile dashboard"], ["data retention"], [], None, [("mobile dashboard", "data retention")]),
    ("robotics_automation", "Develop an autonomous warehouse robot.", ["autonomous warehouse robot"], ["safety certification"], [], None, [("autonomous warehouse robot", "safety certification")]),
    ("robotics_automation", "Add obstacle detection using lidar.", ["obstacle detection"], ["sensor vendor"], [], None, []),
    ("robotics_automation", "The robot must move safely.", ["safely"], ["safety standard"], ["vague"], None, []),
    ("robotics_automation", "Complete 20 deliveries per hour.", ["20 deliveries per hour"], ["battery policy"], ["quantitative"], None, []),
    ("robotics_automation", "The robot should stop when a person enters its zone.", ["stop when a person enters its zone"], ["zone boundary"], ["conditional"], None, []),
    ("hardware_software", "Build a companion app for a smart thermostat.", ["smart thermostat"], ["pairing protocol"], [], None, [("smart thermostat", "pairing protocol")]),
    ("hardware_software", "Support firmware updates over the air.", ["firmware updates over the air"], ["rollback policy"], [], None, []),
    ("hardware_software", "The device should be easy to install.", ["easy to install"], ["installation guide owner"], ["vague"], None, []),
    ("hardware_software", "Poll sensor data every 10 seconds.", ["every 10 seconds"], ["data storage"], ["temporal"], None, []),
    ("hardware_software", "Show battery status on the mobile app.", ["battery status"], ["alert threshold"], [], None, []),
    ("ecommerce", "Build an e-commerce website with product listings.", ["product listings"], ["payment gateway"], [], None, [("product listings", "payment gateway")]),
    ("ecommerce", "Add a shopping cart and checkout flow.", ["shopping cart", "checkout flow"], ["tax rules"], [], None, []),
    ("ecommerce", "The site should feel modern. Later the client said it should feel traditional.", ["modern"], ["design system"], ["vague"], ["modern", "traditional"], []),
    ("ecommerce", "Show 24 products per page.", ["24 products per page"], ["sorting rules"], ["quantitative"], None, []),
    ("ecommerce", "Offer free shipping this month.", ["free shipping this month"], ["shipping region"], ["temporal"], None, []),
    ("healthcare", "Build a patient appointment system.", ["patient appointment"], ["privacy approval"], [], None, [("patient appointment", "privacy approval")]),
    ("healthcare", "Doctors need access to medical history.", ["medical history"], ["consent workflow"], [], None, []),
    ("healthcare", "The system must be secure.", ["secure"], ["security standard"], ["vague"], None, []),
    ("healthcare", "Store records for 7 years.", ["7 years"], ["retention owner"], ["quantitative"], None, []),
    ("healthcare", "Send reminders one day before the appointment.", ["one day before"], ["reminder channel"], ["temporal"], None, []),
    ("fintech", "Build a payment reconciliation tool.", ["payment reconciliation"], ["banking APIs"], [], None, [("payment reconciliation", "banking APIs")]),
    ("fintech", "Show transaction history to users.", ["transaction history"], ["data retention"], [], None, []),
    ("fintech", "The dashboard should be reliable. Later the client said reliability is not important.", ["reliable"], ["uptime target"], ["vague"], ["reliable", "reliability is not important"], []),
    ("fintech", "Process up to 1000 transactions daily.", ["1000 transactions daily"], ["peak limit"], ["quantitative"], None, []),
    ("fintech", "Use banking APIs for account verification.", ["banking APIs"], ["API provider"], [], None, []),
    ("edtech", "Build an online course platform with quizzes.", ["quizzes"], ["grading policy"], [], None, [("quizzes", "grading policy")]),
    ("edtech", "Students can track course progress.", ["course progress"], ["completion rule"], [], None, []),
    ("edtech", "The platform should be engaging.", ["engaging"], ["engagement metric"], ["vague"], None, []),
    ("edtech", "Each lesson is 10 minutes long.", ["10 minutes long"], ["lesson count"], ["quantitative"], None, []),
    ("edtech", "Issue certificates after passing the final exam.", ["certificates"], ["passing score"], ["conditional"], None, []),
    ("enterprise_erp", "Build an ERP module for inventory.", ["inventory"], ["warehouse locations"], [], None, [("inventory", "warehouse locations")]),
    ("enterprise_erp", "Add purchase order approvals.", ["purchase order approvals"], ["approval chain"], [], None, []),
    ("enterprise_erp", "The workflow should be efficient.", ["efficient"], ["efficiency target"], ["vague"], None, []),
    ("enterprise_erp", "Support 50 concurrent users.", ["50 concurrent users"], ["license model"], ["quantitative"], None, []),
    ("enterprise_erp", "Generate monthly finance reports.", ["monthly finance reports"], ["report recipient"], ["temporal"], None, []),
    ("cloud_devops", "Create a CI pipeline for the web app.", ["CI pipeline"], ["deployment environment"], [], None, [("CI pipeline", "deployment environment")]),
    ("cloud_devops", "Add monitoring and alerting.", ["monitoring", "alerting"], ["on-call owner"], [], None, []),
    ("cloud_devops", "Deployments should be safe. Later the client asked to skip safety checks.", ["safe"], ["rollback policy"], ["vague"], ["safe", "skip safety checks"], []),
    ("cloud_devops", "Keep logs for 30 days.", ["30 days"], ["log storage budget"], ["temporal"], None, []),
    ("cloud_devops", "Scale workers when CPU exceeds 70 percent.", ["CPU exceeds 70 percent"], ["cooldown period"], ["conditional", "quantitative"], None, []),
    ("cybersecurity", "Build a security awareness training tool.", ["security awareness training"], ["training audience"], [], None, [("security awareness training", "training audience")]),
    ("cybersecurity", "Add multi-factor authentication.", ["multi-factor authentication"], ["recovery method"], [], None, []),
    ("cybersecurity", "The system must be hardened.", ["hardened"], ["baseline standard"], ["vague"], None, []),
    ("cybersecurity", "Lock accounts after 5 failed attempts.", ["5 failed attempts"], ["unlock process"], ["quantitative"], None, []),
    ("cybersecurity", "Alert the admin when a critical vulnerability is found.", ["critical vulnerability"], ["admin channel"], ["conditional"], None, []),
    ("blockchain", "Build a traceability platform using blockchain.", ["traceability platform"], ["chain choice"], [], None, [("traceability platform", "chain choice")]),
    ("blockchain", "Record product origin on the ledger.", ["product origin"], ["ledger permissions"], [], None, []),
    ("blockchain", "The ledger should be transparent.", ["transparent"], ["visibility scope"], ["vague"], None, []),
    ("blockchain", "Confirm transactions within 10 seconds.", ["10 seconds"], ["consensus mechanism"], ["temporal"], None, []),
    ("blockchain", "Issue tokens to verified suppliers.", ["verified suppliers"], ["verification authority"], ["conditional"], None, []),
    ("desktop_application", "Build a desktop app for invoice management.", ["invoice management"], ["local database"], [], None, [("invoice management", "local database")]),
    ("desktop_application", "Support Windows and macOS.", ["Windows and macOS"], ["update mechanism"], [], None, []),
    ("desktop_application", "The interface should feel polished.", ["polished"], ["UI kit"], ["vague"], None, []),
    ("desktop_application", "Export 100 invoices at once.", ["100 invoices at once"], ["export format"], ["quantitative"], None, []),
    ("desktop_application", "Save drafts automatically every minute.", ["every minute"], ["draft storage"], ["temporal"], None, []),
    ("research_data_science", "Build a research dashboard for survey data.", ["survey data"], ["consent handling"], [], None, [("survey data", "consent handling")]),
    ("research_data_science", "Generate charts for publication.", ["charts for publication"], ["citation format"], [], None, []),
    ("research_data_science", "The analysis should be reproducible.", ["reproducible"], ["environment lockfile"], ["vague"], None, []),
    ("research_data_science", "Process 2000 survey responses.", ["2000 survey responses"], ["sampling method"], ["quantitative"], None, []),
    ("research_data_science", "Compare results before and after 2025.", ["before and after 2025"], ["baseline dataset"], ["comparative"], None, []),
    ("logistics", "Build a shipment tracking portal.", ["shipment tracking"], ["carrier APIs"], [], None, [("shipment tracking", "carrier APIs")]),
    ("logistics", "Show delivery status to customers.", ["delivery status"], ["status vocabulary"], [], None, []),
    ("logistics", "The routing should be efficient.", ["efficient"], ["cost target"], ["vague", "comparative"], None, []),
    ("logistics", "Update tracking every 15 minutes.", ["every 15 minutes"], ["stale-data policy"], ["temporal"], None, []),
    ("logistics", "Alert dispatchers when a shipment is delayed.", ["shipment is delayed"], ["delay threshold"], ["conditional"], None, []),
]


def _offsets(text: str, quote: str) -> tuple[int, int]:
    start = text.index(quote)
    return start, start + len(quote)


def _make_case(index: int, row: tuple[str, str, list[str], list[str], list[str], list[str] | None, list[tuple[str, str]]]) -> dict[str, Any]:
    domain, text, quotes, missing, ambiguity, conflict, dependencies = row
    requirements = []
    for quote in quotes:
        start, end = _offsets(text, quote)
        requirements.append({
            "id": f"gold-{index:03d}-r{len(requirements)+1}",
            "statement": quote,
            "quote": quote,
            "start": start,
            "end": end,
            "status": "confirmed",
            "category": domain,
        })
    conflicts = []
    if conflict:
        conflicts = [{"statements": conflict, "evidence": [{"quote": q, "start": _offsets(text, q)[0], "end": _offsets(text, q)[1]} for q in conflict]}]
    return {
        "id": f"gold-{index:03d}",
        "domain": domain,
        "category": "mixed_gold",
        "split": "dev" if index % 2 else "eval",
        "source": "implementer_authored_single_annotator",
        "source_type": "synthetic_scenario",
        "human_review_status": "not_independently_human_reviewed",
        "annotation_guidelines": "docs/GOLD_ANNOTATION_GUIDELINES.md",
        "text": text,
        "intent": "new_request",
        "project_classification": [domain],
        "requirements": requirements,
        "missing_decisions": [{"statement": item, "status": "missing"} for item in missing],
        "ambiguity_categories": ambiguity,
        "conflicts": conflicts,
        "dependencies": [
            {"from": a, "to": b, "kind": "inferred"} for a, b in dependencies
        ],
        "clarification_questions": [f"What is the expected decision for {item}?" for item in missing],
    }


def main() -> None:
    cases = [_make_case(i + 1, row) for i, row in enumerate(RAW)]
    assert len(cases) == 100, len(cases)
    payload = {
        "dataset_version": "gold-v1",
        "created_by": "implementer-authored deterministic generator",
        "annotation_model": "single_annotator_not_independent_human",
        "case_count": len(cases),
        "domain_count": len({c["domain"] for c in cases}),
        "cases": cases,
    }
    text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    OUTPUT.write_text(text, encoding="utf-8")
    print(json.dumps({
        "dataset": str(OUTPUT),
        "cases": len(cases),
        "domains": payload["domain_count"],
        "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(),
    }, indent=2))


if __name__ == "__main__":
    main()
