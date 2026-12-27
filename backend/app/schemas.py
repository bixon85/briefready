from typing import Any

from pydantic import AliasChoices, BaseModel, Field, model_validator


class Evidence(BaseModel):
    segment_id: str
    quote: str
    start: int
    end: int
    source: str = "client_brief"


class RequestUpdate(BaseModel):
    title: str | None = None
    client_name: str | None = None


class CreateRequest(BaseModel):
    text: str = Field(
        min_length=1,
        max_length=8000,
        validation_alias=AliasChoices("text", "raw_text"),
    )
    title: str = "Untitled request"
    client_name: str = ""


class SegmentOut(BaseModel):
    id: str
    index: int = 0
    text: str
    start: int
    end: int


class RequestOut(BaseModel):
    model_config = {"from_attributes": True}

    id: str
    title: str
    client_name: str
    original_text: str
    status: str
    analysis_state: str = "pending"
    model_name: str = ""
    model_version: str = ""
    prompt_version: str = ""
    created_at: str
    updated_at: str
    segments: list[SegmentOut] = Field(default_factory=list)
    raw_text: str = ""
    analysis_summary: dict = Field(default_factory=dict)
    needs_review: bool = False

    @model_validator(mode="after")
    def sync_original(self) -> "RequestOut":
        if not self.raw_text:
            self.raw_text = self.original_text
        return self


class RequirementOut(BaseModel):
    id: str
    statement: str
    text: str = ""
    type: str = "feature"
    category: str = "feature"
    status: str = "unclear"
    conflict_flag: bool = False
    evidence_status: str = "needs_confirmation"
    quote: str | None = None
    start_char: int = -1
    end_char: int = -1
    quote_found: bool = False
    semantic_support: str = "supported"
    semantic_support_detail: dict[str, Any] = Field(default_factory=dict)
    nli_contradiction: bool = False
    reason: str = ""
    why_it_matters: str = ""
    confidence: float = 0.0
    finding_ids: list[str] = Field(default_factory=list)
    evidence: list[Evidence] = Field(default_factory=list)
    label: str = ""
    priority: str = "should"


class FindingOut(BaseModel):
    id: str
    type: str
    dimension: str = "ambiguity"
    issue: str = ""
    why_it_matters: str = ""
    what_could_go_wrong: str = ""
    clarification_question: str = ""
    title: str = ""
    detail: str = ""
    trigger_text: str = ""
    severity: str = "medium"
    module: str = ""
    evidence: list[Evidence] = Field(default_factory=list)
    confidence: float = 0.9
    source_kind: str = "ai_interpretation"
    requires_human_review: bool = False


class DependencyOut(BaseModel):
    id: str
    requirement: str = ""
    depends_on: str = ""
    from_requirement: str = ""
    to_decision: str = ""
    explanation: str = ""
    kind: str = "inferred"
    ask_question: bool = False


class QuestionOut(BaseModel):
    id: str
    text: str
    priority: str = "planning"
    priority_num: int = 2
    category: str = "scope"
    finding_id: str = ""
    evidence: list[Evidence] = Field(default_factory=list)
    status: str = "open"
    resolved: bool = False
    answer: str = ""
    source: str = "rule"
    rationale: str = ""
    options: list[str] = Field(default_factory=list)
    batch: int | None = None
    position: int | None = None
    required: bool = False


class RiskRadarOut(BaseModel):
    scope_confidence: int = 0
    evidence_coverage: int = 0
    decision_readiness: int = 0
    requirement_stability: int = 0


class StageReportOut(BaseModel):
    name: str
    status: str
    ms: float = 0.0
    detail: str = ""


class QualityFailureOut(BaseModel):
    dimension: str
    label: str
    message: str
    target: str = ""
    blocking: bool = True


class QualityReportOut(BaseModel):
    passed: bool = True
    needs_human_review: bool = False
    checks_total: int = 0
    checks_passed: int = 0
    check_ratio: float = 1.0
    ratio_meaning: str = ""
    failures: list[QualityFailureOut] = Field(default_factory=list)
    failure_counts: dict[str, int] = Field(default_factory=dict)
    evaluator: str = ""


