"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  FileCheck2,
  Lightbulb,
  Loader2,
  Lock,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import { studioApi } from "@/lib/studio-api";
import type { Analysis, Brief, MeResponse, ProposedChange, Requirement } from "@/lib/types";
import { BriefEditor } from "@/components/BriefEditor";
import { formatDate, formatDateTime, humanize, isAfter } from "../helpers";
import {
  Badge,
  GuidedFooter,
  LoadingCard,
  Modal,
  Notice,
  SectionCard,
  StepScaffold,
  PRIMARY_BTN,
  QUIET_BTN,
  SECONDARY_BTN,
} from "../ui";

const CORE_BRIEF_KEYS = [
  "title",
  "project_summary",
  "confirmed_scope",
  "open_decisions",
  "deliverables_checklist",
  "responsibilities",
  "clarification_questions",
  "approval_note",
  "risk_summary",
];

function normalize(value: unknown): string {
  return String(value ?? "").replace(/\r\n/g, "\n").trim();
}

function briefCoreMatches(content: Record<string, string>, snapshotBrief: Record<string, string> | null | undefined): boolean {
  if (!snapshotBrief) return false;
  return CORE_BRIEF_KEYS.every((key) => normalize(content[key]) === normalize(snapshotBrief[key]));
}

type Group = "confirmed" | "unclear" | "missing" | "suggested" | "conflict" | "excluded";

function isExcluded(req: Requirement): boolean {
  return Boolean(req.exclusion) || req.type === "exclusion";
}

function isSuggested(req: Requirement): boolean {
  return req.evidence_status === "suggested_idea" && !isExcluded(req);
}

function isUnverifiedConfirmed(req: Requirement): boolean {
  if (req.status !== "confirmed") return false;
  if (req.evidence_status === "needs_confirmation" || req.evidence_status === "suggested_idea") return true;
  if (req.evidence_status === "human_approved") return false;
  if (req.quote_found === false) return true;
  const hasQuote = Boolean(req.quote) || (req.evidence || []).length > 0;
  if (!hasQuote) return true;
  if (req.semantic_support === "weak" || req.semantic_support === "unsupported") return true;
  return false;
}

function classify(req: Requirement): Group {
  if (isExcluded(req)) return "excluded";
  if (req.conflict_flag) return "conflict";
  if (isSuggested(req)) return "suggested";
  if (req.status === "missing") return "missing";
  if (req.status === "unclear") return "unclear";
  if (isUnverifiedConfirmed(req)) return "unclear";
  return "confirmed";
}

function RequirementRow({ req, group }: { req: Requirement; group: Group }) {
  const [showEvidence, setShowEvidence] = useState(false);
  const quote = req.quote || req.evidence?.[0]?.quote || "";
  // Human-approved answers carry no client quote; their provenance is the
  // answer itself plus the question it settled and who approved it when.
  const humanAnswer = req.human_answer || req.answer || "";
  const humanApproved = req.evidence_status === "human_approved" || req.resolution_source === "question_answer" || Boolean(humanAnswer || req.approved_by);
  const originalQuestion = req.original_question || req.question_text || "";
  const approvedAt = req.approved_at ? formatDateTime(req.approved_at) : "";
  const hasEvidence = Boolean(quote) || (req.evidence || []).length > 0 || humanApproved;
  return (
    <li className="rounded-xl border border-slate-200 bg-white px-3.5 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 flex-1 text-sm font-semibold leading-snug text-slate-800">{req.label || req.statement || req.text}</p>
        {hasEvidence && (
          <button type="button" onClick={() => setShowEvidence((v) => !v)} aria-expanded={showEvidence} className={QUIET_BTN}>
            {showEvidence ? "Hide evidence" : "Show evidence"}
          </button>
        )}
      </div>
      {req.label && req.statement && req.label !== req.statement && (
        <p className="mt-0.5 text-sm leading-relaxed text-slate-600">{req.statement}</p>
      )}
      {group === "unclear" && req.reason && <p className="mt-1 text-xs leading-relaxed text-amber-700">{req.reason}</p>}
      {group === "suggested" && (
        <p className="mt-1 text-xs leading-relaxed text-violet-700">
          Suggested by BriefReady — not part of the agreed scope until you accept it.
        </p>
      )}
      {showEvidence && (
        <div className="mt-2 space-y-1.5 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600">
          {quote ? (
            <p>
              <span className="font-semibold text-slate-700">From your original request: </span>“{quote}”
              {Number.isFinite(req.start_char) && Number.isFinite(req.end_char) && (req.start_char || req.end_char) ? (
                <span className="ml-1 text-slate-400">
                  (characters {req.start_char}–{req.end_char})
                </span>
              ) : null}
            </p>
          ) : humanApproved ? (
            <>
              <p>
                <span className="font-semibold text-slate-700">Human-approved answer: </span>“{humanAnswer || req.statement}”
              </p>
              {originalQuestion && (
                <p>
                  <span className="font-semibold text-slate-700">Resolved question: </span>“{originalQuestion}”
                </p>
              )}
              <p className="text-slate-500">
                {req.approved_by ? `Approved by ${req.approved_by}` : "Approved by a human"}
                {approvedAt ? ` · ${approvedAt}` : ""}
                {req.resolved_question_id ? ` · question ${req.resolved_question_id}` : ""}
              </p>
            </>
          ) : (
            <p>No exact source quotation is attached to this item.</p>
          )}
          <p className="text-slate-400">
            Evidence status: {humanize(req.evidence_status)} · Source status: {humanize(req.status)} · Support: {humanApproved && !quote ? "not applicable (human-approved decision)" : humanize(req.semantic_support || "not recorded")}
          </p>
        </div>
      )}
    </li>
  );
}

