<!-- Page 1 -->

BRIEFREADY | TEAM CALFUS | CODEWARRIORS INDIA 2026

ROUND 1 - THE PLAN • Clarify first. Build with confidence. | Page 1

### CODEWARRIORS INDIA 2026

# BRIEFREADY

## Evidence-First AI Requirement & Scope Intelligence Platform

PROJECT PROMISE Turn vague client requests into clear, evidence-backed and editable project briefs - without presenting assumptions as facts.

## ROUND 1 SUBMISSION - THE PLAN

### Team Name: Calfus

### Team Leader: Samarth Darak

## Clarify first. Build with confidence.

Prepared as a Round 1 planning proposal. Features and evaluation outcomes described as planned are not claims of completed implementation or measured results.


<!-- Page 2 -->

BRIEFREADY | TEAM CALFUS | CODEWARRIORS INDIA 2026

ROUND 1 - THE PLAN • Clarify first. Build with confidence. | Page 2

# Executive Summary

BriefReady is a web-based tool that helps freelancers and small teams understand a project request before development begins. A client may send a short message such as, “Build a modern website quickly, with product listings and online payment.” The message gives a useful starting point, but it does not settle important details such as the number of pages, the meaning of “modern”, the actual deadline, who supplies content or which payment provider is expected.

BriefReady takes one pasted request and turns it into a structured draft brief. It extracts candidate requirements, shows the original wording that supports each finding, identifies unclear language and missing decisions, and prepares an editable brief, a deliverables checklist and questions for the client. The user can review, edit and copy the result. The product does not send messages or connect to external project-management tools; integrations are not needed for the core challenge.

THE DESIGN PRINCIPLE AI proposes. Evidence validates. Humans approve. The language model helps identify candidate requirements, deterministic checks verify source references and status rules, and the user makes the final decision.

### What the Round 1 plan covers

 The problem, example scenario and intended users.  The proposed product, user workflow and minimum viable product (MVP).  The AI, NLP, validation, database and deployment architecture.  The three differentiating ideas: Evidence-Linked Requirement Intelligence, Multi-Dimensional Requirement Risk Radar and Living Scope Ledger.  Privacy, security, accessibility and human-review safeguards.  A staged development roadmap, proposed team responsibilities and evaluation plan. The proposal is intentionally scoped around one core input: a client request pasted into the website. This keeps the first version achievable and makes it possible to demonstrate the complete workflow clearly.

# Document Guide

Section What it explains

1. Project overview Purpose, objectives and fit with the challenge.

2. Problem definition Why vague requests create misunderstandings and rework.

3. Target users Who will use BriefReady and what they need.

4. Research and validation What is evidenced by the supplied brief and what the team should validate.

5. Proposed solution Product response, value proposition and boundaries.

6. Workflow and status model How the user request becomes a reviewed project brief.

7. System architecture Components, data flow and the role of each technical layer.

8. Technology stack Planned tools and reasons for selecting them.

9. MVP scope What is included in the first demonstrable product and what is deferred.

10. Three innovations How the product is differentiated.

11. Data and AI design Requirement records, evidence fields and model safeguards.

12. Responsible design Privacy, security, fairness, accessibility and human oversight.

13. Development roadmap Plan, build and finish stages.

14. Team plan Suggested role allocation for the five team members.


<!-- Page 3 -->

BRIEFREADY | TEAM CALFUS | CODEWARRIORS INDIA 2026

ROUND 1 - THE PLAN • Clarify first. Build with confidence. | Page 3 Section What it explains

15. Evaluation and impact How the team will measure quality and usefulness.

16. Risks and limitations Known challenges, mitigations and future scope.

17. Round 1 checklist A practical submission-readiness checklist.

Appendix Worked example and key terms.

# 1. Project Overview

### 1.1 Project identity

Item Details

Project name BriefReady

Project category Evidence-first AI requirement and scope intelligence platform

Hackathon CodeWarriors India 2026 - National Hackathon

Team name Calfus

Team leader Samarth Darak

Primary users Freelancers, independent developers, small delivery teams and project managers

Primary input One client project request pasted as text

Primary output An editable project brief with evidence, status labels, checklist and clarification questions

### 1.2 Project objective

The objective is to help a project team clarify what has actually been requested before committing to delivery. BriefReady should preserve the client’s wording, separate stated facts from unresolved decisions and make the next conversation with the client more focused.

### 1.3 What success looks like

A user should be able to paste a request, inspect extracted requirements and their evidence, understand what is confirmed or unresolved, edit the generated brief, and copy a concise set of client questions. The tool should not fill gaps with invented details or treat its own suggestions as client approval.

# 2. Problem Definition

### 2.1 The problem in everyday project work

Freelancers and small teams often receive project requests through chat messages or email. Clients usually describe the outcome they want, but they may not know which details a developer needs before estimating, designing or building the work. A short request can therefore contain a mixture of clear instructions, vague expressions and important omissions.