class RepairReportOut(BaseModel):
    attempts: list[dict[str, Any]] = Field(default_factory=list)
    attempts_used: int = 0
    safe_fallback_applied: bool = False
    policy: str = ""


class IntentOut(BaseModel):
    intent: str = "new_request"
    confidence: float = 0.0
    signals: list[str] = Field(default_factory=list)
    normalized_text: str = ""
    note: str = ""


class LanguageOut(BaseModel):
    code: str = "und"
    scripts: list[str] = Field(default_factory=list)
    mixed_language: bool = False
    deterministic_rules_supported: bool = True
    rules_supported_for: list[str] = Field(default_factory=list)
    note: str = ""


class AnalysisOut(BaseModel):
    id: str
    request_id: str
    engine: str = "deterministic"
    status: str = "complete"
    created_at: str = ""
    model_name: str = ""
    model_version: str = ""
    prompt_version: str = ""
    validation_mode: str = "deterministic_overlap"
    analysis_metadata: dict[str, Any] = Field(default_factory=dict)
    project_overview: dict[str, Any] = Field(default_factory=dict)
    roles: list[dict[str, Any]] = Field(default_factory=list)
    security_record: dict[str, Any] = Field(default_factory=dict)
    segments: list[dict[str, Any]] = Field(default_factory=list)
    requirements: list[RequirementOut] = Field(default_factory=list)
    findings: list[FindingOut] = Field(default_factory=list)
    dependencies: list[DependencyOut] = Field(default_factory=list)
    questions: list[QuestionOut] = Field(default_factory=list)
    summary: dict[str, Any] = Field(default_factory=dict)
    radar: RiskRadarOut = Field(default_factory=RiskRadarOut)
    brief: dict[str, Any] = Field(default_factory=dict)
    intent: IntentOut = Field(default_factory=IntentOut)
    language: LanguageOut = Field(default_factory=LanguageOut)
    project_profile: dict[str, Any] = Field(default_factory=dict)
    stage_report: list[StageReportOut] = Field(default_factory=list)
    input_guard: dict[str, Any] = Field(default_factory=dict)
    quality_report: QualityReportOut = Field(default_factory=QualityReportOut)
    repair_report: RepairReportOut | None = None
    total_ms: float = 0.0
    question_loop: dict[str, Any] = Field(default_factory=dict)


class CommentIn(BaseModel):
    author: str = "You"
    body: str = Field(min_length=1)


class CommentOut(BaseModel):
    model_config = {"from_attributes": True}

    id: str
    author: str
    body: str
    created_at: str


class BriefUpdate(BaseModel):
    content: dict[str, Any] = Field(default_factory=dict)
    sections: dict[str, Any] = Field(default_factory=dict)
    approved: bool | None = None

    @model_validator(mode="after")
    def choose(self) -> "BriefUpdate":
        if not self.content and self.sections:
            self.content = self.sections
        return self


class BriefOut(BaseModel):
    id: str
    request_id: str
    content: dict[str, Any]
    sections: dict[str, Any] = Field(default_factory=dict)
    version: int = 1
    approved: bool = False
    updated_at: str

    @model_validator(mode="after")
    def sync(self) -> "BriefOut":
        if not self.sections:
            self.sections = self.content
        return self


class RequirementUpdate(BaseModel):
    statement: str | None = None
    status: str | None = None
    evidence_status: str | None = None


class AskRequest(BaseModel):
    question: str = Field(min_length=1, max_length=2000)


class AskOut(BaseModel):
    request_id: str
    topic: str
    answer: str
    facts: list[str] = Field(default_factory=list)
    inferences: list[str] = Field(default_factory=list)
    recommendations: list[str] = Field(default_factory=list)
    sources: list[dict[str, Any]] = Field(default_factory=list)


class CompareIn(BaseModel):
    left_text: str = Field(min_length=1, max_length=8000)
    right_text: str = Field(min_length=1, max_length=8000)
    left_title: str = "Left request"
    right_title: str = "Right request"


