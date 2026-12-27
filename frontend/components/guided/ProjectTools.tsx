"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ClipboardCopy,
  Download,
  FileText,
  FlaskConical,
  GitCompareArrows,
  History,
  Layers,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { api } from "@/lib/api";
import { studioApi } from "@/lib/studio-api";
import type { Analysis, Comment, Dependency, Feedback, Finding, MeResponse, ProposedChange, ScopeLedger } from "@/lib/types";
import { FindingsPanel } from "@/components/FindingsPanel";
import { ScopeChangesPanel } from "@/components/ScopeChangesPanel";
import { TeamPanel } from "@/components/TeamPanel";
import {
  briefToMarkdown,
  buildTestReport,
  copyToClipboard,
  downloadPromptsPdf,
  downloadSrsPdf,
  downloadZipVerified,
  formatBytes,
  formatDateTime,
  slugify,
  type VerifiedDownload,
} from "./helpers";
import { Badge, EmptyState, Notice, SectionCard, Spinner, PRIMARY_BTN, SECONDARY_BTN } from "./ui";

export type ToolKey = "findings" | "scope-history" | "versions" | "exports" | "team";

export const TOOL_LABELS: Record<ToolKey, string> = {
  findings: "Findings & risk details",
  "scope-history": "Scope history (Living Scope Ledger)",
  versions: "Versions & history",
  exports: "Export center",
  team: "Team, access & audit",
};

const TOOL_KEYS: ToolKey[] = ["findings", "scope-history", "versions", "exports", "team"];