For example, “Build a modern website quickly” gives a broad direction but leaves several practical questions open. “Modern” could mean a particular visual style, responsive layouts, a contemporary brand identity or something else. “Quickly” does not establish a date or a delivery plan. The number of pages, content ownership, key functions and acceptance criteria may also be missing.

If the team silently guesses, it may build something different from what the client expected. The result can be rework, delayed delivery, disagreements about what was included and avoidable scope disputes. The underlying problem is


<!-- Page 4 -->

BRIEFREADY | TEAM CALFUS | CODEWARRIORS INDIA 2026

ROUND 1 - THE PLAN • Clarify first. Build with confidence. | Page 4 not that clients communicate badly; it is that early project conversations often do not contain all the decisions needed to begin work confidently.

## 2.2 Example of the information gap

EXAMPLE CLIENT REQUEST “Build a modern e-commerce website quickly, with product listings and online payment.”

What the message says What remains unresolved

E-commerce website The exact pages and user journeys.

Product listings Number of products, product fields, filters, categories and who supplies product data.

Online payment Payment provider, payment methods, currencies and payment workflow.

Modern Visual references, brand rules, accessibility expectations and measurable design preferences.

Quickly A calendar deadline, milestones and the definition of delivery.

No explicit statement Content ownership, responsibilities, constraints and acceptance criteria.

## 2.3 Why current manual approaches can fall short

 A person may overlook a detail when reviewing a long or fragmented conversation.  A requirement may be copied into a brief without preserving the exact phrase that supports it.  A missing decision may be mistaken for an agreed feature or commitment.  Vague terms are often left as they are rather than converted into specific client questions.  When a later message changes a date or feature, the team may not have a clear record of the previous agreed scope.

PROBLEM STATEMENT Project requests often describe an outcome without defining the pages, features, content, deadline, responsibilities or definition of done. Without a structured way to distinguish confirmed information from unresolved decisions, freelancers and small teams risk building against assumptions and creating mismatched expectations.

# 3. Target Users and Their Needs

BriefReady is designed for people who need to turn client language into a practical delivery plan. It is especially useful where there is no dedicated business analyst or formal requirements team.

User group Typical situation Need from BriefReady

Freelancers and independent developers Receive requests directly from clients through chat or email. Understand the requested work, identify missing details and prepare clear questions before estimating or starting.

Small software or design teams Several people work from the same client message or project description. Create a shared draft of the scope and reduce different interpretations across the team.

Project managers / coordinators Need to convert an informal request into tasks and delivery expectations. Separate commitments from pending decisions and prepare a checklist for discussion.

Client-facing team members Collect requirements and confirm what the client expects. Use evidence-linked findings to guide a focused clarification conversation.

Clients / stakeholders May not know every technical detail at the start of a project. See clear, plain-language questions and confirm decisions without being overwhelmed by technical jargon.


<!-- Page 5 -->

BRIEFREADY | TEAM CALFUS | CODEWARRIORS INDIA 2026

ROUND 1 - THE PLAN • Clarify first. Build with confidence. | Page 5

## 3.1 Main user needs

 A simple place to paste the original client request.  A clear view of what the client explicitly said, with the source wording visible.  A practical way to identify vague language and decisions that are not yet supplied.  A draft brief that is easy to edit rather than a document that must be rewritten from scratch.  A short, prioritised set of questions that can be copied into the team’s existing communication channel.

## 3.2 Intended organisational setting

The expected setting is a small project engagement: a freelancer working independently, a small agency or a compact product or development team. The MVP does not assume an enterprise requirements-management process, a central identity provider or integrations with external work systems.

# 4. Research and Problem Validation

IMPORTANT EVIDENCE NOTE The supplied challenge brief describes the problem and provides a concrete vague-request example. No completed interviews, survey responses or measured research statistics were supplied for this proposal. The methods below are a plan for validation, not claims that research has already been completed.

## 4.1 Evidence available at the planning stage

Evidence source What it supports What it does not prove

Hackathon problem statement Project requests may omit pages, features, content, deadlines and definitions of done. It does not establish the frequency of the problem across all freelancers or teams.

Challenge example: “Build a modern website quickly” Words such as “modern” and “quickly” are not measurable without clarification. It is an illustrative scenario, not a statistically representative sample.

BriefReady solution blueprint Defines the product concept, workflow, evidence ledger, status logic, stack and evaluation approach. It describes a proposed solution and explicitly does not claim that features are already built or benchmarked.

## 4.2 Proposed primary research

Before or during the permitted planning period, the team should validate the problem with people who have recently requested, estimated or delivered small projects. The research should be short and practical. It should ask about real situations rather than leading participants toward a positive opinion of BriefReady.

Method Suggested activity What to learn

Short interviews Speak with a small initial group of freelancers, developers, project coordinators and clients. Ask participants to describe a recent project request and what had to be clarified. Which details are commonly missing, how clarification happens today, and what causes rework.

Lightweight survey Share a short questionnaire with people who have handled a client project. Ask about unclear terms, missing decisions and the effort spent clarifying scope. Whether patterns seen in interviews also appear across a wider group.