class CompareOut(BaseModel):
    method: str = "canonical_concept_alignment_v1"
    equivalent: bool = False
    score: float = 0.0
    precision: float = 0.0
    recall: float = 0.0
    threshold: float = 0.9
    matched: list[dict[str, Any]] = Field(default_factory=list)
    left_only: list[dict[str, Any]] = Field(default_factory=list)
    right_only: list[dict[str, Any]] = Field(default_factory=list)
    missing_decisions: dict[str, Any] = Field(default_factory=dict)
    left_confirmed: list[dict[str, Any]] = Field(default_factory=list)
    right_confirmed: list[dict[str, Any]] = Field(default_factory=list)
    note: str = ""
    unanswered: list[str] = Field(default_factory=list)
    followups: list[str] = Field(default_factory=list)
    mode: str = "context_grounded"
    note: str = ""


class FeedbackIn(BaseModel):
    category: str = Field(min_length=1, max_length=60)
    target_id: str = ""
    note: str = ""
    correction: str = ""


class FeedbackOut(BaseModel):
    id: str
    request_id: str
    target_id: str
    category: str
    note: str
    correction: str
    model_name: str
    prompt_version: str
    reviewed: bool
    created_at: str


class FeedbackReview(BaseModel):
    reviewed: bool = True
    add_to_eval_fixtures: bool = False


class ProposedChangeIn(BaseModel):
    text: str = Field(min_length=3, max_length=8000)


class ProposedChangeOut(BaseModel):
    model_config = {"from_attributes": True}

    id: str
    request_id: str
    analysis_id: str | None = None
    source_text: str
    normalized_text: str
    intent: str = "modification"
    status: str = "proposed"
    confidence: float = 0.0
    signals: list[str] = Field(default_factory=list)
    review_note: str = ""
    reviewed: bool = False
    created_at: str
    reviewed_at: str | None = None


class ProposedChangeReview(BaseModel):
    decision: str = "accepted"
    note: str = ""


class ClientReplyIn(BaseModel):
    text: str = Field(min_length=1, max_length=8000)


class ClientReplyOut(BaseModel):
    model_config = {"from_attributes": True}

    id: str
    request_id: str
    original_text: str
    analysis_id: str | None = None
    compared_to_version: int
    created_at: str


class ScopeChangeOut(BaseModel):
    model_config = {"from_attributes": True}

    id: str
    request_id: str
    client_reply_id: str | None = None
    change_type: str = ""
    requirement_id: str | None = None
    old_statement: str = ""
    new_statement: str = ""
    old_quote: str | None = None
    new_quote: str | None = None
    old_start_char: int = -1
    old_end_char: int = -1
    new_start_char: int = -1
    new_end_char: int = -1
    explanation: str = ""
    impact: str = ""
    status: str = "pending"
    reviewed_by: str | None = None
    review_note: str = ""
    reviewed_at: str | None = None
    created_at: str


class ScopeChangeReview(BaseModel):
    decision: str = "approved"
    note: str = ""


class ScopeComparisonIn(BaseModel):
    request_id: str
    new_analysis_id: str
    baseline_brief_version: int


class ScopeChangeItem(BaseModel):
    change_type: str
    requirement_id: str | None = None
    old_statement: str = ""
    new_statement: str = ""
    old_quote: str | None = None
    new_quote: str | None = None
    old_start_char: int = -1
    old_end_char: int = -1
    new_start_char: int = -1
    new_end_char: int = -1
    explanation: str = ""
    impact: str = ""


class ScopeComparisonOut(BaseModel):
    comparison_id: str
    request_id: str
    baseline_version: int
    new_version: int
    equivalent: bool
    score: float
    precision: float
    recall: float
    unchanged: list[ScopeChangeItem] = Field(default_factory=list)
    added: list[ScopeChangeItem] = Field(default_factory=list)
    removed: list[ScopeChangeItem] = Field(default_factory=list)
    modified: list[ScopeChangeItem] = Field(default_factory=list)
    decision_changes: dict[str, Any] = Field(default_factory=dict)
    conflicts: list[dict[str, Any]] = Field(default_factory=list)
    summary: dict[str, Any] = Field(default_factory=dict)


