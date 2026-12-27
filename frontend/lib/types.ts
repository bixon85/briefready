export type RequirementType =
  | "feature" | "deliverable" | "constraint" | "date"
  | "responsibility" | "acceptance_criterion" | "project_type" | "decision" | "exclusion";

export type Status = "confirmed" | "unclear" | "missing";
export type EvidenceStatus =
  | "evidence_backed" | "needs_confirmation" | "suggested_idea" | "human_approved";
export type QuestionPriority = "blocking" | "planning" | "refinement";
export type RiskDimension =
  | "ambiguity" | "missing_decision" | "conflict" | "weak_acceptance" | "unclear_responsibility";

export interface Evidence {
  segment_id: string;
  quote: string;
  start: number;
  end: number;
  source: string;
}

export interface Requirement {
  id: string;
  statement: string;
  text: string;
  type: RequirementType;
  category: string;
  status: Status;
  conflict_flag: boolean;
  evidence_status: EvidenceStatus;
  quote: string | null;
  start_char: number;
  end_char: number;
  quote_found: boolean;
  semantic_support: "supported" | "weak" | "unsupported";
  semantic_support_detail?: {
    method: string;
    model: string | null;
    validation_state: string;
    nli_label: string | null;
    scores: Record<string, number>;
    note: string;
    contradiction_suggested: boolean;
  };
  nli_contradiction?: boolean;
  reason: string;
  why_it_matters?: string;
  confidence: number;
  finding_ids: string[];
  evidence: Evidence[];
  label?: string;
  priority?: string;
  // Round 3 intelligence metadata (all optional, attached by the backend).
  language?: string;
  exclusion?: boolean;
  polarity?: string;
  original_type?: string;
  actor?: string;
  action?: string;
  object?: string;
  actor_action?: boolean;
  condition?: string;
  translation?: string;
  rationale?: string;
  // Round 3 human-answer resolution metadata (optional for older analyses).
  human_answer?: string | null;
  answer?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  resolution_source?: string | null;
  resolved_question_id?: string | null;
  original_question?: string | null;
  question_text?: string | null;
  resolved?: boolean;
  resolution?: string | null;
}

export interface Finding {
  id: string;
  type: string;
  dimension: RiskDimension;
  issue: string;
  why_it_matters: string;
  what_could_go_wrong: string;
  clarification_question: string;
  title: string;
  detail: string;
  trigger_text: string;
  severity: "high" | "medium" | "low";
  module: string;
  evidence: Evidence[];
  confidence: number;
  source_kind?: string;
  requires_human_review?: boolean;
  // Round 3 resolution metadata (optional for older analyses).
  resolved?: boolean;
  resolved_at?: string | null;
  resolved_by?: string | null;
  resolution?: string | null;
  resolution_answer?: string | null;
  resolved_question_id?: string | null;
}

export interface Dependency {
  id: string;
  requirement: string;
  depends_on: string;
  from_requirement: string;
  to_decision: string;
  explanation: string;
  kind?: "explicit" | "inferred";
  ask_question?: boolean;
  from_requirement_id?: string;
  to_requirement_id?: string;
  provenance?: string;
  evidence?: Evidence[];
  reason?: string;
  rule_id?: string;
  relation_quote?: string;
}

export interface QuestionAnswerHistoryEntry {
  revision: number;
  answer: string;
  previous_answer: string;
  answered_at: string;
  answered_by: string;
  rule_id: string;
  classification: string;
  outcome: string;
  follow_up_ids: string[];
  retired_reason: string;
}

export interface QuestionLineage {
  triggered_by_question_id?: string;
  triggered_by_answer?: string;
  branch?: string;
  rule_id?: string;
  reason?: string;
  created_at?: string;
  reactivated_at?: string;
  [key: string]: unknown;
}

export interface Question {
  id: string;
  text: string;
  priority: QuestionPriority;
  priority_num: number;
  category: string;
  finding_id: string;
  evidence: Evidence[];
  status: string;
  resolved: boolean;
  answer: string;
  language?: string;
  source_text?: string;
  translated?: boolean;
  translation_note?: string;
  normalized_answer?: string;
  answer_branch?: string;
  rule_id?: string;
  parent_question_id?: string;
  lineage?: QuestionLineage;
  follow_up_state?: string;
  retired_reason?: string;
  retired_at?: string;
  follow_up_ids?: string[];
  answer_history?: QuestionAnswerHistoryEntry[];
  answer_revision?: number;
  linked_requirement_id?: string;
  answered_at?: string;
  answered_by?: string;
  // wecodecoders question-loop metadata (optional)
  source?: string;
  rationale?: string;
  options?: string[];
  batch?: number | null;
  position?: number | null;
  required?: boolean;
}

