"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  RefreshCw,
  ThumbsDown,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Analysis, Feedback, Finding, Requirement } from "@/lib/types";
import { humanize } from "../helpers";
import { Badge, EmptyState, GuidedFooter, LoadingCard, Notice, SectionCard, StepScaffold, PRIMARY_BTN, QUIET_BTN, SECONDARY_BTN, type Tone } from "../ui";

const PAGE_SIZE = 6;

type Bucket = "confirmed" | "unclear" | "missing" | "excluded";

function quoteMatchesSource(source: string, start: number, end: number, quote: string): boolean {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > source.length || end <= start) return false;
  return source.slice(start, end) === quote;
}

function requirementSpans(req: Requirement, source: string): { spans: { start: number; end: number; quote: string }[]; problem: string } {
  const raw: { start: number; end: number; quote: string }[] = [];
  if (req.quote) raw.push({ start: req.start_char, end: req.end_char, quote: req.quote });
  for (const ev of req.evidence || []) {
    if (ev?.quote) raw.push({ start: ev.start, end: ev.end, quote: ev.quote });
  }
  const seen = new Set<string>();
  const valid: { start: number; end: number; quote: string }[] = [];
  for (const item of raw) {
    const key = `${item.start}:${item.end}:${item.quote}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (quoteMatchesSource(source, item.start, item.end, item.quote)) valid.push(item);
  }
  if (valid.length) return { spans: valid.sort((a, b) => a.start - b.start), problem: "" };
  if (req.quote) {
    const index = source.indexOf(req.quote);
    if (index >= 0) {
      return {
        spans: [{ start: index, end: index + req.quote.length, quote: req.quote }],
        problem: `Stored offsets (${req.start_char}–${req.end_char}) did not match the original text; located the exact quote by text search at ${index}–${index + req.quote.length}.`,
      };
    }
    return { spans: [], problem: "The stored quotation could not be matched to the unchanged original request." };
  }
  return { spans: [], problem: "No source quotation is attached to this item." };
}

function unverified(req: Requirement): boolean {
  if (req.status !== "confirmed") return false;
  if (req.conflict_flag) return true;
  if (req.quote_found === false) return true;
  if (req.evidence_status === "needs_confirmation" || req.evidence_status === "suggested_idea") return true;
  if (req.semantic_support === "unsupported" || req.semantic_support === "weak") return true;
  if (!req.quote && !(req.evidence || []).length) return true;
  return false;
}

function classify(req: Requirement): Bucket {
  if (req.exclusion || req.type === "exclusion") return "excluded";
  if (req.status === "missing") return "missing";
  if (req.status === "unclear") return "unclear";
  if (unverified(req)) return "unclear";
  return "confirmed";
}

function HighlightedSource({
  source,
  spans,
  onClose,
  problem,
  title,
}: {
  source: string;
  spans: { start: number; end: number; quote: string }[];
  onClose: () => void;
  problem: string;
  title: string;
}) {
  const ordered = [...spans].sort((a, b) => a.start - b.start);
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  ordered.forEach((span, index) => {
    if (span.start < cursor) return; // overlapping spans: first highlight wins
    if (span.start > cursor) parts.push(<span key={`text-${index}`}>{source.slice(cursor, span.start)}</span>);
    parts.push(
      <mark key={`mark-${index}`} className="rounded bg-amber-200 px-0.5 text-slate-900 ring-2 ring-amber-300/70">
        {source.slice(span.start, span.end)}
      </mark>,
    );
    cursor = span.end;
  });
  if (cursor < source.length) parts.push(<span key="text-end">{source.slice(cursor)}</span>);

  return (
    <section id="original-words-panel" aria-label="Original request words" className="rounded-2xl border border-violet-200 bg-violet-50/50 p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-violet-700">Original request</p>
          <h2 className="mt-0.5 text-base font-bold text-slate-900">{title}</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {ordered.length > 0
              ? `Highlighted words match your unchanged request exactly${ordered[0] ? ` (characters ${ordered[0].start}–${ordered[0].end})` : ""}.`
              : "No exact matching span was found in the original request."}
          </p>
        </div>
        <button type="button" onClick={onClose} className={QUIET_BTN} aria-label="Hide original words">
          <X size={14} aria-hidden="true" /> Hide original words
        </button>
      </div>
      {problem && (
        <div className="mb-3">
          <Notice tone="amber">{problem}</Notice>
        </div>
      )}
      <div className="thin-scroll max-h-[260px] overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-violet-100 bg-white px-3.5 py-3 text-sm leading-relaxed text-slate-700">
        {parts.length ? parts : source}
      </div>
    </section>
  );
}

function RequirementCard({
  req,
  bucket,
  source,
  feedback,
  active,
  onShowOriginal,
  onCorrect,
  onNotRelevant,
  onEdit,
  canReview,
  canEdit,
  busyAction,
}: {
  req: Requirement;
  bucket: Bucket;
  source: string;
  feedback: Feedback[];
  active: boolean;
  onShowOriginal: () => void;
  onCorrect: () => void;
  onNotRelevant: () => void;
  onEdit: (next: string) => Promise<void>;
  canReview: boolean;
  canEdit: boolean;
  busyAction: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(req.statement || req.text || "");
  const [editError, setEditError] = useState("");
  const hasCorrect = feedback.some((item) => item.target_id === req.id && item.category === "requirement_correct");
  const hasNotRelevant = feedback.some((item) => item.target_id === req.id && item.category === "requirement_not_relevant");
  const isUnverified = bucket === "unclear" && req.status === "confirmed";

  useEffect(() => {
    if (!editing) setDraft(req.statement || req.text || "");
  }, [req.statement, req.text, editing]);

  const saveEdit = async () => {
    const next = draft.trim();
    if (!next) {
      setEditError("Wording cannot be empty.");
      return;
    }
    if (next === (req.statement || req.text)) {
      setEditing(false);
      return;
    }
    try {
      setEditError("");
      await onEdit(next);
      setEditing(false);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Could not save wording");
    }
  };

  const label =
    bucket === "confirmed"
      ? "You clearly asked for this"
      : bucket === "unclear"
        ? isUnverified
          ? "Needs review"
          : "This needs clarification"
        : bucket === "missing"
          ? "Not mentioned yet"
          : "Out of scope";
  const tone: Tone = bucket === "confirmed" ? "green" : bucket === "unclear" ? (isUnverified ? "red" : "amber") : bucket === "missing" ? "amber" : "slate";

  return (
    <article className={`rounded-2xl border bg-white p-4 transition ${active ? "border-violet-300 ring-2 ring-violet-100" : "border-slate-200"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <Badge tone={tone} icon>
              {label}
            </Badge>
            {req.conflict_flag && (
              <Badge tone="red" icon>
                These details do not match
              </Badge>
            )}
            {req.evidence_status === "human_approved" && <Badge tone="green">Confirmed by you</Badge>}
          </div>
          {editing ? (
            <div>
              <label htmlFor={`edit-${req.id}`} className="text-xs font-semibold text-slate-600">
                Edit wording
              </label>
              <textarea
                id={`edit-${req.id}`}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                rows={3}
                className="mt-1 w-full rounded-xl border border-violet-200 px-3 py-2 text-sm text-slate-800 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-100"
              />
              {editError && <p role="alert" className="mt-1 text-xs font-semibold text-rose-700">{editError}</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={() => void saveEdit()} disabled={busyAction === `edit-${req.id}`} className={PRIMARY_BTN}>
                  {busyAction === `edit-${req.id}` && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
                  Save wording
                </button>
                <button type="button" onClick={() => { setEditing(false); setDraft(req.statement || req.text || ""); setEditError(""); }} className={SECONDARY_BTN}>
                  Cancel
                </button>
              </div>
              <p className="mt-1.5 text-xs text-slate-400">Your original request is never changed.</p>
            </div>
          ) : (
            <>
              <h3 className="text-[15px] font-bold leading-snug text-slate-900">{req.label || req.statement || req.text}</h3>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">{req.statement || req.text}</p>
              {(req.why_it_matters || (isUnverified && req.reason)) && (
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500">{req.why_it_matters || req.reason}</p>
              )}
            </>
          )}
        </div>
      </div>

      {!editing && (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-2">
            <button type="button" onClick={onShowOriginal} className={QUIET_BTN} aria-expanded={active}>
              {active ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
              {active ? "Hide original words" : "View original words"}
            </button>
            <span className="hidden h-4 w-px bg-slate-200 sm:block" aria-hidden="true" />
            <button
              type="button"
              onClick={onCorrect}
              disabled={!canReview || busyAction === `correct-${req.id}` || hasCorrect}
              title={!canReview ? "Your role cannot review requirements" : undefined}
              className={`${QUIET_BTN} ${hasCorrect ? "text-emerald-700" : ""}`}
              aria-pressed={hasCorrect}
            >
              {busyAction === `correct-${req.id}` ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
              {hasCorrect ? "Marked correct" : "That is correct"}
            </button>
            <button
              type="button"
              onClick={() => setEditing(true)}
              disabled={!canEdit}
              title={!canEdit ? "Your role cannot edit requirement wording" : undefined}
              className={QUIET_BTN}
            >
              <Pencil size={13} aria-hidden="true" /> Edit wording
            </button>
            <button
              type="button"
              onClick={onNotRelevant}
              disabled={!canReview || busyAction === `not-${req.id}` || hasNotRelevant}
              title={!canReview ? "Your role cannot review requirements" : undefined}
              className={`${QUIET_BTN} ${hasNotRelevant ? "text-slate-500" : ""}`}
              aria-pressed={hasNotRelevant}
            >
              {busyAction === `not-${req.id}` ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <ThumbsDown size={13} aria-hidden="true" />}
              {hasNotRelevant ? "Marked not part of this project" : "Not part of my project"}
            </button>
          </div>
          {hasNotRelevant && (
            <p className="mt-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-500">
              Flagged for review. Your feedback is saved; the item is not silently deleted or treated as confirmed.
            </p>
          )}
          <details className="mt-3 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2">
            <summary className="flex cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-slate-500">
              <span>Evidence details</span>
              <ChevronDown size={14} className="details-chevron" aria-hidden="true" />
            </summary>
            <dl className="mt-2 grid gap-x-4 gap-y-1.5 text-xs text-slate-500 sm:grid-cols-2">
              <div><dt className="inline font-semibold text-slate-600">Type: </dt><dd className="inline">{humanize(req.type)}</dd></div>
              <div><dt className="inline font-semibold text-slate-600">Topic: </dt><dd className="inline">{humanize(req.category)}</dd></div>
              <div><dt className="inline font-semibold text-slate-600">Evidence: </dt><dd className="inline">{humanize(req.evidence_status)}</dd></div>
              <div><dt className="inline font-semibold text-slate-600">Semantic support: </dt><dd className="inline">{humanize(req.semantic_support)}</dd></div>
              <div className="sm:col-span-2"><dt className="inline font-semibold text-slate-600">Quotation: </dt><dd className="inline break-words">{req.quote ? `“${req.quote}”` : "None attached"}</dd></div>
              <div><dt className="inline font-semibold text-slate-600">Source offsets: </dt><dd className="inline">{req.start_char}–{req.end_char}</dd></div>
              <div><dt className="inline font-semibold text-slate-600">Quote found in source: </dt><dd className="inline">{req.quote_found ? "Yes" : "No"}</dd></div>
              {req.reason && <div className="sm:col-span-2"><dt className="inline font-semibold text-slate-600">Reason: </dt><dd className="inline">{req.reason}</dd></div>}
            </dl>
            <details className="mt-2">
              <summary className="cursor-pointer text-[11px] font-semibold text-violet-700">Technical evidence records</summary>
              <pre className="thin-scroll mt-1 max-h-48 overflow-auto rounded-lg bg-slate-900 p-2 text-[10px] leading-relaxed text-slate-100">{JSON.stringify({ evidence: req.evidence, semantic_support_detail: req.semantic_support_detail, offsets: { start: req.start_char, end: req.end_char }, quote_found: req.quote_found }, null, 2)}</pre>
            </details>
          </details>
        </>
      )}
    </article>
  );
}

function BucketSection({
  id,
  title,
  description,
  badge,
  items,
  renderItem,
  emptyText,
}: {
  id: string;
  title: string;
  description: string;
  badge: string;
  items: Requirement[];
  renderItem: (req: Requirement) => React.ReactNode;
  emptyText: string;
}) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  useEffect(() => setLimit(PAGE_SIZE), [items.length]);
  const visible = items.slice(0, limit);
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_6px_24px_rgba(76,66,140,0.05)] sm:p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id={`${id}-heading`} className="flex flex-wrap items-center gap-2 text-lg font-bold text-slate-900">
            {title} <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">{items.length}</span>
          </h2>
          <p className="mt-1 text-sm text-slate-500">{description}</p>
        </div>
        <Badge tone={id === "confirmed" ? "green" : id === "unclear" ? "amber" : "slate"}>{badge}</Badge>
      </div>
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-4 text-sm text-slate-500">{emptyText}</p>
      ) : (
        <div className="space-y-3">
          {visible.map(renderItem)}
          {items.length > visible.length && (
            <button type="button" onClick={() => setLimit((n) => n + PAGE_SIZE)} className={`${SECONDARY_BTN} w-full`}>
              Show {Math.min(PAGE_SIZE, items.length - visible.length)} more ({items.length - visible.length} remaining)
            </button>
          )}
          {items.length > PAGE_SIZE && (
            <p className="text-center text-xs text-slate-400">
              Showing {visible.length} of {items.length}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

export function Step2Review({
  requestId,
  can,
  onBack,
  onContinue,
  onExit,
  onDirtyChange,
}: {
  requestId: string;
  can: (action: string) => boolean;
  onBack: () => void;
  onContinue: () => void;
  onExit: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [source, setSource] = useState("");
  const [feedback, setFeedback] = useState<Feedback[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retrying, setRetrying] = useState(false);
  const [busyAction, setBusyAction] = useState("");
  const [activeReqId, setActiveReqId] = useState<string | null>(null);
  const [showExcluded, setShowExcluded] = useState(false);
  const originalRef = useRef<HTMLDivElement>(null);
  const canReview = can("review.comment") || can("brief.edit") || can("request.edit") || can("scope.propose");
  const canEdit = can("brief.edit") || can("request.edit");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [requestRecord, analysisData, feedbackList] = await Promise.all([
        api.getRequest(requestId),
        api.getAnalysis(requestId),
        api.listFeedback(requestId).catch(() => [] as Feedback[]),
      ]);
      setSource(requestRecord.original_text || requestRecord.raw_text || "");
      setAnalysis(analysisData);
      setFeedback(feedbackList || []);
      if (!analysisData?.requirements?.length) {
        setError(analysisData?.status === "failed" ? "Analysis failed for this request. Retry analysis; your original request is unchanged." : "The request could not be analyzed. Retry analysis; your original request is saved and unchanged.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the analysis");
    } finally {
      setLoading(false);
    }
  }, [requestId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    onDirtyChange?.(false);
  }, [onDirtyChange]);

  const retryAnalysis = async () => {
    setRetrying(true);
    setError("");
    try {
      await api.analyze(requestId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Analysis retry failed");
    } finally {
      setRetrying(false);
    }
  };

  const grouped = useMemo(() => {
    const buckets: Record<Bucket, Requirement[]> = { confirmed: [], unclear: [], missing: [], excluded: [] };
    for (const req of analysis?.requirements || []) buckets[classify(req)].push(req);
    return buckets;
  }, [analysis]);

  const activeReq = useMemo(() => (analysis?.requirements || []).find((req) => req.id === activeReqId) || null, [analysis, activeReqId]);
  const activeHighlight = useMemo(() => (activeReq ? requirementSpans(activeReq, source) : { spans: [], problem: "" }), [activeReq, source]);
  const activeBucket = activeReq ? classify(activeReq) : null;

  const conflicts = useMemo(() => {
    const findingConflicts = (analysis?.findings || []).filter(
      (item) => item.dimension === "conflict" || item.type === "conflict" || /conflict|contradict/i.test(`${item.type} ${item.dimension} ${item.title || ""}`),
    );
    const requirementConflicts = (analysis?.requirements || []).filter((req) => req.conflict_flag);
    return { findingConflicts, requirementConflicts };
  }, [analysis]);

  const openQuestions = (analysis?.questions || []).filter((q) => !q.resolved && !["answered", "retired"].includes(q.status || "open"));

  const showOriginal = (req: Requirement) => {
    setActiveReqId(req.id);
    window.setTimeout(() => originalRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 30);
  };

  const addFeedback = async (req: Requirement, category: string, buttonKey: string) => {
    if (!canReview || busyAction) return;
    setBusyAction(buttonKey);
    setError("");
    try {
      const saved = await api.addFeedback(requestId, {
        category,
        target_id: req.id,
        note: category === "requirement_not_relevant" ? `User marked as not part of the project: ${req.statement || req.text}` : `User confirmed requirement wording: ${req.statement || req.text}`,
      });
      setFeedback((current) => [...current, saved]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save feedback");
    } finally {
      setBusyAction("");
    }
  };

  const editRequirement = async (req: Requirement, nextStatement: string) => {
    if (!canEdit) throw new Error("Your role cannot edit requirement wording");
    setBusyAction(`edit-${req.id}`);
    try {
      const updated = await api.updateRequirement(req.id, { statement: nextStatement });
      setAnalysis((current) => {
        if (!current) return current;
        return {
          ...current,
          requirements: current.requirements.map((item) =>
            item.id === req.id ? { ...item, ...updated, statement: updated.statement || nextStatement, text: updated.statement || nextStatement } : item,
          ),
        };
      });
    } finally {
      setBusyAction("");
    }
  };

  if (loading) {
    return (
      <StepScaffold step={2} title="Here is what we understood" intro="Here is what we understood. Check these items against your original request." onExit={onExit}>
        <LoadingCard label="Reading the analysis of your request…" />
      </StepScaffold>
    );
  }

  if (!analysis || !analysis.requirements?.length) {
    return (
      <StepScaffold step={2} title="Here is what we understood" intro="We could not load a usable analysis for this request yet." onExit={onExit}>
        <Notice
          tone="red"
          title="The request could not be analyzed"
          action={
            <button type="button" onClick={() => void retryAnalysis()} disabled={retrying} className={PRIMARY_BTN}>
              {retrying ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={15} aria-hidden="true" />}
              {retrying ? "Analysing…" : "Retry analysis"}
            </button>
          }
        >
          {error || "No extracted requirements were returned. Your original request is saved unchanged."}
        </Notice>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-bold text-slate-800">Your original request</h2>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-600">{source || "No source text available."}</p>
        </div>
        <GuidedFooter onBack={onBack} onNext={onContinue} nextLabel="Continue anyway" secondary={<span className="text-xs text-slate-500">You can still answer questions or review scope later.</span>} />
      </StepScaffold>
    );
  }

  const projectType = analysis.project_overview?.project_type || "Software application";
  const detectedLang = analysis.language?.code || "";
  const detectedDomain = analysis.project_profile?.primary_domain || analysis.project_overview?.primary_domain || "";
  const langLabel =
    detectedLang === "hi" ? "Hindi" :
    detectedLang === "mr" ? "Marathi" :
    detectedLang === "hi_roman" ? "Hinglish" :
    detectedLang === "en" ? "English" :
    detectedLang === "ar" ? "Arabic" :
    detectedLang === "es" ? "Spanish" :
    detectedLang === "ja" ? "Japanese" :
    detectedLang ? detectedLang.toUpperCase() : "";
  const decisionsCount = openQuestions.length || analysis.summary?.open_question_count || 0;
  const confirmedCount = grouped.confirmed.length;
  const unclearCount = grouped.unclear.length;
  const missingCount = grouped.missing.length;

  const renderItem = (req: Requirement) => (
    <RequirementCard
      key={req.id}
      req={req}
      bucket={classify(req)}
      source={source}
      feedback={feedback}
      active={activeReqId === req.id}
      onShowOriginal={() => showOriginal(req)}
      onCorrect={() => void addFeedback(req, "requirement_correct", `correct-${req.id}`)}
      onNotRelevant={() => void addFeedback(req, "requirement_not_relevant", `not-${req.id}`)}
      onEdit={(next) => editRequirement(req, next)}
      canReview={canReview}
      canEdit={canEdit}
      busyAction={busyAction}
    />
  );

  return (
    <StepScaffold
      step={2}
      title="Here is what we understood"
      intro="Here is what we understood. Check these items against your original request."
      onExit={onExit}
      headerAside={<span className="text-xs font-semibold text-slate-500">Review requirements</span>}
      footer={
        <GuidedFooter
          onBack={onBack}
          backLabel="Back"
          onNext={onContinue}
          nextLabel="Continue to questions"
          status={
            decisionsCount > 0
              ? `${decisionsCount} open decision${decisionsCount === 1 ? "" : "s"} will be asked one at a time next.`
              : "No open questions — you can go straight to confirming scope."
          }
        />
      }
    >
      {error && (
        <Notice tone="red" title="Something needs attention">
          {error}
        </Notice>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_6px_24px_rgba(76,66,140,0.05)] sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="violet" icon>
            {projectType}
          </Badge>
          {langLabel && (
            <Badge tone="slate">
              {langLabel}{analysis.language?.mixed_language ? " · mixed" : ""}
            </Badge>
          )}
          {detectedDomain && detectedDomain !== "generic" && (
            <Badge tone="green">
              Domain: {humanize(detectedDomain)}
            </Badge>
          )}
          <span className="text-sm font-semibold text-slate-700">
            {confirmedCount} confirmed <span className="text-slate-300">·</span> {unclearCount} unclear <span className="text-slate-300">·</span> {decisionsCount} decision{decisionsCount === 1 ? "" : "s"} to ask
          </span>
          {grouped.missing.length > 0 && <span className="text-xs text-slate-400">({missingCount} not mentioned yet)</span>}
        </div>
        <div className="mt-3 grid gap-2 text-xs text-slate-500 sm:grid-cols-3">
          <p className="rounded-xl bg-emerald-50/70 px-3 py-2"><strong className="text-emerald-800">{confirmedCount} confirmed</strong> — backed by words in your request.</p>
          <p className="rounded-xl bg-amber-50/70 px-3 py-2"><strong className="text-amber-800">{unclearCount} unclear</strong> — wording or evidence needs a check.</p>
          <p className="rounded-xl bg-slate-100/70 px-3 py-2"><strong className="text-slate-700">{missingCount} not mentioned</strong> — decisions still to confirm.</p>
        </div>
        <details className="mt-3 text-xs text-slate-500">
          <summary className="cursor-pointer font-semibold text-violet-700">How this analysis was produced</summary>
          <p className="mt-2 leading-relaxed">
            Engine: <strong>{analysis.engine || "deterministic"}</strong> · Validation mode: <strong>{analysis.validation_mode || analysis.analysis_metadata?.validation_mode || "not recorded"}</strong>
            {(analysis.analysis_metadata?.llm?.provider || analysis.analysis_metadata?.llm_provider) && (analysis.analysis_metadata?.llm?.provider || analysis.analysis_metadata?.llm_provider) !== "none" ? (
              <> · Provider: <strong>{analysis.analysis_metadata?.llm?.provider || analysis.analysis_metadata?.llm_provider}</strong> · Model: <strong>{analysis.analysis_metadata?.llm?.model || analysis.analysis_metadata?.llm_model || "not recorded"}</strong></>
            ) : analysis.analysis_metadata?.llm?.fallback_used || analysis.engine === "deterministic" ? (
              <> · <strong>Rules-based fallback used; AI provider was unavailable or not selected.</strong></>
            ) : null}
            {typeof analysis.analysis_metadata?.llm?.latency_ms === "number" && analysis.analysis_metadata.llm.latency_ms > 0 ? (
              <> · Latency: <strong>{Math.round(analysis.analysis_metadata.llm.latency_ms)} ms</strong></>
            ) : null}
            {analysis.analysis_metadata?.llm?.attempts ? <> · Attempts: <strong>{analysis.analysis_metadata.llm.attempts}</strong></> : null}
          </p>
          {analysis.analysis_metadata?.llm?.fallback_reason && <p className="mt-1">Fallback reason: {humanize(analysis.analysis_metadata.llm.fallback_reason)}</p>}
        </details>
      </div>

      <div ref={originalRef}>
        {activeReq && activeBucket ? (
          <HighlightedSource
            source={source}
            spans={activeHighlight.spans}
            problem={activeHighlight.problem}
            title={activeReq.label || activeReq.statement || activeReq.text}
            onClose={() => setActiveReqId(null)}
          />
        ) : (
          <details open className="group rounded-2xl border border-slate-200 bg-white/80 px-4 py-3 sm:px-5">
            <summary className="flex cursor-pointer items-center justify-between gap-2 text-sm font-semibold text-slate-700">
              <span>Show your original request words ({source.length.toLocaleString()} characters)</span>
              <ChevronDown size={16} className="text-slate-400 transition group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="mt-3 whitespace-pre-wrap break-words rounded-xl bg-slate-50 px-3.5 py-3 text-sm leading-relaxed text-slate-600">{source}</div>
          </details>
        )}
      </div>

      {(conflicts.findingConflicts.length > 0 || conflicts.requirementConflicts.length > 0) && (
        <section aria-labelledby="conflict-heading" className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 id="conflict-heading" className="flex items-center gap-2 text-lg font-bold text-rose-900">
                <AlertTriangle size={18} aria-hidden="true" /> These details do not match
              </h2>
              <p className="mt-1 text-sm text-rose-800">Please confirm which one is correct. We will not choose a side automatically.</p>
            </div>
            <Badge tone="red" icon>
              {conflicts.findingConflicts.length + conflicts.requirementConflicts.length} conflict{conflicts.findingConflicts.length + conflicts.requirementConflicts.length === 1 ? "" : "s"}
            </Badge>
          </div>
          <div className="mt-3 space-y-3">
            {conflicts.findingConflicts.map((finding: Finding) => (
              <div key={finding.id} className="rounded-xl border border-rose-200 bg-white p-3.5">
                <p className="text-sm font-bold text-slate-900">{finding.title || finding.issue}</p>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">{finding.detail || finding.issue}</p>
                {(finding.evidence || []).length > 0 && (
                  <ul className="mt-2 space-y-1.5">
                    {(finding.evidence || []).map((ev, index) => (
                      <li key={`${finding.id}-${index}`} className="rounded-lg bg-rose-50/70 px-2.5 py-1.5 text-sm text-slate-700">
                        <span className="text-xs font-semibold text-rose-700">Statement {index + 1}: </span>“{ev.quote}”
                        <span className="ml-1 text-xs text-slate-400">({ev.source || "client request"}, characters {ev.start}–{ev.end})</span>
                      </li>
                    ))}
                  </ul>
                )}
                {finding.trigger_text && <p className="mt-2 text-xs text-slate-500">Trigger: “{finding.trigger_text}”</p>}
              </div>
            ))}
            {conflicts.requirementConflicts.map((req) => (
              <div key={`conflict-${req.id}`} className="rounded-xl border border-rose-200 bg-white p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-bold text-slate-900">{req.label || req.statement}</p>
                  <button type="button" onClick={() => showOriginal(req)} className={QUIET_BTN}>
                    <Eye size={13} aria-hidden="true" /> View in original words
                  </button>
                </div>
                <p className="mt-1 text-sm text-slate-600">{req.statement}</p>
                {req.quote && <p className="mt-2 rounded-lg bg-rose-50/70 px-2.5 py-1.5 text-sm text-slate-700">“{req.quote}”</p>}
              </div>
            ))}
          </div>
          <div className="mt-3">
            <button type="button" onClick={onContinue} className={SECONDARY_BTN}>
              <CircleHelp size={15} aria-hidden="true" /> Answer the conflict question next
            </button>
          </div>
        </section>
      )}

      <BucketSection
        id="confirmed"
        title="You clearly asked for"
        description="These items are stated in your request and supported by the exact words shown."
        badge="Confirmed"
        items={grouped.confirmed}
        renderItem={renderItem}
        emptyText="No items are fully confirmed yet. Check what needs clarification below, or continue to answer questions."
      />

      <BucketSection
        id="unclear"
        title="Needs clarification"
        description="These items are vague, not yet verified against your words, or conflict with something else."
        badge="Needs clarification"
        items={grouped.unclear}
        renderItem={renderItem}
        emptyText="Nothing needs clarification in the extracted items."
      />

      <BucketSection
        id="missing"
        title="Not mentioned yet"
        description="These decisions were not covered in your request. They stay open until you confirm an answer."
        badge="Not mentioned yet"
        items={grouped.missing}
        renderItem={renderItem}
        emptyText="No missing decisions were detected."
      />

      {grouped.excluded.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
          <button type="button" onClick={() => setShowExcluded((v) => !v)} aria-expanded={showExcluded} className="flex w-full items-center justify-between gap-2 text-left">
            <span>
              <span className="block text-base font-bold text-slate-900">Explicitly out of scope ({grouped.excluded.length})</span>
              <span className="mt-0.5 block text-sm text-slate-500">Things you said are not part of this project. They are kept separate from included scope.</span>
            </span>
            {showExcluded ? <ChevronUp size={18} className="shrink-0 text-slate-400" aria-hidden="true" /> : <ChevronDown size={18} className="shrink-0 text-slate-400" aria-hidden="true" />}
          </button>
          {showExcluded && (
            <ul className="mt-3 space-y-2">
              {grouped.excluded.map((req) => (
                <li key={req.id} className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-sm text-slate-700">
                  <span className="mr-2 rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-600">Out of scope</span>
                  {req.statement || req.text}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </StepScaffold>
  );
}
