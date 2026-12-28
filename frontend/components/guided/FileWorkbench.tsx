"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  FileCode2,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Undo2,
} from "lucide-react";
import { CodeEditor } from "@/components/studio/CodeEditor";
import { VersionDiff } from "@/components/studio/VersionDiff";
import { studioApi } from "@/lib/studio-api";
import { cn, formatBytes, formatDateTime, humanize } from "./helpers";
import { Badge, Notice, PRIMARY_BTN, QUIET_BTN, SECONDARY_BTN } from "./ui";

function triggerTextDownload(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/**
 * Shared project-file workbench for Steps 7 and 8.
 * Shows generated files, a plain/Monaco editor, version history, diff, restore
 * and single-file download. Every save goes through the existing PATCH
 * /api/projects/{pid}/files/{fid} endpoint (append-only versions).
 */
export function FileWorkbench({
  projectId,
  files,
  canEdit,
  notify,
  onFilesChanged,
  onSelectFile,
}: {
  projectId: string;
  files: any[];
  canEdit: boolean;
  notify?: (message: string) => void;
  onFilesChanged?: () => void | Promise<void>;
  onSelectFile?: (fileId: string) => void;
}) {
  const [selectedId, setSelectedId] = useState("");
  const [fileData, setFileData] = useState<any | null>(null);
  const [content, setContent] = useState("");
  const [versions, setVersions] = useState<any[]>([]);
  const [fileLoading, setFileLoading] = useState(false);
  const [fileError, setFileError] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [viewing, setViewing] = useState<{ version: number; content: string; source: string } | null>(null);
  const noticeTimer = useRef<number | null>(null);

  const sortedFiles = useMemo(
    () => [...(files || [])].sort((a, b) => String(a.path || "").localeCompare(String(b.path || ""))),
    [files],
  );

  useEffect(() => {
    if (!sortedFiles.length) {
      setSelectedId("");
      setFileData(null);
      setContent("");
      setVersions([]);
      return;
    }
    if (!selectedId || !sortedFiles.some((file) => file.id === selectedId)) {
      const preferred =
        sortedFiles.find((file) => file.path === "README.md") ||
        sortedFiles.find((file) => file.path === "public/index.html") ||
        sortedFiles[0];
      setSelectedId(preferred.id);
    }
  }, [sortedFiles, selectedId]);

  const flash = useCallback(
    (message: string) => {
      setNotice(message);
      if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
      noticeTimer.current = window.setTimeout(() => setNotice(""), 6000);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    };
  }, []);

  const loadFile = useCallback(
    async (fileId: string, opts?: { keepNotice?: boolean }) => {
      if (!fileId) return;
      setFileLoading(true);
      setFileError("");
      setError("");
      setViewing(null);
      try {
        const [detail, history] = await Promise.all([
          studioApi.getFile(projectId, fileId),
          studioApi.fileVersions(projectId, fileId).catch(() => []),
        ]);
        setFileData(detail);
        setContent(String(detail.content ?? ""));
        setVersions(history || []);
        if (!opts?.keepNotice) setNotice("");
      } catch (err) {
        setFileError(err instanceof Error ? err.message : "Could not load this file");
        setFileData(null);
      } finally {
        setFileLoading(false);
      }
    },
    [projectId],
  );

  useEffect(() => {
    if (selectedId) void loadFile(selectedId);
  }, [selectedId, loadFile]);

  const selectFile = (fileId: string) => {
    setSelectedId(fileId);
    onSelectFile?.(fileId);
  };

  const dirty = Boolean(fileData && content !== String(fileData.content ?? ""));

  const save = async () => {
    if (!fileData) return;
    if (!canEdit) {
      setError("Your role cannot edit project files. Ask a workspace owner or admin for edit access.");
      return;
    }
    if (!dirty) return;
    setBusy("save");
    setError("");
    try {
      await studioApi.patchFile(projectId, fileData.id, content, "Manual edit in guided workspace");
      await loadFile(fileData.id, { keepNotice: true });
      flash(`Saved ${fileData.path} as a new version. Earlier versions remain in history.`);
      notify?.(`${fileData.path} saved.`);
      await onFilesChanged?.();
    } catch (err) {
      setError(`${err instanceof Error ? err.message : "Could not save the file"}. Your edits are still in the editor — retry saving.`);
    } finally {
      setBusy("");
    }
  };

  const viewVersion = async (version: number) => {
    if (!fileData) return;
    if (version === fileData.version) {
      setViewing(null);
      return;
    }
    setBusy(`view-${version}`);
    setError("");
    try {
      const data = await studioApi.fileVersion(projectId, fileData.id, version);
      setViewing({
        version,
        content: String(data.version_content ?? data.content ?? ""),
        source: String(data.source || `v${version}`),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load that version");
    } finally {
      setBusy("");
    }
  };

  const restore = async () => {
    if (!fileData || !viewing) return;
    if (!canEdit) {
      setError("Your role cannot restore project files.");
      return;
    }
    setBusy("restore");
    setError("");
    try {
      const target = viewing.version;
      await studioApi.restoreFile(projectId, fileData.id, target);
      setViewing(null);
      await loadFile(fileData.id, { keepNotice: true });
      flash(`Restored ${fileData.path} from v${target} as a new version. Nothing was deleted.`);
      notify?.(`${fileData.path} restored from v${target}.`);
      await onFilesChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not restore that version");
    } finally {
      setBusy("");
    }
  };

  if (!sortedFiles.length) {
    return (
      <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-5 text-sm text-slate-500">
        No generated files yet. Once a build finishes, its files appear here.
      </p>
    );
  }

  return (
    <div className="grid gap-3 lg:grid-cols-[240px_minmax(0,1fr)]">
      {/* File list */}
      <div className="rounded-2xl border border-slate-200 bg-white p-2">
        <p className="px-2 py-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-400">
          Project files ({sortedFiles.length})
        </p>
        <ul className="thin-scroll max-h-[260px] space-y-0.5 overflow-y-auto pr-0.5 lg:max-h-[520px]">
          {sortedFiles.map((file) => {
            const active = file.id === selectedId;
            return (
              <li key={file.id}>
                <button
                  type="button"
                  onClick={() => selectFile(file.id)}
                  aria-current={active ? "true" : undefined}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500",
                    active ? "bg-violet-50 font-semibold text-violet-800" : "text-slate-600 hover:bg-slate-50",
                  )}
                >
                  <FileCode2 size={13} className="shrink-0 text-slate-400" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px]" title={file.path}>
                    {file.path}
                  </span>
                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">v{file.version}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Editor / viewer */}
      <div className="relative min-w-0 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
        {fileLoading && fileData && (
          <div className="mb-2 flex items-center gap-1.5 rounded-lg bg-violet-50 px-2.5 py-1.5 text-[11px] font-semibold text-violet-700" aria-live="polite">
            <Loader2 size={13} className="animate-spin" aria-hidden="true" /> Loading selected file…
          </div>
        )}
        {fileLoading && !fileData ? (
          <div className="flex items-center gap-2 py-8 text-sm text-slate-500">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Loading file…
          </div>
        ) : fileError ? (
          <Notice
            tone="red"
            title="File could not be loaded"
            action={
              <button type="button" onClick={() => void loadFile(selectedId)} className={SECONDARY_BTN}>
                <RefreshCw size={14} aria-hidden="true" /> Retry
              </button>
            }
          >
            {fileError}
          </Notice>
        ) : fileData ? (
          <>
            <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="break-all font-mono text-sm font-bold text-slate-900">{fileData.path}</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {humanize(fileData.language || "text")} · current v{fileData.version} · {formatBytes(Number(fileData.size) || content.length)} · updated{" "}
                  {formatDateTime(fileData.updated_at)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => triggerTextDownload(String(fileData.path || "file").split("/").pop() || "file.txt", content)}
                  className={QUIET_BTN}
                  title="Download this file"
                >
                  <Download size={13} aria-hidden="true" /> Download
                </button>
                {dirty && (
                  <Badge tone="amber">Unsaved changes</Badge>
                )}
              </div>
            </div>

            {error && (
              <div className="mb-2">
                <Notice tone="red">{error}</Notice>
              </div>
            )}
            {notice && (
              <p role="status" className="mb-2 flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                <CheckCircle2 size={14} aria-hidden="true" /> {notice}
              </p>
            )}

            {viewing ? (
              <div>
                <div className="mb-2 flex justify-end">
                  <button type="button" onClick={() => setViewing(null)} className={SECONDARY_BTN}>
                    <Undo2 size={14} aria-hidden="true" /> Back to current v{fileData.version}
                  </button>
                </div>
                <VersionDiff
                  version={viewing.version}
                  source={viewing.source}
                  currentContent={String(fileData.content ?? "")}
                  versionContent={viewing.content}
                  onRestore={() => void restore()}
                  onClose={() => setViewing(null)}
                  busy={busy === "restore"}
                />
              </div>
            ) : (
              <>
                <div className={cn("transition-opacity duration-150", fileLoading && "pointer-events-none opacity-60")}>
                  <CodeEditor
                    path={fileData.path}
                    value={content}
                    onChange={setContent}
                    height={420}
                    readOnly={!canEdit}
                    initialPlain
                  />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => void save()} disabled={!dirty || busy === "save" || !canEdit} className={PRIMARY_BTN}>
                    {busy === "save" ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
                    {busy === "save" ? "Saving…" : "Save new version"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setContent(String(fileData.content ?? ""))}
                    disabled={!dirty || busy === "save"}
                    className={SECONDARY_BTN}
                  >
                    <RotateCcw size={14} aria-hidden="true" /> Discard changes
                  </button>
                  {!canEdit && <span className="text-xs text-amber-700">Read-only — your role cannot edit project files.</span>}
                  {canEdit && !dirty && <span className="text-xs text-slate-400">No unsaved changes.</span>}
                </div>
              </>
            )}

            {/* Version history */}
            {versions.length > 0 && (
              <div className="mt-3 border-t border-slate-100 pt-3">
                <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-400">
                  <History size={13} aria-hidden="true" /> Version history ({versions.length})
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {versions.map((entry) => {
                    const current = entry.version === fileData.version;
                    const active = viewing?.version === entry.version;
                    return (
                      <button
                        key={`${entry.id || entry.version}`}
                        type="button"
                        onClick={() => void viewVersion(entry.version)}
                        disabled={busy === `view-${entry.version}`}
                        aria-pressed={active || (current && !viewing)}
                        title={`${humanize(entry.source || "generated")} · ${formatDateTime(entry.created_at)} · ${formatBytes(Number(entry.size) || 0)}`}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500",
                          current
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : active
                              ? "border-violet-300 bg-violet-50 text-violet-800"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                        )}
                      >
                        v{entry.version}
                        <span className="font-normal opacity-70">
                          {current ? "· current" : `· ${humanize(entry.source || "generated")}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
                  Select an earlier version to compare it with the current file. Restoring never deletes history — it creates a new version.
                </p>
              </div>
            )}
          </>
        ) : (
          <p className="py-8 text-sm text-slate-500">Select a file to view or edit it.</p>
        )}
      </div>
    </div>
  );
}