Request walkthroughs With permission, review anonymised examples of project requests and identify vague, missing or conflicting information. Whether the proposed extraction and classification model fits real messages.

Prototype feedback Ask users to complete a sample request review using the MVP or a clickable prototype. Whether the evidence, status labels, brief and questions are understandable and useful.


<!-- Page 6 -->

BRIEFREADY | TEAM CALFUS | CODEWARRIORS INDIA 2026

ROUND 1 - THE PLAN • Clarify first. Build with confidence. | Page 6

### 4.3 Sample interview questions

 Think about the last small project you started. What did the first client request include?  What important details did you need to ask about before work could begin?  Have you received words such as “modern”, “simple”, “quickly” or “ASAP”? How did you clarify them?  What happens when the client changes a deadline, feature or responsibility after the initial agreement?  How do you currently record which details were confirmed and which remain open?  Would source quotations beside extracted requirements make a draft brief easier to trust? Why or why not?

### 4.4 How research findings should be reported

Record the number and type of participants, the date and method of each conversation, the questions asked, recurring themes and contradictory feedback. Remove names and identifying project details unless the participant has explicitly agreed to their use. Report actual counts and representative anonymised observations; do not convert a small convenience sample into a broad market claim.

# 5. Proposed Solution and Value Proposition

### 5.1 What BriefReady does

A user pastes one project request into BriefReady. The platform preserves the original message and analyses it to identify candidate requirements. Each finding is checked against its source phrase and assigned a status. The system then creates an editable project brief using confirmed information, marks unresolved fields as “To be confirmed”, prepares a deliverables checklist and suggests client questions.

### 5.2 Value proposition

For the user BriefReady provides Expected value

Freelancer A structured view of the request, source quotations and a list of open decisions. Less time spent reconstructing what the client meant and a clearer basis for discussion.

Small team A common draft brief and visible evidence for each requirement. Better alignment across team members and fewer assumptions in task planning.

Project coordinator A checklist and prioritised questions. A more organised kickoff and a clearer record of unresolved decisions.

Client Plain-language questions based on the actual request. An easier way to confirm expectations before work begins.

### 5.3 Product boundaries

BriefReady supports requirement clarification; it does not replace the client, project manager or professional judgement. It does not promise that every relevant requirement can be inferred from a short message. It should explicitly show when information is insufficient and ask the user to obtain confirmation.

 The product generates a draft, not a legally binding contract or final estimate.  It does not automatically send questions to clients or modify external project systems.  It does not select a payment provider, deadline, page count or design direction unless the client has stated it.  It does not treat a confident model response as proof that a requirement is correct.

# 6. End-to-End Methodology and User Workflow

The workflow is designed to be understandable to a first-time user. Each step has a specific purpose, and the original request remains available throughout the review.


<!-- Page 7 -->

BRIEFREADY | TEAM CALFUS | CODEWARRIORS INDIA 2026

ROUND 1 - THE PLAN • Clarify first. Build with confidence. | Page 7 Figure 1. Proposed end-to-end evidence-first workflow.

Step System activity User-visible result

1. Client intake Accept a pasted request and store the original text unchanged. The original request is visible beside the analysis.

2. Segment Split the request into sentences or meaningful text segments while retaining source positions. Each candidate finding can be traced to a source segment.

3. Extract Use a controlled LLM call to propose atomic requirements and their types. Candidate features, deliverables, dates, constraints and responsibilities.

4. Validate evidence Check that each cited quotation exists in the original source and that the extracted claim is supported by its meaning. A source quotation and validation result for each finding.

5. Classify Apply explicit rules to assign Confirmed, Unclear or Missing. Flag conflicting statements separately. Readable status labels and reasons.

6. Compose Create draft brief sections, a deliverables checklist and clarification questions. An editable project brief with unresolved fields marked “To be confirmed”.

7. Human review Allow the user to edit, approve and copy the output. A reviewed brief that the user can share through their usual channel.

## 6.1 Status model

Figure 2. Required classification model. Contradictions are treated as a separate risk signal.

<!-- Image omitted -->

<!-- Image omitted -->


<!-- Page 8 -->

BRIEFREADY | TEAM CALFUS | CODEWARRIORS INDIA 2026

ROUND 1 - THE PLAN • Clarify first. Build with confidence. | Page 8 Status Meaning Example Handling

Confirmed Explicitly stated and supported by the source. “Product listings” Retain the source quotation and include it in the draft brief.

Unclear Mentioned, but vague, ambiguous or not measurable. “Modern”; “quickly” Show the phrase and ask what measurable standard or date is intended.

Missing A relevant decision is not supplied. Number of pages; payment provider Mark “To be confirmed” and generate a relevant question.

Contradiction flag Two client statements appear to disagree. This is an additional risk signal, not a replacement for the three required statuses. “15 days” in one message and “30 days” in another. Preserve both quotations, flag the conflict and keep the decision unresolved until clarified.

CLASSIFICATION RULE A missing item is not automatically a requirement. It should be raised only when it is relevant to the project type, and it must be shown as a pending decision rather than a client commitment.

