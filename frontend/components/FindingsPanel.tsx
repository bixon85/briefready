"use client";

import { useEffect, useState } from "react";
import { BriefVersionCompare } from "./BriefVersionCompare";
import {
  ChevronDown, ChevronRight, CircleAlert, Copy, Flag, MessageSquareText,
  Send, Sparkles, X,
} from "lucide-react";
import type { Comment, ClientReply, Dependency, Finding, ProposedChange, QualityReport, Question, Radar, Requirement, ScopeLedger } from "@/lib/types";
import { AskPanel } from "./AskPanel";
import { Avatar } from "./Avatar";
import { ConflictView } from "./ConflictView";
import { DependencyView } from "./DependencyView";

const PRIORITY = {
  blocking: { label: "Blocking", cls: "bg-rose-50 text-rose-600", dot: "bg-rose-500" },
  planning: { label: "Planning", cls: "bg-amber-50 text-amber-600", dot: "bg-amber-400" },
  refinement: { label: "Refinement", cls: "bg-emerald-50 text-emerald-600", dot: "bg-emerald-400" },
} as const;

const RADAR_LABELS: { key: keyof Radar; label: string; hint: string }[] = [
  { key: "scope_confidence", label: "Scope confidence", hint: "How clearly the scope is stated. Drops for vague wording, unclear items and conflicts." },
  { key: "evidence_coverage", label: "Evidence coverage", hint: "Share of requirements backed by an exact quote from the client's text." },
  { key: "decision_readiness", label: "Decision readiness", hint: "How many needed decisions are already answered. Drops for missing decisions and unresolved dependencies." },
  { key: "requirement_stability", label: "Requirement stability", hint: "How likely the scope is to change. Drops for conflicting statements and missing acceptance criteria." },
];

const DIMENSION_LABELS: Record<string, string> = {
  ambiguity: "Ambiguity",
  missing_decision: "Missing decision",
  conflict: "Conflict",
  weak_acceptance: "Weak acceptance",
  unclear_responsibility: "Unclear responsibility",
};

export type FindingsTab = "radar" | "conflicts" | "firewall" | "dependencies" | "questions" | "ask" | "quality" | "changes" | "comments";

