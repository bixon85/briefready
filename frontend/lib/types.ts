export type RequirementType =
  | "feature" | "deliverable" | "constraint" | "date"
  | "responsibility" | "acceptance_criterion" | "project_type" | "decision";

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
  source?: string;
  rationale?: string;
  options?: string[];
  batch?: number;
  position?: number;
  required?: boolean;
}

export interface Radar {
  scope_confidence: number;
  evidence_coverage: number;
  decision_readiness: number;
  requirement_stability: number;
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
  };
  radar: Radar;
  brief: Record<string, string>;
  intent?: { intent: string; confidence: number; signals: string[]; normalized_text: string; note: string };
  language?: { code: string; scripts: string[]; mixed_language?: boolean; deterministic_rules_supported: boolean; rules_supported_for?: string[]; note: string };
  project_profile?: { domains: { key: string; label: string; signals: string[] }[]; primary_domain: string; generic_fallback: boolean };
  stage_report?: StageReport[];
  quality_report?: QualityReport;
  repair_report?: { attempts: { attempt: number; fixes: string[]; passed: boolean; remaining_failures: number }[]; attempts_used: number; safe_fallback_applied: boolean; policy: string } | null;
  total_ms?: number;
  validation_mode?: string;
  question_loop?: {
    session_id?: string;
    status?: string;
    round?: number;
    batch_size?: number;
    required_count?: number;
    answered_count?: number;
    total_asked?: number;
    max_questions?: number;
    questions?: Question[];
    categories_covered?: string[];
    missing_categories?: string[];
    srs_ready?: boolean;
    can_generate_srs?: boolean;
    error?: string;
  };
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
      structured_output?: string;
      attempts?: number;
      accepted?: number;
      rejected?: number;
      duplicates?: number;
      input_tokens?: number;
      output_tokens?: number;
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
  change_type?: string;
  old_statement?: string;
  new_statement?: string;
  old_quote?: string | null;
  new_quote?: string | null;
  explanation?: string;
  impact?: string;
  change_id?: string;
  reviewed?: boolean;
  review_note?: string;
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
    scope_changes: number;
    scope_pending: number;
    scope_approved: number;
    note: string;
  };
}

export interface ClientReply {
  id: string;
  request_id: string;
  original_text: string;
  analysis_id: string | null;
  compared_to_version: number;
  created_at: string;
}

export interface ScopeChange {
  id: string;
  request_id: string;
  client_reply_id: string | null;
  change_type: string;
  requirement_id: string | null;
  old_statement: string;
  new_statement: string;
  old_quote: string | null;
  new_quote: string | null;
  old_start_char: number;
  old_end_char: number;
  new_start_char: number;
  new_end_char: number;
  explanation: string;
  impact: string;
  status: string;
  reviewed_by: string | null;
  review_note: string;
  reviewed_at: string | null;
  created_at: string;
}

export interface ScopeComparison {
  comparison_id: string;
  request_id: string;
  baseline_version: number;
  new_version: number;
  equivalent: boolean;
  score: number;
  precision: number;
  recall: number;
  unchanged: ScopeChangeItem[];
  added: ScopeChangeItem[];
  removed: ScopeChangeItem[];
  modified: ScopeChangeItem[];
  decision_changes: Record<string, any>;
  conflicts: any[];
  summary: Record<string, any>;
}

export interface ScopeChangeItem {
  change_type: string;
  requirement_id: string | null;
  old_statement: string;
  new_statement: string;
  old_quote: string | null;
  new_quote: string | null;
  old_start_char: number;
  old_end_char: number;
  new_start_char: number;
  new_end_char: number;
  explanation: string;
  impact: string;
}
