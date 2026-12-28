"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Ban,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Code2,
  FileCode2,
  FolderTree,
  Hammer,
  Layers,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Workflow,
  XCircle,
} from "lucide-react";
import { studioApi } from "@/lib/studio-api";
import type { MeResponse } from "@/lib/types";
import { cn, formatDateTime, humanize } from "../helpers";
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
import { FileWorkbench } from "../FileWorkbench";

const TERMINAL = ["READY", "FAILED", "CANCELLED"];
const ACTIVE = ["QUEUED", "GENERATING", "VALIDATING", "BUILDING", "TESTING", "REPAIRING"];

const TEMPLATE_FILES = [
  "server.js",
  "lib/app.js",
  "public/index.html",
  "public/styles.css",
  "public/app.js",
  "data/db.json",
  "tests/app.test.js",
  "package.json",
  "project.config.json",
  "README.md",
  ".env.example",
  "srs_traceability.json",
];

const BUILD_PHASES = ["PLANNING", "GENERATING", "VALIDATING", "TESTING", "READY"] as const;

function buildPhaseIndex(status?: string | null, phase?: string | null): number {
  const s = String(status || "").toUpperCase();
  const p = String(phase || "").toUpperCase();
  if (s === "READY") return 4;
  if (p === "TESTING" || s === "TESTING" || s === "REPAIRING") return 3;
  if (p === "VALIDATING" || s === "VALIDATING") return 2;
  if (p === "GENERATING" || p === "BUILDING" || s === "GENERATING" || s === "QUEUED") return 1;
  return 0;
}

function buildStatus(status?: string | null): { tone: Tone; label: string } {
  const value = String(status || "").toUpperCase();
  if (value === "READY") return { tone: "green", label: "Ready" };
  if (value === "WAITING_FOR_APPROVAL") return { tone: "amber", label: "Waiting for your approval" };
  if (value === "FAILED") return { tone: "red", label: "Build failed" };
  if (value === "CANCELLED") return { tone: "slate", label: "Cancelled" };
  if (value === "QUEUED") return { tone: "blue", label: "Queued" };
  if (value === "REPAIRING") return { tone: "violet", label: "Repairing" };
  if (ACTIVE.includes(value)) return { tone: "blue", label: `Building — ${humanize(value)}` };
  return { tone: "slate", label: humanize(status || "Unknown") };
}

function latestGenerationEvent(detail: any): any | null {
  const events: any[] = Array.isArray(detail?.events) ? detail.events : [];
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const meta = events[i]?.meta || {};
    if (meta.generation || meta.generator) {
      return { ...(meta.generation || {}), generator: meta.generator || meta.generation?.generator, event: events[i] };
    }
  }
  return null;
}

function RequirementRow({ row, label }: { row: any; label: string }) {
  const files: string[] = Array.isArray(row?.implementation) ? row.implementation : [];
  return (
    <li className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-violet-200/80 hover:shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md bg-violet-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-violet-800">{row?.fr_id || "—"}</span>
            <Badge tone={label === "automated" ? "green" : "amber"}>{label === "automated" ? "Automated template coverage" : "Manual acceptance required"}</Badge>
          </div>
          <p className="mt-1 text-sm font-medium leading-snug text-slate-800">{row?.statement || "No statement recorded"}</p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
            {row?.test_strategy || "No test strategy recorded."}
            {files.length > 0 && (
              <>
                {" "}
                · Files: <span className="font-mono text-slate-600">{files.join(", ")}</span>
              </>
            )}
          </p>
        </div>
      </div>
    </li>
  );
}

