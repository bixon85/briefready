"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Download,
  FileText,
  History,
  Layers,
  Loader2,
  Lock,
  Pencil,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import { studioApi } from "@/lib/studio-api";
import type { Analysis, MeResponse } from "@/lib/types";
import {
  cn,
  downloadPromptsPdf,
  formatDateTime,
  humanize,
  isAfter,
  latestAnswerAt,
  type VerifiedDownload,
} from "../helpers";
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
  type Tone,
} from "../ui";

const PLAN_SECTIONS: { key: string; title: string; hint: string }[] = [
  { key: "ui_pages", title: "Screens and user interface", hint: "Pages the application needs so people can complete the confirmed work." },
  { key: "functional_requirements", title: "Features and backend behaviour", hint: "What the application must do, taken from the approved SRS." },
  { key: "data_entities", title: "Data model", hint: "The information the application stores and how." },
  { key: "external_integrations", title: "Integrations", hint: "Outside services or systems the plan depends on." },
  { key: "technical_constraints", title: "Rules, constraints and security", hint: "Dates, limits and rules that must hold." },
  { key: "assumptions_dependencies", title: "Assumptions and dependencies", hint: "Things the plan relies on, plus known risks." },
  { key: "acceptance_criteria", title: "Acceptance and testing", hint: "How we will check the result is correct." },
  { key: "implementation_phases", title: "Delivery phases", hint: "The order of work from setup to handover." },
];

function planItemStatus(status?: string | null): { tone: Tone; label: string } {
  const value = String(status || "").toUpperCase();
  if (value === "CLIENT_CONFIRMED" || value === "CONFIRMED") return { tone: "green", label: "Client confirmed" };
  if (value === "TEAM_PROPOSED" || value === "PROPOSED") return { tone: "violet", label: "Team suggestion" };
  if (value === "TBD" || value === "OPEN" || value === "NEEDS_CONFIRMATION") return { tone: "amber", label: "Needs confirmation" };
  return { tone: "slate", label: humanize(status || "Recorded") };
}

function itemText(item: any): string {
  if (typeof item === "string") return item;
  return String(item?.text ?? item?.name ?? item?.title ?? "");
}

function stringList(value: any): string[] {
  const clean = (s: string) => s.replace(/:\s*None\b/g, "").trim();
  if (Array.isArray(value)) return value.map((entry) => clean(typeof entry === "string" ? entry : String(entry?.text ?? entry?.name ?? JSON.stringify(entry)))).filter(Boolean);
  if (typeof value === "string" && value.trim()) return [clean(value)].filter(Boolean);
  return [];
}

function PlanItemRow({ item }: { item: any }) {
  const status = planItemStatus(item?.status);
  const sources: string[] = Array.isArray(item?.source_requirement_ids) ? item.source_requirement_ids.filter(Boolean) : [];
  return (
    <li className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
      <span className="mt-0.5 shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-500">{item?.id || "—"}</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug text-slate-800">{itemText(item)}</p>
        {sources.length > 0 && <p className="mt-1 break-words text-[11px] text-slate-400">Source: {sources.join(", ")}</p>}
      </div>
      {item?.status && (
        <Badge tone={status.tone} className="shrink-0">
          {status.label}
        </Badge>
      )}
    </li>
  );
}