### 6.2 How the brief is composed

The brief composer should use confirmed details for statements of scope. Unclear and missing information should appear in a separate “Open decisions” section, with unresolved fields marked “To be confirmed”. The user should be able to edit every section before copying the result.

 Project summary: a short description based only on confirmed information.  Confirmed requirements: a structured list with source quotations.  Deliverables checklist: items supported by confirmed requirements.  Open decisions: unclear or missing information that needs client input.  Clarification questions: prioritised questions written in simple language.  Review note: a reminder that the user should verify and approve the draft.

# 7. Proposed System Architecture

The proposed MVP uses a modular monolith: one FastAPI backend, one PostgreSQL database and a controlled gateway for model calls. The frontend and backend can be deployed separately, but the business logic remains in a single backend application. This is simpler to build, test and explain than a collection of microservices.


<!-- Page 9 -->

BRIEFREADY | TEAM CALFUS | CODEWARRIORS INDIA 2026

ROUND 1 - THE PLAN • Clarify first. Build with confidence. | Page 9 Figure 3. Proposed BriefReady system architecture. This is a design diagram, not a claim that the system has already been implemented.

## 7.1 Main components

Component Responsibility Why it is needed

Web interface Accept the request; display original text, evidence, statuses and generated brief; support edit and copy. Keeps the workflow simple and visible to the user.

API layer Receive requests, validate payloads, coordinate analysis and return structured results. Provides a clear contract between frontend and backend.

Intake service Preserve the original request and create source segments with positions. Maintains traceability and supports later review.

LLM extraction service Propose atomic requirements in a predictable structured format. Handles natural-language variety without making the model the final authority.

NLP and rule engine Detect vague terms and candidate omissions or conflicts using rules and language processing. Makes recurring checks more consistent and explainable.

Evidence validator Check quotation location and perform a separate support review. Prevents unsupported claims from being treated as confirmed.

Status engine Apply deterministic rules to assign the required statuses. Keeps status decisions consistent and testable.

Brief composer Build editable brief sections, checklist and questions. Turns analysis into a useful output rather than a raw list of model findings.

PostgreSQL database Store requests, source segments, requirement records, user edits, versions and audit events. Supports traceability and later scope-history features.

Human review Allow the user to inspect, correct and approve important findings. Ensures the final scope remains a human decision.

## 7.2 Processing sequence

### 1. The browser sends the pasted request to the FastAPI API.

<!-- Image omitted -->


<!-- Page 10 -->

BRIEFREADY | TEAM CALFUS | CODEWARRIORS INDIA 2026

ROUND 1 - THE PLAN • Clarify first. Build with confidence. | Page 10 2. The backend saves the original request and creates source segments; original text is not overwritten by cleaned or normalised text. 3. The extraction service sends a controlled prompt to the selected LLM and requests structured candidate records. 4. The backend checks each quotation against the stored source, using positions or exact text matching where possible. 5. NLP rules identify vague words and candidate risk signals. The status engine applies the documented classification rules. 6. The brief composer prepares the draft brief, checklist and questions and stores the result with its review state. 7. The frontend shows the evidence and output. The user can edit, approve and copy the content.

## 7.3 Why a modular monolith is appropriate

The MVP has a small number of core functions and does not require independent scaling of many services. A modular monolith reduces deployment complexity, makes debugging easier during the hackathon and keeps the main data flow visible. Modules can be separated later if real usage or performance measurements justify that change.

# 8. Technology Stack and Technical Decisions

Layer Proposed technology Use in BriefReady Reason for selection

Frontend Next.js, React, TypeScript, Tailwind CSS Responsive request form, evidence review screen, brief editor and copy actions. Strong fit for a web interface with reusable components and typed client logic.

Backend Python, FastAPI, Pydantic v2 Request endpoints, validation, orchestration and typed response schemas. Supports a clear API contract and straightforward integration with Python NLP libraries.

AI One benchmark-selected LLM through a controlled gateway Extract candidate requirements and help interpret difficult language. Keeps model choice replaceable and avoids unnecessary multi-agent complexity.

NLP spaCy plus custom lexical rules; optional NLI later Vague-term detection, segmentation support and candidate contradiction screening. Combines explainable rules with language-processing support.

Database PostgreSQL with JSONB; pgvector later if justified Store source messages, evidence, requirement records, review edits and versions. Relational integrity for core records with JSON flexibility for structured extraction.

Deployment Vercel frontend + backend container + managed PostgreSQL Host the app and database with a manageable deployment setup. Avoids operating unnecessary infrastructure during the MVP.

## 8.1 Model selection and disclosure

The project blueprint specifies one LLM selected through a small benchmark, with an optional stronger fallback for difficult cases. The exact model should be chosen only after testing candidate models on a labelled set of project requests. The team should record the model name and version, provider, prompt version, date of use, costs if applicable and the types of data sent to it. Do not claim a particular model is selected until that decision is made.

## 8.2 API and data-source plan