export function Step7Build({
  projectId,
  projectName,
  can,
  onBack,
  onGoToSrs,
  onGoToQuestions,
  onContinue,
  onExit,
  onProjectChanged,
  notify,
}: {
  projectId: string;
  projectName: string;
  can: (action: string) => boolean;
  onBack: () => void;
  onGoToSrs: () => void;
  onGoToQuestions: () => void;
  onContinue: () => void;
  onExit: () => void;
  onProjectChanged?: () => void | Promise<void>;
  notify?: (message: string) => void;
}) {
  const [project, setProject] = useState<any | null>(null);
  const [srsDocs, setSrsDocs] = useState<any[]>([]);
  const [prompts, setPrompts] = useState<any[]>([]);
  const [builds, setBuilds] = useState<any[]>([]);
  const [files, setFiles] = useState<any[]>([]);
  const [selectedBuildId, setSelectedBuildId] = useState("");
  const [detail, setDetail] = useState<any | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [confirmError, setConfirmError] = useState("");
  const [newPlanOpen, setNewPlanOpen] = useState(false);
  const [newPlanError, setNewPlanError] = useState("");
  const [showAllPages, setShowAllPages] = useState(false);
  const eventsEndRef = useRef<HTMLDivElement>(null);

  // The backend authorises build planning/start/cancel/retry with studio.edit
  // and the separate builder-plan approval with studio.approve.
  const canBuild = can("studio.edit");
  const canApproveBuild = can("studio.approve");
  const canEdit = can("studio.edit");

  const loadBuildDetail = useCallback(
    async (buildId: string) => {
      if (!buildId) {
        setDetail(null);
        return;
      }
      setDetailLoading(true);
      try {
        const data = await studioApi.getBuild(projectId, buildId);
        setDetail(data);
        if (data?.status === "READY") {
          const list = await studioApi.listFiles(projectId).catch(() => []);
          setFiles(list || []);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load the build job");
      } finally {
        setDetailLoading(false);
      }
    },
    [projectId],
  );

  const loadAll = useCallback(
    async (preferBuildId?: string) => {
      setLoading(true);
      setLoadError("");
      try {
        const [projectData, srsList, allPrompts, buildList] = await Promise.all([
          studioApi.getProject(projectId),
          studioApi.listSrs(projectId),
          studioApi.listPrompts(projectId, true),
          studioApi.listBuilds(projectId),
        ]);
        setProject(projectData);
        setSrsDocs(srsList || []);
        setPrompts(allPrompts || []);
        const list: any[] = buildList || [];
        setBuilds(list);
        const nextId = preferBuildId && list.some((b) => b.id === preferBuildId) ? preferBuildId : list[0]?.id || "";
        setSelectedBuildId(nextId);
        setDetail(null);
        if (nextId) await loadBuildDetail(nextId);
        else setFiles([]);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : "Could not load the build stage");
      } finally {
        setLoading(false);
      }
    },
    [projectId, loadBuildDetail],
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const baseline = project?.baseline || null;
  const approvedSrs = useMemo(() => {
    const approved = (srsDocs || []).filter((doc) => doc.status === "approved");
    return approved.sort((a, b) => (b.version || 0) - (a.version || 0))[0] || null;
  }, [srsDocs]);

  const latestPrompts = useMemo(() => {
    const map = new Map<number, any>();
    for (const group of prompts) if (!map.has(group.group_number)) map.set(group.group_number, group);
    return [...map.values()].sort((a, b) => a.group_number - b.group_number);
  }, [prompts]);

  const promptsReady =
    latestPrompts.length === 7 &&
    Boolean(approvedSrs) &&
    latestPrompts.every((group) => group.status === "approved" && group.srs_id === approvedSrs.id);

  // Derived from currently selected job
  const selected = detail || builds.find((b) => b.id === selectedBuildId) || null;
  const plan = selected?.plan || {};
  const status = String(selected?.status || "").toUpperCase();
  const statusMeta = buildStatus(status);
  const isTerminal = TERMINAL.includes(status);
  const isActive = ACTIVE.includes(status);
  const isWaiting = status === "WAITING_FOR_APPROVAL";
  const isReady = status === "READY";

  const latestReady = useMemo(() => builds.find((b) => b.status === "READY") || null, [builds]);
  const latestReadyIndex = latestReady ? builds.findIndex((b) => b.id === latestReady.id) : -1;

  const planStale = useMemo(() => {
    if (!selected || !plan || !Object.keys(plan).length) return false;
    const baselineMismatch = plan.baseline_id && baseline?.id && plan.baseline_id !== baseline.id;
    const srsMismatch = plan.srs_id && approvedSrs?.id && plan.srs_id !== approvedSrs.id;
    return Boolean(baselineMismatch || srsMismatch);
  }, [selected, plan, baseline, approvedSrs]);

  const requirementMap: any[] = Array.isArray(plan.requirement_map) ? plan.requirement_map : [];
  const automatedRows = requirementMap.filter((row) => String(row.coverage || "").toLowerCase() === "automated");
  const manualRows = requirementMap.filter((row) => String(row.coverage || "").toLowerCase() !== "automated");
  const mapIds = new Set(requirementMap.map((row) => String(row.fr_id || "")));
  const srsFrs: any[] = approvedSrs?.functional_requirements || approvedSrs?.content?.functional_requirements || [];
  const notIncludedRows = srsFrs.filter((fr) => fr?.id && !mapIds.has(String(fr.id)));
  const blockers: any[] = Array.isArray(plan.blockers) ? plan.blockers : [];
  const proposals: any[] = Array.isArray(plan.proposals) ? plan.proposals : [];
  const pages: any[] = Array.isArray(plan.pages) ? plan.pages : [];
  const roles: string[] = Array.isArray(plan.roles) ? plan.roles : [];
  const workflows: string[] = Array.isArray(plan.workflows) ? plan.workflows : [];
  const entities: any[] = Array.isArray(plan.entities) ? plan.entities : [];
  const apis: any[] = Array.isArray(plan.apis) ? plan.apis : [];
  const integrations: any[] = Array.isArray(plan.integrations) ? plan.integrations : [];
  const generation = latestGenerationEvent(selected);
  const events: any[] = Array.isArray(selected?.events) ? selected.events : [];

  // Poll active job until it reaches a terminal state.
  useEffect(() => {
    if (!selectedBuildId || !detail) return;
    const currentStatus = String(detail.status || "").toUpperCase();
    if (TERMINAL.includes(currentStatus)) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const fresh = await studioApi.getBuild(projectId, selectedBuildId);
        if (cancelled) return;
        setDetail(fresh);
        setBuilds((prev) => prev.map((b) => (b.id === fresh.id ? { ...b, ...fresh } : b)));
      } catch {
        // Transient poll error — the next tick retries; the persisted job is unaffected.
      }
    };
    const timer = window.setInterval(() => void tick(), 1500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [projectId, selectedBuildId, detail]);

  // When a job reaches READY/FAILED/CANCELLED, refresh derived data.
  const terminalKey = detail && TERMINAL.includes(String(detail.status || "").toUpperCase()) ? `${detail.id}:${detail.status}` : "";
  useEffect(() => {
    if (!terminalKey || !detail) return;
    setBuilds((prev) => prev.map((b) => (b.id === detail.id ? { ...b, ...detail } : b)));
    if (detail.status === "READY") {
      void studioApi
        .listFiles(projectId)
        .then((list) => setFiles(list || []))
        .catch(() => null);
      notify?.(`Build finished — files are ready.`);
      void onProjectChanged?.();
    }
    if (detail.status === "FAILED") {
      notify?.("Build failed — review the message and retry.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terminalKey]);

  useEffect(() => {
    if (isActive && eventsEndRef.current) {
      eventsEndRef.current.scrollIntoView({ block: "nearest" });
    }
  }, [events.length, isActive]);

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------
  const planBuild = async () => {
    setBusy("plan");
    setError("");
    setNewPlanError("");
    try {
      const created = await studioApi.planBuild(projectId);
      setNewPlanOpen(false);
      await loadAll(created.id);
      setNotice("Build plan created from the approved baseline and SRS. Review it below, then approve it to generate files.");
      notify?.("Build plan ready for approval.");
      await onProjectChanged?.();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not create a build plan";
      if (newPlanOpen) setNewPlanError(message);
      else setError(message);
    } finally {
      setBusy("");
    }
  };

  const approveAndStart = async () => {
    if (!selected) return;
    if (!canBuild || !canApproveBuild) {
      setConfirmError("Your role cannot approve build plans. Ask a workspace owner or admin.");
      return;
    }
    setBusy("approve");
    setConfirmError("");
    try {
      const approved = await studioApi.approveBuildPlan(projectId, selected.id);
      setDetail(approved);
      setBuilds((prev) => prev.map((b) => (b.id === approved.id ? { ...b, ...approved } : b)));
      const started = await studioApi.startBuild(projectId, selected.id);
      setDetail((prev: any) => ({ ...(prev || approved), ...started, events: started.events || approved.events || [] }));
      setBuilds((prev) => prev.map((b) => (b.id === started.id ? { ...b, ...started } : b)));
      setConfirmApprove(false);
      setNotice("Plan approved. BriefReady is generating project files — this usually takes a few seconds.");
      notify?.("Build started.");
      await onProjectChanged?.();
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : "Could not approve and start the build");
    } finally {
      setBusy("");
    }
  };

  const retryBuild = async () => {
    if (!selected) return;
    setBusy("retry");
    setError("");
    try {
      const restarted = await studioApi.retryBuild(projectId, selected.id);
      setDetail((prev: any) => ({ ...(prev || restarted), ...restarted }));
      setBuilds((prev) => prev.map((b) => (b.id === restarted.id ? { ...b, ...restarted } : b)));
      setNotice("Retrying the build from the approved plan. Earlier files stay unchanged until the retry finishes.");
      await onProjectChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not retry the build");
    } finally {
      setBusy("");
    }
  };

  const cancelBuild = async () => {
    if (!selected) return;
    setBusy("cancel");
    setError("");
    try {
      const cancelled = await studioApi.cancelBuild(projectId, selected.id);
      setDetail(cancelled);
      setBuilds((prev) => prev.map((b) => (b.id === cancelled.id ? { ...b, ...cancelled } : b)));
      setNotice("Build cancelled. You can retry it later without losing the approved plan.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel the build");
    } finally {
      setBusy("");
    }
  };

  const selectBuild = (buildId: string) => {
    setSelectedBuildId(buildId);
    setError("");
    setNotice("");
    const target = builds.find((b) => b.id === buildId);
    if (String(target?.status || "").toUpperCase() === "READY" && files.length === 0) {
      void studioApi
        .listFiles(projectId)
        .then((list) => setFiles(list || []))
        .catch(() => null);
    }
    void loadBuildDetail(buildId);
  };

  // -------------------------------------------------------------------------
  // Render guards
  // -------------------------------------------------------------------------
  if (loading) {
    return (
      <StepScaffold step={7} projectName={projectName} title="Build your application" intro="Loading builds and generated files…" onExit={onExit}>
        <LoadingCard label="Loading build stage…" />
      </StepScaffold>
    );
  }

  if (loadError) {
    return (
      <StepScaffold step={7} projectName={projectName} title="Build your application" intro="We could not load the build stage." onExit={onExit}>
        <Notice
          tone="red"
          title="Build stage could not be loaded"
          action={
            <button type="button" onClick={() => void loadAll()} className={PRIMARY_BTN}>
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
      <StepScaffold step={7} projectName={projectName} title="Build your application" intro="A build needs an approved baseline and an approved SRS." onExit={onExit}>
        <Notice
          tone="amber"
          title={baseline ? "Approve your SRS document first" : "Approve your project scope first"}
          action={
            <button type="button" onClick={baseline ? onGoToSrs : onBack} className={PRIMARY_BTN}>
              {baseline ? "Go to Step 5 — SRS document" : "Back to development plan"}
            </button>
          }
        >
          {baseline
            ? "Step 7 plans and generates files from the approved SRS. Approve the SRS document to continue."
            : "Approve the project scope baseline, then the SRS, before planning a build."}
        </Notice>
      </StepScaffold>
    );
  }

  if (!promptsReady) {
    return (
      <StepScaffold step={7} projectName={projectName} title="Build your application" intro="Approve the development plan before generating application files." onExit={onExit}>
        <Notice
          tone="amber"
          title="Approve the development plan first"
          action={
            <button type="button" onClick={onBack} className={PRIMARY_BTN}>
              Back to Step 6 — Development plan
            </button>
          }
        >
          {latestPrompts.length < 7
            ? `Only ${latestPrompts.length} of 7 developer instruction groups exist.`
            : latestPrompts.some((group) => group.srs_id !== approvedSrs.id)
              ? "The developer instructions were generated from a different SRS version. Regenerate them from the approved SRS first."
              : "All seven developer instruction groups must be approved before the build plan can be created."}
        </Notice>
      </StepScaffold>
    );
  }

  const baselineVersion = plan.baseline_version ?? baseline.version;
  const srsVersion = plan.srs_version ?? approvedSrs.version;
  const buildNumber = (index: number) => builds.length - index;

  return (
    <StepScaffold
      step={7}
      projectName={projectName}
      title="Build your application"
      intro="Review your build plan, approve generation, and watch BriefReady craft clean, tested, responsive files you can inspect and preview."
      onExit={onExit}
      width="wide"
      stickyFooter
      headerAside={
        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 shadow-sm">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
          Baseline v{baselineVersion} · SRS v{srsVersion}
        </span>
      }
      footer={(() => {
        const needsPlan = builds.length === 0;
        const canQuickApprove = isWaiting && canBuild && canApproveBuild;
        const nextAction = needsPlan
          ? () => void planBuild()
          : canQuickApprove
            ? () => {
                setConfirmError("");
                setConfirmApprove(true);
              }
            : onContinue;
        const nextLabel = needsPlan
          ? busy === "plan"
            ? "Creating plan…"
            : "Create build plan"
          : canQuickApprove
            ? "Approve & generate files"
            : "Continue to preview & test";
        const nextDisabled = needsPlan
          ? !canBuild || busy === "plan"
          : canQuickApprove
            ? busy === "approve"
            : !latestReady;
        return (
          <GuidedFooter
            onBack={onBack}
            backLabel="Back to development plan"
            onNext={nextAction}
            nextLabel={nextLabel}
            busy={busy === "plan" || busy === "approve"}
            nextDisabled={nextDisabled}
            nextReason={
              !latestReady && !needsPlan && !canQuickApprove
                ? isWaiting
                  ? "Approve the build plan and let the build finish (status Ready) before continuing to preview."
                  : isActive
                    ? "The build is still running. Continue once its status is Ready."
                    : "Generate a build that finishes with status Ready to unlock preview and testing."
                : selected && latestReady && selected.id !== latestReady.id && status !== "READY"
                  ? `Continuing opens the latest Ready build (Build ${buildNumber(latestReadyIndex)}). The build shown here stays saved.`
                  : undefined
            }
            status={
              latestReady
                ? `Ready: Build ${buildNumber(latestReadyIndex)}${files.length ? ` · ${files.length} files` : ""}`
                : isActive
                  ? `Building — ${humanize(selected?.phase || status)} (${typeof selected?.progress === "number" ? `${selected.progress}%` : "working…"})`
                  : needsPlan
                    ? "Step 1: create your build plan, then approve to generate files."
                    : canQuickApprove
                      ? "Ready for your approval — click to generate your project files."
                      : "Only a Ready build can be previewed and exported."
            }
          />
        );
      })()}
    >
      {notice && (
        <Notice tone="green" title="Update">
          {notice}
        </Notice>
      )}
      {error && (
        <Notice
          tone="red"
          title="Something needs attention"
          action={
            <button
              type="button"
              onClick={() => {
                setError("");
                if (selectedBuildId) void loadBuildDetail(selectedBuildId);
              }}
              className={SECONDARY_BTN}
            >
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
          }
        >
          {error}
        </Notice>
      )}
      {planStale && (
        <Notice
          tone="amber"
          title="This build plan is based on an older baseline or SRS"
          action={
            <button type="button" onClick={() => { setNewPlanError(""); setNewPlanOpen(true); }} disabled={!canBuild || busy === "plan"} className={SECONDARY_BTN}>
              <Plus size={14} aria-hidden="true" /> Create new build plan
            </button>
          }
        >
          The plan shown was created from baseline v{plan.baseline_version ?? "?"} / SRS v{plan.srs_version ?? "?"}, but the approved versions are baseline v{baseline.version} and SRS v
          {approvedSrs.version}. Create a new build plan to build from the latest approved documents. Earlier builds and files stay intact.
        </Notice>
      )}

      {/* Summary header */}
      <section className="animate-in rounded-3xl border border-slate-200/80 bg-gradient-to-br from-white via-white to-violet-50/60 p-5 shadow-[0_8px_32px_rgba(31,36,55,0.06)] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-violet-700">
              <Sparkles size={13} aria-hidden="true" /> Approve &amp; build
            </p>
            <h2 className="mt-1.5 text-2xl font-bold tracking-[-0.025em] text-slate-900 sm:text-[28px]">{projectName}</h2>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Badge tone="green" icon>Baseline v{baselineVersion}</Badge>
              <Badge tone="green" icon>SRS v{srsVersion} approved</Badge>
              <Badge tone="green" icon>7 instructions approved</Badge>
              <Badge tone="slate">zero-dependency-node-fullstack</Badge>
            </div>
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            {builds.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setNewPlanError("");
                  setNewPlanOpen(true);
                }}
                disabled={!canBuild || busy === "plan"}
                title={!canBuild ? "Your role cannot plan builds" : "Plan a new build from the latest approved baseline and SRS"}
                className={cn(SECONDARY_BTN, "rounded-full px-4 shadow-sm hover:-translate-y-0.5")}
              >
                <Plus size={15} aria-hidden="true" /> New build plan
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-violet-200/60 bg-violet-50/50 px-4 py-3 text-xs leading-relaxed text-slate-600">
          <ShieldCheck size={16} className="mt-0.5 shrink-0 text-violet-600" aria-hidden="true" />
          <p>
            <strong className="font-semibold text-slate-800">Human-approved before generation.</strong> Files are written only after you approve the plan, with automatic syntax
            validation, tests, and full version history. Manual requirements remain clearly tracked and are never falsely marked passed.
          </p>
        </div>

        {(canBuild === false || canApproveBuild === false) && (
          <p className="mt-2.5 text-xs font-medium text-amber-700">
            {canBuild === false
              ? "Your role cannot plan, approve or start builds. You can review plans and files, or ask a workspace owner/admin."
              : "Your role can plan and start builds, but approving a build plan needs approval permission. Ask a workspace owner/admin."}
          </p>
        )}
      </section>

      {/* No builds yet */}
      {builds.length === 0 ? (
        <section className="animate-in rounded-3xl border border-dashed border-violet-200 bg-gradient-to-b from-white to-violet-50/30 px-6 py-12 text-center shadow-[0_6px_24px_rgba(76,66,140,0.04)] sm:px-10">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-[0_8px_24px_rgba(91,33,182,0.28)]">
            <Hammer size={24} aria-hidden="true" />
          </span>
          <h3 className="mt-4 text-xl font-bold tracking-[-0.02em] text-slate-900">Plan your first build</h3>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-slate-500">
            BriefReady will turn approved baseline v{baseline.version}, SRS v{approvedSrs.version}, and your seven instructions into a clear, reviewable build plan. Nothing is written
            until you approve it.
          </p>
          {error && <p role="alert" className="mt-3 text-sm font-semibold text-rose-700">{error}</p>}
          <p className="mt-5 inline-flex items-center gap-1.5 rounded-full border border-violet-200 bg-white px-4 py-1.5 text-xs font-semibold text-violet-700 shadow-sm">
            Click <strong>Create build plan</strong> in the bar below to start.
          </p>
        </section>
      ) : (
        <>
          {/* Build selector */}
          <section className="rounded-2xl border border-slate-200/80 bg-white/95 p-3.5 shadow-[0_2px_12px_rgba(15,23,42,0.04)] sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold tracking-[-0.01em] text-slate-900">Build history ({builds.length})</h3>
              <button
                type="button"
                onClick={() => void loadAll(selectedBuildId)}
                className={QUIET_BTN}
                title="Refresh build list and status"
              >
                <RefreshCw size={13} aria-hidden="true" /> Refresh status
              </button>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2" role="tablist" aria-label="Builds">
              {builds.map((build, index) => {
                const meta = buildStatus(build.status);
                const active = build.id === selectedBuildId;
                return (
                  <button
                    key={build.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => selectBuild(build.id)}
                    className={cn(
                      "inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500",
                      active
                        ? "border-violet-300 bg-violet-50 text-violet-900 shadow-sm"
                        : "border-slate-200/80 bg-white text-slate-600 hover:-translate-y-0.5 hover:border-violet-200 hover:bg-slate-50",
                    )}
                  >
                    <span>Build {buildNumber(index)}</span>
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                    <span className="hidden font-normal text-slate-400 sm:inline">{formatDateTime(build.created_at)}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400">
              Every build snapshot is preserved — new builds and file edits never overwrite earlier versions.
            </p>
          </section>

          {detailLoading && !detail ? (
            <LoadingCard label="Loading build details…" />
          ) : selected ? (
            <>
              {/* Status card */}
              <section className="animate-in rounded-3xl border border-slate-200/80 bg-white p-5 shadow-[0_6px_24px_rgba(15,23,42,0.05)] sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-slate-400">
                      Build {buildNumber(Math.max(0, builds.findIndex((b) => b.id === selected.id)))} · <span className="font-mono">{String(selected.id).slice(0, 8)}</span>
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Badge tone={statusMeta.tone} icon={isReady}>
                        {statusMeta.label}
                      </Badge>
                      {selected.approved_plan && <Badge tone="green">Plan approved</Badge>}
                      {selected.phase && <Badge tone="slate">Phase: {humanize(selected.phase)}</Badge>}
                      {typeof selected.progress === "number" && <Badge tone="slate">{selected.progress}%</Badge>}
                    </div>
                    <p className="mt-2 text-xs text-slate-500">
                      Created {formatDateTime(selected.created_at)}
                      {selected.started_at ? ` · Started ${formatDateTime(selected.started_at)}` : ""}
                      {selected.finished_at ? ` · Finished ${formatDateTime(selected.finished_at)}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {isActive && (
                      <button type="button" onClick={() => void cancelBuild()} disabled={busy === "cancel" || !canBuild} className={cn(SECONDARY_BTN, "rounded-full")}>
                        {busy === "cancel" ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Ban size={14} aria-hidden="true" />}
                        Cancel build
                      </button>
                    )}
                    {(status === "FAILED" || status === "CANCELLED") && (
                      <button type="button" onClick={() => void retryBuild()} disabled={busy === "retry" || !canBuild} className={cn(PRIMARY_BTN, "rounded-full")}>
                        {busy === "retry" ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <RotateCcw size={15} aria-hidden="true" />}
                        {busy === "retry" ? "Retrying…" : "Retry build"}
                      </button>
                    )}
                    {isReady && (
                      <button
                        type="button"
                        onClick={() => {
                          setNewPlanError("");
                          setNewPlanOpen(true);
                        }}
                        disabled={!canBuild}
                        className={cn(SECONDARY_BTN, "rounded-full shadow-sm hover:-translate-y-0.5")}
                      >
                        <Plus size={15} aria-hidden="true" /> Improve this application
                      </button>
                    )}
                  </div>
                </div>

                {/* Linear phase stepper */}
                <ol className="mt-4 flex flex-wrap gap-1.5 sm:grid sm:grid-cols-5 sm:gap-2" aria-label="Build pipeline stages">
                  {BUILD_PHASES.map((phaseName, idx) => {
                    const currentIdx = buildPhaseIndex(status, selected.phase);
                    const done = isReady ? true : idx < currentIdx;
                    const current = !isReady && idx === currentIdx && (isActive || isWaiting);
                    return (
                      <li
                        key={phaseName}
                        className={cn(
                          "min-w-fit flex-1 rounded-xl border px-2.5 py-1.5 text-center text-[10px] font-bold uppercase tracking-wide transition sm:min-w-0 sm:px-2 lg:text-[11px]",
                          done
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : current
                              ? "border-violet-300 bg-violet-50 text-violet-800 shadow-sm"
                              : "border-slate-100 bg-slate-50/70 text-slate-400",
                        )}
                      >
                        {humanize(phaseName)}
                      </li>
                    );
                  })}
                </ol>

                {/* Active progress */}
                {isActive && (
                  <div className="mt-4 rounded-xl border border-violet-100 bg-violet-50/40 p-3.5" aria-live="polite">
                    <div className="flex items-center justify-between gap-2 text-sm font-semibold text-violet-900">
                      <span className="inline-flex items-center gap-2">
                        <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                        {status === "QUEUED" ? "Queued — starting the build worker…" : status === "REPAIRING" ? "Repairing generated files…" : `Generating files — ${humanize(selected.phase || status)}`}
                      </span>
                      <span>{typeof selected.progress === "number" ? `${selected.progress}%` : ""}</span>
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-violet-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Number(selected.progress) || 0} aria-label="Build progress">
                      <div className="h-full rounded-full bg-violet-600 transition-all" style={{ width: `${Math.min(100, Math.max(4, Number(selected.progress) || 4))}%` }} />
                    </div>
                    {selected.current_file && (
                      <p className="mt-2 truncate font-mono text-xs text-violet-800">Writing {selected.current_file}</p>
                    )}
                    <p className="mt-1 text-xs text-slate-500">This page refreshes automatically every 1.5 seconds. You can leave and come back — progress is saved.</p>
                  </div>
                )}

                {/* Error state */}
                {(status === "FAILED" || status === "CANCELLED") && (
                  <div className="mt-3">
                    <Notice tone={status === "FAILED" ? "red" : "slate"} title={status === "FAILED" ? "The build did not finish" : "The build was cancelled"}>
                      {selected.error || (status === "CANCELLED" ? "This build was cancelled before it finished. Retry it to run again from the approved plan." : "No error detail was recorded. Retry the build; if it fails again, review the events below.")}
                    </Notice>
                  </div>
                )}

                {/* Provider truth */}
                {isReady && String(selected.provider || "").toLowerCase() === "deterministic" && (
                  <div className="mt-3">
                    <Notice
                      tone="amber"
                      title="Generic starter template used (AI generation unavailable)"
                      action={
                        <button
                          type="button"
                          onClick={() => {
                            setNewPlanError("");
                            setNewPlanOpen(true);
                          }}
                          disabled={!canBuild}
                          className={SECONDARY_BTN}
                        >
                          <RotateCcw size={14} aria-hidden="true" /> Rebuild with AI
                        </button>
                      }
                    >
                      This build fell back to the generic CRUD template because AI providers returned a rate limit or error. Check the progress log below and click <strong>Rebuild with AI</strong> to generate your custom application features.
                    </Notice>
                  </div>
                )}
                {(selected.provider || selected.model || generation) && (
                  <p className="mt-3 text-xs text-slate-500">
                    {generation?.generator === "llm" || selected.provider ? (
                      <>
                        Generated with provider <strong className="text-slate-700">{selected.provider || generation?.provider || "not recorded"}</strong> · model{" "}
                        <strong className="text-slate-700">{selected.model || generation?.model || "not recorded"}</strong>. Automated checks still cover the template slice only.
                      </>
                    ) : (
                      <>Generated with the built-in template (no AI provider recorded).</>
                    )}
                  </p>
                )}

                {/* Events timeline */}
                {events.length > 0 && (
                  <details className="mt-3 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2.5" open={isActive || undefined}>
                    <summary className="cursor-pointer text-xs font-semibold text-slate-600">
                      Build progress log ({events.length} event{events.length === 1 ? "" : "s"})
                    </summary>
                    <ol className="thin-scroll mt-2 max-h-[260px] space-y-1.5 overflow-y-auto pr-1">
                      {events.map((event) => (
                        <li key={event.id || event.seq} className="flex items-start gap-2 rounded-lg bg-white px-2.5 py-1.5 text-xs">
                          <span className="mt-0.5 shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500">{event.seq}</span>
                          <span className="shrink-0 rounded bg-violet-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-violet-700">{humanize(event.phase)}</span>
                          <span className="min-w-0 flex-1 leading-relaxed text-slate-600">
                            {event.message}
                            {event.file_ref && <span className="ml-1 font-mono text-[11px] text-slate-500">({event.file_ref})</span>}
                          </span>
                          <span className="hidden shrink-0 text-[10px] text-slate-400 sm:block">{formatDateTime(event.created_at)}</span>
                        </li>
                      ))}
                    </ol>
                    <div ref={eventsEndRef} />
                  </details>
                )}
              </section>

              {/* PLAN REVIEW (WAITING_FOR_APPROVAL or any job with a plan) */}
              {(isWaiting || (!isReady && plan && Object.keys(plan).length > 0 && status !== "FAILED" && status !== "CANCELLED")) && (
                <>
                  <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_6px_24px_rgba(76,66,140,0.05)] sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-[0.12em] text-violet-700">Implementation plan</p>
                        <h3 className="mt-1 text-lg font-bold text-slate-900">What BriefReady will generate</h3>
                        <p className="mt-1 max-w-[720px] text-sm leading-relaxed text-slate-500">
                          Built from baseline v{baselineVersion} and approved SRS v{srsVersion}
                          {plan.generated_at ? ` on ${formatDateTime(plan.generated_at)}` : ""}. Review the scope, requirement coverage and open decisions before approving.
                        </p>
                      </div>
                      <Badge tone={isWaiting ? "amber" : "green"} icon={!isWaiting}>
                        {isWaiting ? "Ready — approve in bar below" : "Plan approved"}
                      </Badge>
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {[
                        { label: "Screens", value: pages.length, icon: <Layers size={15} className="text-violet-600" aria-hidden="true" /> },
                        { label: "Workflows", value: workflows.length, icon: <Workflow size={15} className="text-indigo-600" aria-hidden="true" /> },
                        { label: "Data entities", value: entities.length, icon: <Boxes size={15} className="text-sky-600" aria-hidden="true" /> },
                        { label: "API endpoints", value: apis.length, icon: <Code2 size={15} className="text-emerald-600" aria-hidden="true" /> },
                      ].map((item) => (
                        <div key={item.label} className="rounded-2xl border border-slate-200/80 bg-gradient-to-b from-slate-50/70 to-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:-translate-y-0.5 hover:border-violet-200 hover:shadow-sm">
                          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                            {item.icon} {item.label}
                          </p>
                          <p className="mt-1 text-2xl font-bold tabular-nums tracking-[-0.02em] text-slate-900">{item.value}</p>
                        </div>
                      ))}
                    </div>

                    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/60 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900">
                      <strong>Constrained template prototype.</strong> The generated project is a working zero-dependency Node.js starter: a generic “items” record slice (list, create,
                      update, delete) with this project’s name, confirmed scope and traceability files. It is not a custom production build of every feature. Requirements marked “Manual
                      acceptance required” below are catalogued for a developer but not implemented by the template.
                    </div>
                  </section>

                  {/* Requirement coverage */}
                  <SectionCard
                    title={
                      <span className="flex items-center gap-2">
                        <ClipboardList size={17} className="text-violet-600" aria-hidden="true" /> Requirement coverage
                      </span>
                    }
                    subtitle={`How each of the ${requirementMap.length} functional requirement${requirementMap.length === 1 ? "" : "s"} from approved SRS v${srsVersion} is handled by this build.`}
                    actions={
                      <div className="flex flex-wrap gap-1.5">
                        <Badge tone="green">{automatedRows.length} automated slice</Badge>
                        <Badge tone="amber">{manualRows.length} manual</Badge>
                        {notIncludedRows.length > 0 && <Badge tone="red">{notIncludedRows.length} not included</Badge>}
                      </div>
                    }
                  >
                    <div className="space-y-3">
                      <div>
                        <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-700">
                          <CheckCircle2 size={14} aria-hidden="true" /> Automated template coverage — will be generated ({automatedRows.length})
                        </h4>
                        {automatedRows.length === 0 ? (
                          <p className="mt-1.5 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-3 py-2.5 text-xs leading-relaxed text-slate-500">
                            None of the functional requirements matched the template’s automated slice. The generated tests will still check the generic record CRUD slice, health and
                            metadata endpoints — they do not prove project-specific features.
                          </p>
                        ) : (
                          <ul className="mt-1.5 space-y-2">
                            {automatedRows.map((row, index) => (
                              <RequirementRow key={`${row.fr_id}-${index}`} row={row} label="automated" />
                            ))}
                          </ul>
                        )}
                      </div>

                      <div>
                        <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-amber-700">
                          <AlertTriangle size={14} aria-hidden="true" /> Manual acceptance required — needs a developer / your review ({manualRows.length})
                        </h4>
                        {manualRows.length === 0 ? (
                          <p className="mt-1.5 text-xs text-slate-500">No manual-only requirements were recorded.</p>
                        ) : (
                          <ul className="mt-1.5 space-y-2">
                            {manualRows.map((row, index) => (
                              <RequirementRow key={`${row.fr_id}-${index}`} row={row} label="manual" />
                            ))}
                          </ul>
                        )}
                      </div>

                      {notIncludedRows.length > 0 && (
                        <div>
                          <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-rose-700">
                            <XCircle size={14} aria-hidden="true" /> Not included yet ({notIncludedRows.length})
                          </h4>
                          <ul className="mt-1.5 space-y-2">
                            {notIncludedRows.map((fr, index) => (
                              <li key={`${fr.id}-${index}`} className="rounded-xl border border-rose-200 bg-rose-50/50 px-3 py-2.5">
                                <span className="rounded-md bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold text-rose-800">{fr.id}</span>
                                <p className="mt-1 text-sm font-medium leading-snug text-slate-800">{fr.statement || fr.title || "Untitled requirement"}</p>
                                <p className="mt-1 text-[11px] text-rose-800">This SRS requirement is not in the build plan — create a new build plan from the latest approved SRS.</p>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </SectionCard>

                  {/* Blockers / decisions */}
                  <SectionCard
                    title={
                      <span className="flex items-center gap-2">
                        <AlertTriangle size={17} className="text-amber-600" aria-hidden="true" /> Needs your decision ({blockers.length})
                      </span>
                    }
                    subtitle="Open decisions carried from the approved SRS. They are not invented or silently dropped — the build keeps them visible and does not implement them."
                  >
                    {blockers.length === 0 ? (
                      <p className="rounded-xl bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">No open decisions were carried into this plan.</p>
                    ) : (
                      <ul className="space-y-2">
                        {blockers.map((blocker, index) => (
                          <li key={`${blocker.id || index}`} className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2.5">
                            <div className="min-w-0 flex-1">
                              <p className="font-mono text-[11px] font-bold text-amber-800">{blocker.id || `TBD-${index + 1}`}</p>
                              <p className="mt-0.5 text-sm leading-snug text-amber-950">{String(blocker.question || "").replace(/^Confirm:\s*/i, "")}</p>
                            </div>
                            <div className="flex shrink-0 flex-wrap gap-1.5">
                              <button type="button" onClick={onGoToQuestions} className={QUIET_BTN} title="Answer related questions in Step 3">
                                Answer in Step 3
                              </button>
                              <button type="button" onClick={onGoToSrs} className={QUIET_BTN} title="Open the approved SRS (Step 5) to review this TBD">
                                Review in SRS
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </SectionCard>

                  {/* Plan details grid */}
                  <div className="grid items-start gap-4 lg:grid-cols-2">
                    <SectionCard
                      title={
                        <span className="flex items-center gap-2">
                          <Layers size={17} className="text-violet-600" aria-hidden="true" /> Screens and pages ({pages.length})
                        </span>
                      }
                      subtitle="Derived from the SRS sections of the approved baseline."
                    >
                      {pages.length === 0 ? (
                        <p className="text-sm text-slate-500">No screens were listed in the plan.</p>
                      ) : (
                        <ul className="space-y-1.5">
                          {(showAllPages ? pages : pages.slice(0, 5)).map((page, index) => (
                            <li key={`${page.id || index}`} className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
                              <span className="mt-0.5 shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-500">{page.id || `P${index + 1}`}</span>
                              <span className="min-w-0 flex-1 text-sm leading-snug text-slate-700">{page.name}</span>
                              <span className="shrink-0 text-[10px] text-slate-400">{(page.requirement_ids || []).join(", ")}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {pages.length > 5 && (
                        <button type="button" onClick={() => setShowAllPages((v) => !v)} className={cn(QUIET_BTN, "mt-2")} aria-expanded={showAllPages}>
                          {showAllPages ? "Show fewer" : `Show all ${pages.length} screens`}
                        </button>
                      )}
                      {roles.length > 0 && (
                        <div className="mt-3">
                          <p className="text-xs font-bold uppercase tracking-wide text-slate-400">User roles</p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {roles.map((role) => (
                              <Badge key={role} tone="violet">
                                {role}
                              </Badge>
                            ))}
                          </div>
                        </div>
                      )}
                    </SectionCard>

                    <SectionCard
                      title={
                        <span className="flex items-center gap-2">
                          <Workflow size={17} className="text-violet-600" aria-hidden="true" /> Workflows, data &amp; APIs
                        </span>
                      }
                      subtitle="The working slice inside the generated Node.js template."
                    >
                      <div className="space-y-3">
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Workflows</p>
                          <ul className="mt-1.5 flex flex-wrap gap-1.5">
                            {workflows.map((flow) => (
                              <li key={flow} className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
                                {flow}
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Data entities</p>
                          {entities.map((entity, index) => (
                            <div key={`${entity?.name || index}`} className="mt-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
                              <p className="font-semibold text-slate-800">
                                {entity?.name} <span className="font-normal text-slate-500">· {entity?.storage}</span>
                              </p>
                              <p className="mt-0.5 text-slate-500">Fields: {(entity?.fields || []).join(", ")}</p>
                            </div>
                          ))}
                        </div>
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wide text-slate-400">API endpoints</p>
                          <ul className="mt-1.5 space-y-1">
                            {apis.map((api, index) => (
                              <li key={`${api?.method}-${api?.path}-${index}`} className="flex items-baseline gap-2 text-xs">
                                <span className="w-14 shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-center font-mono text-[10px] font-bold text-slate-600">{api?.method}</span>
                                <span className="font-mono text-[11px] text-slate-800">{api?.path}</span>
                                <span className="min-w-0 flex-1 truncate text-slate-500">{api?.purpose}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Integrations</p>
                          {integrations.length === 0 ? (
                            <p className="mt-1 text-xs text-slate-500">No external integrations — none are assumed. Email, payments or other services would need manual setup.</p>
                          ) : (
                            <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-slate-600">
                              {integrations.map((item, index) => (
                                <li key={index}>{typeof item === "string" ? item : String(item?.name || item?.text || JSON.stringify(item))}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    </SectionCard>
                  </div>

                  {/* Proposals + files */}
                  <div className="grid gap-4 lg:grid-cols-2">
                    <SectionCard
                      title={<span className="flex items-center gap-2"><Sparkles size={17} className="text-violet-600" aria-hidden="true" /> Team suggestions ({proposals.length})</span>}
                      subtitle="Proposed by BriefReady to complete the template. These are not approved scope."
                    >
                      {proposals.length === 0 ? (
                        <p className="text-sm text-slate-500">No team suggestions were recorded for this plan.</p>
                      ) : (
                        <ul className="space-y-2">
                          {proposals.map((proposal, index) => (
                            <li key={index} className="flex items-start gap-2 rounded-xl border border-violet-100 bg-violet-50/40 px-3 py-2.5">
                              <Badge tone="violet" className="shrink-0">
                                Team suggestion
                              </Badge>
                              <span className="min-w-0 flex-1 text-sm leading-relaxed text-slate-700">{typeof proposal === "string" ? proposal : proposal?.text}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </SectionCard>

                    <SectionCard
                      title={
                        <span className="flex items-center gap-2">
                          <FolderTree size={17} className="text-violet-600" aria-hidden="true" /> Files in the template ({TEMPLATE_FILES.length})
                        </span>
                      }
                      subtitle="These files are written into the project workspace after you approve the plan."
                    >
                      <ul className="flex flex-wrap gap-1.5">
                        {TEMPLATE_FILES.map((file) => (
                          <li key={file} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-600">
                            <FileCode2 size={11} className="text-slate-400" aria-hidden="true" /> {file}
                          </li>
                        ))}
                      </ul>
                      <p className="mt-3 text-xs leading-relaxed text-slate-500">
                        The generated project runs offline with Node.js only (no npm install needed for the template) and includes a health endpoint, project metadata endpoint, an items
                        API, a browser UI, and generated tests.
                      </p>
                    </SectionCard>
                  </div>
                </>
              )}

              {/* READY: files workbench */}
              {isReady && (
                <SectionCard
                  title={
                    <span className="flex items-center gap-2">
                      <FolderTree size={17} className="text-violet-600" aria-hidden="true" /> Generated project files ({files.length})
                    </span>
                  }
                  subtitle="Open any file to inspect or edit it. Saving creates a new version; approved builds and earlier file versions are never overwritten."
                  actions={
                    <button type="button" onClick={() => void loadBuildDetail(selected.id)} className={cn(QUIET_BTN, "whitespace-nowrap")}>
                      <RefreshCw size={13} aria-hidden="true" /> Reload files
                    </button>
                  }
                >
                  {detailLoading && files.length === 0 ? (
                    <LoadingCard label="Loading generated files…" />
                  ) : (
                    <FileWorkbench
                      projectId={projectId}
                      files={files}
                      canEdit={canEdit}
                      notify={notify}
                      onFilesChanged={async () => {
                        const list = await studioApi.listFiles(projectId).catch(() => []);
                        setFiles(list || []);
                        await onProjectChanged?.();
                      }}
                    />
                  )}
                  <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-500">
                    Reminder: this is a constrained template prototype. Automated tests later cover the generic record slice, health and metadata endpoints — requirements marked “Manual
                    acceptance required” must be checked by a person.
                  </p>
                </SectionCard>
              )}

              {/* READY build with plan info summary (compact) */}
              {isReady && (
                <details className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
                  <summary className="cursor-pointer text-sm font-semibold text-slate-700">View the approved plan for this build</summary>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
                      <p className="font-bold uppercase tracking-wide text-slate-400">Approved plan</p>
                      <p className="mt-1">
                        Template <span className="font-mono">{plan.template || "zero-dependency-node-fullstack"}</span>
                        {plan.approved_at ? ` · approved ${formatDateTime(plan.approved_at)}` : ""}
                      </p>
                      <p className="mt-1">
                        Baseline v{baselineVersion} · SRS v{srsVersion} · {pages.length} screens · {requirementMap.length} requirements mapped
                        {blockers.length > 0 ? ` · ${blockers.length} open decisions` : ""}.
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
                      <p className="font-bold uppercase tracking-wide text-slate-400">Automated tests in this build</p>
                      <p className="mt-1">3 template checks (health, metadata, items CRUD lifecycle) run automatically in Step 8.</p>
                      <p className="mt-1">{manualRows.length} requirement{manualRows.length === 1 ? " needs" : "s need"} manual acceptance and {manualRows.length === 1 ? "is" : "are"} never counted as passed.</p>
                    </div>
                  </div>
                </details>
              )}
            </>
          ) : null}
        </>
      )}

      {/* Approve build plan confirmation */}
      {confirmApprove && (
      <Modal
        title="Approve the build plan and generate files?"
        subtitle="Approval writes project files into the workspace and starts the build. Nothing is published or deployed."
        onClose={() => {
          if (busy !== "approve") setConfirmApprove(false);
        }}
        size="lg"
        footer={
          <>
            <button type="button" onClick={() => setConfirmApprove(false)} disabled={busy === "approve"} className={SECONDARY_BTN}>
              Keep reviewing
            </button>
            <button type="button" onClick={() => void approveAndStart()} disabled={busy === "approve" || !canBuild || !canApproveBuild} className={PRIMARY_BTN}>
              {busy === "approve" ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
              {busy === "approve" ? "Starting build…" : "Approve plan & generate files"}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-sm leading-relaxed text-slate-600">
          <div className="rounded-xl border border-violet-100 bg-violet-50/50 px-4 py-3">
            <p className="text-base font-bold text-slate-900">{projectName}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Badge tone="green">Baseline v{baselineVersion}</Badge>
              <Badge tone="green">SRS v{srsVersion}</Badge>
              <Badge tone="slate">{pages.length} screens</Badge>
              <Badge tone="slate">{requirementMap.length} requirements</Badge>
              <Badge tone="amber">{blockers.length} open decision{blockers.length === 1 ? "" : "s"}</Badge>
            </div>
          </div>
          <ul className="space-y-1.5">
            <li className="flex items-start gap-2">
              <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
              Freezes this plan, then writes the {TEMPLATE_FILES.length} template files (versioned, recoverable) and runs build validation.
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
              Generates a working zero-dependency Node.js prototype with a generic items slice, project metadata and traceability.
            </li>
            <li className="flex items-start gap-2">
              <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
              This is a constrained template prototype: {manualRows.length} requirement{manualRows.length === 1 ? "" : "s"} marked “Manual acceptance required” are not implemented
              automatically, and {blockers.length} open decision{blockers.length === 1 ? "" : "s"} remain unresolved.
            </li>
          </ul>
          <p>Earlier builds and files stay intact. You can create a new build plan later with “Improve this application”.</p>
          {confirmError && (
            <Notice tone="red" title="The build was not started">
              {confirmError}
            </Notice>
          )}
        </div>
      </Modal>
      )}

      {/* New build / improve confirmation */}
      {newPlanOpen && (
      <Modal
        title={builds.length > 0 ? "Plan a new build?" : "Create a build plan?"}
        subtitle="A new plan is generated from the latest approved baseline and SRS. Existing builds and files are never overwritten."
        onClose={() => {
          if (busy !== "plan") setNewPlanOpen(false);
        }}
        size="md"
        footer={
          <>
            <button type="button" onClick={() => setNewPlanOpen(false)} disabled={busy === "plan"} className={SECONDARY_BTN}>
              Cancel
            </button>
            <button type="button" onClick={() => void planBuild()} disabled={busy === "plan" || !canBuild} className={PRIMARY_BTN}>
              {busy === "plan" ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
              {busy === "plan" ? "Creating plan…" : "Create build plan"}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-sm leading-relaxed text-slate-600">
          <p>
            The new plan uses baseline v{baseline.version} and approved SRS v{approvedSrs.version}. You will review it before any files are generated — this step only prepares the plan.
          </p>
          <p>
            If you select <strong>Improve this application</strong> after manual file edits, the new build starts from the planned template and the project’s current files keep their
            version history.
          </p>
          {newPlanError && (
            <Notice tone="red" title="The plan was not created">
              {newPlanError}
            </Notice>
          )}
        </div>
      </Modal>
      )}
    </StepScaffold>
  );
}