export function Step4Scope({
  projectId,
  requestId,
  projectName,
  me,
  can,
  onBack,
  onContinue,
  onApproved,
  onExit,
  onDirtyChange,
  notify,
}: {
  projectId: string;
  requestId: string;
  projectName: string;
  me: MeResponse;
  can: (action: string) => boolean;
  onBack: () => void;
  onContinue: () => void;
  onApproved: (info: { baselineVersion: number; baselineId: string }) => void;
  onExit: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  notify?: (message: string) => void;
}) {
  const [requestRecord, setRequestRecord] = useState<Awaited<ReturnType<typeof api.getRequest>> | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [content, setContent] = useState<Record<string, string>>({});
  const [originalContent, setOriginalContent] = useState<Record<string, string>>({});
  const [project, setProject] = useState<any | null>(null);
  const [proposedChanges, setProposedChanges] = useState<ProposedChange[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [savedFlash, setSavedFlash] = useState("");
  const [actionError, setActionError] = useState("");
  const [reviewBusy, setReviewBusy] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [approving, setApproving] = useState(false);
  const [approveStep, setApproveStep] = useState("");
  const [approveError, setApproveError] = useState("");
  const [approvedFlash, setApprovedFlash] = useState("");
  const [showExcluded, setShowExcluded] = useState(false);
  const [showQuestions, setShowQuestions] = useState(false);
  const flashTimer = useRef<number | null>(null);

  const canEdit = can("brief.edit");
  const canApproveBrief = can("brief.approve");
  const canApprovePlan = can("studio.approve");
  const canApprove = canApproveBrief && canApprovePlan;
  const canReviewChanges = can("scope.approve") || can("brief.approve") || can("scope.propose");

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [requestData, analysisData, briefData, projectData, changes] = await Promise.all([
        api.getRequest(requestId),
        api.getAnalysis(requestId).catch(() => null),
        api.getBrief(requestId),
        studioApi.getProject(projectId),
        api.listProposedChanges(requestId).catch(() => [] as ProposedChange[]),
      ]);
      const nextContent: Record<string, string> = {};
      for (const [key, value] of Object.entries(briefData?.content || {})) nextContent[key] = normalize(value);
      setRequestRecord(requestData);
      setAnalysis(analysisData);
      setBrief(briefData);
      setProject(projectData);
      setProposedChanges(changes || []);
      setContent(nextContent);
      setOriginalContent(nextContent);
      setDirty(false);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load the project scope");
    } finally {
      setLoading(false);
    }
  }, [projectId, requestId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    return () => {
      if (flashTimer.current) window.clearTimeout(flashTimer.current);
    };
  }, []);

  const flashSaved = (message: string) => {
    setSavedFlash(message);
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setSavedFlash(""), 3500);
  };

  const handleBriefChange = (key: string, value: string) => {
    setContent((prev) => {
      const next = { ...prev, [key]: value };
      const isDirty = Object.keys({ ...next, ...originalContent }).some((k) => normalize(next[k]) !== normalize(originalContent[k]));
      setDirty(isDirty);
      return next;
    });
    setSaveError("");
  };

  const saveDraft = async (): Promise<Brief> => {
    if (!brief) throw new Error("Brief is not loaded yet");
    if (!canEdit) throw new Error("Your role cannot edit the project brief");
    setSaving(true);
    setSaveError("");
    try {
      const payload: Record<string, string> = {};
      for (const [key, value] of Object.entries(content)) payload[key] = normalize(value);
      const saved = await api.saveBrief(requestId, payload, brief.version);
      const normalized: Record<string, string> = {};
      for (const [key, value] of Object.entries(saved.content || payload)) normalized[key] = normalize(value);
      setBrief(saved);
      setContent(normalized);
      setOriginalContent(normalized);
      setDirty(false);
      flashSaved(`Draft saved · version ${saved.version}`);
      return saved;
    } finally {
      setSaving(false);
    }
  };

  const handleSaveClick = async () => {
    try {
      await saveDraft();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Not saved yet. Retry saving; your text is still here.");
    }
  };

  const reloadProject = async () => {
    const projectData = await studioApi.getProject(projectId);
    setProject(projectData);
    return projectData;
  };

  const reviewProposedChange = async (change: ProposedChange, decision: "accepted" | "rejected") => {
    if (!canReviewChanges) return;
    setReviewBusy(change.id);
    setActionError("");
    try {
      const updated = await api.reviewProposedChange(change.id, decision, decision === "accepted" ? "Accepted during scope review" : "Rejected during scope review");
      setProposedChanges((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      notify?.(`Suggested change ${decision}`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not review the suggested change");
    } finally {
      setReviewBusy("");
    }
  };

  const acceptSuggestion = async (req: Requirement) => {
    if (!canEdit) return;
    setReviewBusy(req.id);
    setActionError("");
    try {
      const updated = await api.updateRequirement(req.id, { evidence_status: "human_approved", status: "confirmed" });
      setAnalysis((current) => {
        if (!current) return current;
        return {
          ...current,
          requirements: current.requirements.map((item) =>
            item.id === req.id ? { ...item, ...updated, evidence_status: "human_approved", status: "confirmed" } : item,
          ),
        };
      });
      await api.addFeedback(requestId, {
        category: "requirement_correct",
        target_id: req.id,
        note: `User accepted suggested requirement: ${req.statement || req.text}`,
      }).catch(() => null);
      notify?.("Suggestion accepted — include it in the brief summary before approving the baseline.");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not accept the suggestion");
    } finally {
      setReviewBusy("");
    }
  };

  const rejectSuggestion = async (req: Requirement) => {
    if (!canReviewChanges) return;
    setReviewBusy(req.id);
    setActionError("");
    try {
      await api.addFeedback(requestId, {
        category: "requirement_not_relevant",
        target_id: req.id,
        note: `User rejected suggested requirement: ${req.statement || req.text}`,
      });
      notify?.("Suggestion marked as not part of this project");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not record your decision");
    } finally {
      setReviewBusy("");
    }
  };

  const grouped = useMemo(() => {
    const buckets: Record<Group, Requirement[]> = {
      confirmed: [],
      unclear: [],
      missing: [],
      suggested: [],
      conflict: [],
      excluded: [],
    };
    for (const req of analysis?.requirements || []) buckets[classify(req)].push(req);
    return buckets;
  }, [analysis]);

  const openQuestions = useMemo(
    () => (analysis?.questions || []).filter((q) => q.status !== "retired" && !(q.status === "answered" || q.resolved) && String(q.answer || "").trim() === ""),
    [analysis],
  );

  const pendingChanges = useMemo(() => proposedChanges.filter((change) => change.status === "proposed"), [proposedChanges]);
  const reviewedChanges = useMemo(() => proposedChanges.filter((change) => change.status !== "proposed"), [proposedChanges]);

  const baseline = project?.baseline || null;
  const baselineVersion: number | null = baseline?.version ?? null;
  const baselineId: string = baseline?.baseline_id || baseline?.id || "";
  const briefFrozenInBaseline = useMemo(() => {
    if (!baseline || !brief || !brief.approved) return false;
    if (dirty) return false;
    const matches = briefCoreMatches(content, baseline.snapshot?.brief || null);
    const newerThanBaseline = isAfter(brief.approved_at, baseline.created_at);
    return matches && !newerThanBaseline;
  }, [baseline, brief, content, dirty]);

  const stillToDecideCount = grouped.unclear.length + grouped.missing.length + openQuestions.length;

  const openConfirm = () => {
    setApproveError("");
    setApproveStep("");
    setConfirmOpen(true);
  };

  const approveScope = async () => {
    if (!canApprove) {
      setApproveError(
        !canApproveBrief
          ? "Your role cannot approve the project scope. Ask a workspace owner or admin for approval access."
          : "Your role cannot freeze the project baseline. Freezing requires planning approval access.",
      );
      return;
    }
    if (!brief) return;
    setApproving(true);
    setApproveError("");
    setActionError("");
    try {
      let currentBrief = brief;
      // 1. Persist unsaved brief edits first.
      if (dirty) {
        setApproveStep("Saving your brief edits…");
        currentBrief = await saveDraft();
      }
      // 2. Approve the latest brief version (audit + status).
      if (!currentBrief.approved) {
        setApproveStep("Approving the brief version…");
        currentBrief = await api.approve(requestId);
        setBrief(currentBrief);
      }
      // 3. Ensure an active planning session exists (approved sessions stay immutable).
      setApproveStep("Preparing the approved baseline…");
      const sessions = await studioApi.listSessions(projectId);
      let session: any | null = null;
      const activeSessions = (sessions || []).filter((item) => item.status !== "approved");
      if (activeSessions.length > 0) {
        session = [...activeSessions].sort((a, b) => String(b.updated_at || b.created_at || "").localeCompare(String(a.updated_at || a.created_at || "")))[0];
      } else {
        const sortedAll = [...(sessions || [])].sort((a, b) => String(b.updated_at || b.created_at || "").localeCompare(String(a.updated_at || a.created_at || "")));
        const latest = sortedAll[0];
        const canReuse =
          latest &&
          latest.status === "approved" &&
          briefFrozenInBaseline &&
          !dirty &&
          (latest.plan?.items && Object.keys(latest.plan.items).length > 0);
        if (canReuse) {
          // Nothing changed since this frozen baseline: no new baseline is created.
          await reloadProject();
          setConfirmOpen(false);
          notify?.("Scope is already approved. Opening the next step.");
          onContinue();
          return;
        }
        session = await studioApi.createSession(projectId);
      }
      // 4. Refresh the plan from the latest snapshot and answers.
      setApproveStep("Refreshing the project plan from your approved answers…");
      const needsPlan = !session.plan || !session.plan.items || Object.keys(session.plan.items).length === 0;
      if (needsPlan || session.status !== "approved") {
        const generated = await studioApi.generatePlan(projectId, session.id);
        if (generated?.id) session = generated;
      }
      // 5. Approve the session: the backend freezes an immutable project baseline.
      setApproveStep("Freezing the approved baseline…");
      const approvedSession = await studioApi.approvePlan(projectId, session.id, me.user.name || me.user.email || "project owner");
      const refreshed = await reloadProject();
      const newBaseline = refreshed?.baseline || approvedSession?.baseline || null;
      const newBaselineId = newBaseline?.baseline_id || newBaseline?.id || "";
      const newBaselineVersion = newBaseline?.version ?? baselineVersion ?? 1;
      if (!newBaselineId) {
        throw new Error("The server did not confirm a frozen baseline. Your draft is safe — retry approval.");
      }
      setProject(refreshed);
      setApproveStep("");
      setConfirmOpen(false);
      setApprovedFlash(`Baseline v${newBaselineVersion} approved and frozen.`);
      notify?.(`Project scope approved — baseline v${newBaselineVersion} frozen.`);
      onApproved({ baselineVersion: newBaselineVersion, baselineId: newBaselineId });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Scope approval failed";
      setApproveError(`${message}. Your draft is still editable — retry approval when ready.`);
      await load().catch(() => null);
    } finally {
      setApproving(false);
      setApproveStep("");
    }
  };

  if (loading) {
    return (
      <StepScaffold step={4} title="Review your project scope" intro="Loading the brief and confirmed requirements…" onExit={onExit}>
        <LoadingCard label="Loading your project scope…" />
      </StepScaffold>
    );
  }

  if (loadError || !brief) {
    return (
      <StepScaffold step={4} title="Review your project scope" intro="We could not load the project scope." onExit={onExit}>
        <Notice
          tone="red"
          title="Scope could not be loaded"
          action={
            <button type="button" onClick={() => void load()} className={PRIMARY_BTN}>
              <RefreshCw size={15} aria-hidden="true" /> Retry
            </button>
          }
        >
          {loadError || "The brief has not been generated yet. Go back to Step 2 and retry analysis."}
        </Notice>
        <GuidedFooter onBack={onBack} />
      </StepScaffold>
    );
  }

  const displayTitle = normalize(content.title) || projectName || requestRecord?.title || "Untitled project";
  const summaryText = normalize(content.project_summary);
  const totalConfirmed = grouped.confirmed.length;

  return (
    <StepScaffold
      step={4}
      title="Review your project scope"
      intro="This is the agreed starting point for your project. You can edit it before approval."
      onExit={onExit}
      headerAside={
        <span className="text-xs font-semibold text-slate-500">
          {briefFrozenInBaseline ? `Baseline v${baselineVersion} approved` : `Brief draft v${brief.version}`}
        </span>
      }
      footer={
        <GuidedFooter
          onBack={onBack}
          backLabel="Back to questions"
          onNext={() => {
            if (briefFrozenInBaseline) onContinue();
            else openConfirm();
          }}
          nextLabel={briefFrozenInBaseline ? "Continue to SRS document" : "Approve this project scope"}
          nextDisabled={!briefFrozenInBaseline && !canApprove}
          nextReason={
            !briefFrozenInBaseline && !canApprove
              ? !canApproveBrief
                ? "Your role cannot approve the project scope. Ask a workspace owner or admin for approval access."
                : "Freezing the project baseline also needs planning approval access. Ask a workspace owner or admin."
              : !briefFrozenInBaseline && dirty
                ? "Unsaved edits will be saved as a new brief version before the baseline is frozen."
                : undefined
          }
          busy={saving}
          secondary={
            <>
              {dirty && (
                <button type="button" onClick={() => void handleSaveClick()} disabled={saving || !canEdit} className={SECONDARY_BTN}>
                  {saving ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}
                  Save draft
                </button>
              )}
              {!dirty && !briefFrozenInBaseline && !brief.approved && canEdit && (
                <span className="px-1 text-xs text-slate-400">Draft v{brief.version}</span>
              )}
            </>
          }
          status={
            savedFlash ? (
              <span role="status" aria-live="polite" className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                <Check size={13} aria-hidden="true" /> {savedFlash}
              </span>
            ) : saveError ? (
              <span role="alert" className="font-semibold text-rose-700">
                Not saved yet. Retry saving; your text is still here.
              </span>
            ) : dirty ? (
              <span className="font-semibold text-amber-700">Unsaved changes — save draft or approve to keep them.</span>
            ) : briefFrozenInBaseline ? (
              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                <ShieldCheck size={13} aria-hidden="true" /> Approved and frozen as baseline v{baselineVersion} · brief v{brief.version}
              </span>
            ) : (
              <span>Approval freezes this scope as an immutable baseline. Later changes are tracked as new versions.</span>
            )
          }
        />
      }
    >
      {approvedFlash && (
        <Notice tone="green" title={approvedFlash}>
          Baseline frozen — click Continue to SRS document when you are ready.
        </Notice>
      )}
      {saveError && (
        <Notice
          tone="red"
          title="Not saved yet"
          action={
            <button type="button" onClick={() => void handleSaveClick()} disabled={saving} className={SECONDARY_BTN}>
              <RefreshCw size={14} aria-hidden="true" /> Retry saving
            </button>
          }
        >
          {saveError}. Your text is still here.
        </Notice>
      )}
      {actionError && <Notice tone="red">{actionError}</Notice>}

      {briefFrozenInBaseline && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
          <ShieldCheck size={20} className="shrink-0 text-emerald-600" aria-hidden="true" />
          <div className="min-w-0 flex-1 text-sm text-emerald-900">
            <p className="font-bold">Scope approved — baseline v{baselineVersion} is frozen</p>
            <p className="mt-0.5 text-xs leading-relaxed text-emerald-800">
              Approved {formatDateTime(baseline?.approved_at || baseline?.created_at)} by {baseline?.approved_by || "project owner"}. This snapshot cannot be
              overwritten. Edits create a new draft; later changes are tracked as new versions.
            </p>
          </div>
          <Badge tone="green" icon>
            Immutable baseline
          </Badge>
        </div>
      )}

      {!briefFrozenInBaseline && baselineVersion && (
        <Notice tone="amber" title={`Baseline v${baselineVersion} is frozen — your draft has newer changes`}>
          Approving again saves your changes as a new brief version and freezes a new baseline version. Earlier approved snapshots stay intact.
        </Notice>
      )}

      <SectionCard title={displayTitle} subtitle="Short project summary">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Badge tone="violet" icon>
            {analysis?.project_overview?.project_type || "Software application"}
          </Badge>
          <Badge tone="green">{totalConfirmed} confirmed item{totalConfirmed === 1 ? "" : "s"}</Badge>
          <Badge tone={stillToDecideCount > 0 ? "amber" : "slate"}>{stillToDecideCount} still to decide</Badge>
          {grouped.conflict.length > 0 && (
            <Badge tone="red" icon>
              {grouped.conflict.length} conflict{grouped.conflict.length === 1 ? "" : "s"}
            </Badge>
          )}
        </div>
        {summaryText ? (
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{summaryText}</p>
        ) : (
          <p className="text-sm italic text-slate-400">No project summary has been written yet. Add one in the brief below.</p>
        )}
        {analysis?.project_overview?.purpose && summaryText && !summaryText.includes(analysis.project_overview.purpose) && (
          <p className="mt-2 text-xs leading-relaxed text-slate-500">Purpose from your request: {analysis.project_overview.purpose}</p>
        )}
      </SectionCard>

      <div className="grid gap-4 sm:gap-5 lg:grid-cols-2">
        <SectionCard
          title={
            <span className="flex items-center gap-2">
              <CheckCircle2 size={17} className="text-emerald-600" aria-hidden="true" /> Included in this project
            </span>
          }
          subtitle="Confirmed scope only — each item is supported by your original request or by an answer you confirmed."
        >
          {grouped.confirmed.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-4 text-sm text-slate-500">
              No confirmed deliverables yet. Answer the open questions or add deliverables in the brief before approval.
            </p>
          ) : (
            <ul className="space-y-2">
              {grouped.confirmed.map((req) => (
                <RequirementRow key={req.id} req={req} group="confirmed" />
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          title={
            <span className="flex items-center gap-2">
              <CircleHelp size={17} className="text-amber-600" aria-hidden="true" /> Still to decide
            </span>
          }
          subtitle="Unclear or not-mentioned decisions stay visibly open. They are never mixed into the confirmed scope."
        >
          {grouped.unclear.length === 0 && grouped.missing.length === 0 && openQuestions.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-4 text-sm text-slate-500">
              Nothing is waiting for a decision. Everything captured so far is confirmed.
            </p>
          ) : (
            <div className="space-y-3">
              {grouped.unclear.length > 0 && (
                <div>
                  <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-amber-700">Needs clarification</p>
                  <ul className="space-y-2">
                    {grouped.unclear.map((req) => (
                      <RequirementRow key={req.id} req={req} group="unclear" />
                    ))}
                  </ul>
                </div>
              )}
              {grouped.missing.length > 0 && (
                <div>
                  <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Not mentioned yet</p>
                  <ul className="space-y-2">
                    {grouped.missing.map((req) => (
                      <RequirementRow key={req.id} req={req} group="missing" />
                    ))}
                  </ul>
                </div>
              )}
              {openQuestions.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
                  <button
                    type="button"
                    onClick={() => setShowQuestions((v) => !v)}
                    aria-expanded={showQuestions}
                    className="flex w-full items-center justify-between gap-2 text-left text-sm font-semibold text-amber-900"
                  >
                    <span>
                      {openQuestions.length} open question{openQuestions.length === 1 ? "" : "s"} still unanswered
                    </span>
                    <ChevronDown size={15} className={showQuestions ? "rotate-180 transition" : "transition"} aria-hidden="true" />
                  </button>
                  {showQuestions && (
                    <ul className="mt-2 space-y-1.5">
                      {openQuestions.map((q) => (
                        <li key={q.id} className="rounded-lg bg-white px-2.5 py-1.5 text-sm text-slate-700">
                          {q.text}
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-2 text-xs leading-relaxed text-amber-800">
                    You can approve with these decisions left open — they stay marked “Needs confirmation” in the SRS and build. Use Back to questions if
                    you want to answer them first.
                  </p>
                </div>
              )}
            </div>
          )}
        </SectionCard>
      </div>

      {grouped.conflict.length > 0 && (
        <section aria-labelledby="scope-conflicts" className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 sm:p-5">
          <div className="flex items-start gap-2">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-rose-600" aria-hidden="true" />
            <div>
              <h2 id="scope-conflicts" className="text-base font-bold text-rose-900">
                These details do not match
              </h2>
              <p className="mt-0.5 text-sm text-rose-800">
                Please confirm which one is correct. You can keep this decision open when approving — it will be carried into the SRS as needs confirmation.
              </p>
            </div>
          </div>
          <ul className="mt-3 space-y-2">
            {grouped.conflict.map((req) => (
              <li key={req.id} className="rounded-xl border border-rose-200 bg-white p-3.5">
                <p className="text-sm font-semibold text-slate-800">{req.statement || req.text}</p>
                {req.quote && <p className="mt-1 rounded-lg bg-rose-50 px-2.5 py-1.5 text-sm text-rose-800">“{req.quote}”</p>}
                {req.reason && <p className="mt-1 text-xs text-slate-500">{req.reason}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {grouped.suggested.length > 0 && (
        <SectionCard
          title={
            <span className="flex items-center gap-2">
              <Lightbulb size={17} className="text-violet-600" aria-hidden="true" /> Suggested ideas
            </span>
          }
          subtitle="AI / team suggestions only — they are excluded from the approved scope until you accept them."
        >
          <ul className="space-y-2.5">
            {grouped.suggested.map((req) => (
              <li key={req.id} className="rounded-xl border border-violet-200 bg-violet-50/40 p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <Badge tone="violet" icon>
                        AI / team suggestion
                      </Badge>
                      <span className="text-xs text-slate-500">Not in approved scope</span>
                    </div>
                    <p className="text-sm font-semibold text-slate-800">{req.label || req.statement || req.text}</p>
                    {req.label && req.statement && req.label !== req.statement && <p className="mt-0.5 text-sm text-slate-600">{req.statement}</p>}
                    {req.reason && <p className="mt-1 text-xs leading-relaxed text-slate-500">{req.reason}</p>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void acceptSuggestion(req)}
                      disabled={!canEdit || reviewBusy === req.id}
                      className={SECONDARY_BTN}
                      title={!canEdit ? "Your role cannot accept suggestions into scope" : undefined}
                    >
                      {reviewBusy === req.id ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
                      Add to my scope
                    </button>
                    <button
                      type="button"
                      onClick={() => void rejectSuggestion(req)}
                      disabled={!canReviewChanges || reviewBusy === req.id}
                      className={SECONDARY_BTN}
                      title={!canReviewChanges ? "Your role cannot reject suggestions" : undefined}
                    >
                      <ThumbsDown size={14} aria-hidden="true" /> Not for this project
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      {pendingChanges.length > 0 && (
        <SectionCard
          title={
            <span className="flex items-center gap-2">
              <Sparkles size={17} className="text-violet-600" aria-hidden="true" /> Proposed changes to review
            </span>
          }
          subtitle="These suggestions are never accepted silently. Accept or reject each one; acceptance does not rewrite the brief automatically."
        >
          <ul className="space-y-2.5">
            {pendingChanges.map((change) => (
              <li key={change.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-slate-800">“{change.source_text}”</p>
                    <p className="mt-1 text-xs text-slate-500">
                      Detected as {humanize(change.intent)} · {formatDate(change.created_at)}
                    </p>
                    {change.review_note && <p className="mt-1 text-xs text-slate-500">Note: {change.review_note}</p>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void reviewProposedChange(change, "accepted")}
                      disabled={!canReviewChanges || reviewBusy === change.id}
                      className={SECONDARY_BTN}
                    >
                      <Check size={14} aria-hidden="true" /> Accept
                    </button>
                    <button
                      type="button"
                      onClick={() => void reviewProposedChange(change, "rejected")}
                      disabled={!canReviewChanges || reviewBusy === change.id}
                      className={SECONDARY_BTN}
                    >
                      <X size={14} aria-hidden="true" /> Reject
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-500">Accepted changes should be reflected in the brief wording below before you approve the scope.</p>
        </SectionCard>
      )}

      {reviewedChanges.length > 0 && (
        <details className="rounded-2xl border border-slate-200 bg-white/80 px-4 py-3">
          <summary className="cursor-pointer text-sm font-semibold text-slate-700">
            Reviewed suggestions ({reviewedChanges.length})
          </summary>
          <ul className="mt-2 space-y-1.5">
            {reviewedChanges.map((change) => (
              <li key={change.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
                <span className="min-w-0 flex-1">“{change.source_text}”</span>
                <Badge tone={change.status === "accepted" ? "green" : "slate"}>{humanize(change.status)}</Badge>
              </li>
            ))}
          </ul>
        </details>
      )}

      <SectionCard
        title={
          <span className="flex items-center gap-2">
            <Pencil size={17} className="text-violet-600" aria-hidden="true" /> Editable project brief
          </span>
        }
        subtitle={
          canEdit
            ? "Edit the summary, confirmed scope, deliverables and open decisions. Saved edits create a new brief version — earlier versions stay intact."
            : "Read-only for your role. Editing the brief needs the brief-edit permission."
        }
      >
        <div className="mb-4">
          <label htmlFor="scope-title" className="text-sm font-semibold text-slate-800">
            Project title
          </label>
          <input
            id="scope-title"
            value={content.title || ""}
            onChange={(event) => handleBriefChange("title", event.target.value)}
            disabled={!canEdit}
            maxLength={160}
            className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-800 outline-none transition focus:border-violet-400 focus:ring-4 focus:ring-violet-100 disabled:bg-slate-50 disabled:text-slate-500"
          />
        </div>
        <div className="brief-editor">
          <BriefEditor
            content={content}
            onChange={handleBriefChange}
            onSave={() => void handleSaveClick()}
            onApprove={() => undefined}
            approved={brief.approved}
            dirty={dirty}
            saving={saving}
            canEdit={canEdit}
            canApprove={canApprove}
            showApproveButton={false}
          />
        </div>
      </SectionCard>

      {grouped.excluded.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
          <button
            type="button"
            onClick={() => setShowExcluded((v) => !v)}
            aria-expanded={showExcluded}
            className="flex w-full items-center justify-between gap-2 text-left"
          >
            <span>
              <span className="block text-base font-bold text-slate-900">Explicitly out of scope ({grouped.excluded.length})</span>
              <span className="mt-0.5 block text-sm text-slate-500">These items were explicitly excluded and are never counted as included scope.</span>
            </span>
            <ChevronDown size={18} className={showExcluded ? "shrink-0 rotate-180 text-slate-400 transition" : "shrink-0 text-slate-400 transition"} aria-hidden="true" />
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

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-slate-500">
        <span>
          <FileCheck2 size={12} className="mr-1 inline" aria-hidden="true" />
          Original request preserved unchanged ({requestRecord?.original_text?.length || 0} characters)
        </span>
        <span>Brief version {brief.version}</span>
        {brief.updated_at && <span>Updated {formatDateTime(brief.updated_at)}</span>}
      </div>

      {confirmOpen && (
      <Modal
        title="Approve this project scope?"
        subtitle="Approval freezes an immutable baseline. Later changes are tracked as new versions — earlier approved snapshots are never overwritten."
        onClose={() => {
          if (!approving) setConfirmOpen(false);
        }}
        size="md"
        footer={
          <>
            <button type="button" onClick={() => setConfirmOpen(false)} disabled={approving} className={SECONDARY_BTN}>
              Keep editing
            </button>
            <button type="button" onClick={() => void approveScope()} disabled={approving || !canApprove} className={PRIMARY_BTN}>
              {approving ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Lock size={16} aria-hidden="true" />}
              {approving ? approveStep || "Approving…" : `Approve and freeze baseline${baselineVersion ? ` v${baselineVersion + 1}` : " v1"}`}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-violet-100 bg-violet-50/50 px-4 py-3">
            <p className="text-xs font-bold uppercase tracking-wide text-violet-700">Baseline summary</p>
            <p className="mt-1 text-base font-bold text-slate-900">{displayTitle}</p>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              <div className="rounded-lg bg-white px-2.5 py-2">
                <dt className="text-[11px] font-semibold text-slate-400">Included items</dt>
                <dd className="text-lg font-bold text-slate-900">{totalConfirmed}</dd>
              </div>
              <div className="rounded-lg bg-white px-2.5 py-2">
                <dt className="text-[11px] font-semibold text-slate-400">Still to decide</dt>
                <dd className="text-lg font-bold text-amber-700">{stillToDecideCount}</dd>
              </div>
              <div className="rounded-lg bg-white px-2.5 py-2">
                <dt className="text-[11px] font-semibold text-slate-400">Conflicts</dt>
                <dd className="text-lg font-bold text-rose-700">{grouped.conflict.length}</dd>
              </div>
              <div className="rounded-lg bg-white px-2.5 py-2">
                <dt className="text-[11px] font-semibold text-slate-400">Brief version</dt>
                <dd className="text-lg font-bold text-slate-900">v{brief.version + (dirty ? 1 : 0)}</dd>
              </div>
            </dl>
          </div>

          <ul className="space-y-1.5 text-sm leading-relaxed text-slate-600">
            <li className="flex items-start gap-2">
              <Check size={15} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
              {dirty ? "Your unsaved edits are saved as a new brief version first." : "Your current brief draft is approved as-is."}
            </li>
            <li className="flex items-start gap-2">
              <Check size={15} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
              The plan is refreshed from your latest answers and frozen as a new immutable baseline version.
            </li>
            <li className="flex items-start gap-2">
              <Check size={15} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
              The next step creates your SRS document from this approved baseline — not from the draft.
            </li>
            {(stillToDecideCount > 0 || grouped.conflict.length > 0) && (
              <li className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
                <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
                {stillToDecideCount + grouped.conflict.length} decision{stillToDecideCount + grouped.conflict.length === 1 ? "" : "s"} will stay open and be marked
                “Needs confirmation” in later documents. You can approve with these decisions left open.
              </li>
            )}
          </ul>

          {approving && approveStep && (
            <p role="status" aria-live="polite" className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm font-medium text-slate-600">
              <Loader2 size={15} className="animate-spin text-violet-600" aria-hidden="true" /> {approveStep}
            </p>
          )}
          {approveError && (
            <Notice
              tone="red"
              title="Approval did not finish"
              action={
                <button type="button" onClick={() => void approveScope()} disabled={approving} className={SECONDARY_BTN}>
                  <RefreshCw size={14} aria-hidden="true" /> Retry approval
                </button>
              }
            >
              {approveError}
            </Notice>
          )}
        </div>
      </Modal>
      )}
    </StepScaffold>
  );
}