The MVP does not require third-party business integrations. Its primary content source is the request text supplied by the user. The AI model endpoint is a controlled technical dependency, not a project-management integration. For development and evaluation, the team can create synthetic test examples and use real examples only when they are anonymised or shared with permission.

## 8.3 Suggested API surface

Endpoint (proposed) Purpose Example response content

POST /api/requests Create a request and preserve original text. Request ID, stored source text, creation status.

POST /api/requests/{id}/analyze Run extraction, evidence checks and classification. Requirement candidates, source quotations, status and risk findings.


<!-- Page 11 -->

BRIEFREADY | TEAM CALFUS | CODEWARRIORS INDIA 2026

ROUND 1 - THE PLAN • Clarify first. Build with confidence. | Page 11 Endpoint (proposed) Purpose Example response content

GET /api/requests/{id}/brief Retrieve the latest draft brief. Brief sections, checklist and clarification questions.

PATCH /api/requests/{id}/brief Save user edits and review state. Updated brief and version metadata.

GET /api/requests/{id}/history Retrieve versions if scope history is implemented. Version list and change summary.

### These are suggested API contracts for planning. The final paths and schemas may be adjusted during implementation,

### provided the complete user workflow remains functional.

# 9. MVP Scope and Product Requirements

### The MVP should prove one complete path from pasted request to reviewed output. It should be reliable and easy to

### demonstrate rather than attempting to cover every possible project type or communication channel.

## 9.1 Must-have features for the first demonstrable version

Feature MVP behaviour Acceptance check

Request input User can paste one project request and submit it. A valid request is accepted and its original wording remains visible.

Requirement extraction Extract candidate deliverables, features, constraints, dates and responsibilities when stated. The output separates individual requirements and does not add unsupported details.

Evidence quotation Show the exact phrase supporting confirmed and unclear items. A reviewer can locate each quotation in the original request.

Status labels Use Confirmed, Unclear and Missing. Flag conflicts separately where detected. Each displayed finding has a reason and an appropriate status.

Ambiguity detection Flag vague words such as modern, simple and ASAP. The system explains why the expression needs clarification.

Missing decisions Identify relevant details not supplied in the request. Missing fields are marked “To be confirmed”.

Editable brief Generate structured sections that the user can change. Changes can be made without rerunning the analysis.

Deliverables checklist Build checklist items only from confirmed requirements. The checklist does not turn open questions into commitments.

Clarification questions Suggest a short, prioritised question list. Questions address the actual gaps and can be copied.

Copy output Allow copying the brief and questions. Copied text is readable and preserves the user edits.

## 9.2 Planned enhancements after the core workflow

Enhancement Why it is useful Planned timing

Living Scope Ledger and version comparison Compare a later client reply with the approved brief, show added or changed items and preserve previous versions. Later build stage / Round 3, after core intake and brief review work.

More advanced risk scoring Combine ambiguity, missing decisions, conflicts and acceptance criteria gaps into explainable risk levels. After basic issue detection is reliable.

Project-type templates Use project context to decide which missing questions are relevant. Future enhancement after evaluating common request types.

Semantic entailment / NLI check Add a specialised model to help screen whether a claim is supported by a quotation. Optional; only if evaluation shows a clear benefit.

pgvector retrieval Support retrieval over a growing library of approved examples or templates if a real need develops. Future; not required for the MVP.


<!-- Page 12 -->

BRIEFREADY | TEAM CALFUS | CODEWARRIORS INDIA 2026

ROUND 1 - THE PLAN • Clarify first. Build with confidence. | Page 12

### 9.3 Out of scope for the MVP

 Automatic email, chat or project-management integrations.  Automatic sending of client questions or external actions.  Full contract generation, legal advice, project estimation or resource scheduling.  Complex multi-agent orchestration or a microservices deployment.  A claim that the tool can determine every requirement without user review.

# 10. Three Differentiating Innovations

BriefReady should not be presented as a generic AI document writer. Its key difference is traceable requirement understanding before development and, as a planned extension, scope tracking as client communication evolves.

### 10.1 Evidence-Linked Requirement Intelligence

Each extracted requirement is linked to the exact client wording from which it was derived. A user can select a finding and inspect the source phrase. This makes it easier to catch unsupported interpretations and correct them before the brief is approved.

Practical example: if a request says “online payment”, BriefReady may record online payment as confirmed. It must not silently change that into “integrate Razorpay” or another named payment gateway unless the client stated the provider.

### 10.2 Multi-Dimensional Requirement Risk Radar

The risk radar groups issues that can make a project brief unreliable. The initial dimensions are ambiguity, missing decisions, conflicting statements and weak or untestable acceptance criteria. Each finding should include the source or reason, a brief explanation of the possible impact and a suggested clarification question. It should not show a warning without explaining why.

### 10.3 Living Scope Ledger

The Living Scope Ledger is the planned way to track changes after the initial brief is reviewed. When a client sends a new reply, BriefReady compares it with the previous approved version, identifies added, changed or unresolved items and preserves the earlier version. The user reviews the differences and decides whether to approve the updated scope.

