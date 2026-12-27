"use client";

import { useEffect, useState } from "react";
import { BriefVersionCompare } from "./BriefVersionCompare";
import {
  ChevronDown, ChevronRight, CircleAlert, Copy, Flag, MessageSquareText,
  Send, Sparkles, X,
} from "lucide-react";
import type { Analysis, Comment, Dependency, Finding, ProposedChange, QualityReport, Question, Radar, RadarExplanation, Requirement, ScopeLedger } from "@/lib/types";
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
  language,
  onFeedback,
  findings,
  questions,
  dependencies,
  radar,
  radarExplanation,
  comments,
  proposedChanges,
  ledger,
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
  language?: Analysis["language"];
  onFeedback: (category: string, targetId: string, note: string) => void;
  findings: Finding[];
  questions: Question[];
  dependencies: Dependency[];
  radar: Radar;
  radarExplanation?: RadarExplanation;
  comments: Comment[];
  proposedChanges: ProposedChange[];
  ledger: ScopeLedger | null;
  onAnswer: (questionId: string, answer: string) => Promise<boolean | void> | boolean | void;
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
  const [pendingAnswerId, setPendingAnswerId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [dismissNote, setDismissNote] = useState<Record<string, string>>({});
  const [feedbackCategory, setFeedbackCategory] = useState("requirement_missing");
  const [feedbackNote, setFeedbackNote] = useState("");
  const [feedbackSent, setFeedbackSent] = useState(false);
  const [changeDraft, setChangeDraft] = useState("");
  const [changeNotes, setChangeNotes] = useState<Record<string, string>>({});

  useEffect(() => {
    if (focus) setTab(focus.tab);
  }, [focus]);

  if (!visible) return null;

  const visibleFindings = findings.filter((f) => !dismissedIds.includes(f.id));
  const grouped = visibleFindings.reduce<Record<string, Finding[]>>((acc, finding) => {
    (acc[finding.dimension] ||= []).push(finding);
    return acc;
  }, {});

  const activeFindings = visibleFindings.filter((finding) => !finding.resolved);
  const resolvedCount = visibleFindings.length - activeFindings.length;

  const copyQuestions = () => {
    const copyable = questions.filter(
      (q) => q.status !== "retired" && q.follow_up_state !== "retired" && q.follow_up_state !== "parent_retired",
    );
    const text = copyable
      .map((q, index) => `${index + 1}. [${(q.priority || "planning").toUpperCase()}] ${q.text}`)
      .join("\n");
    navigator.clipboard?.writeText(text);
  };

  const submitAnswer = async (questionId: string) => {
    if (pendingAnswerId) return;
    const question = questions.find((item) => item.id === questionId);
    const value = (answers[questionId] ?? question?.answer ?? "").trim();
    if (!value) return;
    setPendingAnswerId(questionId);
    try {
      const result = await onAnswer(questionId, value);
      if (result !== false) {
        // Drop the local draft so the input mirrors the server answer again.
        setAnswers((current) => {
          const next = { ...current };
          delete next[questionId];
          return next;
        });
      }
    } catch {
      // The parent surfaces the save error; keep the draft for a retry.
    } finally {
      setPendingAnswerId(null);
    }
  };

  return (
    <aside className="fixed bottom-3 right-3 top-[112px] z-30 flex w-[320px] max-w-[calc(100vw-24px)] shrink-0 flex-col overflow-hidden rounded-card border border-line bg-white shadow-xl xl:static xl:z-auto xl:max-w-none xl:shadow-card">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3.5">
        <Sparkles size={15} className="text-indigo-500" />
        <h2 className="text-[14px] font-bold text-ink">Findings</h2>
        <span
          data-testid="findings-count"
          title={resolvedCount > 0 ? `${activeFindings.length} active · ${resolvedCount} resolved` : "Active findings"}
          className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500"
        >
          {activeFindings.length}
          {resolvedCount > 0 ? ` · ${resolvedCount} resolved` : ""}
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
            <div className="space-y-3" data-testid="risk-radar-explained">
              {radarExplanation && (
                <p className="text-[9.5px] text-slate-400" data-testid="radar-formula-version">
                  Deterministic formula {radarExplanation.formula_version}
                  {radarExplanation.generated_by ? ` (${radarExplanation.generated_by})` : ""} · why each score changed is shown below.
                </p>
              )}
              {RADAR_LABELS.map(({ key, label, hint }) => {
                const dimensions = Array.isArray(radarExplanation?.dimensions) ? radarExplanation.dimensions : [];
                const detail = dimensions.find((dimension) => dimension.key === key);
                const score = typeof radar[key] === "number" ? radar[key] : 0;
                return (
                  <div key={key} title={hint} data-testid={`radar-dimension-${key}`} data-radar-score={score}>
                    <div className="mb-1 flex items-center justify-between text-[11px]">
                      <span className="text-slate-600">{label}</span>
                      <span className="font-semibold text-ink" data-testid={`radar-score-${key}`}>{score}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full ${score >= 70 ? "bg-emerald-400" : score >= 40 ? "bg-amber-400" : "bg-rose-400"}`}
                        style={{ width: `${Math.max(0, Math.min(100, score))}%` }}
                      />
                    </div>
                    {detail && (
                      <>
                        {detail.formula && (
                          <p
                            className="mt-1 break-words text-[9px] leading-relaxed text-slate-400"
                            data-testid={`radar-formula-${key}`}
                          >
                            Formula: {detail.formula}
                          </p>
                        )}
                        <ul className="mt-1 space-y-0.5 text-[9.5px] leading-relaxed text-slate-500">
                          {(detail.why || []).map((reason, index) => (
                            <li key={`${key}-why-${index}`} data-testid={`radar-why-${key}-${index}`}>
                              • {reason}
                            </li>
                          ))}
                          {detail.applied_cap && (
                            <li className="text-amber-600" data-testid={`radar-cap-${key}`}>
                              Cap applied at {detail.applied_cap.cap}: {detail.applied_cap.reason}
                            </li>
                          )}
                          {typeof detail.resolved_finding_count === "number" && detail.resolved_finding_count > 0 && (
                            <li className="text-emerald-600" data-testid={`radar-resolved-${key}`}>
                              {detail.resolved_finding_count} resolved finding
                              {detail.resolved_finding_count === 1 ? "" : "s"} excluded from this score.
                            </li>
                          )}
                        </ul>
                      </>
                    )}
                  </div>
                );
              })}
              {radarExplanation?.recommended_actions?.length ? (
                <div
                  className="rounded-lg border border-indigo-100 bg-indigo-50/50 p-2.5"
                  data-testid="radar-recommended-actions"
                >
                  <p className="mb-1 text-[10px] font-semibold text-indigo-700">Recommended actions</p>
                  <ul className="space-y-1 text-[10px] leading-relaxed text-slate-600">
                    {radarExplanation.recommended_actions.map((action, index) => (
                      <li key={`radar-action-${index}`}>• {action}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>

            {Object.entries(grouped).map(([dimension, items]) => (
              <div key={dimension} className="border-t border-line pt-3">
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  {DIMENSION_LABELS[dimension] || dimension} · {items.length}
                </p>
                <div className="space-y-2.5">
                  {items.map((finding) => (
                    <div
                      key={finding.id}
                      data-testid={`finding-${finding.id}`}
                      data-finding-resolved={finding.resolved ? "true" : "false"}
                      className={`rounded-xl border p-2.5 ${finding.resolved ? "border-emerald-100 bg-emerald-50/30" : "border-line"}`}
                    >
                      <button
                        onClick={() => setExpanded(expanded === finding.id ? null : finding.id)}
                        className="flex w-full items-start gap-2 text-left"
                      >
                        <CircleAlert
                          size={13}
                          className={`mt-0.5 shrink-0 ${
                            finding.resolved ? "text-emerald-500" : finding.severity === "high" ? "text-rose-500" : "text-amber-500"
                          }`}
                        />
                        <span className="min-w-0 flex-1 text-[11.5px] font-medium leading-snug text-slate-700">
                          {finding.issue}
                        </span>
                        {finding.resolved ? (
                          <span className="shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700">
                            ✓ Resolved
                          </span>
                        ) : (
                          <span className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                            finding.severity === "high" ? "bg-rose-50 text-rose-600" : "bg-amber-50 text-amber-600"
                          }`}>
                            {finding.severity}
                          </span>
                        )}
                        {expanded === finding.id ? <ChevronDown size={12} className="text-slate-400" /> : <ChevronRight size={12} className="text-slate-400" />}
                      </button>
                      {expanded === finding.id && (
                        <div className="mt-2 space-y-1.5 rounded-lg bg-slate-50 p-2.5 text-[10.5px] leading-relaxed text-slate-600">
                          {finding.resolved && (
                            <p className="rounded-md border border-emerald-100 bg-emerald-50 px-2 py-1.5 text-emerald-800">
                              <span className="font-semibold">Resolved by human answer: </span>
                              “{finding.resolution_answer || finding.resolution || "answered"}”
                              {finding.resolved_by ? ` · ${finding.resolved_by}` : ""}
                              {finding.resolved_at ? ` · ${new Date(finding.resolved_at).toLocaleString()}` : ""}
                            </p>
                          )}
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
                          {!finding.resolved && (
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
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {visibleFindings.length === 0 && <p className="text-[11px] text-slate-400">No findings yet.</p>}
            {visibleFindings.length > 0 && activeFindings.length === 0 && (
              <p className="text-[11px] text-emerald-600">All findings are resolved by human answers.</p>
            )}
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
              ["excluded", "Explicit exclusions (out of scope)"],
            ].map(([status, label]) => {
              const items = requirements.filter((r) =>
                status === "excluded"
                  ? Boolean(r.exclusion)
                  : r.status === status && !r.exclusion,
              );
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
                          <p className="font-medium text-slate-700">{req.statement}</p>
                          <p className="mt-0.5 text-[9px] text-slate-400">
                            {req.evidence_status.replace(/_/g, " ")}
                            {req.quote
                              ? ` · “${req.quote}”`
                              : req.human_answer
                                ? ` · human-approved answer: “${req.human_answer}”`
                                : " · no source quote"}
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
                {requirements.filter((r) => r.status === "confirmed" && !r.conflict_flag && !r.exclusion).length}
              </p>
              <ul className="space-y-1 text-[10.5px] text-slate-600">
                {requirements
                  .filter((r) => r.status === "confirmed" && !r.conflict_flag && !r.exclusion)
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
            <div className="flex items-center justify-between">
              <p className="text-[10px] text-slate-400">Grouped by priority</p>
              <button
                onClick={copyQuestions}
                className="flex h-7 items-center gap-1.5 rounded-lg border border-line px-2.5 text-[10px] font-medium text-slate-600 hover:border-indigo-200 hover:text-indigo-600"
              >
                <Copy size={11} /> Copy all questions
              </button>
            </div>
            {(["blocking", "planning", "refinement"] as const).map((priority) => {
              const items = questions.filter((q) => q.priority === priority);
              if (items.length === 0) return null;
              return (
                <div key={priority}>
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    {PRIORITY[priority].label} · {items.length}
                  </p>
                  <div className="space-y-2.5">
                    {items.map((question) => {
                      const retired =
                        question.status === "retired" ||
                        question.follow_up_state === "retired" ||
                        question.follow_up_state === "parent_retired";
                      const history = question.answer_history || [];
                      const parentQuestion = question.parent_question_id
                        ? questions.find((candidate) => candidate.id === question.parent_question_id)
                        : undefined;
                      const lineage = question.lineage;
                      const pending = pendingAnswerId === question.id;
                      const draftAnswer = answers[question.id] ?? question.answer ?? "";
                      const translatedQuestion = question.translated === true;
                      const englishFallback =
                        question.translated === false && Boolean(language?.code) && language?.code !== "en";
                      const translationLabel =
                        question.language === "hi"
                          ? "Translated (Hindi)"
                          : question.language === "mr"
                            ? "Translated (Marathi)"
                            : question.language === "hi_roman"
                              ? "Translated (Romanised Hindi)"
                              : "Translated";
                      return (
                        <div
                          key={question.id}
                          data-testid={`question-${question.id}`}
                          data-question-status={question.status || "open"}
                          data-question-follow-up-state={question.follow_up_state || ""}
                          data-question-retired={retired ? "true" : "false"}
                          className={`rounded-xl border p-3 ${retired ? "border-slate-200 bg-slate-50/70" : "border-line"}`}
                        >
                          <div className="flex items-start gap-2">
                            <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${retired ? "bg-slate-300" : PRIORITY[priority].dot}`} />
                            <div className="min-w-0 flex-1">
                              <p className={`text-[12px] font-semibold leading-snug ${retired ? "text-slate-500" : "text-slate-700"}`}>
                                {question.text}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-1">
                                {question.resolved && !retired && (
                                  <span
                                    className="inline-block rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] text-emerald-700"
                                    data-testid={`question-resolved-${question.id}`}
                                  >
                                    ✓ Resolved{question.answer_branch ? ` · ${question.answer_branch.toUpperCase()}` : ""}
                                  </span>
                                )}
                                {retired && (
                                  <span
                                    className="inline-block rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600"
                                    data-testid={`question-retired-badge-${question.id}`}
                                  >
                                    Retired
                                  </span>
                                )}
                                {question.parent_question_id && (
                                  <span
                                    className="inline-block rounded bg-indigo-50 px-1.5 py-0.5 text-[9px] text-indigo-700"
                                    data-testid={`question-lineage-badge-${question.id}`}
                                  >
                                    Follow-up
                                    {parentQuestion
                                      ? ` to: ${parentQuestion.text.slice(0, 48)}${parentQuestion.text.length > 48 ? "…" : ""}`
                                      : lineage?.triggered_by_question_id
                                        ? ` to question ${String(lineage.triggered_by_question_id)}`
                                        : ""}
                                  </span>
                                )}
                                {(question.follow_up_ids?.length || 0) > 0 && (
                                  <span className="inline-block rounded bg-violet-50 px-1.5 py-0.5 text-[9px] text-violet-700">
                                    {question.follow_up_ids?.length} follow-up{question.follow_up_ids?.length === 1 ? "" : "s"}
                                  </span>
                                )}
                                {history.length > 1 && (
                                  <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[9px] text-slate-500">
                                    {history.length} answer revisions
                                  </span>
                                )}
                                {translatedQuestion && (
                                  <span
                                    className="inline-block rounded bg-sky-50 px-1.5 py-0.5 text-[9px] font-semibold text-sky-700"
                                    data-testid={`question-language-badge-${question.id}`}
                                    title={question.translation_note || "Rendered from a vetted deterministic translation template."}
                                  >
                                    {translationLabel}
                                  </span>
                                )}
                                {englishFallback && (
                                  <span
                                    className="inline-block rounded bg-amber-50 px-1.5 py-0.5 text-[9px] font-semibold text-amber-800"
                                    data-testid={`question-language-badge-${question.id}`}
                                    title={question.translation_note || "No vetted translation template is available; shown in English."}
                                  >
                                    English fallback
                                  </span>
                                )}
                              </div>
                              {englishFallback && (
                                <p
                                  className="mt-1 text-[9.5px] leading-relaxed text-amber-800/80"
                                  data-testid={`question-fallback-note-${question.id}`}
                                >
                                  {question.translation_note ||
                                    "No vetted translation template is available; shown in English."}
                                </p>
                              )}
                              {retired && (
                                <p
                                  className="mt-1.5 rounded-md bg-slate-100 px-2 py-1.5 text-[10px] leading-relaxed text-slate-500"
                                  data-testid={`question-retired-reason-${question.id}`}
                                >
                                  Why retired:{" "}
                                  {question.retired_reason ||
                                    "This question is no longer applicable to the current scope."}
                                </p>
                              )}
                              {question.parent_question_id && (
                                <p
                                  className="mt-1 text-[9.5px] leading-relaxed text-slate-400"
                                  data-testid={`question-lineage-${question.id}`}
                                >
                                  {lineage?.triggered_by_answer
                                    ? `Triggered by answer “${String(lineage.triggered_by_answer)}”`
                                    : "Conditional follow-up"}
                                  {lineage?.reason ? `: ${String(lineage.reason)}` : ""}
                                  {lineage?.reactivated_at ? " (reactivated after parent was re-answered)" : ""}
                                </p>
                              )}
                              {question.evidence[0] && (
                                <p className="mt-2 rounded-md bg-slate-50 px-2 py-1.5 text-[10px] italic leading-relaxed text-slate-400">
                                  “{question.evidence[0].quote}”
                                </p>
                              )}
                              {retired && (
                                <p
                                  className="mt-2 text-[9.5px] text-slate-400"
                                  data-testid={`question-retired-note-${question.id}`}
                                >
                                  No answer is needed while retired. Enter a different answer to reopen it; retired questions stay visible for audit.
                                </p>
                              )}
                              <div className="mt-2 flex items-center gap-1.5">
                                <input
                                  value={draftAnswer}
                                  onChange={(e) => setAnswers({ ...answers, [question.id]: e.target.value })}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      void submitAnswer(question.id);
                                    }
                                  }}
                                  placeholder="Type an answer..."
                                  aria-label={`Answer for: ${question.text}`}
                                  disabled={pending}
                                  className="h-7 min-w-0 flex-1 rounded-md border border-line px-2 text-[10.5px] outline-none focus:border-indigo-300 disabled:bg-slate-50 disabled:text-slate-400"
                                />
                                <button
                                  onClick={() => void submitAnswer(question.id)}
                                  disabled={pending || !draftAnswer.trim()}
                                  className="rounded-md bg-indigo-50 p-1.5 text-indigo-600 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-40"
                                  title="Save answer"
                                  aria-label="Save answer"
                                >
                                  <Send size={12} />
                                </button>
                              </div>
                              {history.length > 0 && (
                                <p
                                  className="mt-1 text-[9px] text-slate-400"
                                  data-testid={`question-history-${question.id}`}
                                >
                                  Answer history:{" "}
                                  {history
                                    .map((entry) => `r${entry.revision} ${entry.classification || "answered"}${entry.outcome ? ` (${entry.outcome})` : ""}`)
                                    .join(" → ")}
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {questions.length === 0 && <p className="py-6 text-center text-[11px] text-slate-400">No questions yet.</p>}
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
                  {ledger.entries.map((entry, index) => (
                    <div key={`${entry.kind}-${index}`} className="rounded-lg border border-line bg-slate-50/70 p-2">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[10.5px] font-semibold text-slate-700">{entry.title}</p>
                        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-semibold ${
                          entry.status === "approved" || entry.status === "accepted"
                            ? "bg-emerald-50 text-emerald-700"
                            : entry.status === "rejected" ? "bg-rose-50 text-rose-600"
                            : "bg-slate-100 text-slate-500"
                        }`}>
                          {entry.status}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[9.5px] leading-relaxed text-slate-500">{entry.summary}</p>
                      <p className="mt-1 text-[8.5px] text-slate-400">
                        {new Date(entry.timestamp).toLocaleString()} · {entry.kind.replace(/_/g, " ")}
                        {entry.applied_to_brief === false ? " · not applied to brief" : ""}
                        {entry.requires_manual_brief_update ? " · manual update required" : ""}
                      </p>
                    </div>
                  ))}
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