function PromptGroupCard({
  group,
  latest,
  history,
  viewing,
  onView,
  canEdit,
  canApprove,
  busy,
  editing,
  draftText,
  onStartEdit,
  onChangeDraft,
  onCancelEdit,
  onSaveEdit,
  onApprove,
  onRegenerate,
}: {
  group: any;
  latest: any;
  history: any[];
  viewing: any;
  onView: (groupId: string) => void;
  canEdit: boolean;
  canApprove: boolean;
  busy: string;
  editing: boolean;
  draftText: string;
  onStartEdit: () => void;
  onChangeDraft: (value: string) => void;
  onCancelEdit: () => void;
  onSaveEdit: () => void;
  onApprove: () => void;
  onRegenerate: () => void;
}) {
  const [open, setOpen] = useState(false);
  const isLatest = viewing.id === latest.id;
  const content = viewing.content || {};
  const trace: any[] = Array.isArray(content.traceability) ? content.traceability : [];
  const status = String(viewing.status || "draft").toLowerCase();
  const approved = status === "approved";
  const promptText = viewing.prompt_text || content.prompt_text || "";

  return (
    <article
      className={cn(
        "rounded-2xl border bg-white transition",
        approved ? "border-emerald-200" : "border-slate-200",
        !isLatest && "border-amber-200 bg-amber-50/30",
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-start gap-3 rounded-2xl px-3.5 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 sm:px-4"
      >
        <span
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold",
            approved ? "bg-emerald-100 text-emerald-800" : "bg-violet-100 text-violet-800",
          )}
        >
          {group.group_number}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-bold text-slate-900">{group.title}</span>
            <Badge tone="slate">v{viewing.version}</Badge>
            <Badge tone={approved ? "green" : "amber"} icon={approved}>
              {approved ? "Approved" : "Draft"}
            </Badge>
            {!isLatest && <Badge tone="amber">History version</Badge>}
            {isLatest && history.length > 0 && <Badge tone="slate">{history.length} earlier version{history.length === 1 ? "" : "s"}</Badge>}
          </span>
          <span className="mt-1 block text-xs leading-relaxed text-slate-500">{content.objective || content.role || "Developer instruction group"}</span>
        </span>
        <ChevronDown size={17} className={cn("mt-1 shrink-0 text-slate-400 transition", open && "rotate-180")} aria-hidden="true" />
      </button>

      {open && (
        <div className="border-t border-slate-100 px-3.5 py-4 sm:px-4">
          {!isLatest && (
            <Notice
              tone="amber"
              className="mb-3"
              action={
                <button type="button" onClick={() => onView(latest.id)} className={SECONDARY_BTN}>
                  Back to latest v{latest.version}
                </button>
              }
            >
              Viewing history version v{viewing.version} ({humanize(viewing.status)}). Earlier versions are preserved and read-only here.
            </Notice>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-slate-50/80 px-3 py-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Role</p>
              <p className="mt-0.5 text-sm text-slate-700">{content.role || "Not recorded"}</p>
            </div>
            <div className="rounded-xl bg-slate-50/80 px-3 py-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Objective</p>
              <p className="mt-0.5 text-sm text-slate-700">{content.objective || "Not recorded"}</p>
            </div>
          </div>

          {stringList(content.scope).length > 0 && (
            <div className="mt-3">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Scope</p>
              <ul className="mt-1.5 space-y-1.5">
                {stringList(content.scope).map((entry, index) => (
                  <li key={index} className="flex items-start gap-2 text-sm leading-relaxed text-slate-700">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-violet-400" aria-hidden="true" /> {entry}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {stringList(content.steps).length > 0 && (
            <div className="mt-3">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Steps</p>
              <ol className="mt-1.5 space-y-1.5">
                {stringList(content.steps).map((entry, index) => (
                  <li key={index} className="flex items-start gap-2 text-sm leading-relaxed text-slate-700">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-violet-100 text-[10px] font-bold text-violet-800">{index + 1}</span>
                    {entry}
                  </li>
                ))}
              </ol>
            </div>
          )}

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {stringList(content.deliverables).length > 0 && (
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Deliverables</p>
                <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700">
                  {stringList(content.deliverables).map((entry, index) => (
                    <li key={index}>{entry}</li>
                  ))}
                </ul>
              </div>
            )}
            {stringList(content.acceptance_criteria).length > 0 && (
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Acceptance criteria</p>
                <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700">
                  {stringList(content.acceptance_criteria).map((entry, index) => (
                    <li key={index}>{entry}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {(stringList(content.exclusions).length > 0 || stringList(content.open_decisions).length > 0) && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {stringList(content.exclusions).length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2.5">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Excluded from scope</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-600">
                    {stringList(content.exclusions).map((entry, index) => (
                      <li key={index}>{entry}</li>
                    ))}
                  </ul>
                </div>
              )}
              {stringList(content.open_decisions).length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2.5">
                  <p className="text-xs font-bold uppercase tracking-wide text-amber-700">Open decisions — needs confirmation</p>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-xs leading-relaxed text-amber-900">
                    {stringList(content.open_decisions).map((entry, index) => (
                      <li key={index}>{entry}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {trace.length > 0 && (
            <div className="mt-3">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-400">
                <ClipboardList size={13} aria-hidden="true" /> Requirement traceability ({trace.length})
              </p>
              <div className="thin-scroll mt-1.5 max-w-full overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      {["FR ID", "Requirement", "Source requirement IDs", "Evidence quote", "Acceptance criterion", "SRS section"].map((header) => (
                        <th key={header} scope="col" className="whitespace-nowrap border-b border-slate-200 px-2.5 py-2 font-semibold">
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {trace.map((row, index) => (
                      <tr key={`${row.requirement_id}-${index}`} className="border-b border-slate-100 last:border-0">
                        <td className="whitespace-nowrap px-2.5 py-2 align-top font-mono text-[11px] font-bold text-violet-800">{row.requirement_id}</td>
                        <td className="min-w-[160px] px-2.5 py-2 align-top leading-relaxed text-slate-700">{row.statement}</td>
                        <td className="min-w-[120px] px-2.5 py-2 align-top leading-relaxed text-slate-500">{(row.source_requirement_ids || []).join(", ") || "—"}</td>
                        <td className="min-w-[140px] px-2.5 py-2 align-top leading-relaxed text-slate-600">
                          {(row.evidence_quotes || []).length > 0 ? `“${(row.evidence_quotes || []).join("” “")}”` : "—"}
                        </td>
                        <td className="min-w-[140px] px-2.5 py-2 align-top leading-relaxed text-slate-600">{row.acceptance_criteria || "—"}</td>
                        <td className="whitespace-nowrap px-2.5 py-2 align-top text-slate-500">{row.srs_section || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Edit or inspect instruction text */}
          {editing ? (
            <div className="mt-4">
              <label htmlFor={`prompt-edit-${viewing.id}`} className="text-sm font-semibold text-slate-800">
                Developer instruction text (Group {group.group_number} · draft v{viewing.version})
              </label>
              <textarea
                id={`prompt-edit-${viewing.id}`}
                value={draftText}
                onChange={(event) => onChangeDraft(event.target.value)}
                rows={16}
                className="thin-scroll mt-1.5 w-full rounded-xl border border-violet-200 bg-white px-3 py-2.5 font-mono text-xs leading-relaxed text-slate-800 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-100"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" onClick={onSaveEdit} disabled={busy === `save-${viewing.id}`} className={PRIMARY_BTN}>
                  {busy === `save-${viewing.id}` ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
                  {busy === `save-${viewing.id}` ? "Saving…" : "Save instructions"}
                </button>
                <button type="button" onClick={onCancelEdit} disabled={busy === `save-${viewing.id}`} className={SECONDARY_BTN}>
                  <X size={15} aria-hidden="true" /> Cancel
                </button>
                <span className="text-xs text-slate-500">Saving updates this draft version. Once approved, a group is immutable.</span>
              </div>
            </div>
          ) : (
            <details className="mt-4 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2.5">
              <summary className="cursor-pointer text-xs font-semibold text-slate-600">
                View instruction text ({promptText.length.toLocaleString()} characters)
              </summary>
              <pre className="thin-scroll mt-2 max-h-[340px] overflow-auto whitespace-pre-wrap break-words rounded-lg bg-white p-3 font-mono text-[11px] leading-relaxed text-slate-700">
                {promptText || "No instruction text recorded."}
              </pre>
            </details>
          )}

          {/* Actions (latest version only) */}
          {isLatest && (
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
              {!approved && !editing && (
                <button type="button" onClick={onStartEdit} disabled={!canEdit} title={!canEdit ? "Your role cannot edit developer instructions" : undefined} className={SECONDARY_BTN}>
                  <Pencil size={14} aria-hidden="true" /> Edit instructions
                </button>
              )}
              {!approved && (
                <button
                  type="button"
                  onClick={onApprove}
                  disabled={!canApprove || busy === `approve-${viewing.id}` || editing}
                  title={!canApprove ? "Your role cannot approve developer instructions" : undefined}
                  className={SECONDARY_BTN}
                >
                  {busy === `approve-${viewing.id}` ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
                  Approve Group {group.group_number} (v{viewing.version})
                </button>
              )}
              <button
                type="button"
                onClick={onRegenerate}
                disabled={!canEdit || busy === `regen-${viewing.id}` || editing}
                title={!canEdit ? "Your role cannot regenerate instructions" : "Creates a new draft version from the template; earlier versions are preserved"}
                className={SECONDARY_BTN}
              >
                {busy === `regen-${viewing.id}` ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />}
                Generate new draft version
              </button>
              {approved && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                  <Lock size={12} aria-hidden="true" /> Approved v{viewing.version}
                  {viewing.approved_at ? ` · ${formatDateTime(viewing.approved_at)}` : ""}
                </span>
              )}
            </div>
          )}

          {history.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
              <span className="mr-1 inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
                <History size={13} aria-hidden="true" /> Version history:
              </span>
              {[latest, ...history].map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onView(entry.id)}
                  aria-pressed={viewing.id === entry.id}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-[11px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500",
                    viewing.id === entry.id ? "border-violet-300 bg-violet-50 text-violet-800" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                  )}
                >
                  v{entry.version} · {entry.status === "approved" ? "Approved" : "Draft"}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

export function Step6Plan({
  projectId,
  requestId,
  projectName,
  me,
  can,
  onBack,
  onGoToSrs,
  onGoToScope,
  onContinue,
  onExit,
  onProjectChanged,
  notify,
}: {
  projectId: string;
  requestId: string;
  projectName: string;
  me: MeResponse;
  can: (action: string) => boolean;
  onBack: () => void;
  onGoToSrs: () => void;
  onGoToScope: () => void;
  onContinue: () => void;
  onExit: () => void;
  onProjectChanged?: () => void | Promise<void>;
  notify?: (message: string) => void;
}) {
  const [project, setProject] = useState<any | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [srsDocs, setSrsDocs] = useState<any[]>([]);
  const [session, setSession] = useState<any | null>(null);
  const [allPrompts, setAllPrompts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  const [viewByGroup, setViewByGroup] = useState<Record<number, string>>({});
  const [editingId, setEditingId] = useState("");
  const [draftText, setDraftText] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmError, setConfirmError] = useState("");
  const [approvingPlan, setApprovingPlan] = useState(false);
  const [approveProgress, setApproveProgress] = useState("");
  const [pdfState, setPdfState] = useState<VerifiedDownload | null>(null);
  const [pdfError, setPdfError] = useState("");
  const [generateOpen, setGenerateOpen] = useState(false);
  const flashTimer = useRef<number | null>(null);

  const canEdit = can("studio.edit");
  const canApprove = can("studio.approve");

  const loadPrompts = useCallback(async () => {
    const list = await studioApi.listPrompts(projectId, true);
    setAllPrompts(list || []);
    return list || [];
  }, [projectId]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [projectData, analysisData, srsList, sessions] = await Promise.all([
        studioApi.getProject(projectId),
        api.getAnalysis(requestId).catch(() => null),
        studioApi.listSrs(projectId),
        studioApi.listSessions(projectId),
      ]);
      setProject(projectData);
      setAnalysis(analysisData);
      setSrsDocs(srsList || []);
      let sessionList: any[] = sessions || [];
      let current: any | null = [...sessionList].sort((a, b) =>
        String(b.updated_at || b.created_at || "").localeCompare(String(a.updated_at || a.created_at || "")),
      )[0] || null;
      // Ensure a generated plan exists for projects whose baseline predates the plan view.
      if (projectData?.baseline && (!current || !current.plan || Object.keys(current.plan.items || {}).length === 0)) {
        if (!current || current.status === "approved") {
          current = await studioApi.createSession(projectId);
        }
        current = await studioApi.generatePlan(projectId, current.id);
        sessionList = await studioApi.listSessions(projectId);
      }
      setSession(current);
      await loadPrompts();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load the development plan");
    } finally {
      setLoading(false);
    }
  }, [projectId, requestId, loadPrompts]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    return () => {
      if (flashTimer.current) window.clearTimeout(flashTimer.current);
    };
  }, []);

  const flash = (message: string) => {
    setNotice(message);
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setNotice(""), 6000);
  };

  const baseline = project?.baseline || null;
  const approvedSrs = useMemo(() => {
    const approved = srsDocs.filter((doc) => doc.status === "approved");
    return approved.sort((a, b) => (b.version || 0) - (a.version || 0))[0] || null;
  }, [srsDocs]);

  const latestPrompts = useMemo(() => {
    const map = new Map<number, any>();
    for (const group of allPrompts) {
      if (!map.has(group.group_number)) map.set(group.group_number, group);
    }
    return [...map.values()].sort((a, b) => a.group_number - b.group_number);
  }, [allPrompts]);

  const historyByGroup = useMemo(() => {
    const latestIds = new Set(latestPrompts.map((group) => group.id));
    const map = new Map<number, any[]>();
    for (const group of allPrompts) {
      if (latestIds.has(group.id)) continue;
      const list = map.get(group.group_number) || [];
      list.push(group);
      map.set(group.group_number, list);
    }
    return map;
  }, [allPrompts, latestPrompts]);

  const groupsById = useMemo(() => {
    const map = new Map<string, any>();
    for (const group of allPrompts) map.set(group.id, group);
    return map;
  }, [allPrompts]);

  const plan = session?.plan || null;
  const items = plan?.items || {};
  const arr = (key: string): any[] => (Array.isArray(items[key]) ? items[key] : []);
  const unresolvedTbd = arr("unresolved_tbd");
  const risks = arr("risks");
  const planGeneratedAt = plan?.generated_at || session?.updated_at || "";
  const baselineApprovedAt = baseline?.approved_at || baseline?.created_at || "";
  const latestAnswer = useMemo(() => latestAnswerAt(analysis), [analysis]);
  // A plan generated right before its own baseline is frozen is fresh, not stale:
  // the backend freezes the baseline a few milliseconds after writing the plan.
  // Only flag a baseline newer than the plan when it is NOT the baseline this
  // approved session was frozen against.
  const planBelongsToCurrentBaseline = Boolean(
    session?.status === "approved" && session?.baseline_id && baseline?.id && String(session.baseline_id) === String(baseline.id),
  );
  const planStale = Boolean(
    planGeneratedAt &&
      (isAfter(latestAnswer, planGeneratedAt) || (!planBelongsToCurrentBaseline && isAfter(baselineApprovedAt, planGeneratedAt))),
  );

  const allCounts = useMemo(() => {
    let client = 0;
    let proposed = 0;
    let tbd = 0;
    for (const list of Object.values(items)) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        const status = String(item?.status || "").toUpperCase();
        if (status === "CLIENT_CONFIRMED") client += 1;
        else if (status === "TEAM_PROPOSED") proposed += 1;
        else if (status === "TBD") tbd += 1;
      }
    }
    return { client, proposed, tbd };
  }, [items]);

  const promptsFromCurrentSrs = latestPrompts.length === 7 && approvedSrs && latestPrompts.every((group) => group.srs_id === approvedSrs.id);
  const promptsStale = latestPrompts.length > 0 && !promptsFromCurrentSrs;
  const pendingGroups = latestPrompts.filter((group) => group.status !== "approved");
  const allGroupsApproved = latestPrompts.length === 7 && pendingGroups.length === 0 && promptsFromCurrentSrs;
  const planApproved = Boolean(session && session.status === "approved" && session.baseline_id);
  const referenceSrsId = approvedSrs?.id || latestPrompts[0]?.srs_id || "";
  const referenceSrsVersion = approvedSrs?.version || latestPrompts[0]?.content?.project_context?.srs_version || "—";
  const baselineVersion = baseline?.version ?? plan?.source?.baseline_version ?? session?.baseline?.version ?? "—";

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------
  const generatePrompts = async () => {
    if (!approvedSrs) return;
    setBusy("generate");
    setError("");
    setConfirmError("");
    try {
      await studioApi.generatePrompts(projectId, approvedSrs.id);
      await loadPrompts();
      setViewByGroup({});
      setEditingId("");
      setGenerateOpen(false);
      setNotice(`Seven developer instructions generated from approved SRS v${approvedSrs.version}. Earlier versions remain in history.`);
      notify?.(`Seven developer instructions generated from SRS v${approvedSrs.version}.`);
      await onProjectChanged?.();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not generate developer instructions";
      if (generateOpen) setConfirmError(message);
      else setError(message);
    } finally {
      setBusy("");
    }
  };

  const startEdit = (group: any) => {
    setEditingId(group.id);
    setDraftText(group.prompt_text || group.content?.prompt_text || "");
    setError("");
  };

  const saveEdit = async (group: any) => {
    if (!draftText.trim()) {
      setError("Instruction text cannot be empty. Your draft text is still here.");
      return;
    }
    setBusy(`save-${group.id}`);
    setError("");
    try {
      await studioApi.patchPrompt(projectId, group.id, { prompt_text: draftText });
      await loadPrompts();
      setEditingId("");
      setDraftText("");
      flash(`Group ${group.group_number} saved at draft v${group.version}. Approve the group when you are happy with it.`);
    } catch (err) {
      setError(`${err instanceof Error ? err.message : "Could not save instructions"}. Not saved yet. Retry saving; your text is still here.`);
    } finally {
      setBusy("");
    }
  };

  const approveGroup = async (group: any) => {
    setBusy(`approve-${group.id}`);
    setError("");
    try {
      await studioApi.approvePrompt(projectId, group.id);
      await loadPrompts();
      flash(`Group ${group.group_number} v${group.version} approved and frozen.`);
      notify?.(`Group ${group.group_number} approved.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not approve the group");
    } finally {
      setBusy("");
    }
  };

  const regenerateGroup = async (group: any) => {
    setBusy(`regen-${group.id}`);
    setError("");
    try {
      const created = await studioApi.regeneratePrompt(projectId, group.id);
      await loadPrompts();
      setViewByGroup((prev) => ({ ...prev, [group.group_number]: created.id }));
      setEditingId("");
      flash(`Group ${group.group_number} v${created.version} draft created from the template. v${group.version} remains in history.`);
      notify?.(`Group ${group.group_number} new draft v${created.version} created.`);
      await onProjectChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not regenerate the group");
    } finally {
      setBusy("");
    }
  };

  const approveDevelopmentPlan = async (autoContinue = false) => {
    if (!promptsFromCurrentSrs) {
      const msg = "Generate the seven developer instructions from the currently approved SRS before approving the plan.";
      setConfirmError(msg);
      if (autoContinue) setError(msg);
      return;
    }
    if (!canApprove) {
      const msg = "Your role cannot approve developer instructions. Ask a workspace owner or admin for approval access.";
      setConfirmError(msg);
      if (autoContinue) setError(msg);
      return;
    }
    setApprovingPlan(true);
    setConfirmError("");
    setError("");
    try {
      const targets = latestPrompts.filter((group) => group.status !== "approved");
      for (let index = 0; index < targets.length; index += 1) {
        const group = targets[index];
        setApproveProgress(`Approving Group ${group.group_number} of 7 (${group.title})…`);
        await studioApi.approvePrompt(projectId, group.id);
      }
      setApproveProgress("Confirming all seven groups…");
      await loadPrompts();
      setConfirmOpen(false);
      flash("Development plan approved. All seven developer instructions are frozen at their approved versions.");
      notify?.("Development plan approved — all 7 developer instructions frozen.");
      await onProjectChanged?.();
      if (autoContinue) onContinue();
    } catch (err) {
      const msg = `${err instanceof Error ? err.message : "Approval failed"}. Groups approved so far remain approved; retry to finish the rest.`;
      setConfirmError(msg);
      if (autoContinue) setError(msg);
      await loadPrompts().catch(() => null);
    } finally {
      setApprovingPlan(false);
      setApproveProgress("");
    }
  };

  const exportPromptsPdf = async () => {
    setBusy("pdf");
    setPdfError("");
    setPdfState(null);
    try {
      const result = await downloadPromptsPdf(projectId, `developer-instructions-v${referenceSrsVersion}.pdf`);
      setPdfState(result);
      notify?.(`Developer instructions PDF downloaded (${Math.round(result.size / 1024)} KB, verified).`);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : "PDF export failed. Your instructions are safe — retry export.");
    } finally {
      setBusy("");
    }
  };

  // -------------------------------------------------------------------------
  // Render guards
  // -------------------------------------------------------------------------
  if (loading) {
    return (
      <StepScaffold step={6} title="Your development plan" intro="Loading the plan and developer instructions…" onExit={onExit}>
        <LoadingCard label="Loading your development plan…" />
      </StepScaffold>
    );
  }

  if (loadError) {
    return (
      <StepScaffold step={6} title="Your development plan" intro="We could not load the development plan." onExit={onExit}>
        <Notice
          tone="red"
          title="Development plan could not be loaded"
          action={
            <button type="button" onClick={() => void load()} className={PRIMARY_BTN}>
              <RefreshCw size={15} aria-hidden="true" /> Retry
            </button>
          }
        >
          {loadError}
        </Notice>
        <GuidedFooter onBack={onBack} />
      </StepScaffold>
    );
  }

  if (!baseline || !approvedSrs) {
    return (
      <StepScaffold step={6} title="Your development plan" intro="The development plan and developer instructions are built from an approved SRS." onExit={onExit}>
        <Notice
          tone="amber"
          title="Approve your SRS document first"
          action={
            <button type="button" onClick={baseline ? onGoToSrs : onGoToScope} className={PRIMARY_BTN}>
              {baseline ? "Go to Step 5 — SRS document" : "Go to Step 4 — Confirm scope"}
            </button>
          }
        >
          {baseline
            ? "Step 6 turns the approved SRS into an implementation plan and seven developer instructions. Approve the SRS to continue."
            : "Approve the project scope baseline first, then create and approve the SRS."}
        </Notice>
        <GuidedFooter onBack={onBack} />
      </StepScaffold>
    );
  }

  const readinessTone: Tone = allGroupsApproved && unresolvedTbd.length === 0 ? "green" : "amber";
  const readinessText = !planApproved
    ? "This plan is a draft refresh — approve the updated scope in Step 4 to freeze a new baseline."
    : unresolvedTbd.length > 0
      ? `${unresolvedTbd.length} open decision${unresolvedTbd.length === 1 ? "" : "s"} still need confirmation — the plan is not complete while they remain open.`
      : !promptsFromCurrentSrs
        ? "Developer instructions have not been generated from the approved SRS yet."
        : !allGroupsApproved
          ? `${pendingGroups.length} developer instruction group${pendingGroups.length === 1 ? "" : "s"} still waiting for approval.`
          : "All seven developer instructions are approved and ready for build planning.";

  return (
    <StepScaffold
      step={6}
      title="Your development plan"
      intro="BriefReady has organized the work needed to build the application from your approved SRS, with seven developer instructions underneath."
      onExit={onExit}
      width="wide"
      stickyFooter
      headerAside={<span className="text-xs font-semibold text-slate-500">Approved SRS v{approvedSrs.version} · Baseline v{baselineVersion}</span>}
      footer={(() => {
        const needsGenerate = planApproved && !planStale && !promptsFromCurrentSrs;
        const canQuickApprove = planApproved && !planStale && promptsFromCurrentSrs && !allGroupsApproved && canApprove;
        const isReady = allGroupsApproved && planApproved && !planStale;
        const label = needsGenerate
          ? "Generate 7 instructions"
          : canQuickApprove
            ? "Approve plan & continue"
            : "Continue to build application";
        const action = needsGenerate
          ? () => void generatePrompts()
          : canQuickApprove
            ? () => void approveDevelopmentPlan(true)
            : onContinue;
        return (
          <GuidedFooter
            onBack={onBack}
            backLabel="Back to SRS"
            onNext={action}
            nextLabel={label}
            busy={busy === "generate" || approvingPlan}
            nextDisabled={!isReady && !needsGenerate && !canQuickApprove}
            nextReason={
              planStale
                ? "Your answers or baseline changed after this plan was generated. Review and approve the updated scope in Step 4 first."
                : !planApproved
                  ? "Freeze the updated plan by approving the updated project scope in Step 4."
                  : !allGroupsApproved && !canApprove
                    ? "Your role cannot approve developer instructions. Ask a workspace owner or admin."
                    : undefined
            }
            status={
              approvingPlan
                ? approveProgress || "Approving remaining developer instructions…"
                : busy === "generate"
                  ? "Generating 7 developer instruction groups from the approved SRS…"
                  : isReady
                    ? `Development plan ready · plan v${plan?.version ?? session?.plan_version ?? 1} · SRS v${approvedSrs.version} · all 7 instructions approved.`
                    : needsGenerate
                      ? "Click Generate 7 instructions to prepare the plan without scrolling."
                      : canQuickApprove
                        ? `One click approves all ${pendingGroups.length} remaining group${pendingGroups.length === 1 ? "" : "s"} and moves straight to Step 7.`
                        : "Approve the plan to unlock Step 7."
            }
          />
        );
      })()}
    >
      {notice && (
        <Notice tone="green" title="Saved">
          {notice}
        </Notice>
      )}
      {error && (
        <Notice tone="red" title="Something needs attention">
          {error}
        </Notice>
      )}

      {planStale && (
        <Notice
          tone="amber"
          title="Your earlier answer changed — this plan needs an update"
          action={
            <button type="button" onClick={onGoToScope} className={SECONDARY_BTN}>
              Review updated scope (Step 4) <ArrowRight size={14} aria-hidden="true" />
            </button>
          }
        >
          Your earlier answer changed after this plan was generated. Review and approve the updated project scope in Step 4; the plan and developer instructions will then be refreshed from the new
          baseline. Earlier approved versions stay intact.
        </Notice>
      )}
      {promptsStale && (
        <Notice
          tone="amber"
          title="Developer instructions do not match the approved SRS"
          action={
            <button type="button" onClick={() => { setConfirmError(""); setGenerateOpen(true); }} disabled={!canEdit || busy === "generate"} className={SECONDARY_BTN}>
              <RefreshCw size={14} aria-hidden="true" /> Generate updated instructions
            </button>
          }
        >
          {latestPrompts.length < 7
            ? `Only ${latestPrompts.length} of 7 developer instruction groups exist.`
            : `These instructions were generated from a different SRS version. The approved SRS is v${approvedSrs.version}.`}{" "}
          Generate new versions from approved SRS v{approvedSrs.version} so the plan points at the correct approved baseline. Earlier versions remain in history.
        </Notice>
      )}
      {pdfError && (
        <Notice
          tone="red"
          title="PDF export failed"
          action={
            <button type="button" onClick={() => void exportPromptsPdf()} disabled={busy === "pdf"} className={SECONDARY_BTN}>
              <RefreshCw size={14} aria-hidden="true" /> Retry export
            </button>
          }
        >
          {pdfError}
        </Notice>
      )}

      {/* Summary header */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_6px_24px_rgba(76,66,140,0.05)] sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-violet-700">Development plan</p>
            <h2 className="mt-1 text-xl font-bold leading-tight text-slate-900 sm:text-2xl">{projectName}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge tone="green">Baseline v{baselineVersion}</Badge>
              <Badge tone="green">SRS v{approvedSrs.version} approved</Badge>
              <Badge tone="slate">Plan v{plan?.version ?? session?.plan_version ?? 1}</Badge>
              <Badge tone={planApproved ? "green" : "amber"}>{planApproved ? "Plan approved with baseline" : "Plan draft"}</Badge>
            </div>
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <button type="button" onClick={() => void exportPromptsPdf()} disabled={busy === "pdf" || latestPrompts.length === 0} className={SECONDARY_BTN}>
              {busy === "pdf" ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
              Export instructions PDF
            </button>
            {!allGroupsApproved ? (
              <button
                type="button"
                onClick={() => { setConfirmError(""); setConfirmOpen(true); }}
                disabled={!promptsFromCurrentSrs || !planApproved}
                title={
                  !promptsFromCurrentSrs
                    ? "Generate the seven developer instructions from the approved SRS first"
                    : !planApproved
                      ? "Approve the updated project scope in Step 4 first"
                      : "Approve the development plan and every remaining draft group"
                }
                className={PRIMARY_BTN}
              >
                <ShieldCheck size={16} aria-hidden="true" /> Approve development plan
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
                <CheckCircle2 size={16} aria-hidden="true" /> Development plan approved
              </span>
            )}
          </div>
        </div>

        <div className={cn("mt-3 flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-sm leading-relaxed", readinessTone === "green" ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900")}>
          {readinessTone === "green" ? <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" /> : <AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />}
          <div>
            <p className="font-semibold">Implementation readiness</p>
            <p className="text-xs leading-relaxed sm:text-sm">{readinessText}</p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-500">
          <span><strong className="text-emerald-700">{allCounts.client}</strong> client-confirmed plan items</span>
          <span><strong className="text-violet-700">{allCounts.proposed}</strong> team suggestions (not approved scope)</span>
          <span><strong className="text-amber-700">{allCounts.tbd}</strong> TBD plan items</span>
          {planGeneratedAt && <span>Generated {formatDateTime(planGeneratedAt)}</span>}
          {session?.id && <span>Session {String(session.session_id || session.id).slice(0, 8)}…</span>}
        </div>

        <details className="mt-3 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs text-slate-500">
          <summary className="cursor-pointer font-semibold text-slate-600">What the labels mean</summary>
          <dl className="mt-2 grid gap-2 sm:grid-cols-3">
            <div><dt className="font-semibold text-emerald-700">Client confirmed</dt><dd>Stated in your request or an answer you gave — part of the agreed scope.</dd></div>
            <div><dt className="font-semibold text-violet-700">Team suggestion</dt><dd>Proposed by BriefReady to complete the plan — not approved scope until you accept it.</dd></div>
            <div><dt className="font-semibold text-amber-700">Needs confirmation</dt><dd>Still undecided — carried forward openly as a TBD, never invented.</dd></div>
          </dl>
        </details>
      </section>

      {!planApproved && (
        <Notice
          tone="amber"
          title="This plan is not yet linked to a frozen baseline"
          action={
            <button type="button" onClick={onGoToScope} className={SECONDARY_BTN}>
              Go to Step 4 scope
            </button>
          }
        >
          The plan shown here was refreshed from newer answers. Approve the updated project scope in Step 4 to freeze a new immutable baseline before approving the development plan.
        </Notice>
      )}

      {/* Unresolved blockers */}
      {unresolvedTbd.length > 0 && (
        <SectionCard
          title={
            <span className="flex items-center gap-2">
              <AlertTriangle size={17} className="text-amber-600" aria-hidden="true" /> Needs a decision before build ({unresolvedTbd.length})
            </span>
          }
          subtitle="These items are unresolved in the approved baseline. They stay visible here and in the SRS; the generated prototype cannot fully implement them until they are confirmed."
          actions={
            <button type="button" onClick={onGoToScope} className={SECONDARY_BTN}>
              Review scope answers
            </button>
          }
        >
          <ul className="grid gap-2 sm:grid-cols-2">
            {unresolvedTbd.map((item, index) => (
              <li key={`${item.id || index}`} className="rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2.5">
                <p className="font-mono text-[11px] font-bold text-amber-800">{item.id || `TBD-${index + 1}`}</p>
                <p className="mt-0.5 text-sm leading-snug text-amber-950">{itemText(item).replace(/^Confirm:\s*/i, "")}</p>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      {/* Plan checklist (collapsed by default so users can proceed in 1 click without scrolling) */}
      <details className="group rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Layers size={17} className="text-violet-600" aria-hidden="true" /> Detailed implementation checklist ({PLAN_SECTIONS.length} sections)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Optional technical breakdown generated from baseline v{baselineVersion} and SRS v{approvedSrs.version}. Click to inspect or skip straight to Build.
            </p>
          </div>
          <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600 transition group-open:bg-violet-50 group-open:text-violet-700">
            <span className="group-open:hidden">Show checklist</span>
            <span className="hidden group-open:inline">Hide checklist</span>
          </span>
        </summary>
        <ol className="mt-4 space-y-3">
          {PLAN_SECTIONS.map((section, sectionIndex) => {
            const list = arr(section.key);
            const extended = expandedSections[section.key];
            const visible = extended ? list : list.slice(0, 4);
            const emptyNote =
              section.key === "external_integrations"
                ? "No external integrations are confirmed in this plan — none are assumed."
                : "None recorded in the generated plan for this section.";
            return (
              <li key={section.key} className="rounded-2xl border border-slate-200 bg-slate-50/50 p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-violet-600 text-xs font-bold text-white">{sectionIndex + 1}</span>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900">{section.title}</h3>
                      <p className="text-xs leading-relaxed text-slate-500">{section.hint}</p>
                    </div>
                  </div>
                  <Badge tone={list.length > 0 ? "slate" : "slate"}>{list.length} item{list.length === 1 ? "" : "s"}</Badge>
                </div>
                {list.length === 0 ? (
                  <p className="mt-2 rounded-xl border border-dashed border-slate-200 bg-white px-3 py-2.5 text-xs text-slate-500">{emptyNote}</p>
                ) : (
                  <>
                    <ul className="mt-2.5 space-y-2">
                      {visible.map((item, index) => (
                        <PlanItemRow key={`${item?.id || index}-${index}`} item={item} />
                      ))}
                    </ul>
                    {list.length > 4 && (
                      <button
                        type="button"
                        onClick={() => setExpandedSections((prev) => ({ ...prev, [section.key]: !prev[section.key] }))}
                        className={cn(QUIET_BTN, "mt-2")}
                        aria-expanded={Boolean(extended)}
                      >
                        {extended ? "Show fewer" : `Show all ${list.length} items`}
                      </button>
                    )}
                  </>
                )}
                {section.key === "assumptions_dependencies" && risks.length > 0 && (
                  <div className="mt-2.5">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Risks to watch</p>
                    <ul className="mt-1.5 space-y-1.5">
                      {risks.slice(0, extended ? risks.length : 3).map((item, index) => (
                        <PlanItemRow key={`risk-${item?.id || index}`} item={item} />
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </details>

      {/* Developer instructions */}
      <SectionCard
        title={
          <span className="flex items-center gap-2">
            <FileText size={17} className="text-violet-600" aria-hidden="true" /> Developer instructions ({latestPrompts.length} of 7 groups)
          </span>
        }
        subtitle={
          promptsFromCurrentSrs
            ? `Seven ordered instruction groups generated from approved SRS v${approvedSrs.version}. Each group keeps its own version and approval.`
            : "Generate seven ordered instruction groups from the approved SRS. Each group keeps its own version and approval."
        }
        actions={
          <>
            {pdfState && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                <CheckCircle2 size={13} aria-hidden="true" /> {pdfState.filename} · {Math.round(pdfState.size / 1024)} KB · {pdfState.detail}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <span className={`h-1.5 w-1.5 rounded-full ${allGroupsApproved ? "bg-emerald-500" : "bg-amber-500"}`} />
              {allGroupsApproved ? "7 / 7 approved" : `${latestPrompts.length - pendingGroups.length} / 7 approved`}
            </span>
          </>
        }
      >
        {latestPrompts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-violet-200 bg-violet-50/40 px-4 py-6 text-center">
            <Sparkles size={22} className="mx-auto text-violet-500" aria-hidden="true" />
            <h3 className="mt-2 text-base font-bold text-slate-900">Create the seven developer instructions</h3>
            <p className="mx-auto mt-1 max-w-xl text-sm leading-relaxed text-slate-500">
              BriefReady builds seven ordered instruction groups from approved SRS v{approvedSrs.version}: planning, UI/UX, architecture, frontend, backend, security/testing and delivery. Every
              frontend instruction references real functional requirement IDs and their source evidence.
            </p>
            {error && <p role="alert" className="mt-2 text-sm font-semibold text-rose-700">{error}</p>}
            <button type="button" onClick={() => void generatePrompts()} disabled={!canEdit || busy === "generate"} className={cn(PRIMARY_BTN, "mt-4")}>
              {busy === "generate" ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />}
              {busy === "generate" ? "Generating instructions…" : "Generate seven developer instructions"}
            </button>
            {!canEdit && <p className="mt-2 text-xs text-amber-700">Your role cannot generate developer instructions. Ask a workspace owner or admin for edit access.</p>}
          </div>
        ) : (
          <div className="space-y-2.5">
            {latestPrompts.map((group) => {
              const history = historyByGroup.get(group.group_number) || [];
              const viewingId = viewByGroup[group.group_number];
              const viewing = (viewingId && groupsById.get(viewingId)) || group;
              return (
                <PromptGroupCard
                  key={group.group_number}
                  group={group}
                  latest={group}
                  history={history}
                  viewing={viewing}
                  onView={(groupId) => setViewByGroup((prev) => ({ ...prev, [group.group_number]: groupId }))}
                  canEdit={canEdit}
                  canApprove={canApprove}
                  busy={busy}
                  editing={editingId === group.id && viewing.id === group.id}
                  draftText={draftText}
                  onStartEdit={() => startEdit(group)}
                  onChangeDraft={setDraftText}
                  onCancelEdit={() => { setEditingId(""); setDraftText(""); }}
                  onSaveEdit={() => void saveEdit(group)}
                  onApprove={() => void approveGroup(group)}
                  onRegenerate={() => void regenerateGroup(group)}
                />
              );
            })}
            {latestPrompts.length < 7 && (
              <Notice
                tone="amber"
                title={`Only ${latestPrompts.length} of 7 groups are present`}
                action={
                  <button type="button" onClick={() => { setConfirmError(""); setGenerateOpen(true); }} disabled={!canEdit || busy === "generate"} className={SECONDARY_BTN}>
                    Generate all seven groups
                  </button>
                }
              >
                The developer instruction pack must contain all seven ordered groups. Generate a complete set from approved SRS v{approvedSrs.version}.
              </Notice>
            )}
            <p className="px-1 text-xs leading-relaxed text-slate-500">
              Saving edits updates the current draft version. Approved groups are immutable — use “Generate new draft version” to create a fresh draft from the template while keeping earlier
              versions in history.
            </p>
          </div>
        )}
      </SectionCard>

      {/* Approve development plan confirmation */}
      {confirmOpen && (
      <Modal
        title="Approve the development plan?"
        subtitle="Every remaining draft group is approved at its current version. Each group keeps its own version and is frozen individually."
        onClose={() => { if (!approvingPlan) setConfirmOpen(false); }}
        size="lg"
        footer={
          <>
            <button type="button" onClick={() => setConfirmOpen(false)} disabled={approvingPlan} className={SECONDARY_BTN}>
              Keep reviewing
            </button>
            <button type="button" onClick={() => void approveDevelopmentPlan()} disabled={approvingPlan || !canApprove} className={PRIMARY_BTN}>
              {approvingPlan ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <ShieldCheck size={16} aria-hidden="true" />}
              {approvingPlan ? approveProgress || "Approving…" : `Approve plan & ${pendingGroups.length} group${pendingGroups.length === 1 ? "" : "s"}`}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-violet-100 bg-violet-50/50 px-4 py-3 text-sm leading-relaxed text-slate-700">
            <p className="font-bold text-slate-900">{projectName}</p>
            <p className="mt-1">
              Development plan linked to baseline v{baselineVersion} and approved SRS v{approvedSrs.version}. Approving creates immutable approvals for each draft group below through the
              existing per-group approval API; earlier versions remain in history.
            </p>
          </div>
          <ul className="space-y-1.5">
            {latestPrompts.map((group) => {
              const approved = group.status === "approved";
              return (
                <li key={group.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 font-medium text-slate-800">
                    {group.group_number}. {group.title} <span className="text-slate-400">· v{group.version}</span>
                  </span>
                  <Badge tone={approved ? "green" : "amber"} icon={approved}>
                    {approved ? "Already approved — unchanged" : "Will be approved and frozen"}
                  </Badge>
                </li>
              );
            })}
          </ul>
          {!planApproved && <Notice tone="red">This plan is not linked to a frozen baseline. Close this dialog and approve the updated project scope in Step 4 first.</Notice>}
          {confirmError && (
            <Notice tone="red" title="Plan approval did not finish">
              {confirmError}
            </Notice>
          )}
        </div>
      </Modal>
      )}

      {/* Generate / refresh all prompts confirmation */}
      {generateOpen && (
      <Modal
        title="Generate seven developer instructions?"
        subtitle={`New draft versions are generated from approved SRS v${approvedSrs.version}. Earlier versions are kept in history.`}
        onClose={() => { if (busy !== "generate") setGenerateOpen(false); }}
        size="md"
        footer={
          <>
            <button type="button" onClick={() => setGenerateOpen(false)} disabled={busy === "generate"} className={SECONDARY_BTN}>
              Cancel
            </button>
            <button type="button" onClick={() => void generatePrompts()} disabled={busy === "generate" || !canEdit} className={PRIMARY_BTN}>
              {busy === "generate" ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />}
              {busy === "generate" ? "Generating instructions…" : "Generate seven draft groups"}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-sm leading-relaxed text-slate-600">
          <p>
            All seven groups (planning, UI/UX, architecture, frontend, backend, integration/security/testing, deployment) are generated from the approved baseline v{baselineVersion} and SRS v
            {approvedSrs.version}.
          </p>
          <p>
            Generating creates a fresh draft version for <strong>every</strong> group. Any new drafts supersede earlier versions in the list (including previously approved ones), but the older
            versions stay available in each group’s history. Group 4 (Frontend Development) will reference the real functional requirement IDs and traceability rows from the SRS.
          </p>
          {confirmError && <Notice tone="red" title="Instructions were not generated">{confirmError}</Notice>}
        </div>
      </Modal>
      )}
    </StepScaffold>
  );
}