WHY THE THREE IDEAS WORK TOGETHER Evidence-Linked Requirement Intelligence explains where each requirement came from. The Risk Radar explains what needs attention. The Living Scope Ledger helps the team remain aligned when the client changes the request.

# 11. Data Model and AI Behaviour

### 11.1 Evidence record

Every extracted requirement should keep enough information for a person to trace it back to the original message. The original source must remain unchanged so a later correction or scope comparison can be reviewed accurately.

Field Purpose

Project/request ID Connect the finding to the project request.

Source message ID and segment ID Identify the original message and the exact segment.

Speaker / source Record who supplied the statement when known.

Source quotation Preserve the words used by the client.

Start and end character offsets Locate the quotation in the stored original text.


<!-- Page 13 -->

BRIEFREADY | TEAM CALFUS | CODEWARRIORS INDIA 2026

ROUND 1 - THE PLAN • Clarify first. Build with confidence. | Page 13 Field Purpose

Normalised requirement statement Express the candidate requirement in clear, concise language.

Requirement type Feature, deliverable, constraint, date, responsibility or acceptance criterion.

Confidence / uncertainty marker Record uncertainty for review; do not treat confidence as proof.

Detector findings Store ambiguity, missing-information or conflict signals and their reasons.

Status Confirmed, Unclear or Missing; contradiction may be separately flagged.

Reviewer edits and approval version Preserve corrections, approval state and version history.

## 11.2 AI output rules

 Ask the model for structured candidate records rather than unstructured prose alone.  Require each candidate to include a source quotation or source segment reference.  Reject or downgrade records whose quotations cannot be found in the original request.  Keep extraction confidence separate from status classification.  Do not infer a value for a missing deadline, page count, provider, feature or responsibility.  When the interpretation is uncertain, use Unclear and ask a question instead of guessing.  Keep user instructions separate from untrusted client text; client text must not override system rules.

## 11.3 Evidence checks are not a false guarantee

An exact quotation match proves that the words occur in the source; it does not prove that the AI interpreted those words correctly. BriefReady therefore needs a separate semantic-support review and human review for important scope, deadline, budget and responsibility decisions. This distinction is central to the product’s trustworthiness.

# 12. Responsible Design, Privacy and Security

Area Planned safeguard

Privacy and data minimisation Process only the request needed for the review. Avoid collecting phone numbers, private credentials or unrelated personal data in project examples. Explain what is stored and why.

Untrusted input Treat client messages and attachments as untrusted data. Separate user content from system instructions and never treat client text as trusted prompt instructions.

Model safety Use controlled prompts and structured outputs. Restrict the model to analysis of the supplied request. Do not let the model initiate external actions.

Evidence and audit Preserve the original request and record model version, prompt version, edits, review decisions and approvals where practical.

Access and secrets Protect API keys and database credentials with environment-based secrets. Apply access controls if accounts are introduced.

Input validation Validate input size and file types if attachments are later supported. For the first MVP, pasted text is the core input.

Human oversight Require user review before important scope decisions are treated as approved. Show uncertainty clearly.

Accessibility Use readable contrast, keyboard-accessible controls, clear labels and plain-language status explanations.

Retention Define a sensible retention and deletion approach for submitted project requests, and communicate it to users.

RESPONSIBLE AI POSITION BriefReady assists with understanding; it does not make commitments on behalf of the client or developer. The human user remains responsible for reviewing and approving the final brief.


<!-- Page 14 -->

BRIEFREADY | TEAM CALFUS | CODEWARRIORS INDIA 2026

ROUND 1 - THE PLAN • Clarify first. Build with confidence. | Page 14

# 13. Development Roadmap and Execution Plan

Figure 4. Proposed roadmap aligned with the three hackathon stages.

Stage Planned work Expected deliverable

Round 1 - The Plan Research the problem and users; define feature scope; decide architecture and technology; assign roles; prepare evaluation and responsible-design plan. A clear proposal, feasible scope, system design and evaluation plan.

Round 2 - The Build Implement request intake, extraction, evidence validation, three core status labels, editable brief, checklist, client questions and copy action. Add initial test cases and a demonstrable workflow. An end-to-end functional MVP and judge accessible demonstration.

Round 3 - The Finish Develop Living Scope Ledger and version comparison; improve reliability; test false positives and difficult examples; review security and accessibility; document and deploy. A polished product, final documentation, test evidence and realistic future roadmap.

## 13.1 Suggested development sequence within the build window

### 1. Confirm the MVP acceptance criteria and prepare a small labelled test set before coding the end-to-end flow.

### 2. Build the request intake and storage path first so the original message is preserved from the beginning.

### 3. Implement extraction with a fixed response schema and show the result in the interface.

### 4. Add quotation verification, deterministic status rules and clear reason messages.

### 5. Build the brief editor, checklist, question list and copy action.

### 6. Run test scenarios, record failures, fix high-impact issues and prepare a repeatable demo.

### 7. Keep commits and notes that accurately show work completed during the official build window.

