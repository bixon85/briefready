"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { studioApi } from "@/lib/studio-api";
import { CodeEditor } from "./CodeEditor";
import { FileTree } from "./FileTree";
import { VersionDiff } from "./VersionDiff";
import { Badge, Button, Card, Empty, ErrorText, Notice, Spinner, statusTone } from "./ui";

const ACTIVE = new Set(["QUEUED", "GENERATING", "VALIDATING", "BUILDING", "TESTING", "REPAIRING"]);

const CHAT_SUGGESTIONS = [
  "Add input validation to every write endpoint",
  "Return clearer JSON error messages",
  "Add a search endpoint with pagination",
  "Add a test for the error path",
];

export function BuilderPanel({ projectId, refreshKey, onChanged }: { projectId: string; refreshKey: number; onChanged: () => void }) {
  const [project, setProject] = useState<any | null>(null);
  const [srsList, setSrsList] = useState<any[]>([]);
  const [builds, setBuilds] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [selected, setSelected] = useState<any | null>(null);
  const [files, setFiles] = useState<any[]>([]);
  const [selectedFileId, setSelectedFileId] = useState("");
  const [fileDetail, setFileDetail] = useState<any | null>(null);
  const [draft, setDraft] = useState("");
  const [versions, setVersions] = useState<any[]>([]);
  const [compare, setCompare] = useState<any | null>(null);
  const [preview, setPreview] = useState<any | null>(null);
  const [tests, setTests] = useState<any[]>([]);
  const [deployments, setDeployments] = useState<any[]>([]);
  const [zipInfo, setZipInfo] = useState<any | null>(null);
  const [approvalText, setApprovalText] = useState("");
  const [deployApproved, setDeployApproved] = useState(false);
  const [chatInput, setChatInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [refreshTick, setRefreshTick] = useState(0);
  const [previewTick, setPreviewTick] = useState(0);
  const selectedRef = useRef<any | null>(null);
  const selectedFileIdRef = useRef("");

  useEffect(() => { selectedRef.current = selected; }, [selected]);
  useEffect(() => { selectedFileIdRef.current = selectedFileId; }, [selectedFileId]);

  const loadFile = useCallback(async (fileId: string) => {
    if (!fileId) {
      setFileDetail(null);
      setDraft("");
      setVersions([]);
      setCompare(null);
      return;
    }
    try {
      const [detail, versionList] = await Promise.all([
        studioApi.getFile(projectId, fileId),
        studioApi.fileVersions(projectId, fileId),
      ]);
      setFileDetail(detail);
      setDraft(detail.content || "");
      setVersions(versionList);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load file");
    }
  }, [projectId]);

  const loadFiles = useCallback(async (preferred?: string) => {
    try {
      const list = await studioApi.listFiles(projectId);
      setFiles(list);
      // Read the selected file through a ref so choosing a file does not change
      // loadFiles identity (which would re-run the whole panel load and could
      // overwrite an unsaved draft).
      const currentFileId = selectedFileIdRef.current;
      const next = preferred && list.some((f) => f.id === preferred) ? preferred : list.some((f) => f.id === currentFileId) ? currentFileId : list[0]?.id || "";
      setSelectedFileId(next);
      if (next) await loadFile(next);
    } catch {
      setFiles([]);
    }
  }, [loadFile, projectId]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [projectData, srs, buildList, testList, deploymentList] = await Promise.all([
        studioApi.getProject(projectId),
        studioApi.listSrs(projectId),
        studioApi.listBuilds(projectId),
        studioApi.listTests(projectId),
        studioApi.listDeployments(projectId),
      ]);
      setProject(projectData);
      setSrsList(srs);
      setBuilds(buildList);
      setTests(testList);
      setDeployments(deploymentList);
      const current = selectedRef.current;
      const nextId = current && buildList.some((b) => b.id === current.id) ? current.id : buildList[0]?.id || "";
      setSelectedId(nextId);
      const nextBuild = buildList.find((b) => b.id === nextId) || null;
      setSelected(nextBuild);
      studioApi.previewStatus(projectId).then(setPreview).catch(() => setPreview(null));
      if (nextBuild?.status === "READY") await loadFiles();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load App Builder");
    } finally {
      setLoading(false);
    }
  }, [loadFiles, projectId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  // Poll an active build and refresh side data when it reaches a terminal state.
  useEffect(() => {
    if (!selected || !ACTIVE.has(selected.status)) return;
    const buildId = selected.id;
    const timer = window.setInterval(async () => {
      try {
        const latest = await studioApi.getBuild(projectId, buildId);
        setSelected(latest);
        setBuilds((prev) => prev.map((b) => (b.id === latest.id ? latest : b)));
        if (!ACTIVE.has(latest.status)) {
          setRefreshTick((n) => n + 1);
          onChanged();
        }
      } catch {
        // Keep polling until the request succeeds or the component unmounts.
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [onChanged, projectId, selected?.id, selected?.status]);

  useEffect(() => {
    if (refreshTick === 0) return;
    void loadFiles();
    studioApi.listTests(projectId).then(setTests).catch(() => undefined);
    studioApi.listDeployments(projectId).then(setDeployments).catch(() => undefined);
  }, [refreshTick, loadFiles, projectId]);

  useEffect(() => {
    if (!previewTick) return;
    studioApi.previewStatus(projectId).then(setPreview).catch(() => undefined);
  }, [previewTick, projectId]);

  const selectBuild = async (buildId: string) => {
    setSelectedId(buildId);
    const build = builds.find((b) => b.id === buildId) || await studioApi.getBuild(projectId, buildId);
    setSelected(build);
    setZipInfo(null);
    if (build.status === "READY") await loadFiles();
  };

  const run = async (label: string, fn: () => Promise<any>) => {
    setBusy(label);
    setError("");
    try {
      const result = await fn();
      if (result?.id && result?.project_id && ("phase" in result || "plan" in result)) {
        setSelected(result);
        setSelectedId(result.id);
        setBuilds((prev) => {
          const exists = prev.some((b) => b.id === result.id);
          return exists ? prev.map((b) => (b.id === result.id ? result : b)) : [result, ...prev];
        });
      }
      return result;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
      return null;
    } finally {
      setBusy("");
    }
  };

  const planBuild = () => run("plan", async () => {
    const created = await studioApi.planBuild(projectId);
    onChanged();
    return created;
  });

  const approvePlan = () => selected && run("approve", async () => studioApi.approveBuildPlan(projectId, selected.id));

  const startBuild = () => selected && run("start", async () => {
    const started = await studioApi.startBuild(projectId, selected.id);
    onChanged();
    return started;
  });

  const cancelBuild = () => selected && run("cancel", async () => studioApi.cancelBuild(projectId, selected.id));

  const retryBuild = () => selected && run("retry", async () => studioApi.retryBuild(projectId, selected.id));

  const saveFile = async () => {
    if (!fileDetail) return;
    await run("saveFile", async () => {
      const updated = await studioApi.patchFile(projectId, fileDetail.id, draft, "Manual edit in Studio");
      setFileDetail(updated);
      setDraft(updated.content || "");
      const [list, versionList] = await Promise.all([studioApi.listFiles(projectId), studioApi.fileVersions(projectId, updated.id)]);
      setFiles(list);
      setVersions(versionList);
      return null;
    });
  };

  const restoreVersion = async (version: number) => {
    if (!fileDetail) return;
    await run("restore", async () => {
      const restored = await studioApi.restoreFile(projectId, fileDetail.id, version);
      setFileDetail(restored);
      setDraft(restored.content || "");
      setCompare(null);
      const [list, versionList] = await Promise.all([studioApi.listFiles(projectId), studioApi.fileVersions(projectId, restored.id)]);
      setFiles(list);
      setVersions(versionList);
      return null;
    });
  };

  const openVersion = async (version: number) => {
    if (!fileDetail) return;
    await run("compare", async () => {
      const detail = await studioApi.fileVersion(projectId, fileDetail.id, version);
      setCompare(detail);
      return null;
    });
  };

  const sendChat = () => {
    if (!selected || !chatInput.trim()) return;
    const instruction = chatInput.trim();
    void run("chat", async () => {
      await studioApi.chatEdit(projectId, selected.id, instruction);
      setChatInput("");
      const latest = await studioApi.getBuild(projectId, selected.id);
      setSelected(latest);
      setBuilds((prev) => prev.map((build) => (build.id === latest.id ? latest : build)));
      await loadFiles();
      return null;
    });
  };

  const startPreview = () => selected && run("preview", async () => {    const started = await studioApi.startPreview(projectId, selected.id);
    setPreview(started);
    return null;
  });

  const stopPreview = () => run("stopPreview", async () => {
    const stopped = await studioApi.stopPreview(projectId);
    setPreview(stopped);
    return null;
  });

  const runTests = () => selected && run("tests", async () => {
    const result = await studioApi.runTests(projectId, selected.id);
    const list = await studioApi.listTests(projectId);
    setTests(list);
    onChanged();
    return null;
  });

  const exportZip = () => selected && run("zip", async () => {
    const info = await studioApi.exportZip(projectId, selected.id);
    setZipInfo(info);
    return null;
  });

  const deploy = () => selected && run("deploy", async () => {
    const result = await studioApi.deploy(projectId, { build_id: selected.id, approved: deployApproved, approval_text: approvalText });
    const list = await studioApi.listDeployments(projectId);
    setDeployments(list);
    return null;
  });

  if (loading && !selected) return <Spinner label="Loading App Builder…" />;

  const approvedSrs = srsList.find((doc) => doc.status === "approved") || null;
  const plan = selected?.plan || {};
  const latestTest = tests[0] || null;
  const events = selected?.events || [];
  const chatEvents = events.filter((event: any) => event.phase === "CHAT");
  const canPlan = Boolean(project?.baseline && approvedSrs);
  const terminal = selected && !ACTIVE.has(selected.status) && selected.status !== "WAITING_FOR_APPROVAL";

  return (
    <div className="space-y-4">
      <Card
        title="App Builder"
        subtitle="Generates a small tested Node.js + static HTML template app (working item CRUD), not arbitrary production software. Plan before code, explicit approval, persisted build events, preview, requirement tests, ZIP export and local-only deployment gating."
        actions={
          <>
            <Button onClick={planBuild} disabled={busy === "plan" || !canPlan}>{busy === "plan" ? "Planning…" : "Plan build"}</Button>
            {selected?.status === "WAITING_FOR_APPROVAL" && (
              <Button variant="secondary" onClick={approvePlan} disabled={busy === "approve"}>{busy === "approve" ? "Approving…" : "Approve plan"}</Button>
            )}
            {selected?.approved_plan && ["QUEUED", "FAILED", "CANCELLED"].includes(selected.status) && (
              <Button onClick={selected.status === "QUEUED" ? startBuild : retryBuild} disabled={busy === "start" || busy === "retry"}>
                {busy === "start" || busy === "retry" ? "Starting…" : selected.status === "QUEUED" ? "Start build" : "Retry build"}
              </Button>
            )}
            {selected && ACTIVE.has(selected.status) && (
              <Button variant="danger" onClick={cancelBuild} disabled={busy === "cancel"}>Cancel build</Button>
            )}
          </>
        }
      >
        <ErrorText error={error} />
        {!canPlan && (
          <Notice tone="amber">
            A build plan needs an approved project baseline and an approved SRS. {!project?.baseline ? "Approve a baseline in Plan Mode." : "Approve the SRS in SRS Studio."}
          </Notice>
        )}
        {builds.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Builds</span>
            {builds.slice(0, 8).map((build) => (
              <button
                key={build.id}
                onClick={() => selectBuild(build.id)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${selectedId === build.id ? "border-indigo-300 bg-indigo-50 text-indigo-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
              >
                {build.id.slice(0, 6)} · {build.status}
              </button>
            ))}
          </div>
        )}
        {selected && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <Badge tone={statusTone(selected.status)}>{selected.status}</Badge>
            <Badge tone="indigo">{selected.phase}</Badge>
            <span>Progress {selected.progress}%</span>
            {selected.current_file && <span className="font-mono text-[10px] text-slate-400">writing {selected.current_file}</span>}
            {selected.error && <span className="text-rose-600">{selected.error}</span>}
          </div>
        )}
        {selected && (
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: `${Math.min(100, Math.max(0, selected.progress || 0))}%` }} />
          </div>
        )}
      </Card>

      {!selected ? (
        <Empty title="No build plan yet" detail="Create a plan from the approved baseline and SRS. No files are written until you explicitly approve the plan." />
      ) : (
        <>
          <div className="grid gap-4 2xl:grid-cols-[330px_minmax(0,1fr)_minmax(0,1.05fr)]">
            {/* Left: plan, controls, events, deploy */}
            <div className="space-y-4">
              <Card title="Chat edits" subtitle="Ask for an incremental change. Every applied change becomes a new file version.">
                <div className="max-h-52 space-y-1.5 overflow-y-auto">
                  {chatEvents.length === 0 ? (
                    <p className="text-xs text-slate-500">No chat edits yet. Pick a suggestion or describe a change.</p>
                  ) : (
                    chatEvents.map((event: any) => {
                      const role = event.meta?.role || "assistant";
                      const tone = role === "user"
                        ? "ml-6 bg-indigo-50 text-indigo-900"
                        : event.meta?.error
                          ? "mr-6 bg-rose-50 text-rose-800"
                          : "mr-6 bg-slate-50 text-slate-700";
                      return (
                        <div key={event.id} className={`rounded-lg px-2 py-1.5 text-[10px] leading-relaxed ${tone}`}>
                          <span className="mb-0.5 block text-[9px] font-semibold uppercase tracking-wide opacity-60">{role}</span>
                          <p className="break-words">{event.message}</p>
                        </div>
                      );
                    })
                  )}
                </div>
                <div className="mt-2 flex gap-1.5">
                  <input
                    value={chatInput}
                    onChange={(event) => setChatInput(event.target.value)}
                    onKeyDown={(event) => { if (event.key === "Enter") sendChat(); }}
                    placeholder="e.g. Add validation for empty titles…"
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-indigo-400"
                  />
                  <Button onClick={sendChat} disabled={!chatInput.trim() || busy === "chat"}>{busy === "chat" ? "Sending…" : "Send"}</Button>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {CHAT_SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => setChatInput(suggestion)}
                      className="rounded-full border border-slate-200 px-2 py-0.5 text-[10px] text-slate-600 hover:bg-slate-50"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </Card>

              <Card title="Implementation plan" subtitle="Plan-before-code with requirement mapping and blockers.">
                <div className="space-y-2 text-[11px] text-slate-600">
                  <div className="flex items-center justify-between"><span>Template</span><Badge tone="indigo">{plan.template || "—"}</Badge></div>
                  <div className="flex items-center justify-between"><span>Pages</span><span className="font-semibold">{plan.pages?.length || 0}</span></div>
                  <div className="flex items-center justify-between"><span>Mapped requirements</span><span className="font-semibold">{plan.requirement_map?.length || 0}</span></div>
                  <div className="flex items-center justify-between"><span>Blocking TBDs</span><span className="font-semibold">{plan.blockers?.length || 0}</span></div>
                </div>
                <details className="mt-3">
                  <summary className="cursor-pointer text-[11px] font-semibold text-indigo-700">View requirement map</summary>
                  <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto">
                    {(plan.requirement_map || []).map((item: any) => (
                      <div key={item.fr_id} className="rounded-lg border border-slate-200 px-2 py-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-indigo-700">{item.fr_id}</span>
                          <Badge tone={item.coverage === "automated" ? "green" : "amber"}>{item.coverage}</Badge>
                        </div>
                        <p className="mt-0.5 leading-relaxed text-slate-600">{item.statement}</p>
                        <p className="mt-0.5 text-[10px] text-slate-400">{item.test_strategy}</p>
                      </div>
                    ))}
                  </div>
                </details>
                {(plan.proposals || []).length > 0 && (
                  <div className="mt-3 space-y-1">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Proposals</p>
                    {plan.proposals.map((item: any, idx: number) => <p key={idx} className="text-[10px] leading-relaxed text-slate-500">• {item.text} <Badge tone="blue">{item.status}</Badge></p>)}
                  </div>
                )}
              </Card>

              <Card title="Build events" subtitle="Persisted sequence; SSE replay is available from the API.">
                <div className="max-h-56 space-y-1.5 overflow-y-auto">
                  {events.length === 0 ? <p className="text-xs text-slate-500">No events yet.</p> : events.map((event: any) => (
                    <div key={event.id} className="flex items-start gap-2 rounded-lg bg-slate-50 px-2 py-1.5 text-[10px]">
                      <span className="mt-0.5 font-mono text-slate-400">#{event.seq}</span>
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-600">{event.phase}</span>
                        <p className="break-words leading-relaxed text-slate-600">{event.message}</p>
                        {event.file_ref && <p className="font-mono text-slate-400">{event.file_ref}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>

              <Card title="Export & deployment" subtitle="ZIP is verified. Deployment is optional and approval-gated.">
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={exportZip} disabled={selected.status !== "READY" || busy === "zip"}>{busy === "zip" ? "Exporting…" : "Export ZIP"}</Button>
                  {zipInfo && (
                    <Button onClick={() => studioApi.downloadZip(projectId, selected.id, zipInfo.filename).catch((err) => setError(err.message))}>
                      Download ZIP ({zipInfo.file_count} files)
                    </Button>
                  )}
                </div>
                {zipInfo && <p className="mt-2 text-[10px] text-slate-500">Verified archive · {zipInfo.size} bytes · {zipInfo.filename}</p>}
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <label className="flex items-start gap-2 text-[11px] text-slate-600">
                    <input type="checkbox" checked={deployApproved} onChange={(event) => setDeployApproved(event.target.checked)} className="mt-0.5" />
                    I explicitly approve attempting deployment of this READY build.
                  </label>
                  <input
                    value={approvalText}
                    onChange={(event) => setApprovalText(event.target.value)}
                    placeholder="Approval note (required)…"
                    className="mt-2 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs outline-none focus:border-indigo-400"
                  />
                  <div className="mt-2">
                    <Button variant="secondary" onClick={deploy} disabled={selected.status !== "READY" || !deployApproved || !approvalText.trim() || busy === "deploy"}>
                      {busy === "deploy" ? "Requesting…" : "Request deployment"}
                    </Button>
                  </div>
                  {deployments.length > 0 && (
                    <div className="mt-2 space-y-1">
                      {deployments.slice(0, 3).map((dep) => (
                        <div key={dep.id} className="rounded-lg border border-slate-200 px-2 py-1.5 text-[10px]">
                          <div className="flex items-center justify-between"><span>{dep.status}</span><span className="text-slate-400">{new Date(dep.created_at).toLocaleString()}</span></div>
                          <p className="mt-0.5 text-slate-500">{dep.detail?.note}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </Card>
            </div>

            {/* Middle: preview + tests */}
            <div className="space-y-4">
              <Card
                title="Preview"
                subtitle="Local prototype preview: filtered environment, dedicated port, health checked."
                actions={
                  <>
                    {preview?.running ? (
                      <Button variant="secondary" onClick={stopPreview} disabled={busy === "stopPreview"}>Stop preview</Button>
                    ) : (
                      <Button onClick={startPreview} disabled={selected.status !== "READY" || busy === "preview"}>{busy === "preview" ? "Starting…" : "Start preview"}</Button>
                    )}
                    <Button variant="ghost" onClick={() => setPreviewTick((n) => n + 1)}>Refresh status</Button>
                  </>
                }
              >
                {preview?.running ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <Badge tone="green">running</Badge>
                      <a href={preview.url} target="_blank" rel="noreferrer" className="font-mono text-indigo-700 underline">{preview.url}</a>
                    </div>
                    <iframe title="Generated application preview" src={preview.url} className="h-[360px] w-full rounded-xl border border-slate-200 bg-white" />
                  </div>
                ) : (
                  <Empty title="Preview is stopped" detail={selected.status === "READY" ? "Start the preview to inspect the generated application in an isolated local process." : "Finish a READY build before starting the preview."} />
                )}
                {preview?.isolation_note && <p className="mt-2 text-[10px] leading-relaxed text-slate-500">{preview.isolation_note}</p>}
              </Card>

              <Card
                title="Requirement tests"
                subtitle="Template tests plus an honest SRS requirement traceability map."
                actions={<Button onClick={runTests} disabled={selected.status !== "READY" || busy === "tests"}>{busy === "tests" ? "Running…" : "Run tests"}</Button>}
              >
                {latestTest ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <Badge tone={statusTone(latestTest.status)}>{latestTest.status}</Badge>
                      <span>{latestTest.passed} passed</span>
                      <span>{latestTest.failed} failed</span>
                      <span>{latestTest.skipped} manual / not automated</span>
                    </div>
                    {latestTest.results?.coverage && <Notice tone="amber">{latestTest.results.coverage.note}</Notice>}
                    <div className="max-h-64 space-y-1 overflow-y-auto">
                      {(latestTest.results?.test_cases || []).map((testCase: any) => (
                        <div key={testCase.id} className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 px-2 py-1.5 text-[10px]">
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-700">{testCase.id}</p>
                            <p className="text-slate-500">{testCase.name}</p>
                            {testCase.procedure && <p className="mt-0.5 text-slate-400">{testCase.procedure}</p>}
                          </div>
                          <Badge tone={statusTone(testCase.status)}>{testCase.status}</Badge>
                        </div>
                      ))}
                    </div>
                    {latestTest.results?.stdout && (
                      <details>
                        <summary className="cursor-pointer text-[10px] font-semibold text-indigo-700">Test command output</summary>
                        <pre className="mt-1 max-h-40 overflow-auto rounded-lg bg-slate-900 p-2 text-[10px] text-slate-100">{latestTest.results.stdout}</pre>
                      </details>
                    )}
                  </div>
                ) : (
                  <Empty title="No test run yet" detail="Run tests after a READY build. Requirements without automated coverage are marked NOT_AUTOMATED, never PASS." />
                )}
              </Card>
            </div>

            {/* Right: code panel */}
            <Card
              title="Code"
              subtitle="Persisted generated files, safe path handling, manual edits, version history and restore."
              actions={
                <>
                  <Button onClick={saveFile} disabled={!fileDetail || busy === "saveFile" || draft === (fileDetail?.content || "")}>{busy === "saveFile" ? "Saving…" : "Save file"}</Button>
                </>
              }
            >
              {files.length === 0 ? (
                <Empty title="No generated files yet" detail={selected.status === "READY" ? "Build finished without persisted files." : "Files appear after an approved plan is built."} />
              ) : (
                <div className="grid gap-3 md:grid-cols-[190px_minmax(0,1fr)]">
                  <FileTree
                    items={files.map((file) => ({ id: file.id, path: file.path }))}
                    selectedId={selectedFileId}
                    onSelect={(id) => { setSelectedFileId(id); void loadFile(id); }}
                  />
                  <div className="min-w-0">
                    {fileDetail ? (
                      <>
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <span className="truncate font-mono text-[11px] font-semibold text-slate-700">{fileDetail.path}</span>
                          <div className="flex items-center gap-1.5">
                            <Badge tone="indigo">v{fileDetail.version}</Badge>
                            {draft !== (fileDetail.content || "") && <Badge tone="amber">modified</Badge>}
                          </div>
                        </div>
                        <CodeEditor path={fileDetail.path} value={draft} onChange={setDraft} />
                        <div className="mt-2">
                          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Versions</p>
                          <div className="flex flex-wrap gap-1.5">
                            {versions.map((version) => (
                              <button
                                key={version.id}
                                onClick={() => void openVersion(version.version)}
                                className={`rounded-full border px-2 py-0.5 text-[10px] hover:bg-slate-50 ${compare?.version === version.version ? "border-indigo-300 bg-indigo-50 text-indigo-700" : "border-slate-200 text-slate-600"}`}
                                title={`Compare version ${version.version} with the current draft`}
                              >
                                v{version.version} · {version.source}
                              </button>
                            ))}
                          </div>
                          {compare && (
                            <VersionDiff
                              version={compare.version}
                              source={compare.source}
                              currentContent={draft}
                              versionContent={compare.content || ""}
                              busy={busy === "restore"}
                              onRestore={() => void restoreVersion(compare.version)}
                              onClose={() => setCompare(null)}
                            />
                          )}
                        </div>
                      </>
                    ) : (
                      <p className="text-xs text-slate-500">Select a file to view its content.</p>
                    )}
                  </div>
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