export interface Radar {
  scope_confidence: number;
  evidence_coverage: number;
  decision_readiness: number;
  requirement_stability: number;
}

export interface RadarComponent {
  label: string;
  count: number;
  weight: number;
  delta: number;
  finding_ids: string[];
  requirement_ids: string[];
}

export interface RadarDimension {
  key: keyof Radar;
  label: string;
  score: number;
  formula: string;
  hint: string;
  components: RadarComponent[];
  why: string[];
  raw_score?: number | null;
  applied_cap?: { cap: number; reason: string } | null;
  resolved_finding_count?: number | null;
}

export interface RadarExplanation {
  formula_version: string;
  generated_by: string;
  dimensions: RadarDimension[];
  why: string[];
  recommended_actions: string[];
  score_components: Record<string, RadarComponent[]>;
  inputs: Record<string, unknown>;
  applied_caps: { dimension: string; raw_score: number; cap: number; reason: string }[];
}

export interface QualityReport {
  passed: boolean;
  needs_human_review: boolean;
  checks_total: number;
  checks_passed: number;
  check_ratio: number;
  ratio_meaning: string;
  failures: { dimension: string; label: string; message: string; target: string; blocking: boolean }[];
  failure_counts: Record<string, number>;
  evaluator: string;
}

export interface StageReport {
  name: string;
  status: string;
  ms: number;
  detail: string;
}

export interface AskAnswer {
  request_id: string;
  topic: string;
  answer: string;
  facts: string[];
  inferences: string[];
  recommendations: string[];
  sources: Evidence[];
  unanswered: string[];
  followups: string[];
  mode: string;
  note: string;
}

export interface Feedback {
  id: string;
  request_id: string;
  target_id: string;
  category: string;
  note: string;
  correction: string;
  model_name: string;
  prompt_version: string;
  reviewed: boolean;
  created_at: string;
}

export interface ProposedChange {
  id: string;
  request_id: string;
  analysis_id: string | null;
  source_text: string;
  normalized_text: string;
  intent: string;
  status: string;
  confidence: number;
  signals: string[];
  review_note: string;
  reviewed: boolean;
  created_at: string;
  reviewed_at: string | null;
}

export interface Analysis {
  id: string;
  request_id: string;
  engine: string;
  status: string;
  created_at: string;
  model_name: string;
  model_version: string;
  prompt_version: string;
  segments: { id: string; index?: number; text: string; start: number; end: number }[];
  requirements: Requirement[];
  findings: Finding[];
  dependencies: Dependency[];
  questions: Question[];
  summary: {
    segment_count: number;
    requirement_count: number;
    confirmed_count: number;
    unclear_count: number;
    missing_count: number;
    finding_count: number;
    question_count: number;
    categories: string[];
    headline: string;
    // Round 3 lifecycle counters (optional for older saved analyses).
    resolved_finding_count?: number;
    open_question_count?: number;
    answered_question_count?: number;
    retired_question_count?: number;
  };
  radar: Radar;
  radar_explanation?: RadarExplanation;
  brief: Record<string, string>;
  lifecycle?: {
    answer_revision_total?: number;
    retired_question_ids?: string[];
    follow_up_question_ids?: string[];
  };
  intent?: { intent: string; confidence: number; signals: string[]; normalized_text: string; note: string };
  language?: {
    code: string;
    primary?: string;
    scripts: string[];
    mixed_language?: boolean;
    romanized?: boolean;
    multilingual_active?: boolean;
    confidence?: number;
    deterministic_rules_supported: boolean;
    rules_supported_for?: string[];
    note: string;
  };
  project_profile?: {
    domains: { key: string; label: string; confidence?: number; signals?: string[] }[];
    primary_domain: string;
    generic_fallback: boolean;
    domain_override?: string;
    domain_confirmed?: boolean;
    language?: string;
    language_primary?: string;
    language_components?: Record<string, number>;
    language_romanized?: boolean;
  };
  stage_report?: StageReport[];
  quality_report?: QualityReport;
  repair_report?: { attempts: { attempt: number; fixes: string[]; passed: boolean; remaining_failures: number }[]; attempts_used: number; safe_fallback_applied: boolean; policy: string } | null;
  total_ms?: number;
  validation_mode?: string;
  analysis_metadata?: {
    engine?: string;
    llm_provider?: string;
    llm_model?: string;
    model_name?: string;
    model_version?: string;
    prompt_version?: string;
    validation_mode?: string;
    segmenter?: string;
    llm?: {
      provider?: string;
      model?: string;
      structured_output?: string;
      attempts?: number;
      accepted?: number;
      rejected?: number;
      duplicates?: number;
      input_tokens?: number;
      output_tokens?: number;
      fallback_used?: boolean;
      fallback_reason?: string;
      latency_ms?: number;
      routed?: boolean;
    };
    nli?: { enabled?: boolean; loaded?: boolean; model?: string; error?: string; validation_state?: string };
  };
  project_overview?: {
    title: string;
    client_name: string;
    project_type: string;
    primary_domain: string;
    description: string;
    purpose: string;
    status: string;
    roles: string[];
  };
  roles?: { name: string; quote?: string; start_char?: number; end_char?: number }[];
  security_record?: {
    detected: boolean;
    status?: string;
    severity?: string;
    span_count?: number;
    masked_span_count?: number;
    categories: string[];
    spans?: { start: number; end: number; text: string; category: string; reason: string }[];
    masked_spans?: { start: number; end: number; text: string; category: string; reason: string }[];
    original_text_preserved: boolean;
    policy: string;
  };
  input_guard?: {
    original_text_preserved: boolean;
    masked_spans: { start: number; end: number; text: string; category: string; reason: string }[];
    analysis_text?: string;
  };
  question_loop?: {
    session_id: string;
    status: string;
    round: number;
    batch_size?: number;
    required_count?: number;
    answered_count?: number;
    questions: Question[];
    total_asked: number;
    max_questions?: number;
    categories_covered: string[];
    missing_categories: string[];
    srs_ready: boolean;
    can_generate_srs?: boolean;
    error?: string;
  };
}