// ---------------------------------------------------------------------------
// Findings tool — wraps the existing FindingsPanel with real backend handlers.
// ---------------------------------------------------------------------------
function FindingsTool({
  projectId,
  can,
  notify,
  onProjectChanged,
}: {
  projectId: string;
  can: (action: string) => boolean;
  notify: (message: string) => void;
  onProjectChanged?: () => void | Promise<void>;
}) {
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [dependencies, setDependencies] = useState<Dependency[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [proposedChanges, setProposedChanges] = useState<ProposedChange[]>([]);
  const [ledger, setLedger] = useState<ScopeLedger | null>(null);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [analysisData, dependencyData, commentData, changeData, ledgerData] = await Promise.all([
        api.getAnalysis(projectId).catch(() => null),
        api.getDependencies(projectId).catch(() => [] as Dependency[]),
        api.getComments(projectId).catch(() => [] as Comment[]),
        api.listProposedChanges(projectId).catch(() => [] as ProposedChange[]),
        api.getScopeLedger(projectId).catch(() => null),
      ]);
      setAnalysis(analysisData);
      setDependencies(dependencyData || analysisData?.dependencies || []);
      setComments(commentData || []);
      setProposedChanges(changeData || []);
      setLedger(ledgerData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load findings");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAnswer = async (questionId: string, answer: string): Promise<boolean> => {
    if (!answer.trim()) return false;
    if (!(can("request.edit") || can("brief.edit"))) {
      notify("Your role cannot answer questions");
      return false;
    }
    try {
      await api.answerQuestion(projectId, questionId, answer);
      const [freshAnalysis, freshLedger] = await Promise.all([
        api.getAnalysis(projectId).catch(() => null),
        api.getScopeLedger(projectId).catch(() => null),
      ]);
      if (freshAnalysis) setAnalysis(freshAnalysis);
      setLedger(freshLedger);
      await onProjectChanged?.();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save answer");
      return false;
    }
  };

  const handleComment = async (body: string) => {
    if (!can("review.comment")) {
      notify("Your role cannot comment");
      return;
    }
    try {
      const comment = await api.addComment(projectId, "You", body);
      setComments((current) => [...current, comment]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add comment");
    }
  };

  const handleAddChange = async (text: string) => {
    if (!can("scope.propose")) {
      notify("Your role cannot propose scope changes");
      return;
    }
    try {
      const change = await api.addProposedChange(projectId, text);
      setProposedChanges((current) => [...current, change]);
      setLedger(await api.getScopeLedger(projectId).catch(() => null));
      notify("Proposed change saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record proposed change");
    }
  };

  const handleReviewChange = async (changeId: string, decision: string, note: string) => {
    try {
      const updated = await api.reviewProposedChange(changeId, decision, note);
      setProposedChanges((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setLedger(await api.getScopeLedger(projectId).catch(() => null));
      notify(`Change ${updated.status}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not review proposed change");
    }
  };

  const handleAskClient = async (finding: Finding) => {
    const question = analysis?.questions.find((item) => item.finding_id === finding.id);
    if (question) await handleAnswer(question.id, "Ask client");
    await navigator.clipboard?.writeText(finding.clarification_question || "");
    notify("Clarification question copied");
  };

  const handleFeedback = async (category: string, targetId: string, note: string) => {
    try {
      await api.addFeedback(projectId, { category, target_id: targetId, note, correction: note });
      notify("Feedback saved for review");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save feedback");
    }
  };

  const handleDismiss = async (findingId: string, note: string) => {
    if (!can("review.comment")) {
      notify("Your role cannot dismiss findings");
      return;
    }
    try {
      await api.dismissFinding(projectId, findingId, note);
      setDismissedIds((current) => [...current, findingId]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not dismiss finding");
    }
  };

  if (loading) return <Spinner label="Loading findings…" />;
  if (!analysis) {
    return (
      <EmptyState
        title="No analysis yet for this project"
        detail={error || "Run the analysis from Step 1 first. Findings, conflicts, dependencies and questions come from the saved analysis."}
        action={
          <button type="button" onClick={() => void load()} className={SECONDARY_BTN}>
            Try again
          </button>
        }
      />
    );
  }

  return (
    <div className="space-y-3">
      {error && <Notice tone="red">{error}</Notice>}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm [&>aside]:!static [&>aside]:!max-h-none [&>aside]:!w-full [&>aside]:!max-w-none [&>aside]:!rounded-none [&>aside]:!border-0 [&>aside]:!shadow-none">
        <FindingsPanel
          visible
          onClose={() => undefined}
          requestId={projectId}
          hasAnalysis={Boolean(analysis)}
          qualityReport={analysis.quality_report}
          requirements={analysis.requirements || []}
          validationMode={analysis.validation_mode}
          language={analysis.language}
          onFeedback={(category, targetId, note) => void handleFeedback(category, targetId, note)}
          findings={analysis.findings || []}
          questions={analysis.questions || []}
          dependencies={dependencies}
          radar={
            analysis.radar || {
              scope_confidence: 0,
              evidence_coverage: 0,
              decision_readiness: 0,
              requirement_stability: 0,
            }
          }
          radarExplanation={analysis.radar_explanation}
          comments={comments}
          proposedChanges={proposedChanges}
          ledger={ledger}
          onAnswer={handleAnswer}
          onAddComment={(body) => void handleComment(body)}
          onAddChange={(text) => void handleAddChange(text)}
          onReviewChange={(changeId, decision, note) => void handleReviewChange(changeId, decision, note)}
          onAskClient={(finding) => void handleAskClient(finding)}
          onDismiss={(findingId, note) => void handleDismiss(findingId, note)}
          dismissedIds={dismissedIds}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Versions & history
// ---------------------------------------------------------------------------
function VersionsTool({ projectId }: { projectId: string }) {
  const [data, setData] = useState<{
    briefs: any[];
    srs: any[];
    prompts: any[];
    builds: any[];
    files: any[];
    project: any | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [briefs, srs, prompts, builds, files, project] = await Promise.all([
        api.briefVersions(projectId).catch(() => []),
        studioApi.listSrs(projectId).catch(() => []),
        studioApi.listPrompts(projectId, true).catch(() => []),
        studioApi.listBuilds(projectId).catch(() => []),
        studioApi.listFiles(projectId).catch(() => []),
        studioApi.getProject(projectId).catch(() => null),
      ]);
      setData({ briefs: briefs || [], srs: srs || [], prompts: prompts || [], builds: builds || [], files: files || [], project });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load version history");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <Spinner label="Loading version history…" />;
  if (error) return <Notice tone="red" action={<button type="button" onClick={() => void load()} className={SECONDARY_BTN}>Retry</button>}>{error}</Notice>;
  if (!data) return null;

  const baseline = data.project?.baseline || null;
  const total =
    data.briefs.length + data.srs.length + data.prompts.length + data.builds.length + data.files.length + (baseline ? 1 : 0);

  return (
    <div className="space-y-4">
      <SectionCard title="Project snapshot" subtitle="Every approved version is immutable. New edits create new versions and never overwrite approved history.">
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="rounded-xl bg-slate-50 px-3 py-2 text-sm">
            <p className="text-xs text-slate-500">Approved baseline</p>
            <p className="mt-0.5 font-semibold text-slate-800">{baseline ? `v${baseline.version}` : "Not approved yet"}</p>
          </div>
          <div className="rounded-xl bg-slate-50 px-3 py-2 text-sm">
            <p className="text-xs text-slate-500">SRS versions</p>
            <p className="mt-0.5 font-semibold text-slate-800">{data.srs.length}</p>
          </div>
          <div className="rounded-xl bg-slate-50 px-3 py-2 text-sm">
            <p className="text-xs text-slate-500">Tracked version records</p>
            <p className="mt-0.5 font-semibold text-slate-800">{total}</p>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Brief versions" subtitle="Every saved or approved scope brief version.">
        {data.briefs.length === 0 ? (
          <p className="text-sm text-slate-500">No brief versions yet.</p>
        ) : (
          <ul className="space-y-1.5">
            {data.briefs.map((brief) => (
              <li key={brief.version} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm">
                <span className="font-semibold text-slate-800">Brief v{brief.version}</span>
                <span className="flex items-center gap-2 text-xs text-slate-500">
                  <Badge tone={brief.approved ? "green" : "slate"}>{brief.approved ? "Approved" : "Draft"}</Badge>
                  {brief.sections} sections · {formatDateTime(brief.updated_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard title="SRS documents" subtitle="Generated specification versions and their approval state.">
        {data.srs.length === 0 ? (
          <p className="text-sm text-slate-500">No SRS documents yet.</p>
        ) : (
          <ul className="space-y-1.5">
            {data.srs.map((doc) => (
              <li key={doc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm">
                <span className="font-semibold text-slate-800">SRS v{doc.version}</span>
                <span className="flex items-center gap-2 text-xs text-slate-500">
                  <Badge tone={doc.status === "approved" ? "green" : "amber"}>{doc.status}</Badge>
                  {formatDateTime(doc.updated_at || doc.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard title="Developer instruction versions" subtitle="Seven prompt groups with their individual versions and approvals.">
        {data.prompts.length === 0 ? (
          <p className="text-sm text-slate-500">No developer instructions generated yet.</p>
        ) : (
          <ul className="space-y-1.5">
            {data.prompts.map((prompt) => (
              <li key={prompt.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm">
                <span className="font-semibold text-slate-800">
                  Group {prompt.group_order ?? prompt.group_no ?? prompt.order_index ?? prompt.position ?? prompt.group_number ?? "—"} · {prompt.title || prompt.name || "Prompt group"}
                </span>
                <span className="flex items-center gap-2 text-xs text-slate-500">
                  <Badge tone="slate">v{prompt.version}</Badge>
                  <Badge tone={prompt.status === "approved" ? "green" : "amber"}>{prompt.status || "draft"}</Badge>
                  {formatDateTime(prompt.updated_at || prompt.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard title="Builds & generated files" subtitle="Each build keeps its own generated file snapshots.">
        {data.builds.length === 0 ? (
          <p className="text-sm text-slate-500">No builds yet.</p>
        ) : (
          <ul className="mb-3 space-y-1.5">
            {data.builds.map((build) => (
              <li key={build.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm">
                <span className="font-semibold text-slate-800">Build {String(build.id).slice(0, 8)}</span>
                <span className="flex items-center gap-2 text-xs text-slate-500">
                  <Badge tone={build.status === "READY" ? "green" : build.status === "FAILED" ? "red" : "amber"}>{build.status}</Badge>
                  {formatDateTime(build.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {data.files.length > 0 && (
          <ul className="space-y-1.5">
            {data.files.map((file) => (
              <li key={file.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm">
                <span className="truncate font-mono text-xs font-semibold text-slate-800">{file.path}</span>
                <span className="flex items-center gap-2 text-xs text-slate-500">
                  <Badge tone="slate">v{file.version ?? 1}</Badge>
                  {formatBytes(Number(file.size || 0))}
                  {formatDateTime(file.updated_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Export center
// ---------------------------------------------------------------------------
function ExportsTool({ projectId, notify }: { projectId: string; notify: (message: string) => void }) {
  const [state, setState] = useState<{
    brief: any | null;
    title: string;
    srs: any[];
    builds: any[];
    tests: any[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [results, setResults] = useState<Record<string, { ok: boolean; message: string }>>({});
  const [zipInfo, setZipInfo] = useState<any | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [request, brief, srs, builds, tests] = await Promise.all([
        api.getRequest(projectId).catch(() => null),
        api.getBrief(projectId).catch(() => null),
        studioApi.listSrs(projectId).catch(() => []),
        studioApi.listBuilds(projectId).catch(() => []),
        studioApi.listTests(projectId).catch(() => []),
      ]);
      setState({
        brief,
        title: request?.title || "project",
        srs: srs || [],
        builds: builds || [],
        tests: tests || [],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load export options");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const mark = (key: string, ok: boolean, message: string) => {
    setResults((current) => ({ ...current, [key]: { ok, message } }));
  };

  const record = (key: string, info: VerifiedDownload) => {
    mark(key, true, `${info.filename} · ${formatBytes(info.size)} · ${info.detail}`);
    notify(`${info.filename} downloaded`);
  };

  const fetchBlob = async (url: string): Promise<Blob> => {
    const response = await fetch(url, { credentials: "include", cache: "no-store" });
    if (!response.ok) throw new Error(`Export failed (${response.status})`);
    return response.blob();
  };

  const saveBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const downloadBrief = async (format: "md" | "txt") => {
    const key = `brief-${format}`;
    setBusy(key);
    try {
      if (!state?.brief) throw new Error("No brief exists for this project yet.");
      const blob = await fetchBlob(api.exportUrl(projectId, format, "brief"));
      const filename = `${slugify(state.title)}-brief.${format}`;
      if (blob.size === 0) throw new Error("The server returned an empty file.");
      saveBlob(blob, filename);
      mark(key, true, `${filename} · ${formatBytes(blob.size)}`);
      notify(`${filename} downloaded`);
    } catch (err) {
      mark(key, false, err instanceof Error ? err.message : "Export failed");
    } finally {
      setBusy("");
    }
  };

  const downloadQuestions = async () => {
    setBusy("questions");
    try {
      if (!state) throw new Error("Project is not loaded yet.");
      const blob = await fetchBlob(api.exportUrl(projectId, "md", "questions"));
      const filename = `${slugify(state.title)}-questions.md`;
      if (blob.size === 0) throw new Error("The server returned an empty file.");
      saveBlob(blob, filename);
      mark("questions", true, `${filename} · ${formatBytes(blob.size)}`);
      notify(`${filename} downloaded`);
    } catch (err) {
      mark("questions", false, err instanceof Error ? err.message : "Export failed");
    } finally {
      setBusy("");
    }
  };

  const copyBrief = async () => {
    if (!state?.brief) return;
    const ok = await copyToClipboard(briefToMarkdown(state.brief, state.title));
    setCopied(ok);
    mark("copy", ok, ok ? "Project brief copied to the clipboard." : "Clipboard access is unavailable in this browser.");
    if (ok) notify("Project brief copied");
    window.setTimeout(() => setCopied(false), 2000);
  };

  const downloadSrs = async () => {
    setBusy("srs");
    try {
      const approved = state?.srs.find((doc) => doc.status === "approved") || state?.srs[0];
      if (!approved) throw new Error("Generate an SRS document first (Step 5).");
      const info = await downloadSrsPdf(projectId, approved.id, `${slugify(state?.title || "project")}-srs-v${approved.version}.pdf`);
      record("srs", info);
    } catch (err) {
      mark("srs", false, err instanceof Error ? err.message : "SRS export failed");
    } finally {
      setBusy("");
    }
  };

  const downloadPrompts = async () => {
    setBusy("prompts");
    try {
      if (!state || state.builds.length === 0) {
        // Prompt export is allowed once prompts exist; let the server decide.
      }
      const info = await downloadPromptsPdf(projectId, `${slugify(state?.title || "project")}-developer-instructions.pdf`);
      record("prompts", info);
    } catch (err) {
      mark("prompts", false, err instanceof Error ? err.message : "Prompt export failed");
    } finally {
      setBusy("");
    }
  };

  const prepareZip = async (buildId: string) => {
    setBusy("zip-info");
    try {
      const info = await studioApi.exportZip(projectId, buildId);
      setZipInfo(info);
      mark("zip", true, `Archive verified by the server: ${info.file_count} files · ${formatBytes(Number(info.size || 0))}`);
    } catch (err) {
      mark("zip", false, err instanceof Error ? err.message : "ZIP export failed");
    } finally {
      setBusy("");
    }
  };

  const downloadZip = async (buildId: string) => {
    setBusy("zip");
    try {
      const info = await downloadZipVerified(
        projectId,
        buildId,
        zipInfo?.filename || `${slugify(state?.title || "project")}-build.zip`,
        zipInfo?.size,
      );
      record("zip", info);
    } catch (err) {
      mark("zip", false, err instanceof Error ? err.message : "ZIP download failed");
    } finally {
      setBusy("");
    }
  };

  const downloadTestReport = async () => {
    setBusy("report");
    try {
      const run = state?.tests[0];
      if (!run) throw new Error("Run project checks first (Step 8) to create a test run.");
      const detail = await studioApi.getTest(projectId, run.id).catch(() => run);
      const report = buildTestReport({
        project: { id: projectId, name: state?.title || "Project", baseline_version: null },
        build: null,
        run: detail || run,
        srs: state?.srs.find((doc) => doc.status === "approved") || null,
      });
      const filename = `${slugify(state?.title || "project")}-test-report.json`;
      const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
      saveBlob(blob, filename);
      mark("report", true, `${filename} · ${formatBytes(blob.size)} · valid JSON`);
      notify(`${filename} downloaded`);
    } catch (err) {
      mark("report", false, err instanceof Error ? err.message : "Test report export failed");
    } finally {
      setBusy("");
    }
  };

  if (loading) return <Spinner label="Loading export options…" />;
  if (error) return <Notice tone="red">{error}</Notice>;

  const readyBuilds = (state?.builds || []).filter((build) => build.status === "READY");
  const latestReady = readyBuilds.sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))[0] || null;
  const approvedSrs = state?.srs.find((doc) => doc.status === "approved") || null;

  const status = (key: string) => {
    const result = results[key];
    if (!result) return null;
    return (
      <p role="status" className={`mt-2 text-xs leading-relaxed ${result.ok ? "text-emerald-700" : "text-rose-700"}`}>
        {result.ok ? "✓ " : "✕ "}
        {result.message}
      </p>
    );
  };

  return (
    <div className="space-y-4">
      <Notice tone="slate">
        Every download is checked before it is reported as successful: PDF files must carry a valid PDF signature and end marker,
        ZIP archives must be valid archives, and JSON reports must parse.
      </Notice>

      <div className="grid gap-4 md:grid-cols-2">
        <SectionCard title="Scope brief" subtitle={state?.brief ? `Brief v${state.brief.version} · ${state.brief.approved ? "Approved" : "Draft"}` : "No brief yet"}>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void copyBrief()} disabled={!state?.brief || busy === "copy"} className={SECONDARY_BTN}>
              <ClipboardCopy size={14} aria-hidden="true" /> {copied ? "Copied ✓" : "Copy project brief"}
            </button>
            <button type="button" onClick={() => void downloadBrief("md")} disabled={!state?.brief || busy === "brief-md"} className={SECONDARY_BTN}>
              <Download size={14} aria-hidden="true" /> {busy === "brief-md" ? "Preparing…" : "Brief (Markdown)"}
            </button>
            <button type="button" onClick={() => void downloadBrief("txt")} disabled={!state?.brief || busy === "brief-txt"} className={SECONDARY_BTN}>
              <Download size={14} aria-hidden="true" /> {busy === "brief-txt" ? "Preparing…" : "Brief (text)"}
            </button>
            <button type="button" onClick={() => void downloadQuestions()} disabled={!state || busy === "questions"} className={SECONDARY_BTN}>
              <Download size={14} aria-hidden="true" /> {busy === "questions" ? "Preparing…" : "Questions (Markdown)"}
            </button>
          </div>
          {status("copy")}
          {status("brief-md")}
          {status("brief-txt")}
          {status("questions")}
        </SectionCard>

        <SectionCard title="SRS document" subtitle={approvedSrs ? `Approved SRS v${approvedSrs.version}` : "No approved SRS yet — approve one in Step 5"}>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void downloadSrs()} disabled={!state?.srs.length || busy === "srs"} className={PRIMARY_BTN}>
              <FileText size={15} aria-hidden="true" /> {busy === "srs" ? "Preparing PDF…" : "Export SRS PDF"}
            </button>
            <button type="button" onClick={() => void downloadPrompts()} disabled={busy === "prompts"} className={SECONDARY_BTN}>
              <Download size={14} aria-hidden="true" /> {busy === "prompts" ? "Preparing PDF…" : "Developer instructions PDF"}
            </button>
          </div>
          {status("srs")}
          {status("prompts")}
        </SectionCard>

        <SectionCard title="Generated project" subtitle={latestReady ? `Latest ready build: ${String(latestReady.id).slice(0, 8)}` : "No ready build yet — complete Step 7"}>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => latestReady && void prepareZip(latestReady.id)} disabled={!latestReady || busy === "zip-info"} className={SECONDARY_BTN}>
              <Layers size={14} aria-hidden="true" /> {busy === "zip-info" ? "Preparing archive…" : "Prepare ZIP archive"}
            </button>
            <button type="button" onClick={() => latestReady && void downloadZip(latestReady.id)} disabled={!latestReady || busy === "zip"} className={PRIMARY_BTN}>
              <Download size={15} aria-hidden="true" /> {busy === "zip" ? "Downloading…" : "Download project ZIP"}
            </button>
          </div>
          {status("zip")}
          {readyBuilds.length > 1 && (
            <p className="mt-2 text-xs text-slate-500">
              {readyBuilds.length} ready builds exist. Older builds stay available in Step 7 and in Versions.
            </p>
          )}
        </SectionCard>

        <SectionCard title="Test report" subtitle={state?.tests[0] ? `Latest run: ${state.tests[0].passed}/${state.tests[0].total} passed` : "No test run yet — run project checks in Step 8"}>
          <button type="button" onClick={() => void downloadTestReport()} disabled={!state?.tests.length || busy === "report"} className={SECONDARY_BTN}>
            <FlaskConical size={14} aria-hidden="true" /> {busy === "report" ? "Preparing report…" : "Download test report (JSON)"}
          </button>
          {status("report")}
        </SectionCard>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tools hub
// ---------------------------------------------------------------------------
export function ProjectTools({
  projectId,
  projectName,
  me,
  can,
  tool,
  onSelectTool,
  onBackToStep,
  notify,
  onProjectChanged,
}: {
  projectId: string;
  projectName: string;
  me: MeResponse;
  can: (action: string) => boolean;
  tool: ToolKey;
  onSelectTool: (tool: ToolKey) => void;
  onBackToStep: () => void;
  notify: (message: string) => void;
  onProjectChanged?: () => void | Promise<void>;
}) {
  const [requestText, setRequestText] = useState("");

  useEffect(() => {
    let alive = true;
    api
      .getRequest(projectId)
      .then((record) => {
        if (alive) setRequestText(record.original_text || record.raw_text || "");
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [projectId]);

  const icons: Record<ToolKey, React.ReactNode> = useMemo(
    () => ({
      findings: <Sparkles size={15} aria-hidden="true" />,
      "scope-history": <GitCompareArrows size={15} aria-hidden="true" />,
      versions: <History size={15} aria-hidden="true" />,
      exports: <Download size={15} aria-hidden="true" />,
      team: <Users size={15} aria-hidden="true" />,
    }),
    [],
  );

  return (
    <div className="mx-auto w-full max-w-[1180px]">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-violet-700">Project tools</p>
          <h1 className="mt-1 truncate text-2xl font-bold tracking-tight text-slate-900">{projectName || "Project"}</h1>
          <p className="mt-1 text-sm text-slate-500">
            Advanced tools for this project. They stay outside the eight guided steps but keep all existing functionality.
          </p>
        </div>
        <button type="button" onClick={onBackToStep} className={PRIMARY_BTN}>
          <ArrowLeft size={15} aria-hidden="true" /> Back to guided step
        </button>
      </div>

      <nav aria-label="Project tools" className="thin-scroll mb-5 flex gap-1.5 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm">
        {TOOL_KEYS.map((key) => {
          const active = tool === key;
          return (
            <button
              key={key}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => onSelectTool(key)}
              className={`inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                active ? "bg-violet-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              {icons[key]}
              {TOOL_LABELS[key]}
            </button>
          );
        })}
      </nav>

      {tool === "findings" && <FindingsTool projectId={projectId} can={can} notify={notify} onProjectChanged={onProjectChanged} />}

      {tool === "scope-history" && (
        <div className="rounded-2xl border border-slate-200 bg-white p-2 shadow-sm sm:p-4">
          <ScopeChangesPanel
            requestId={projectId}
            requestText={requestText}
            me={me}
            canPropose={can("scope.propose")}
            canApprove={can("scope.approve")}
            notify={notify}
            onFinalized={async () => {
              await onProjectChanged?.();
            }}
          />
        </div>
      )}

      {tool === "versions" && <VersionsTool projectId={projectId} />}

      {tool === "exports" && <ExportsTool projectId={projectId} notify={notify} />}

      {tool === "team" && (
        <div className="space-y-3">
          <Notice tone="slate">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck size={14} aria-hidden="true" /> Project-level role overrides, extra grants and denials are enforced by the backend.
            </span>
          </Notice>
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm [&>div]:max-h-none [&>div]:max-w-none [&>div]:rounded-none [&>div]:border-0 [&>div]:shadow-none">
            <TeamPanel
              me={me}
              projectId={projectId}
              projectTitle={projectName}
              initialTab="access"
              onClose={onBackToStep}
              notify={notify}
            />
          </div>
        </div>
      )}
    </div>
  );
}
