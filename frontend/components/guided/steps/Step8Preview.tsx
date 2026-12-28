"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Download,
  ExternalLink,
  FileText,
  FlaskConical,
  Info,
  Loader2,
  Monitor,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Smartphone,
  Square,
  XCircle,
} from "lucide-react";
import { api } from "@/lib/api";
import { studioApi } from "@/lib/studio-api";
import type { Brief } from "@/lib/types";
import { FileWorkbench } from "../FileWorkbench";
import {
  briefToMarkdown,
  cn,
  copyToClipboard,
  downloadSrsPdf,
  downloadZipVerified,
  fetchVerifiedDownload,
  formatBytes,
  formatDateTime,
  humanize,
  slugify,
  type VerifiedDownload,
} from "../helpers";
import {
  Badge,
  EmptyState,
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

function statusTone(status?: string | null): Tone {
  const value = String(status || "").toUpperCase();
  if (value === "PASS" || value === "PASSED" || value === "READY" || value === "COMPLETED") return "green";
  if (value === "FAIL" || value === "FAILED" || value === "ERROR") return "red";
  if (value === "NOT_AUTOMATED" || value === "MANUAL" || value === "SKIPPED" || value === "BLOCKED") return "amber";
  return "slate";
}

function statusLabel(status?: string | null): string {
  const value = String(status || "").toUpperCase();
  if (!value) return "Unknown";
  if (value === "NOT_AUTOMATED") return "Manual - not automated";
  return humanize(value);
}

function honestTestReason(status?: string | null): string {
  const value = String(status || "").toUpperCase();
  if (value === "PASS") {
    return "Automated template check passed for this build. It verifies the generated template slice (health endpoint, project metadata and the record CRUD lifecycle), not every requirement in the approved SRS.";
  }
  if (value === "FAIL") {
    return "This automated check failed for this build. Review the failing case and the exact test output below, fix the build and rerun before treating this version as verified.";
  }
  if (value === "NOT_AUTOMATED") {
    return "Manual verification required - not automated. This requirement was not executed as an automated test and is not counted as passed.";
  }
  if (value === "BLOCKED") {
    return "This check was blocked and did not run. Treat the requirement as unverified.";
  }
  return "No automated verdict was recorded for this row. Treat the requirement as unverified.";
}

interface RunRow {
  id: string;
  name: string;
  kind: string;
  status: string;
  requirement_id?: string | null;
  source?: string;
  procedure?: string | null;
  trace?: Record<string, any> | null;
}

export function Step8Preview({
  projectId,
  requestId,
  projectName,
  can,
  onBack,
  onImprove,
  onExit,
  notify,
}: {
  projectId: string;
  requestId: string;
  projectName: string;
  can: (action: string) => boolean;
  onBack: () => void;
  onImprove: () => void;
  onExit: () => void;
  notify?: (message: string) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [project, setProject] = useState<any | null>(null);
  const [srsDocs, setSrsDocs] = useState<any[]>([]);
  const [builds, setBuilds] = useState<any[]>([]);
  const [files, setFiles] = useState<any[]>([]);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [requestRecord, setRequestRecord] = useState<any | null>(null);
  const [tests, setTests] = useState<any[]>([]);
  const [selectedRunId, setSelectedRunId] = useState("");
  const [preview, setPreview] = useState<any | null>(null);
  const [busy, setBusy] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const [downloads, setDownloads] = useState<Record<string, VerifiedDownload>>({});
  const [copyStatus, setCopyStatus] = useState("");
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [iframeNonce, setIframeNonce] = useState(0);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [expandedCase, setExpandedCase] = useState("");
  const [confirmImprove, setConfirmImprove] = useState(false);
  const [improveError, setImproveError] = useState("");

  const canEditFiles = can("studio.edit");
  const canImprove = can("studio.edit");

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [projectData, srsList, buildList, fileList, briefData, requestData, testList, previewData] = await Promise.all([
        studioApi.getProject(projectId),
        studioApi.listSrs(projectId).catch(() => []),
        studioApi.listBuilds(projectId).catch(() => []),
        studioApi.listFiles(projectId).catch(() => []),
        api.getBrief(requestId).catch(() => null),
        api.getRequest(requestId).catch(() => null),
        studioApi.listTests(projectId).catch(() => []),
        studioApi.previewStatus(projectId).catch(() => null),
      ]);
      setProject(projectData);
      setSrsDocs(srsList || []);
      setBuilds(buildList || []);
      setFiles(fileList || []);
      setBrief(briefData);
      setRequestRecord(requestData);
      setTests(testList || []);
      setPreview(previewData);
      setSelectedRunId((current) => {
        const list = testList || [];
        return current && list.some((run: any) => run.id === current) ? current : list[0]?.id || "";
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load the preview and export stage");
    } finally {
      setLoading(false);
    }
  }, [projectId, requestId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Keep the live preview badge honest while a preview session is running.
  useEffect(() => {
    if (!preview?.running) return;
    let alive = true;
    const tick = async () => {
      try {
        const status = await studioApi.previewStatus(projectId);
        if (!alive || !status) return;
        setPreview((previous: any) => {
          const next = { ...(previous || {}), ...status, isolation_note: status.isolation_note || previous?.isolation_note };
          if (previous?.running && !next.running) {
            setIframeLoaded(false);
            setActionNotice("The local preview process is no longer running. Open the preview again to restart it.");
          }
          return next;
        });
      } catch {
        // Transient poll failures are ignored; the persisted session stays the source of truth.
      }
    };
    const timer = window.setInterval(() => void tick(), 8000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [projectId, preview?.running]);

  const sortedBuilds = useMemo(
    () => [...builds].sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || ""))),
    [builds],
  );
  const readyBuild = useMemo(() => sortedBuilds.find((build) => String(build.status).toUpperCase() === "READY") || null, [sortedBuilds]);
  const latestBuild = sortedBuilds[0] || null;
  const approvedSrs = useMemo(() => {
    const approved = srsDocs.filter((doc) => doc.status === "approved");
    return approved.sort((a, b) => Number(b.version || 0) - Number(a.version || 0))[0] || null;
  }, [srsDocs]);
  const latestSrs = useMemo(
    () => [...srsDocs].sort((a, b) => Number(b.version || 0) - Number(a.version || 0))[0] || null,
    [srsDocs],
  );
  const selectedRun = useMemo(() => tests.find((run) => run.id === selectedRunId) || tests[0] || null, [tests, selectedRunId]);

  const runRows = useMemo<RunRow[]>(() => {
    if (!selectedRun) return [];
    const trace: any[] = Array.isArray(selectedRun.traceability) ? selectedRun.traceability : [];
    const cases: any[] = Array.isArray(selectedRun.results?.test_cases) ? selectedRun.results.test_cases : [];
    if (cases.length) {
      return cases.map((testCase) => {
        const match = trace.find((row) => String(row.test_case_id) === String(testCase.id)) || null;
        return {
          id: String(testCase.id),
          name: String(testCase.name || testCase.id),
          kind: String(testCase.kind || match?.kind || "automated"),
          status: String(testCase.status || match?.status || "UNKNOWN"),
          requirement_id: testCase.requirement_id || match?.srs_requirement_id || null,
          source: testCase.source || undefined,
          procedure: testCase.procedure || null,
          trace: match,
        };
      });
    }
    return trace.map((row) => ({
      id: String(row.test_case_id || `trace-${row.srs_requirement_id}`),
      name: `Verify: ${row.statement || row.srs_requirement_id || "requirement"}`,
      kind: String(row.kind || "manual"),
      status: String(row.status || "NOT_AUTOMATED"),
      requirement_id: row.srs_requirement_id || null,
      source: "SRS requirement traceability",
      procedure: row.kind === "automated" ? null : `Manually exercise the application and confirm: ${row.statement || row.srs_requirement_id}`,
      trace: row,
    }));
  }, [selectedRun]);

  const runPassed = Number(selectedRun?.passed || 0);
  const runFailed = Number(selectedRun?.failed || 0);
  const runManual = Number(selectedRun?.skipped || 0);
  const runTotal = Number(selectedRun?.total || 0);
  const runBlocked = runRows.filter((row) => String(row.status).toUpperCase() === "BLOCKED").length;

  const previewRunning = Boolean(preview?.running);
  const previewHealthy = Boolean(preview?.healthy);
  const baseline = project?.baseline || null;
  const baselineVersion = baseline?.version ?? project?.baseline_version ?? null;
  const displayTitle = projectName || project?.name || requestRecord?.title || "Project";
  const titleSlug = slugify(displayTitle);
  const shortId = (value?: string | null) => (value ? String(value).slice(0, 8) : "");

  const flash = (message: string) => {
    setActionError("");
    setActionNotice(message);
  };

  const recordDownload = (key: string, info: VerifiedDownload) => {
    setDownloads((previous) => ({ ...previous, [key]: info }));
    notify?.(`${info.filename} downloaded.`);
  };

  const startPreview = async () => {
    if (!readyBuild) {
      setActionError("A READY build is required before opening the preview. Finish Step 7 first.");
      return;
    }
    setBusy("preview-start");
    setActionError("");
    try {
      const started = await studioApi.startPreview(projectId, readyBuild.id);
      setPreview((previous: any) => ({ ...(previous || {}), ...started, isolation_note: started.isolation_note || previous?.isolation_note }));
      setIframeLoaded(false);
      setIframeNonce((value) => value + 1);
      setViewport("desktop");
      flash("Live preview started (proxied through BriefReady — not publicly deployed).");
      notify?.("Preview started.");
    } catch (err) {
      setActionError(
        `${err instanceof Error ? err.message : "Could not start the preview"}. Your files and exports stay available - you can retry.`,
      );
    } finally {
      setBusy("");
    }
  };

  const stopPreview = async () => {
    setBusy("preview-stop");
    setActionError("");
    try {
      const stopped = await studioApi.stopPreview(projectId);
      setPreview((previous: any) => ({ ...(previous || {}), ...stopped }));
      setIframeLoaded(false);
      flash("Preview stopped. The local preview process was ended and the session was cleaned up.");
      notify?.("Preview stopped.");
    } catch (err) {
      setActionError(`${err instanceof Error ? err.message : "Could not stop the preview"}. Try stopping it again.`);
    } finally {
      setBusy("");
    }
  };

  const reloadPreview = async () => {
    setBusy("preview-reload");
    setActionError("");
    try {
      const status = await studioApi.previewStatus(projectId);
      setPreview((previous: any) => ({ ...(previous || {}), ...status, isolation_note: status?.isolation_note || previous?.isolation_note }));
      if (status?.running) {
        setIframeLoaded(false);
        setIframeNonce((value) => value + 1);
        flash("Preview reloaded from the running local session.");
      } else {
        flash("Preview is not running. Open the preview to start it.");
      }
    } catch (err) {
      setActionError(`${err instanceof Error ? err.message : "Could not refresh the preview status"}. Try again.`);
    } finally {
      setBusy("");
    }
  };

  const runChecks = async () => {
    if (!readyBuild) {
      setActionError("A READY build is required before running project checks. Finish Step 7 first.");
      return;
    }
    setBusy("tests");
    setActionError("");
    try {
      const run = await studioApi.runTests(projectId, readyBuild.id);
      const list = await studioApi.listTests(projectId).catch(() => []);
      setTests(list || []);
      setSelectedRunId(run?.id || (list || [])[0]?.id || "");
      setExpandedCase("");
      flash("Project checks finished. Results below are persisted with requirement traceability.");
      notify?.("Project checks finished.");
    } catch (err) {
      setActionError(`${err instanceof Error ? err.message : "Could not run project checks"}. Nothing was marked as passed - you can retry.`);
    } finally {
      setBusy("");
    }
  };

  const downloadZip = async () => {
    if (!readyBuild) return;
    setBusy("zip");
    setActionError("");
    try {
      const info = await downloadZipVerified(projectId, readyBuild.id, `${titleSlug}-${shortId(readyBuild.id)}.zip`);
      recordDownload("zip", info);
    } catch (err) {
      setActionError(`${err instanceof Error ? err.message : "Could not download the project ZIP"}. No download was reported - you can retry.`);
    } finally {
      setBusy("");
    }
  };

  const downloadPdf = async () => {
    if (!approvedSrs) return;
    setBusy("pdf");
    setActionError("");
    try {
      const info = await downloadSrsPdf(projectId, approvedSrs.id, `${titleSlug}-srs-v${approvedSrs.version}.pdf`);
      recordDownload("pdf", info);
    } catch (err) {
      setActionError(`${err instanceof Error ? err.message : "Could not export the SRS PDF"}. No download was reported - you can retry.`);
    } finally {
      setBusy("");
    }
  };

  const copyBrief = async () => {
    setActionError("");
    setCopyStatus("");
    const markdown = briefToMarkdown(brief, displayTitle);
    if (!markdown.trim()) {
      setActionError("No project brief is available to copy yet. Save the brief in Step 4 first.");
      return;
    }
    const ok = await copyToClipboard(markdown);
    if (ok) {
      setCopyStatus(`Copied ${markdown.length.toLocaleString()} characters of project brief Markdown.`);
      notify?.("Project brief copied.");
    } else {
      setActionError("Could not copy to the clipboard automatically. Open Step 4 to copy the brief text manually.");
    }
  };

  const downloadReport = async () => {
    if (!selectedRun) return;
    setBusy("report");
    setActionError("");
    try {
      const base = process.env.NEXT_PUBLIC_API_URL || "";
      const info = await fetchVerifiedDownload(`${base}/api/projects/${projectId}/tests/${selectedRun.id}`, {
        method: "GET",
        fallbackName: `${titleSlug}-test-report-${shortId(selectedRun.id)}.json`,
        kind: "json",
      });
      recordDownload("report", info);
    } catch (err) {
      setActionError(`${err instanceof Error ? err.message : "Could not download the test report"}. No download was reported - you can retry.`);
    } finally {
      setBusy("");
    }
  };

  const openImprove = () => {
    setImproveError("");
    if (!canImprove) {
      setActionError("Your role cannot create a new build plan. Ask a workspace owner or admin for edit access.");
      return;
    }
    if (!readyBuild) {
      setActionError("Finish a READY build in Step 7 before creating an improved build version.");
      return;
    }
    setConfirmImprove(true);
  };

  const confirmNewBuild = async () => {
    if (!canImprove) {
      setImproveError("Your role cannot create a new build plan. Ask a workspace owner or admin.");
      return;
    }
    setBusy("improve");
    setImproveError("");
    try {
      const plan = await studioApi.planBuild(projectId);
      setConfirmImprove(false);
      notify?.(`New build plan ${shortId(plan?.id)} created. Earlier builds and files were preserved.`);
      onImprove();
    } catch (err) {
      setImproveError(err instanceof Error ? err.message : "Could not create a new build plan");
    } finally {
      setBusy("");
    }
  };

  const refreshFiles = async () => {
    try {
      const list = await studioApi.listFiles(projectId);
      setFiles(list || []);
    } catch {
      // Keep the last known file list; the workbench shows its own save errors.
    }
  };

  if (loading) {
    return (
      <StepScaffold
        step={8}
        projectName={projectName || displayTitle}
        title="Your application is ready to review"
        intro="Open the preview, check test results and download your project files."
        onExit={onExit}
      >
        <LoadingCard label="Loading preview, tests and generated files." />
      </StepScaffold>
    );
  }

  if (loadError) {
    return (
      <StepScaffold
        step={8}
        projectName={projectName || displayTitle}
        title="Your application is ready to review"
        intro="Open the preview, check test results and download your project files."
        onExit={onExit}
        footer={<GuidedFooter onBack={onBack} backLabel="Back to build" secondary={<button type="button" onClick={onExit} className={SECONDARY_BTN}>Done - go to projects</button>} />}
      >
        <Notice
          tone="red"
          title="This stage could not be loaded"
          action={
            <button type="button" onClick={() => void load()} className={PRIMARY_BTN}>
              <RefreshCw size={15} aria-hidden="true" /> Retry
            </button>
          }
        >
          {loadError}. Earlier builds, files and approved documents are unchanged.
        </Notice>
      </StepScaffold>
    );
  }

  const exportStatus = (key: string) => {
    const info = downloads[key];
    if (!info) return null;
    return (
      <p role="status" className="mt-2 flex items-start gap-1.5 rounded-xl bg-emerald-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-emerald-800">
        <ShieldCheck size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-words">
          <strong>{info.filename}</strong> - {formatBytes(info.size)} - {info.detail}
        </span>
      </p>
    );
  };

  return (
    <StepScaffold
      step={8}
      projectName={displayTitle}
      title="Your application is ready to review"
      intro="Open the preview, check test results and download your project files."
      onExit={onExit}
      headerAside={
        <span className="text-xs font-semibold text-slate-500">
          {readyBuild ? `READY build ${shortId(readyBuild.id)}` : latestBuild ? `Latest build ${statusLabel(latestBuild.status)}` : "No build yet"}
        </span>
      }
      footer={
        <GuidedFooter
          onBack={onBack}
          backLabel="Back to build"
          secondary={
            <button type="button" onClick={onExit} className={SECONDARY_BTN}>
              Done - go to projects
            </button>
          }
          status="Preview runs locally on this machine only. Nothing here is published or deployed to the internet. Manual requirements are never counted as passed."
        />
      }
    >
      {!readyBuild && (
        <Notice
          tone="amber"
          title="No READY build is available yet"
          action={
            <button type="button" onClick={onBack} className={PRIMARY_BTN}>
              Go to Step 7 - Build your application
            </button>
          }
        >
          {latestBuild
            ? `The latest build is ${statusLabel(latestBuild.status)}. Finish or approve a READY build in Step 7 before opening the preview, running checks or exporting.`
            : "Plan and approve a build in Step 7 first. Preview, checks and exports need a READY build snapshot."}
        </Notice>
      )}
      {readyBuild && String(readyBuild.provider || "").toLowerCase() === "deterministic" && (
        <Notice
          tone="amber"
          title="Starter template preview (AI code generation hit a rate limit)"
          action={
            <button type="button" onClick={onImprove} className={SECONDARY_BTN}>
              Rebuild with AI in Step 7
            </button>
          }
        >
          This READY build used the verified fallback CRUD template (<span className="font-mono">deterministic-v1</span>) because the AI providers were rate-limited or unavailable during generation. It does not yet include your app&apos;s custom features — click <strong>Rebuild with AI in Step 7</strong> to generate the real application.
        </Notice>
      )}

      {actionError && (
        <Notice
          tone="red"
          title="That action could not be completed"
          action={
            <button type="button" onClick={() => setActionError("")} className={SECONDARY_BTN}>
              Dismiss
            </button>
          }
        >
          {actionError}
        </Notice>
      )}
      {actionNotice && (
        <Notice
          tone="green"
          action={
            <button type="button" onClick={() => setActionNotice("")} className={SECONDARY_BTN}>
              Dismiss
            </button>
          }
        >
          {actionNotice}
        </Notice>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Preview                                                             */}
      {/* ------------------------------------------------------------------ */}
      <SectionCard
        title="Open preview"
        subtitle="Runs the READY build locally in an isolated process. This is a local preview, not an internet deployment."
        actions={
          <Badge tone={previewRunning ? (previewHealthy ? "green" : "amber") : "slate"} icon>
            {previewRunning ? (previewHealthy ? "Preview running - healthy" : "Preview running - health unverified") : "Preview stopped"}
          </Badge>
        }
      >
        {previewRunning && preview?.url ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void reloadPreview()}
                disabled={busy === "preview-reload"}
                className={SECONDARY_BTN}
                data-testid="preview-reload"
              >
                {busy === "preview-reload" ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <RotateCw size={15} aria-hidden="true" />}
                Reload
              </button>
              <button
                type="button"
                onClick={() => void stopPreview()}
                disabled={busy === "preview-stop"}
                className={SECONDARY_BTN}
                data-testid="preview-stop"
              >
                {busy === "preview-stop" ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Square size={14} aria-hidden="true" />}
                Stop preview
              </button>
              <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1" role="group" aria-label="Preview width">
                <button
                  type="button"
                  onClick={() => setViewport("desktop")}
                  aria-pressed={viewport === "desktop"}
                  className={cn(
                    "inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500",
                    viewport === "desktop" ? "bg-white text-violet-800 shadow-sm" : "text-slate-500 hover:text-slate-800",
                  )}
                  data-testid="viewport-desktop"
                >
                  <Monitor size={14} aria-hidden="true" /> Desktop
                </button>
                <button
                  type="button"
                  onClick={() => setViewport("mobile")}
                  aria-pressed={viewport === "mobile"}
                  className={cn(
                    "inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500",
                    viewport === "mobile" ? "bg-white text-violet-800 shadow-sm" : "text-slate-500 hover:text-slate-800",
                  )}
                  data-testid="viewport-mobile"
                >
                  <Smartphone size={14} aria-hidden="true" /> Phone
                </button>
              </div>
              <a
                href={`${process.env.NEXT_PUBLIC_API_URL || ""}${String(preview.proxy_url || `/api/projects/${projectId}/preview/app/`)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold text-violet-700 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
              >
                Open in new tab <ExternalLink size={13} aria-hidden="true" />
              </a>
            </div>

            <dl className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs sm:grid-cols-3">
              <div>
                <dt className="font-semibold text-slate-400">Preview URL</dt>
                <dd className="mt-0.5 break-all font-mono text-[11px] text-slate-700">{`${process.env.NEXT_PUBLIC_API_URL || ""}${String(preview.proxy_url || `/api/projects/${projectId}/preview/app/`)}`}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-400">Build snapshot</dt>
                <dd className="mt-0.5 text-slate-700">{shortId(preview.build_id || readyBuild?.id)}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-400">Session</dt>
                <dd className="mt-0.5 text-slate-700">
                  {preview.status || (previewRunning ? "running" : "stopped")}
                  {preview.started_at ? ` - started ${formatDateTime(preview.started_at)}` : ""}
                </dd>
              </div>
            </dl>

            <div className="rounded-2xl border border-slate-200 bg-slate-100/70 p-2 sm:p-3">
              <div
                className={cn(
                  "mx-auto overflow-hidden rounded-xl border border-slate-200 bg-white shadow-inner transition-[max-width]",
                  viewport === "mobile" ? "max-w-[390px]" : "max-w-full",
                )}
              >
                <iframe
                  key={iframeNonce}
                  title="Generated application preview"
                  src={`${process.env.NEXT_PUBLIC_API_URL || ""}${String(preview.proxy_url || `/api/projects/${projectId}/preview/app/`)}`}
                  onLoad={() => setIframeLoaded(true)}
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                  className={cn("block w-full border-0 bg-white", viewport === "mobile" ? "h-[620px]" : "h-[480px] sm:h-[560px]")}
                  data-testid="preview-iframe"
                />
              </div>
              <p className="mt-2 text-center text-[11px] text-slate-500" role="status">
                {iframeLoaded
                  ? `Embedded preview loaded at ${viewport === "mobile" ? "phone" : "desktop"} width.`
                  : "Loading the embedded preview from the local process."}
              </p>
            </div>
            {preview.isolation_note && <p className="text-xs leading-relaxed text-slate-500">{preview.isolation_note}</p>}
          </div>
        ) : (
          <EmptyState
            title="Preview is stopped"
            detail={
              readyBuild
                ? "Open the preview to inspect the generated application from the READY build snapshot. It runs as a local process and can be stopped at any time."
                : "A READY build is required before the preview can start. Finish Step 7 first."
            }
            action={
              <button
                type="button"
                onClick={() => void startPreview()}
                disabled={!readyBuild || busy === "preview-start"}
                className={PRIMARY_BTN}
                data-testid="preview-open"
              >
                {busy === "preview-start" ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
                {busy === "preview-start" ? "Starting preview." : "Open preview"}
              </button>
            }
          />
        )}
        {!readyBuild && latestBuild && (
          <p className="mt-2 text-xs text-slate-500">Latest build status: {statusLabel(latestBuild.status)} ({shortId(latestBuild.id)}).</p>
        )}
      </SectionCard>

      {/* ------------------------------------------------------------------ */}
      {/* Tests                                                               */}
      {/* ------------------------------------------------------------------ */}
      <SectionCard
        id="test-results"
        title="Requirement tests"
        subtitle="Persisted run results with SRS requirement traceability. Manual rows are never counted as passed."
        actions={
          <button
            type="button"
            onClick={() => void runChecks()}
            disabled={!readyBuild || busy === "tests"}
            className={PRIMARY_BTN}
            data-testid="run-tests"
          >
            {busy === "tests" ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <FlaskConical size={16} aria-hidden="true" />}
            {busy === "tests" ? "Running checks." : "Run project checks"}
          </button>
        }
      >
        {tests.length === 0 ? (
          <EmptyState
            title="No project checks have been run yet"
            detail="Run project checks to execute the generated template checks and record a traceability row for every SRS functional requirement. Requirements outside the verified template slice are marked NOT_AUTOMATED and never counted as passed."
          />
        ) : (
          <div className="space-y-4">
            {tests.length > 1 && (
              <div className="thin-scroll flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Saved test runs">
                {tests.map((run) => {
                  const active = run.id === (selectedRun?.id || "");
                  return (
                    <button
                      key={run.id}
                      type="button"
                      onClick={() => {
                        setSelectedRunId(run.id);
                        setExpandedCase("");
                      }}
                      aria-pressed={active}
                      className={cn(
                        "inline-flex min-h-[36px] shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500",
                        active ? "border-violet-300 bg-violet-50 text-violet-800" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                      )}
                    >
                      {formatDateTime(run.started_at)} - {run.passed}/{run.total} passed
                    </button>
                  );
                })}
              </div>
            )}

            {selectedRun && (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span>Latest selected run</span>
                  <Badge tone={statusTone(selectedRun.status)} icon>
                    {statusLabel(selectedRun.status)}
                  </Badge>
                  <span className="font-mono text-[11px]">{shortId(selectedRun.id)}</span>
                  <span>build {shortId(selectedRun.build_id)}</span>
                  {selectedRun.finished_at && <span>finished {formatDateTime(selectedRun.finished_at)}</span>}
                </div>

                <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 px-3 py-2.5">
                    <dt className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-emerald-700">
                      <CheckCircle2 size={13} aria-hidden="true" /> Passed
                    </dt>
                    <dd className="mt-1 text-2xl font-bold tabular-nums text-emerald-800">{runPassed}</dd>
                  </div>
                  <div className="rounded-2xl border border-rose-200 bg-rose-50/60 px-3 py-2.5">
                    <dt className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-rose-700">
                      <XCircle size={13} aria-hidden="true" /> Failed
                    </dt>
                    <dd className="mt-1 text-2xl font-bold tabular-nums text-rose-800">{runFailed}</dd>
                  </div>
                  <div className="rounded-2xl border border-amber-200 bg-amber-50/60 px-3 py-2.5">
                    <dt className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-amber-800">
                      <AlertTriangle size={13} aria-hidden="true" /> Manual / not automated
                    </dt>
                    <dd className="mt-1 text-2xl font-bold tabular-nums text-amber-800">{runManual}</dd>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
                    <dt className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      <Info size={13} aria-hidden="true" /> Blocked / total rows
                    </dt>
                    <dd className="mt-1 text-2xl font-bold tabular-nums text-slate-800">
                      {runBlocked} <span className="text-base font-semibold text-slate-400">/ {runTotal}</span>
                    </dd>
                  </div>
                </dl>
                <p className="text-[11px] leading-relaxed text-slate-500">
                  Persisted totals: {runPassed} passed + {runFailed} failed + {runManual} manual / not automated = {runPassed + runFailed + runManual} of {runTotal}{" "}
                  recorded rows. {runRows.length} persisted result row{runRows.length === 1 ? "" : "s"} shown below.
                </p>

                {runFailed > 0 ? (
                  <Notice tone="red" title={`${runFailed} automated check${runFailed === 1 ? "" : "s"} failed`}>
                    This build is not verified. Open the failing row for the error details, fix the build and run the checks again before relying on it.
                  </Notice>
                ) : runManual > 0 ? (
                  <Notice tone="amber" title="Manual verification required">
                    {runManual} requirement{runManual === 1 ? " is" : "s are"} marked Manual - not automated (NOT_AUTOMATED).{" "}
                    {runManual === 1 ? "It is" : "They are"} not executed by automated checks and not counted as passed.
                  </Notice>
                ) : runTotal > 0 && runPassed === runTotal ? (
                  <Notice tone="green" title="Automated checks passed">
                    All {runPassed} automated checks in this run passed. This covers the generated template slice only - it does not mean every requirement is implemented.
                  </Notice>
                ) : null}

                <div>
                  <h3 className="mb-2 text-sm font-bold text-slate-900">Test results ({runRows.length})</h3>
                  <ul className="space-y-2">
                    {runRows.map((row) => {
                      const rowStatus = String(row.status || "").toUpperCase();
                      const open = expandedCase === row.id;
                      const detailId = `test-detail-${row.id.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
                      const requirementId = row.trace?.srs_requirement_id || row.requirement_id || "";
                      const statement = row.trace?.statement || "";
                      const generatedFiles: string[] = Array.isArray(row.trace?.generated_files) ? row.trace.generated_files : [];
                      return (
                        <li key={row.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                          <button
                            type="button"
                            onClick={() => setExpandedCase(open ? "" : row.id)}
                            aria-expanded={open}
                            aria-controls={detailId}
                            className="flex w-full items-start justify-between gap-3 px-3.5 py-3 text-left transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-violet-500 sm:px-4"
                            data-testid={`test-row-${row.id}`}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-[11px] font-semibold text-violet-700">{row.id}</span>
                                <Badge tone={row.kind === "automated" ? "green" : "amber"}>{row.kind === "automated" ? "Automated" : "Manual"}</Badge>
                                {requirementId && <span className="text-[11px] text-slate-400">Requirement {requirementId}</span>}
                              </span>
                              <span className="mt-1 block text-sm font-semibold text-slate-800">{row.name}</span>
                              <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">
                                {rowStatus === "NOT_AUTOMATED" ? "Manual verification required - not automated." : honestTestReason(row.status)}
                              </span>
                            </span>
                            <span className="flex shrink-0 flex-col items-end gap-1.5">
                              <Badge tone={statusTone(row.status)} icon>
                                {statusLabel(row.status)}
                              </Badge>
                              <span className="text-[11px] font-semibold text-violet-700">{open ? "Hide details" : "View details"}</span>
                              {open ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
                            </span>
                          </button>
                          {open && (
                            <div id={detailId} className="space-y-2 border-t border-slate-100 bg-slate-50/60 px-3.5 py-3 text-xs leading-relaxed text-slate-600 sm:px-4">
                              <p>
                                <strong className="text-slate-800">Requirement link:</strong>{" "}
                                {requirementId ? (
                                  <>
                                    <span className="font-mono font-semibold text-violet-700">{requirementId}</span>
                                    {statement ? ` - ${statement}` : ""}
                                  </>
                                ) : (
                                  "Template-level check (not tied to a single SRS requirement)."
                                )}
                              </p>
                              <p>
                                <strong className="text-slate-800">Test details:</strong> {row.name}
                                {row.source ? ` - source: ${row.source}` : ""}
                              </p>
                              {row.procedure && (
                                <p>
                                  <strong className="text-slate-800">Procedure:</strong> {row.procedure}
                                </p>
                              )}
                              {generatedFiles.length > 0 && (
                                <p>
                                  <strong className="text-slate-800">Generated files traced:</strong>{" "}
                                  <span className="font-mono text-[11px]">{generatedFiles.join(", ")}</span>
                                </p>
                              )}
                              <p className="rounded-xl bg-white px-3 py-2">
                                <strong className="text-slate-800">Honest result:</strong> {honestTestReason(row.status)}
                              </p>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>

                {(selectedRun.results?.command || selectedRun.results?.stdout || selectedRun.results?.stderr) && (
                  <details className="rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5">
                    <summary className="cursor-pointer text-xs font-bold text-violet-700">Exact test output and command</summary>
                    <div className="mt-2 space-y-2 text-[11px] text-slate-500">
                      {selectedRun.results?.command && (
                        <p className="break-all font-mono text-slate-600">Command: {selectedRun.results.command}</p>
                      )}
                      {typeof selectedRun.results?.exit_code === "number" && (
                        <p>
                          Exit code {selectedRun.results.exit_code}
                          {typeof selectedRun.results?.duration_ms === "number" ? ` - ${selectedRun.results.duration_ms} ms` : ""}
                        </p>
                      )}
                      {selectedRun.results?.stdout && (
                        <pre className="thin-scroll max-h-64 overflow-auto rounded-xl bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-100">{selectedRun.results.stdout}</pre>
                      )}
                      {selectedRun.results?.stderr && (
                        <pre className="thin-scroll max-h-48 overflow-auto rounded-xl bg-rose-950 p-3 text-[11px] leading-relaxed text-rose-50">{selectedRun.results.stderr}</pre>
                      )}
                    </div>
                  </details>
                )}
              </>
            )}
          </div>
        )}
      </SectionCard>

      {/* ------------------------------------------------------------------ */}
      {/* Files                                                               */}
      {/* ------------------------------------------------------------------ */}
      <SectionCard
        title="Generated files"
        subtitle={`${files.length} file${files.length === 1 ? "" : "s"} in the project snapshot. Open, edit or download individual files; every save creates a new version and keeps earlier versions.`}
      >
        <FileWorkbench projectId={projectId} files={files} canEdit={canEditFiles} notify={notify} onFilesChanged={refreshFiles} />
      </SectionCard>

      {/* ------------------------------------------------------------------ */}
      {/* Exports                                                             */}
      {/* ------------------------------------------------------------------ */}
      <SectionCard
        id="exports"
        title="Export your project"
        subtitle="Every download is verified before success is shown: archive signatures, PDF markers or valid JSON from the persisted run."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-start gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-700">
                <Download size={17} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900">Download project ZIP</h3>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                  Archive of the READY build snapshot {readyBuild ? shortId(readyBuild.id) : "-"} with all generated files and traceability data.
                </p>
              </div>
            </div>
            <div className="mt-auto pt-3">
              <button
                type="button"
                onClick={() => void downloadZip()}
                disabled={!readyBuild || busy === "zip"}
                className={cn(SECONDARY_BTN, "w-full")}
                data-testid="export-zip"
              >
                {busy === "zip" ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
                {busy === "zip" ? "Preparing and verifying ZIP." : "Download project ZIP"}
              </button>
              {exportStatus("zip")}
              {!readyBuild && <p className="mt-2 text-[11px] text-slate-500">Needs a READY build from Step 7.</p>}
            </div>
          </div>

          <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-start gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-700">
                <FileText size={17} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900">Export SRS PDF</h3>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                  {approvedSrs
                    ? `PDF of approved SRS v${approvedSrs.version} (${shortId(approvedSrs.id)}), generated from baseline v${baselineVersion ?? "?"}.`
                    : latestSrs
                      ? `SRS v${latestSrs.version} is not approved. Approve it in Step 5 before exporting the official PDF.`
                      : "No SRS document has been generated yet. Create and approve one in Step 5 first."}
                </p>
              </div>
            </div>
            <div className="mt-auto pt-3">
              <button
                type="button"
                onClick={() => void downloadPdf()}
                disabled={!approvedSrs || busy === "pdf"}
                className={cn(SECONDARY_BTN, "w-full")}
                data-testid="export-srs-pdf"
              >
                {busy === "pdf" ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}
                {busy === "pdf" ? "Exporting and verifying PDF." : "Export SRS PDF"}
              </button>
              {exportStatus("pdf")}
              {!approvedSrs && <p className="mt-2 text-[11px] text-slate-500">Needs an approved SRS from Step 5.</p>}
            </div>
          </div>

          <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-start gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-700">
                <ClipboardCopy size={17} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900">Copy project brief</h3>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                  {brief
                    ? `Copies brief version ${brief.version} (${brief.approved ? "approved" : "draft"}) as Markdown to the clipboard.`
                    : "No brief is available yet. Open Step 4 to review and save the brief."}
                </p>
              </div>
            </div>
            <div className="mt-auto pt-3">
              <button
                type="button"
                onClick={() => void copyBrief()}
                disabled={!brief}
                className={cn(SECONDARY_BTN, "w-full")}
                data-testid="copy-brief"
              >
                <ClipboardCopy size={15} aria-hidden="true" /> Copy project brief
              </button>
              {copyStatus && (
                <p role="status" className="mt-2 flex items-start gap-1.5 rounded-xl bg-emerald-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-emerald-800">
                  <CheckCircle2 size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span>{copyStatus}</span>
                </p>
              )}
              {!brief && <p className="mt-2 text-[11px] text-slate-500">Needs a saved project brief from Step 4.</p>}
            </div>
          </div>

          <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-start gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-700">
                <FlaskConical size={17} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900">Download test report</h3>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                  {selectedRun
                    ? `JSON report from persisted test run ${shortId(selectedRun.id)} (${runPassed} passed, ${runFailed} failed, ${runManual} manual / not automated).`
                    : "No test run exists yet. Run project checks above to create a persisted report."}
                </p>
              </div>
            </div>
            <div className="mt-auto pt-3">
              <button
                type="button"
                onClick={() => void downloadReport()}
                disabled={!selectedRun || busy === "report"}
                className={cn(SECONDARY_BTN, "w-full")}
                data-testid="export-test-report"
              >
                {busy === "report" ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
                {busy === "report" ? "Downloading and verifying report." : "Download test report"}
              </button>
              {exportStatus("report")}
              {!selectedRun && <p className="mt-2 text-[11px] text-slate-500">Needs a completed project check run above.</p>}
            </div>
          </div>
        </div>
      </SectionCard>

      {/* ------------------------------------------------------------------ */}
      {/* Completion summary                                                  */}
      {/* ------------------------------------------------------------------ */}
      <SectionCard
        title="Completion summary"
        subtitle="The exact persisted versions this review is based on, plus the known limits of the current builder."
        actions={
          <button
            type="button"
            onClick={openImprove}
            disabled={!readyBuild || !canImprove}
            className={SECONDARY_BTN}
            data-testid="improve-application"
            title={!canImprove ? "Your role cannot create a new build plan" : !readyBuild ? "A READY build is required first" : "Create a new build plan and preserve earlier builds"}
          >
            <Plus size={15} aria-hidden="true" /> Improve this application
          </button>
        }
      >
        <dl className="grid gap-2.5 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3">
            <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Project</dt>
            <dd className="mt-1 text-sm font-semibold text-slate-800">{displayTitle}</dd>
            <dd className="mt-0.5 text-xs text-slate-500">
              Request {shortId(projectId)} - {project?.project_type || "software"}
            </dd>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3">
            <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Approved scope version</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-800">
              {baseline ? (
                <>
                  Baseline v{baseline.version}
                  <Badge tone="green" icon>
                    Approved
                  </Badge>
                </>
              ) : (
                <Badge tone="amber" icon>
                  Not approved
                </Badge>
              )}
            </dd>
            <dd className="mt-0.5 text-xs text-slate-500">
              {baseline ? `${shortId(baseline.id || baseline.baseline_id)}${baseline.approved_at ? ` - ${formatDateTime(baseline.approved_at)}` : ""}` : "Approve scope in Step 4 to freeze a baseline."}
            </dd>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3">
            <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-400">SRS version</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-800">
              {approvedSrs ? (
                <>
                  SRS v{approvedSrs.version}
                  <Badge tone="green" icon>
                    Approved
                  </Badge>
                </>
              ) : latestSrs ? (
                <>
                  SRS v{latestSrs.version}
                  <Badge tone="amber" icon>
                    Not approved
                  </Badge>
                </>
              ) : (
                <Badge tone="slate">Not created</Badge>
              )}
            </dd>
            <dd className="mt-0.5 text-xs text-slate-500">
              {approvedSrs
                ? `${shortId(approvedSrs.id)} - built from baseline v${approvedSrs.baseline_version ?? baselineVersion ?? "?"}`
                : latestSrs
                  ? "Only an approved SRS can drive a verified build and PDF export."
                  : "Generate and approve the SRS in Step 5."}
            </dd>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3">
            <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Build version</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-800">
              {readyBuild ? (
                <>
                  Build {shortId(readyBuild.id)}
                  <Badge tone="green" icon>
                    READY
                  </Badge>
                </>
              ) : latestBuild ? (
                <>
                  Build {shortId(latestBuild.id)}
                  <Badge tone={statusTone(latestBuild.status)} icon>
                    {statusLabel(latestBuild.status)}
                  </Badge>
                </>
              ) : (
                <Badge tone="slate">Not planned</Badge>
              )}
            </dd>
            <dd className="mt-0.5 text-xs text-slate-500">
              {builds.length} build{builds.length === 1 ? "" : "s"} in history (earlier builds and file versions are preserved).
            </dd>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3 sm:col-span-2">
            <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Tests and files</dt>
            <dd className="mt-1 text-sm font-semibold text-slate-800">
              {selectedRun
                ? `${runPassed} passed, ${runFailed} failed, ${runManual} manual / not automated (run ${shortId(selectedRun.id)})`
                : "No project checks run yet"}
            </dd>
            <dd className="mt-0.5 text-xs text-slate-500">
              {files.length} file{files.length === 1 ? "" : "s"} in the generated project snapshot. {runManual > 0 ? "Manual rows are excluded from the passed count." : ""}
            </dd>
          </div>
        </dl>

        <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50/60 px-4 py-3 text-xs leading-relaxed text-amber-900">
          <p className="font-bold">Known limitations of this version</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            <li>
              The verified builder is a constrained, zero-dependency Node.js template prototype: a working record list/create/update/delete slice with this project&apos;s name,
              metadata, README and traceability files. It is not a custom production build of every feature in the SRS.
            </li>
            <li>Requirements marked Manual - not automated (NOT_AUTOMATED) need a developer and manual acceptance; they are never counted as passed.</li>
            <li>Preview runs as a local process on this machine with a filtered environment and a dedicated port. That is not hardened container isolation and not an internet deployment.</li>
            <li>History and deployment records stay available under Project tools and the classic workspace; nothing was deleted by this redesign.</li>
          </ul>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span>Need advanced control?</span>
          <a
            href={`/studio?project=${encodeURIComponent(projectId)}&tab=builder`}
            className="font-semibold text-violet-700 underline-offset-2 hover:underline"
          >
            Open classic Studio builder
          </a>
          <span aria-hidden="true">-</span>
          <a
            href={`/advanced?project=${encodeURIComponent(projectId)}`}
            className="font-semibold text-violet-700 underline-offset-2 hover:underline"
          >
            Open classic advanced workspace
          </a>
        </div>
        {!canImprove && (
          <p className="mt-2 text-xs font-semibold text-amber-700">
            Your role cannot create a new build plan. Ask a workspace owner or admin for edit access.
          </p>
        )}
      </SectionCard>

      {confirmImprove && (
        <Modal
          title="Improve this application?"
          subtitle="Create a new build version without changing any earlier build or approved document."
          onClose={() => {
            if (busy !== "improve") setConfirmImprove(false);
          }}
          size="lg"
          footer={
            <>
              <button type="button" onClick={() => setConfirmImprove(false)} disabled={busy === "improve"} className={SECONDARY_BTN}>
                Keep this version
              </button>
              <button type="button" onClick={() => void confirmNewBuild()} disabled={busy === "improve"} className={PRIMARY_BTN} data-testid="confirm-improve">
                {busy === "improve" ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
                {busy === "improve" ? "Creating build plan." : "Create new build plan"}
              </button>
            </>
          }
        >
          <div className="space-y-3 text-sm leading-relaxed text-slate-600">
            <div className="rounded-xl border border-violet-100 bg-violet-50/60 px-4 py-3">
              <p className="font-semibold text-slate-900">{displayTitle}</p>
              <p className="mt-1 text-xs text-slate-600">
                Current READY build {shortId(readyBuild?.id)} and its generated files stay exactly as they are. The new build plan starts from the latest approved baseline
                v{baselineVersion ?? "?"} and approved SRS v{approvedSrs?.version ?? "?"}.
              </p>
            </div>
            <p>
              BriefReady will create a new build plan and return you to Step 7, where you review and approve the plan as a new build version. Earlier builds, generated files,
              tests and exports remain available in history.
            </p>
            {improveError && (
              <Notice tone="red" title="The new build plan was not created">
                {improveError}. Earlier builds are unchanged - you can retry.
              </Notice>
            )}
          </div>
        </Modal>
      )}
    </StepScaffold>
  );
}