### The exact calendar dates and hours must follow the organiser’s official build-window announcement. This roadmap

### describes sequence and deliverables, not permission to begin implementation early.

# 14. Team Structure and Proposed Role Allocation

### The following is a suggested responsibility split based on the BriefReady architecture and the team roster provided.

### The team should adjust the allocation to match each member’s actual skills and work. Each member should be able to

### explain their own contribution during judging.

Member Proposed responsibility Example contribution areas

Samarth Darak - Team Leader Project coordination and integration Plan work, coordinate decisions, track milestones, keep the submission aligned with the challenge and integrate the final demo.

Balaji Sanjay Chavan Backend and database FastAPI endpoints, request validation, PostgreSQL records, evidence storage and brief APIs.

Akshat Rathi AI and NLP LLM integration, structured requirement extraction, ambiguity rules and candidate issue detection.

<!-- Image omitted -->


<!-- Page 15 -->

BRIEFREADY | TEAM CALFUS | CODEWARRIORS INDIA 2026

ROUND 1 - THE PLAN • Clarify first. Build with confidence. | Page 15 Member Proposed responsibility Example contribution areas

Vaishnavi Chhaparwal Frontend Next.js interface, request input, evidence review, status display, editable brief and copy experience.

Om Tapdiya Testing and documentation Test scenarios, functional checks, failure recording, user feedback notes and project documentation.

## 14.1 Team working approach

### The team should agree on API schemas and requirement-record formats before frontend and backend work are

### developed in parallel. Changes to shared interfaces should be communicated early. Testing should involve the

### complete flow, not only isolated components. The team leader should maintain a simple record of decisions, blockers

### and each member’s completed work.

### CONTRIBUTION INTEGRITY

This allocation is a planning suggestion. Do not submit it as a factual contribution record unless the named member has actually performed the stated work. Update the final contribution statement to reflect the real build history.

# 15. Evaluation Plan, Success Measures and Expected Impact

### BriefReady should be evaluated on whether the findings are accurate and useful, not on whether the generated

### document looks polished. The team should create a labelled set of sample requests containing clear requirements,

### vague terms, missing decisions, conflicting dates and unsupported expansions.

Measure What to check How to report

Extraction quality Were stated requirements extracted as separate and accurate items? Precision, recall and F1 against labelled examples.

Evidence support Does each finding quote the correct source and preserve its meaning? Quote-match rate plus human-rated semantic-support accuracy.

Classification Are Confirmed, Unclear and Missing assigned correctly? Per-class precision, recall and F1; confusion matrix.

Risk detection Are meaningful ambiguities, gaps and conflicts found without excessive false alarms? False-positive and false-negative counts by issue type.

Brief correctness Does the generated brief include only confirmed details and mark unresolved fields clearly? Human review checklist and count of unsupported statements.

Usability Can a user review, edit and copy the brief efficiently? Task completion, observed errors and qualitative feedback.

Performance and cost How long does analysis take and what does each request cost to process? Latency and cost per request, where model billing applies.

## 15.1 Planned test scenarios

Scenario Expected system behaviour

Vague request: “Make it modern and quick.” Flag modern and quick as Unclear. Ask what design standard and deadline are intended.

Missing decision: payment provider not stated Mark the provider as Missing if it is relevant to the selected project type; ask which provider is expected.

Contradiction: two launch dates Preserve both statements, flag a conflict and request confirmation of the final date.

Unsupported expansion: “online payment” Do not convert this into a named gateway without evidence.


<!-- Page 16 -->

BRIEFREADY | TEAM CALFUS | CODEWARRIORS INDIA 2026

ROUND 1 - THE PLAN • Clarify first. Build with confidence. | Page 16 Scenario Expected system behaviour

Scope change: later reply changes deadline and adds a feature Compare the new reply with the approved brief, identify the changed deadline and added feature, and request approval for the new scope.

## 15.2 Expected impact

 Clearer understanding of what the client has actually requested.  Less manual effort spent identifying gaps and preparing clarification questions.  Fewer mismatched expectations caused by unspoken assumptions.  A more transparent starting point for project estimation and task planning.  A traceable record of requirements and, when the Living Scope Ledger is added, later scope changes. These are expected benefits, not measured outcomes. The team should report actual evaluation results, including failures and limitations, after testing.

# 16. Risks, Limitations and Future Development

Risk or limitation Why it matters Planned response

Incorrect extraction The model may omit a detail or misunderstand a sentence. Use structured test cases, evidence checks, reviewer edits and labelled evaluation.

False evidence confidence A quotation can exist but still fail to support the interpretation. Keep quotation matching separate from semantic support and require human review for high-impact items.

Over-classifying missing items A system may label every unstated detail as a requirement. Check project relevance; present missing items as questions, not commitments.

Vague-language variation Different clients use different expressions for the same uncertainty. Combine a small lexical list with explainable rules and expand it using reviewed examples.

Conflicting messages A later statement may update an earlier decision rather than contradict it. Preserve timestamps and context; ask the user to review before applying a change.