class AuditOut(BaseModel):
    id: str
    action: str
    actor: str
    detail: dict[str, Any]
    created_at: str


# ---------------------------------------------------------------------------
# Improvement 3: Authentication & Workspace schemas
# ---------------------------------------------------------------------------


class UserRegisterIn(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=8, max_length=128)
    name: str = Field(default="", max_length=200)


class UserRegisterOut(BaseModel):
    id: str
    email: str
    name: str
    created_at: str


class UserLoginIn(BaseModel):
    email: str
    password: str


class UserLoginOut(BaseModel):
    id: str
    email: str
    name: str
    token: str
    expires_at: str


class UserOut(BaseModel):
    model_config = {"from_attributes": True}

    id: str
    email: str
    name: str
    is_active: bool
    created_at: str


class WorkspaceCreateIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    slug: str | None = Field(default=None, max_length=160)
    description: str = Field(default="", max_length=1000)


class WorkspaceOut(BaseModel):
    model_config = {"from_attributes": True}

    id: str
    name: str
    slug: str
    owner_id: str
    description: str
    created_at: str
    updated_at: str


class WorkspaceMembershipOut(BaseModel):
    model_config = {"from_attributes": True}

    id: str
    workspace_id: str
    user_id: str
    role: str
    created_at: str
    email: str | None = None
    name: str | None = None


class InvitationCreateIn(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    role: str = Field(default="viewer", max_length=30)


class InvitationOut(BaseModel):
    model_config = {"from_attributes": True}

    id: str
    workspace_id: str
    email: str
    role: str
    accepted: bool
    revoked: bool
    expires_at: str
    created_at: str
    token: str | None = None  # Returned once at creation for the link workflow


class InvitationAcceptIn(BaseModel):
    token: str


class ActivityLogOut(BaseModel):
    model_config = {"from_attributes": True}

    id: str
    workspace_id: str | None
    project_id: str | None
    user_id: str
    action: str
    detail: dict[str, Any]
    created_at: str


class ProjectWithAccess(BaseModel):
    model_config = {"from_attributes": True}

    id: str
    workspace_id: str | None
    request_id: str | None
    name: str
    slug: str
    description: str
    project_type: str
    lifecycle_status: str
    created_at: str
    updated_at: str
    workspace_name: str | None = None
    user_role: str = "viewer"


# ---------------------------------------------------------------------------
# Question Loop schemas
# ---------------------------------------------------------------------------


class QuestionLoopStartIn(BaseModel):
    analysis_id: str | None = None


class QuestionLoopStartOut(BaseModel):
    session_id: str
    status: str
    round: int
    questions: list[dict[str, Any]]
    total_asked: int
    categories_covered: list[str]
    missing_categories: list[str]
    srs_ready: bool
    can_generate_srs: bool = False


class QuestionLoopNextOut(BaseModel):
    questions: list[dict[str, Any]]
    stopped: bool
    reason: str | None = None
    round: int | None = None
    total_asked: int | None = None


class QuestionLoopAnswerIn(BaseModel):
    question_id: str
    answer: str


class QuestionLoopAnswerOut(BaseModel):
    question_id: str
    answer: str
    category: str
    stopped: bool
    reason: str | None = None
    total_asked: int
    round: int


class QuestionLoopStatusOut(BaseModel):
    session_id: str
    status: str
    round: int
    total_asked: int
    max_questions: int
    max_rounds: int
    answered_count: int
    unanswered_count: int
    categories_covered: list[str]
    missing_categories: list[str]
    srs_ready: bool
    can_generate_srs: bool = False
    stop_reason: str | None = None
    stopped: bool


class QuestionLoopStopIn(BaseModel):
    reason: str = "Stopped by user"


class QuestionLoopSRSOut(BaseModel):
    session_id: str
    request_id: str
    analysis_id: str | None
    status: str
    stop_reason: str | None
    total_questions: int
    answered_count: int
    categories_covered: list[str]
    missing_categories: list[str]
    srs_ready: bool
    can_generate_srs: bool = False
    questions_and_answers: list[dict[str, Any]]