export function FindingsPanel({
  visible,
  onClose,
  requestId,
  hasAnalysis,
  qualityReport,
  requirements = [],
  validationMode,
  onFeedback,
  findings,
  questions,
  loopQuestions = [],
  dependencies,
  radar,
  comments,
  proposedChanges,
  ledger,
  clientReplies = [],
  onAddClientReply,
  scopeChanges = [],
  onCompareReply,
  onReviewScopeChange,
  onAnswer,
  onAddComment,
  onAddChange,
  onReviewChange,
  onAskClient,
  onDismiss,
  dismissedIds,
  focus,
}: {
  visible: boolean;
  onClose: () => void;
  requestId: string;
  hasAnalysis: boolean;
  qualityReport?: QualityReport;
  requirements?: Requirement[];
  validationMode?: string;
  onFeedback: (category: string, targetId: string, note: string) => void;
  findings: Finding[];
  questions: Question[];
  loopQuestions?: Question[];
  dependencies: Dependency[];
  radar: Radar;
  comments: Comment[];
  proposedChanges: ProposedChange[];
  ledger: ScopeLedger | null;
  clientReplies?: ClientReply[];
  onAddClientReply?: (text: string) => void;
  scopeChanges?: import("@/lib/types").ScopeChange[];
  onCompareReply?: (analysisId: string) => void;
  onReviewScopeChange?: (changeId: string, decision: "approved" | "rejected", note: string) => void;
  onAnswer: (questionId: string, answer: string) => void;
  onAddComment: (body: string) => void;
  onAddChange: (text: string) => void;
  onReviewChange: (changeId: string, decision: string, note: string) => void;
  onAskClient: (finding: Finding) => void;
  onDismiss: (findingId: string, note: string) => void;
  dismissedIds: string[];
  focus?: { tab: FindingsTab; nonce: number } | null;
}) {
  const [tab, setTab] = useState<FindingsTab>("radar");
  const [draft, setDraft] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [dismissNote, setDismissNote] = useState<Record<string, string>>({});
  const [feedbackCategory, setFeedbackCategory] = useState("requirement_missing");
  const [feedbackNote, setFeedbackNote] = useState("");
  const [feedbackSent, setFeedbackSent] = useState(false);
  const [changeDraft, setChangeDraft] = useState("");
  const [changeNotes, setChangeNotes] = useState<Record<string, string>>({});
  const [scopeChangeNotes, setScopeChangeNotes] = useState<Record<string, string>>({});
  const [replyDraft, setReplyDraft] = useState("");
  const [questionBatch, setQuestionBatch] = useState<number>(1);
  const [showAllQuestions, setShowAllQuestions] = useState(false);

  useEffect(() => {
    if (focus) setTab(focus.tab);
  }, [focus]);

  if (!visible) return null;

  const visibleFindings = findings.filter((f) => !dismissedIds.includes(f.id));
  const grouped = visibleFindings.reduce<Record<string, Finding[]>>((acc, finding) => {
    (acc[finding.dimension] ||= []).push(finding);
    return acc;
  }, {});

  const activeQuestions = loopQuestions.length > 0 ? loopQuestions : questions;
  const totalQBatches = Math.max(1, Math.ceil(activeQuestions.length / 5));

  const copyQuestions = () => {
    const text = activeQuestions
      .map((q, index) => `${index + 1}. [${(q.priority || "planning").toUpperCase()}] ${q.text}`)
      .join("\n");
    navigator.clipboard?.writeText(text);
  };

  return (
    <aside className="fixed bottom-3 right-3 top-[112px] z-30 flex w-[320px] max-w-[calc(100vw-24px)] shrink-0 flex-col overflow-hidden rounded-card border border-line bg-white shadow-xl xl:static xl:z-auto xl:max-w-none xl:shadow-card">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3.5">
        <Sparkles size={15} className="text-indigo-500" />
        <h2 className="text-[14px] font-bold text-ink">Findings</h2>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
          {visibleFindings.length}
        </span>
        <button onClick={onClose} aria-label="Close findings panel" className="ml-auto rounded-md p-1 text-slate-400 hover:bg-slate-50">
          <X size={15} />
        </button>
      </div>

      <div role="tablist" aria-label="Findings sections" className="grid grid-cols-3 gap-1 border-b border-line px-3 py-2">
        {(["radar", "conflicts", "firewall", "dependencies", "questions", "ask", "quality", "changes", "comments"] as FindingsTab[]).map((key) => {
          const label = key === "radar" ? "Risk Radar"
            : key === "firewall" ? "Firewall"
            : key === "ask" ? "Ask BriefReady"
            : key === "quality" ? "QA"
            : key === "changes" ? "Changes"
            : key.charAt(0).toUpperCase() + key.slice(1);
          return (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              aria-label={label}
              className={`rounded-lg px-1 py-1.5 text-center text-[10.5px] font-semibold capitalize leading-none transition ${
                tab === key ? "bg-indigo-50 text-indigo-700" : "text-slate-500 hover:bg-slate-50"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {tab === "radar" && (
          <div className="animate-in space-y-4">
            <div className="space-y-3">
              {RADAR_LABELS.map(({ key, label, hint }) => (
                <div key={key} title={hint}>
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <span className="text-slate-600">{label}</span>
                    <span className="font-semibold text-ink">{radar[key]}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full ${radar[key] >= 70 ? "bg-emerald-400" : radar[key] >= 40 ? "bg-amber-400" : "bg-rose-400"}`}
                      style={{ width: `${radar[key]}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {Object.entries(grouped).map(([dimension, items]) => (
              <div key={dimension} className="border-t border-line pt-3">
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  {DIMENSION_LABELS[dimension] || dimension} · {items.length}
                </p>
                <div className="space-y-2.5">
                  {items.map((finding) => (
                    <div key={finding.id} className="rounded-xl border border-line p-2.5">
                      <button
                        onClick={() => setExpanded(expanded === finding.id ? null : finding.id)}
                        className="flex w-full items-start gap-2 text-left"
                      >
                        <CircleAlert
                          size={13}
                          className={`mt-0.5 shrink-0 ${finding.severity === "high" ? "text-rose-500" : "text-amber-500"}`}
                        />
                        <span className="min-w-0 flex-1 text-[11.5px] font-medium leading-snug text-slate-700">
                          {finding.issue}
                        </span>
                        <span className={`rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                          finding.severity === "high" ? "bg-rose-50 text-rose-600" : "bg-amber-50 text-amber-600"
                        }`}>
                          {finding.severity}
                        </span>
                        {expanded === finding.id ? <ChevronDown size={12} className="text-slate-400" /> : <ChevronRight size={12} className="text-slate-400" />}
                      </button>
                      {expanded === finding.id && (
                        <div className="mt-2 space-y-1.5 rounded-lg bg-slate-50 p-2.5 text-[10.5px] leading-relaxed text-slate-600">
                          <p><span className="font-semibold">Why it matters: </span>{finding.why_it_matters}</p>
                          <p><span className="font-semibold">What could go wrong: </span>{finding.what_could_go_wrong}</p>
                          <p><span className="font-semibold">Ask the client: </span>{finding.clarification_question}</p>
                          {finding.evidence[0] && (
                            <p className="italic text-slate-400">“{finding.evidence[0].quote}”</p>
                          )}
                          <p className="text-[9.5px] text-slate-400">
                            Source: {(finding.source_kind || "ai_interpretation").replace(/_/g, " ")}
                            {finding.requires_human_review ? " · human review required" : ""}
                          </p>
                          <button
                            onClick={() => onFeedback("finding_incorrect", finding.id, finding.issue)}
                            className="flex items-center gap-1 text-[9.5px] text-slate-400 hover:text-rose-600"
                          >
                            <Flag size={10} /> Report incorrect finding
                          </button>
                          <div className="flex gap-1.5 pt-1">
                            <input
                              value={dismissNote[finding.id] || ""}
                              onChange={(e) => setDismissNote({ ...dismissNote, [finding.id]: e.target.value })}
                              placeholder="Dismiss note..."
                              className="h-6 min-w-0 flex-1 rounded border border-line px-1.5 text-[10px] outline-none"
                            />
                            <button
                              onClick={() => onDismiss(finding.id, dismissNote[finding.id] || "Reviewed")}
                              className="rounded bg-slate-200 px-2 text-[9.5px] font-medium text-slate-600 hover:bg-slate-300"
                            >
                              Dismiss
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {visibleFindings.length === 0 && <p className="text-[11px] text-slate-400">No findings yet.</p>}
          </div>
        )}

        {tab === "firewall" && (
          <div className="animate-in space-y-4" data-testid="firewall-panel">
            <p className="text-[10px] leading-relaxed text-slate-400">
              Assumption firewall: confirmed scope is separated from unclear, missing and AI-suggested items.
              Only confirmed requirements appear in acceptance criteria and the deliverables checklist.
            </p>
            {[
              ["confirmed", "Confirmed scope (evidence-backed)"],
              ["unclear", "Unclear / conflicting"],
              ["missing", "Missing decisions"],
            ].map(([status, label]) => {
              const items = requirements.filter((r) => r.status === status);
              return (
                <div key={status}>
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    {label} · {items.length}
                  </p>
                  {items.length === 0 ? (
                    <p className="text-[10px] text-slate-400">None.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {items.map((req) => (
                        <div key={req.id} className="rounded-lg border border-line p-2">
                          <p className="text-[10.5px] font-medium text-slate-700">{req.statement}</p>
                          <p className="mt-0.5 text-[9px] text-slate-400">
                            {req.evidence_status.replace(/_/g, " ")}
                            {req.quote ? ` · “${req.quote}”` : " · no source quote"}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Acceptance criteria (confirmed only) ·{" "}
                {requirements.filter((r) => r.status === "confirmed" && !r.conflict_flag).length}
              </p>
              <ul className="space-y-1 text-[10.5px] text-slate-600">
                {requirements
                  .filter((r) => r.status === "confirmed" && !r.conflict_flag)
                  .map((req) => (
                    <li key={`ac-${req.id}`} className="rounded-lg bg-emerald-50/50 px-2 py-1">
                      {req.statement}
                    </li>
                  ))}
              </ul>
            </div>
          </div>
        )}

        {tab === "conflicts" && (
          <div className="animate-in">
            <ConflictView findings={findings} onAskClient={onAskClient} />
          </div>
        )}

        {tab === "dependencies" && (
          <div className="animate-in">
            <DependencyView dependencies={dependencies} />
          </div>
        )}

        {tab === "questions" && (
          <div className="animate-in space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[10px] text-slate-400">
                {loopQuestions.length > 0
                  ? `${loopQuestions.length} tailored questions · 5 per batch`
                  : "Grouped by priority"}
              </p>
              <button
                onClick={copyQuestions}
                className="flex h-7 items-center gap-1.5 rounded-lg border border-line px-2.5 text-[10px] font-medium text-slate-600 hover:border-indigo-200 hover:text-indigo-600"
              >
                <Copy size={11} /> Copy all questions
              </button>
            </div>
            {loopQuestions.length > 0 ? (
              <>
                <div className="flex flex-wrap items-center gap-1">
                  {Array.from({ length: totalQBatches }, (_, i) => i + 1).map((b) => {
                    const start = (b - 1) * 5 + 1;
                    const end = Math.min(activeQuestions.length, b * 5);
                    return (
                      <button
                        key={b}
                        type="button"
                        onClick={() => {
                          setShowAllQuestions(false);
                          setQuestionBatch(b);
                        }}
                        className={`rounded-md px-2 py-1 text-[9.5px] font-semibold transition ${
                          !showAllQuestions && questionBatch === b
                            ? "bg-indigo-600 text-white"
                            : "bg-slate-100 text-slate-600 hover:bg-indigo-50"
                        }`}
                      >
                        Q{start}–{end}{b === 1 ? " *" : ""}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setShowAllQuestions((v) => !v)}
                    className={`rounded-md px-2 py-1 text-[9.5px] font-semibold transition ${
                      showAllQuestions ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-indigo-50"
                    }`}
                  >
                    All ({activeQuestions.length})
                  </button>
                </div>
                <div className="space-y-2.5">
                  {(showAllQuestions
                    ? activeQuestions
                    : activeQuestions.slice((questionBatch - 1) * 5, questionBatch * 5)
                  ).map((question, idx) => {
                    const pos = question.position || (showAllQuestions ? idx + 1 : (questionBatch - 1) * 5 + idx + 1);
                    const prio = PRIORITY[question.priority as keyof typeof PRIORITY] || PRIORITY.planning;
                    return (
                      <div key={question.id} className="rounded-xl border border-line p-3">
                        <div className="flex items-start gap-2">
                          <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white ${prio.dot}`}>
                            {pos}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="mb-1 flex flex-wrap items-center gap-1">
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-wide text-slate-500">
                                {(question.category || "scope").replace(/_/g, " ")}
                              </span>
                              {question.source === "llm" && (
                                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[8.5px] font-semibold text-emerald-700">
                                  Gemini AI
                                </span>
                              )}
                              {question.required && (
                                <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[8.5px] font-semibold text-rose-600">
                                  Required
                                </span>
                              )}
                            </div>
                            <p className="text-[12px] font-semibold leading-snug text-slate-700">{question.text}</p>
                            {question.rationale && (
                              <p className="mt-1 text-[10px] leading-relaxed text-slate-500">{question.rationale}</p>
                            )}
                            {question.options && question.options.length > 0 && (
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {question.options.map((opt) => (
                                  <button
                                    key={opt}
                                    type="button"
                                    onClick={() => setAnswers({ ...answers, [question.id]: opt })}
                                    className="rounded-full border border-indigo-100 bg-indigo-50/50 px-2 py-0.5 text-[9.5px] text-indigo-700 hover:bg-indigo-100"
                                  >
                                    {opt}
                                  </button>
                                ))}
                              </div>
                            )}
                            {question.resolved && (
                              <span className="mt-1 inline-block rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] text-emerald-700">
                                ✓ Resolved
                              </span>
                            )}
                            <div className="mt-2 flex items-center gap-1.5">
                              <input
                                value={answers[question.id] ?? question.answer ?? ""}
                                onChange={(e) => setAnswers({ ...answers, [question.id]: e.target.value })}
                                placeholder="Type an answer..."
                                className="h-7 min-w-0 flex-1 rounded-md border border-line px-2 text-[10.5px] outline-none focus:border-indigo-300"
                              />
                              <button
                                onClick={() => onAnswer(question.id, answers[question.id] ?? "")}
                                className="rounded-md bg-indigo-50 p-1.5 text-indigo-600 hover:bg-indigo-100"
                                title="Save answer"
                                aria-label="Save answer"
                              >
                                <Send size={12} />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              (["blocking", "planning", "refinement"] as const).map((priority) => {
                const items = questions.filter((q) => q.priority === priority);
                if (items.length === 0) return null;
                return (
                  <div key={priority}>
                    <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      {PRIORITY[priority].label} · {items.length}
                    </p>
                    <div className="space-y-2.5">
                      {items.map((question) => (
                        <div key={question.id} className="rounded-xl border border-line p-3">
                          <div className="flex items-start gap-2">
                            <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${PRIORITY[priority].dot}`} />
                            <div className="min-w-0 flex-1">
                              <p className="text-[12px] font-semibold leading-snug text-slate-700">{question.text}</p>
                              {question.resolved && (
                                <span className="mt-1 inline-block rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] text-emerald-700">
                                  ✓ Resolved
                                </span>
                              )}
                              {question.evidence[0] && (
                                <p className="mt-2 rounded-md bg-slate-50 px-2 py-1.5 text-[10px] italic leading-relaxed text-slate-400">
                                  “{question.evidence[0].quote}”
                                </p>
                              )}
                              <div className="mt-2 flex items-center gap-1.5">
                                <input
                                  value={answers[question.id] ?? question.answer ?? ""}
                                  onChange={(e) => setAnswers({ ...answers, [question.id]: e.target.value })}
                                  placeholder="Type an answer..."
                                  className="h-7 min-w-0 flex-1 rounded-md border border-line px-2 text-[10.5px] outline-none focus:border-indigo-300"
                                />
                                <button
                                  onClick={() => onAnswer(question.id, answers[question.id] ?? "")}
                                  className="rounded-md bg-indigo-50 p-1.5 text-indigo-600 hover:bg-indigo-100"
                                  title="Save answer"
                                  aria-label="Save answer"
                                >
                                  <Send size={12} />
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
            {activeQuestions.length === 0 && <p className="py-6 text-center text-[11px] text-slate-400">No questions yet.</p>}
          </div>
        )}

        {tab === "ask" && <AskPanel requestId={requestId} hasAnalysis={hasAnalysis} onFeedback={onFeedback} />}

        {tab === "quality" && (
          <div className="animate-in space-y-3">
            {qualityReport ? (
              <>
                <div className={`rounded-xl border p-3 ${qualityReport.passed ? "border-emerald-100 bg-emerald-50" : "border-rose-100 bg-rose-50"}`}>
                  <p className="text-[11.5px] font-semibold text-ink">
                    {qualityReport.passed ? "Output quality gate passed" : "Output needs human review"}
                  </p>
                  <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                    {qualityReport.checks_passed}/{qualityReport.checks_total} transparent checks passed. {qualityReport.ratio_meaning}
                  </p>
                  <p className="mt-1 text-[9.5px] text-slate-400">
                    Validation mode: {validationMode || "deterministic_overlap"} · evaluator: {qualityReport.evaluator}
                  </p>
                </div>
                {qualityReport.failures.length > 0 ? (
                  <div className="space-y-2">
                    {qualityReport.failures.slice(0, 12).map((failure, index) => (
                      <div key={`${failure.dimension}-${index}`} className="rounded-lg border border-line p-2">
                        <p className="text-[10.5px] font-semibold text-slate-600">{failure.label}</p>
                        <p className="mt-0.5 text-[10px] leading-relaxed text-slate-500">{failure.message}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10.5px] text-slate-400">No quality failures recorded.</p>
                )}
              </>
            ) : (
              <p className="text-[10.5px] text-slate-400">Run an analysis to see quality checks.</p>
            )}
            <div className="border-t border-line pt-3">
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Report a poor result</p>
              <select
                value={feedbackCategory}
                onChange={(event) => setFeedbackCategory(event.target.value)}
                aria-label="Feedback category"
                className="h-8 w-full rounded-lg border border-line bg-white px-2 text-[10.5px] outline-none"
              >
                <option value="requirement_missing">Requirement is missing</option>
                <option value="evidence_incorrect">Evidence is incorrect</option>
                <option value="question_irrelevant">Question is irrelevant</option>
                <option value="risk_exaggerated">Risk is exaggerated</option>
                <option value="classification_incorrect">Project classification is incorrect</option>
                <option value="brief_incomplete">Brief is incomplete</option>
              </select>
              <textarea
                value={feedbackNote}
                onChange={(event) => setFeedbackNote(event.target.value)}
                placeholder="What should be corrected? (optional)"
                aria-label="Feedback correction"
                rows={2}
                className="mt-1.5 w-full rounded-lg border border-line px-2 py-1.5 text-[10.5px] outline-none"
              />
              <button
                onClick={() => {
                  onFeedback(feedbackCategory, "", feedbackNote.trim());
                  setFeedbackNote("");
                  setFeedbackSent(true);
                  window.setTimeout(() => setFeedbackSent(false), 2200);
                }}
                className="mt-1.5 flex h-7 items-center gap-1 rounded-lg bg-indigo-50 px-2.5 text-[10px] font-medium text-indigo-700 hover:bg-indigo-100"
              >
                <Flag size={11} /> {feedbackSent ? "Feedback saved" : "Submit feedback"}
              </button>
              <p className="mt-1.5 text-[9px] leading-relaxed text-slate-400">
                Feedback is reviewed before it can enter evaluation fixtures. It never changes approved scope automatically.
              </p>
            </div>
          </div>
        )}

        {tab === "changes" && (
          <div className="animate-in space-y-3">
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-2.5 text-[10px] leading-relaxed text-slate-600">
              Modification requests are stored as proposals. They never overwrite an approved brief.
            </div>
            <div className="rounded-xl border border-line p-2.5">
              <p className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Compare brief versions
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] normal-case text-slate-500">side by side</span>
              </p>
              <BriefVersionCompare requestId={requestId} />
            </div>
            <div className="rounded-xl border border-line p-2.5">
              <p className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Add client reply
              </p>
              <textarea
                value={replyDraft}
                onChange={(event) => setReplyDraft(event.target.value)}
                rows={2}
                placeholder="Paste the client's new message here..."
                aria-label="Client reply text"
                className="w-full rounded-lg border border-line px-2 py-1.5 text-[10.5px] outline-none"
              />
              <button
                onClick={() => {
                  if (!replyDraft.trim() || !onAddClientReply) return;
                  onAddClientReply(replyDraft.trim());
                  setReplyDraft("");
                }}
                disabled={!onAddClientReply}
                className="mt-1.5 h-7 rounded-lg bg-emerald-50 px-2.5 text-[10px] font-medium text-emerald-700 hover:bg-emerald-100"
              >
                Add client reply
              </button>
              {clientReplies.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Client replies</p>
                  {clientReplies.map((reply) => (
                    <div key={reply.id} className="rounded-lg border border-line bg-slate-50/70 p-2">
                      <p className="text-[10px] leading-relaxed text-slate-700">{reply.original_text}</p>
                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        <p className="text-[8.5px] text-slate-400">
                          {new Date(reply.created_at).toLocaleString()} · analyzed
                          {reply.analysis_id !== null ? "" : " (not yet analyzed)"}
                        </p>
                        {reply.analysis_id && onCompareReply && (
                          <button
                            type="button"
                            onClick={() => onCompareReply(reply.analysis_id!)}
                            className="shrink-0 rounded bg-indigo-50 px-2 py-0.5 text-[9px] font-semibold text-indigo-700 hover:bg-indigo-100"
                          >
                            Compare with brief
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {scopeChanges.length > 0 && (
              <div className="rounded-xl border border-indigo-100 bg-white p-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-indigo-700">
                    Scope changes · {scopeChanges.length}
                  </p>
                  <div className="flex flex-wrap gap-1 text-[8.5px] font-semibold">
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
                      +{scopeChanges.filter((c) => c.change_type === "added").length} added
                    </span>
                    <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700">
                      −{scopeChanges.filter((c) => c.change_type === "removed").length} removed
                    </span>
                    <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-700">
                      ~{scopeChanges.filter((c) => c.change_type === "modified").length} modified
                    </span>
                  </div>
                </div>
                {scopeChanges.map((sc) => (
                  <div key={sc.id} className="rounded-lg border border-line bg-slate-50/40 p-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className={`rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                        sc.change_type === "added" ? "bg-emerald-100 text-emerald-800"
                          : sc.change_type === "removed" ? "bg-rose-100 text-rose-800"
                          : sc.change_type === "modified" ? "bg-amber-100 text-amber-800"
                          : sc.change_type === "conflict" ? "bg-rose-100 text-rose-700"
                          : "bg-slate-200 text-slate-700"
                      }`}>
                        {sc.change_type.replace(/_/g, " ")}
                      </span>
                      <span className={`rounded px-1.5 py-0.5 text-[8.5px] font-semibold ${
                        sc.status === "approved" ? "bg-emerald-50 text-emerald-700"
                          : sc.status === "rejected" ? "bg-rose-50 text-rose-600"
                          : "bg-amber-50 text-amber-700"
                      }`}>
                        {sc.status}
                      </span>
                    </div>
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      <div className="rounded bg-rose-50/60 p-1.5">
                        <p className="text-[8px] font-semibold uppercase text-rose-500">Before</p>
                        <p className="text-[9.5px] text-slate-700">{sc.old_statement || "—"}</p>
                        {sc.old_quote && <p className="mt-0.5 text-[8.5px] italic text-slate-500">“{sc.old_quote}”</p>}
                      </div>
                      <div className="rounded bg-emerald-50/60 p-1.5">
                        <p className="text-[8px] font-semibold uppercase text-emerald-600">After</p>
                        <p className="text-[9.5px] text-slate-700">{sc.new_statement || "—"}</p>
                        {sc.new_quote && <p className="mt-0.5 text-[8.5px] italic text-slate-500">“{sc.new_quote}”</p>}
                      </div>
                    </div>
                    {sc.explanation && <p className="text-[9px] text-slate-500">{sc.explanation}</p>}
                    {sc.status === "pending" && onReviewScopeChange && (
                      <div className="flex items-center gap-1 pt-0.5">
                        <input
                          value={scopeChangeNotes[sc.id] ?? ""}
                          onChange={(e) => setScopeChangeNotes({ ...scopeChangeNotes, [sc.id]: e.target.value })}
                          placeholder="Review note..."
                          className="h-6 min-w-0 flex-1 rounded border border-line bg-white px-1.5 text-[9.5px] outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => onReviewScopeChange(sc.id, "approved", scopeChangeNotes[sc.id] ?? "")}
                          className="rounded bg-emerald-600 px-2 py-1 text-[9px] font-semibold text-white hover:bg-emerald-700"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => onReviewScopeChange(sc.id, "rejected", scopeChangeNotes[sc.id] ?? "")}
                          className="rounded bg-rose-50 px-2 py-1 text-[9px] font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                    {sc.reviewed_by && (
                      <p className="text-[8.5px] text-slate-400">
                        Reviewed by {sc.reviewed_by}{sc.review_note ? ` · ${sc.review_note}` : ""}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
            <div className="rounded-xl border border-line p-2.5">
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Record a change request</p>
              <textarea
                value={changeDraft}
                onChange={(event) => setChangeDraft(event.target.value)}
                rows={2}
                placeholder="e.g. Please add offline access to the mobile app."
                aria-label="Proposed change text"
                className="w-full rounded-lg border border-line px-2 py-1.5 text-[10.5px] outline-none"
              />
              <button
                onClick={() => {
                  if (!changeDraft.trim()) return;
                  onAddChange(changeDraft.trim());
                  setChangeDraft("");
                }}
                className="mt-1.5 h-7 rounded-lg bg-indigo-50 px-2.5 text-[10px] font-medium text-indigo-700 hover:bg-indigo-100"
              >
                Save as proposed change
              </button>
            </div>

            {proposedChanges.length === 0 ? (
              <p className="py-4 text-center text-[10.5px] text-slate-400">No proposed changes recorded.</p>
            ) : proposedChanges.map((change) => (
              <div key={change.id} className="rounded-xl border border-line p-2.5">
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 flex-1 text-[11px] leading-relaxed text-slate-700">{change.source_text}</p>
                  <span className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                    change.status === "accepted" ? "bg-emerald-50 text-emerald-700"
                      : change.status === "rejected" ? "bg-rose-50 text-rose-600"
                      : "bg-amber-50 text-amber-700"
                  }`}>
                    {change.status}
                  </span>
                </div>
                {change.reviewed && (
                  <p className="mt-1 text-[9.5px] text-slate-400">
                    Reviewed · {change.review_note || "No review note"}
                  </p>
                )}
                <div className="mt-2 flex items-center gap-1.5">
                  <input
                    value={changeNotes[change.id] ?? ""}
                    onChange={(event) => setChangeNotes({ ...changeNotes, [change.id]: event.target.value })}
                    placeholder="Review note..."
                    aria-label={`Review note for ${change.id}`}
                    className="h-6 min-w-0 flex-1 rounded border border-line px-1.5 text-[10px] outline-none"
                  />
                  <button
                    onClick={() => onReviewChange(change.id, "accepted", changeNotes[change.id] ?? "")}
                    className="rounded bg-emerald-50 px-1.5 py-1 text-[9px] font-medium text-emerald-700 hover:bg-emerald-100"
                  >
                    Accept
                  </button>
                  <button
                    onClick={() => onReviewChange(change.id, "rejected", changeNotes[change.id] ?? "")}
                    className="rounded bg-rose-50 px-1.5 py-1 text-[9px] font-medium text-rose-600 hover:bg-rose-100"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}

            <div className="border-t border-line pt-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Scope ledger</p>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] text-slate-500">
                  {ledger?.summary.entry_count ?? 0} entries
                </span>
              </div>
              {ledger?.entries.length ? (
                <div className="space-y-1.5">
                  {ledger.entries.map((entry, index) => {
                    const isScopeChange = entry.kind === "scope_change";
                    return (
                      <div
                        key={`${entry.kind}-${index}`}
                        className={`rounded-lg border p-2 ${
                          isScopeChange ? "border-indigo-100 bg-indigo-5" : "border-line bg-slate-50/70"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            {isScopeChange && (
                              <span className="shrink-0 rounded px-1 py-0.5 text-[8.5px] font-semibold bg-indigo-100 text-indigo-700">
                                Scope change
                              </span>
                            )}
                            <p className="text-[10.5px] font-semibold text-slate-700">{entry.title}</p>
                          </div>
                          <span className={`shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-semibold ${
                            entry.status === "approved" || entry.status === "accepted"
                              ? "bg-emerald-50 text-emerald-700"
                                : entry.status === "rejected" ? "bg-rose-50 text-rose-600"
                                : entry.status === "pending" ? "bg-amber-50 text-amber-700"
                                : "bg-slate-100 text-slate-500"
                          }`}>
                            {entry.status}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[9.5px] leading-relaxed text-slate-500">{entry.summary}</p>
                        {isScopeChange && entry.change_type && (
                          <div className="mt-1 space-y-1">
                            <p className="text-[9px] font-semibold text-slate-600">
                              {entry.change_type.charAt(0).toUpperCase() + entry.change_type.slice(1)}
                            </p>
                            {entry.old_statement && (
                              <p className="text-[9px] text-slate-400 line-through">
                                Before: “{entry.old_statement}”
                              </p>
                            )}
                            {entry.new_statement && (
                              <p className="text-[9px] text-slate-700">
                                After: “{entry.new_statement}”
                              </p>
                            )}
                          </div>
                        )}
                        <p className="mt-1 text-[8.5px] text-slate-400">
                          {new Date(entry.timestamp).toLocaleString()} · {entry.kind.replace(/_/g, " ")}
                          {entry.applied_to_brief === false ? " · not applied to brief" : ""}
                          {entry.requires_manual_brief_update ? " · manual update required" : ""}
                        </p>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="py-3 text-center text-[10px] text-slate-400">No scope ledger entries yet.</p>
              )}
              {ledger?.summary.note && (
                <p className="mt-2 text-[9px] leading-relaxed text-slate-400">{ledger.summary.note}</p>
              )}
            </div>
          </div>
        )}

        {tab === "comments" && (
          <div className="animate-in space-y-4">
            {comments.map((comment) => (
              <div key={comment.id} className="flex gap-2.5">
                <Avatar name={comment.author} size={28} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[11.5px] font-semibold text-ink">{comment.author}</span>
                    <span className="text-[9.5px] text-slate-400">
                      {new Date(comment.created_at).toLocaleString([], {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  <span className="mt-0.5 block h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  <p className="mt-1 text-[11.5px] leading-relaxed text-slate-600">{comment.body}</p>
                </div>
              </div>
            ))}
            {comments.length === 0 && (
              <div className="rounded-xl border border-dashed border-line py-8 text-center">
                <MessageSquareText size={20} className="mx-auto mb-2 text-slate-300" />
                <p className="text-[11px] text-slate-400">Start the review conversation.</p>
              </div>
            )}
          </div>
        )}
      </div>

      {tab === "comments" && (
        <div className="border-t border-line p-3">
          <div className="rounded-xl border border-line bg-slate-50/70 p-2">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && draft.trim()) {
                  onAddComment(draft.trim());
                  setDraft("");
                }
              }}
              placeholder="Write something..."
              className="w-full bg-transparent px-1.5 py-1 text-[11.5px] outline-none placeholder:text-slate-400"
            />
            <div className="mt-1 flex items-center justify-between pl-1.5">
              <span className="text-[9px] text-slate-400">Enter to send</span>
              <button
                onClick={() => {
                  if (draft.trim()) {
                    onAddComment(draft.trim());
                    setDraft("");
                  }
                }}
                className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500 text-white hover:bg-indigo-600"
                aria-label="Send comment"
              >
                <Send size={13} />
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