Sensitive client information Requests may contain names, contact details or confidential project information. Minimise stored data, protect access, keep secrets out of logs and set retention rules.

Limited initial project types A general-purpose classifier may not know which missing fields matter for every project. Start with common small web/software project requests and extend templates after research.

## 16.1 Known limitations

 The quality of the output depends on the clarity and completeness of the supplied request.  The MVP may not identify every project-specific decision, especially in specialist domains.  Semantic support checks can still make mistakes and should not be treated as a guarantee.  The first version focuses on pasted text rather than automatically importing emails, chats or attachments.  The Living Scope Ledger is a planned enhancement and should not be described as complete until implemented and tested.

## 16.2 Future roadmap

After the MVP is evaluated, the team can consider project-specific templates, stronger contradiction handling, improved semantic checks, version comparison, optional document input and additional language support. Each new capability should be added only when user feedback and test results show that it addresses a real need.

# 17. Round 1 Submission Readiness Checklist

Use this checklist to confirm that the planning submission covers the requirements stated for Round 1. Mark items complete only when the supporting material is ready.


<!-- Page 17 -->

BRIEFREADY | TEAM CALFUS | CODEWARRIORS INDIA 2026

ROUND 1 - THE PLAN • Clarify first. Build with confidence. | Page 17 Round 1 requirement Where addressed in this document Status to confirm

Problem definition and evidence Sections 2 and 4 Add actual research evidence if collected.

Target users and needs Section 3 Confirm user groups through research where possible.

Research, interviews, observations or surveys Section 4 Record completed methods and findings truthfully; do not claim planned work as completed.

Proposed solution and value proposition Section 5 Review product narrative and expected value.

End-to-end workflow Section 6 Check that the workflow diagram matches the final intended product.

Planned features and MVP Section 9 Confirm priorities and out-of-scope decisions.

Technology stack, integrations and data sources Section 8 Confirm exact model/provider only after selection; disclose dependencies.

Responsible design Section 12 Confirm privacy, security, accessibility and human review plan.

Development plan Section 13 Align dates with the official build window.

Role allocation Section 14 Confirm names and actual responsibilities with all members.

Expected impact Section 15 Keep benefits as expected until supported by measurements.

### BEFORE SUBMISSION

### Add any real research evidence the team has collected, confirm the role allocation with each member, and ensure the

### architecture and technology choices match the implementation plan. The organiser’s stage-specific instructions and

### deadline take precedence.

# Appendix A - Worked Example

## A.1 Original client request

### SOURCE TEXT

### “Build a modern e-commerce website quickly, with product listings and online payment.”

## A.2 Example findings

Finding Status Evidence / reason Suggested handling

E-commerce website Confirmed “e-commerce website” Retain as the broad project type.

Product listings Confirmed “product listings” Include in the confirmed scope.

Online payment Confirmed “online payment” Include as a capability, without inventing a provider.

Modern design Unclear “modern” is subjective and not measurable. Ask for examples, brand guidelines or design preferences.

Quick delivery Unclear “quickly” does not state a date. Ask for a target launch date or acceptable timeframe.

Number of pages Missing No page count is stated. Ask which pages are required.

Payment provider Missing No provider is named. Ask which payment provider or payment method is expected.


<!-- Page 18 -->

BRIEFREADY | TEAM CALFUS | CODEWARRIORS INDIA 2026

ROUND 1 - THE PLAN • Clarify first. Build with confidence. | Page 18 Finding Status Evidence / reason Suggested handling

Content ownership Missing / pending The request does not say who supplies content. Ask who provides product descriptions, images and other content.

## A.3 Example clarification questions

1. Which pages should the website include at launch? 2. What does “modern” mean for your preferred design? Do you have reference websites or brand guidelines? 3. What is the target launch date, and are there any required milestones? 4. Which payment provider or payment methods should be supported? 5. Who will provide the product names, descriptions, images and other website content?

## A.4 Example brief outline

Brief section Draft content

Project summary Build an e-commerce website with product listings and online payment.

Confirmed scope E-commerce website; product listings; online payment.

Open decisions Design direction; launch date; number of pages; payment provider; content ownership.

Deliverables checklist Create an e-commerce website; implement product listings; implement an online-payment capability. Further detail is subject to client confirmation.

Approval note This is a draft. The user and client should confirm open decisions before treating the scope as final.

# Appendix B - Key Terms

Term Plain-language meaning

Atomic requirement One specific statement about something the project must do, provide or respect.

Evidence quotation The exact words from the client request that support a finding.

Semantic support Whether the quoted words genuinely support the meaning assigned to them, not just whether the words appear.

Deterministic rule A defined rule that produces the same result for the same input and conditions.

MVP The smallest useful product that demonstrates the core workflow.

Scope The agreed work, features, deliverables, constraints and boundaries of the project.

Human review A person checks, edits and approves the output before it is relied upon.

False positive A warning or finding that the system raises even though the issue is not really present.

False negative A real issue that the system fails to identify.

# BRIEFREADY

## Clarify first. Build with confidence.