export interface Segment {
  id: string;
  index: number;
  text: string;
  start: number;
  end: number;
}

export interface RequestRecord {
  id: string;
  title: string;
  client_name: string;
  original_text: string;
  raw_text: string;
  status: string;
  analysis_state: string;
  model_name: string;
  model_version: string;
  prompt_version: string;
  created_at: string;
  updated_at: string;
  segments: Segment[];
  needs_review?: boolean;
  domain_override?: string;
  domain_confirmed?: boolean;
  workspace_id?: string | null;
  analysis_summary?: {
    requirement_count?: number;
    confirmed_count?: number;
    unclear_count?: number;
    missing_count?: number;
    finding_count?: number;
    question_count?: number;
    headline?: string;
  };
}

export interface DashboardSummary {
  total_requests: number;
  analyzed_requests: number;
  needs_review_requests: number;
  approved_requests: number;
  pending_requests: number;
  failed_requests: number;
  total_requirements: number;
  confirmed_requirements: number;
  unclear_requirements: number;
  missing_requirements: number;
  total_findings: number;
  recent_requests: RequestRecord[];
}

export interface RuntimeConfig {
  llm_provider: string;
  llm_model: string;
  max_input_chars: number;
  prompt_version: string;
  model_version: string;
  database: string;
}

export interface Comment {
  id: string;
  author: string;
  body: string;
  created_at: string;
}

export interface Brief {
  id: string;
  request_id: string;
  content: Record<string, string>;
  sections: Record<string, string>;
  version: number;
  approved: boolean;
  updated_at: string;
  analysis_id?: string | null;
  parent_version?: number | null;
  source?: string;
  approved_by?: string | null;
  approved_at?: string | null;
}

export interface UsageSummary {
  calls: number;
  analyses: number;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  average_latency_ms: number;
  failed_calls: number;
  retry_count: number;
  average_estimated_cost: number | null;
  currency: string;
  by_provider_model: {
    provider: string;
    model: string;
    calls: number;
    total_tokens: number;
    failed_calls: number;
    retry_count: number;
  }[];
  cost_note: string;
}

export interface ScopeLedgerEntry {
  kind: string;
  timestamp: string;
  status: string;
  title: string;
  summary: string;
  items?: { statement: string; status: string; quote?: string | null }[];
  applied_to_brief: boolean | null;
  requires_manual_brief_update?: boolean;
}

export interface ScopeLedger {
  request_id: string;
  entries: ScopeLedgerEntry[];
  summary: {
    entry_count: number;
    baseline_items: number;
    proposed_changes: number;
    accepted_not_applied: number;
    pending_review: number;
    note: string;
  };
}

// ---------------------------------------------------------------------------
// Round 3 — identity, workspaces, collaboration, living scope ledger
// ---------------------------------------------------------------------------

export interface UserInfo {
  id: string;
  email: string;
  name: string;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  owner_id: string;
  role: string;
  role_label: string;
  member_count: number;
  project_count: number;
  created_at: string;
  permissions?: string[];
}

export interface MeResponse {
  user: UserInfo;
  workspace: { id: string; name: string; slug: string; owner_id: string };
  role: string;
  role_label: string;
  permissions: string[];
  csrf_token?: string;
  session: { id: string; created_at: string; expires_at: string; last_seen_at: string } | null;
  workspaces: WorkspaceSummary[];
  demo: { enabled: boolean };
}

export interface DemoAccount {
  role: string;
  name: string;
  email: string;
  password: string;
}

export interface DemoAccountsResponse {
  enabled: boolean;
  accounts: DemoAccount[];
  note: string;
}

export interface InvitationPreview {
  valid: boolean;
  status: string;
  workspace_name?: string;
  email?: string;
  role?: string;
  expires_at?: string;
}

export interface InvitationRecord {
  id: string;
  workspace_id: string;
  email: string;
  role: string;
  status: string;
  invited_by: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface InvitationCreated {
  invitation: InvitationRecord;
  token: string;
  invite_path: string;
  note: string;
}

export interface WorkspaceMember {
  user_id: string;
  email: string;
  name: string;
  role: string;
  role_label: string;
  status: string;
  accepted_at: string | null;
  created_at: string;
  is_owner: boolean;
}

export interface AuditEvent {
  id: string;
  workspace_id: string;
  project_id: string | null;
  actor_user_id: string | null;
  actor: string;
  action: string;
  target_type: string;
  target_id: string;
  detail: Record<string, unknown>;
  created_at: string;
  seq: number;
  prev_hash: string;
  event_hash: string;
}

export interface WorkspaceAudit {
  workspace_id: string;
  events: AuditEvent[];
  verification: {
    workspace_id?: string;
    event_count?: number;
    valid: boolean;
    broken_at?: string | null;
    chain_head?: string;
  };
}

export interface ProjectAccessOverride {
  role: string | null;
  permissions: string[];
  denied: boolean;
  updated_at: string;
}

export interface ProjectAccessEntry {
  user_id: string;
  email: string;
  name: string;
  workspace_role: string;
  override: ProjectAccessOverride | null;
  effective_role: string;
  denied: boolean;
  effective_permissions: string[];
}

export interface ProjectAccessResponse {
  project_id: string;
  workspace_id: string;
  can_manage: boolean;
  valid_grants: string[];
  assignable_roles: string[];
  members: ProjectAccessEntry[];
}

export interface SourceMessage {
  id: string;
  request_id: string;
  project_id: string | null;
  sequence: number;
  kind: string;
  body: string;
  author_label: string;
  created_by: string | null;
  created_at: string;
  immutable: boolean;
}

export type ScopeCategory =
  | "added" | "removed" | "modified" | "unchanged" | "resolved" | "still_unresolved" | "conflict";

export interface ScopeEvidence {
  side: "baseline" | "reply";
  quote: string | null;
  start_char: number;
  end_char: number;
  statement: string | null;
  requirement_id: string | null;
}

export interface ScopeImpact {
  classified_as?: string;
  area?: string;
  scope_effect?: string;
  requirement_type?: string;
  category?: string;
  budget_impact?: string;
  schedule_impact?: string;
  basis?: string;
  [key: string]: unknown;
}

export interface ScopeChangeItem {
  id: string;
  change_set_id: string;
  order_index: number;
  category: ScopeCategory;
  category_label: string;
  area: string;
  decidable: boolean;
  decision: "pending" | "accepted" | "rejected" | "not_required";
  baseline_requirement_id: string | null;
  baseline_statement: string | null;
  baseline_status: string | null;
  baseline_type: string | null;
  baseline_quote: string | null;
  baseline_start_char: number | null;
  baseline_end_char: number | null;
  proposed_statement: string | null;
  proposed_type: string | null;
  proposed_status: string | null;
  proposed_quote: string | null;
  proposed_start_char: number | null;
  proposed_end_char: number | null;
  rationale: string;
  impact: ScopeImpact;
  evidence: ScopeEvidence[];
  confidence: number;
  decided_by: string | null;
  decided_at: string | null;
  decision_reason: string;
  resulting_version: number | null;
}

export interface ScopeChangeSet {
  id: string;
  request_id: string;
  project_id: string | null;
  status: "proposed" | "reviewing" | "approved" | "rejected" | "superseded" | string;
  baseline_brief_id: string;
  baseline_version: number;
  source_reply_id: string;
  source_reply: SourceMessage | null;
  summary: Record<string, unknown>;
  engine: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_reason: string;
  result_brief_id: string | null;
  result_version: number | null;
  parent_version: number | null;
  counts_by_category: Record<string, number>;
  counts_by_decision: Record<string, number>;
  pending_decisions: number;
  accepted_count: number;
  rejected_count: number;
  items?: ScopeChangeItem[];
  result_brief?: {
    id: string;
    version: number;
    approved: boolean;
    parent_version: number | null;
    source: string;
    change_set_id: string | null;
    approved_by: string;
    approved_at: string | null;
  };
}

export interface ProjectProfileResponse {
  request: RequestRecord;
  domain_override: string;
  domain_confirmed: boolean;
  analysis: Analysis | null;
}
