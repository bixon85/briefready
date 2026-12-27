"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, FolderKanban, Pencil, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import type { MeResponse } from "@/lib/types";
import {
  deriveProjectStep,
  formatDate,
  projectStageSummary,
  projectStatusLabel,
  projectStatusTone,
  STEP_TITLES,
} from "./helpers";
import { Badge, EmptyState, Modal, Notice, Spinner, PRIMARY_BTN, QUIET_BTN, SECONDARY_BTN, type Tone } from "./ui";

type Folder = "all" | "review" | "approved";

const TONE_MAP: Record<string, Tone> = { green: "green", amber: "amber", slate: "slate", red: "red" };

function isApproved(project: any): boolean {
  return project.lifecycle_status === "approved" || project.status === "approved";
}

function needsReview(project: any): boolean {
  return !isApproved(project) && (Boolean(project.needs_review) || project.analysis_state === "failed");
}

export function ProjectsView({
  me,
  projects,
  loading,
  error,
  onNewProject,
  onOpenProject,
  onRefresh,
  notify,
}: {
  me: MeResponse;
  projects: any[];
  loading: boolean;
  error: string;
  onNewProject: () => void;
  onOpenProject: (projectId: string) => void;
  onRefresh: () => Promise<void> | void;
  notify: (message: string) => void;
}) {
  const [folder, setFolder] = useState<Folder>("all");
  const [query, setQuery] = useState("");
  const [serverIds, setServerIds] = useState<Set<string> | null>(null);
  const [searching, setSearching] = useState(false);
  const [renameTarget, setRenameTarget] = useState<any | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [busy, setBusy] = useState("");
  const [actionError, setActionError] = useState("");

  const canCreate = me.permissions.includes("request.create");
  const canRename = me.permissions.includes("request.edit");
  const canDelete = me.permissions.includes("project.delete");

  useEffect(() => {
    const needle = query.trim();
    if (!needle) {
      setServerIds(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const results = await api.searchRequests(needle);
        setServerIds(new Set(results.map((record) => record.id)));
      } catch {
        setServerIds(null);
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const counts = useMemo(
    () => ({
      all: projects.length,
      review: projects.filter(needsReview).length,
      approved: projects.filter(isApproved).length,
    }),
    [projects],
  );

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return projects
      .filter((project) => {
        if (folder === "review" && !needsReview(project)) return false;
        if (folder === "approved" && !isApproved(project)) return false;
        if (!needle) return true;
        const id = project.request_id || project.id;
        if (serverIds && serverIds.has(id)) return true;
        return String(project.name || "").toLowerCase().includes(needle);
      })
      .sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")));
  }, [projects, folder, query, serverIds]);

  const submitRename = async () => {
    if (!renameTarget || busy) return;
    const nextTitle = renameTitle.trim();
    if (!nextTitle) {
      setActionError("Enter a project name.");
      return;
    }
    setBusy("rename");
    setActionError("");
    try {
      const id = renameTarget.request_id || renameTarget.id;
      await api.renameRequest(id, { title: nextTitle });
      setRenameTarget(null);
      notify("Project renamed");
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not rename the project");
    } finally {
      setBusy("");
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || busy) return;
    setBusy("delete");
    setActionError("");
    try {
      const id = deleteTarget.request_id || deleteTarget.id;
      await api.deleteRequest(id);
      setDeleteTarget(null);
      notify("Project deleted");
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not delete the project");
    } finally {
      setBusy("");
    }
  };

  const folders: { key: Folder; label: string }[] = [
    { key: "all", label: "All projects" },
    { key: "review", label: "Needs review" },
    { key: "approved", label: "Approved" },
  ];

  return (
    <div className="mx-auto w-full max-w-[980px]">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-violet-700">Projects</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-[30px]">Your projects</h1>
          <p className="mt-1.5 text-sm text-slate-500">Open a project at the step where you left off, or start a new one.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void onRefresh()} className={SECONDARY_BTN} aria-label="Refresh project list">
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
          <button type="button" onClick={onNewProject} disabled={!canCreate} className={PRIMARY_BTN}>
            <Plus size={16} aria-hidden="true" /> New project
          </button>
        </div>
      </header>

      {(error || actionError) && (
        <Notice tone="red" className="mb-4">
          {actionError || error}
        </Notice>
      )}

      <div className="mb-4 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
        <label htmlFor="project-search" className="sr-only">
          Search projects
        </label>
        <div className="relative">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            id="project-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search projects by name or request text"
            className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-violet-400 focus:ring-2 focus:ring-violet-100"
          />
        </div>
        <div className="mt-3 flex flex-wrap gap-2" role="tablist" aria-label="Project folders">
          {folders.map((item) => {
            const active = folder === item.key;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFolder(item.key)}
                className={`inline-flex min-h-[36px] items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                  active ? "border-violet-300 bg-violet-50 text-violet-800" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                <FolderKanban size={13} aria-hidden="true" />
                {item.label}
                <span className="rounded-full bg-white/80 px-1.5 text-[11px] tabular-nums text-slate-500">{counts[item.key]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {loading && projects.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <Spinner label="Loading projects…" />
        </div>
      ) : visible.length === 0 ? (
        <EmptyState
          title={query.trim() ? "No projects match your search" : folder === "all" ? "No projects yet" : `No projects in “${folders.find((f) => f.key === folder)?.label}”`}
          detail={
            query.trim()
              ? "Try a different word, or clear the search to see all projects."
              : "Describe what you want to build and BriefReady will guide you through the eight steps."
          }
          action={
            query.trim() ? (
              <button type="button" onClick={() => setQuery("")} className={SECONDARY_BTN}>
                Clear search
              </button>
            ) : canCreate ? (
              <button type="button" onClick={onNewProject} className={PRIMARY_BTN}>
                <Plus size={16} aria-hidden="true" /> New project
              </button>
            ) : undefined
          }
        />
      ) : (
        <ul className="space-y-2.5">
          {visible.map((project) => {
            const id = project.request_id || project.id;
            const step = deriveProjectStep(project);
            return (
              <li key={id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_4px_18px_rgba(76,66,140,0.04)]">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-[15px] font-bold text-slate-900">{project.name || project.request_title || "Untitled project"}</h2>
                      <Badge tone={TONE_MAP[projectStatusTone(project)] || "slate"} icon>
                        {projectStatusLabel(project)}
                      </Badge>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                      Step {step} of 8 · {STEP_TITLES[step]} — {projectStageSummary(project)}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      Updated {formatDate(project.updated_at)}
                      {project.project_type ? ` · ${project.project_type}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button type="button" onClick={() => onOpenProject(id)} className={PRIMARY_BTN}>
                      {step > 1 ? "Continue" : "Open"} <ArrowRight size={15} aria-hidden="true" />
                    </button>
                    {canRename && (
                      <button
                        type="button"
                        onClick={() => {
                          setActionError("");
                          setRenameTarget(project);
                          setRenameTitle(project.name || project.request_title || "");
                        }}
                        className={QUIET_BTN}
                        aria-label={`Rename ${project.name || "project"}`}
                      >
                        <Pencil size={13} aria-hidden="true" /> Rename
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => {
                          setActionError("");
                          setDeleteTarget(project);
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                        aria-label={`Delete ${project.name || "project"}`}
                      >
                        <Trash2 size={13} aria-hidden="true" /> Delete
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {searching && <p className="mt-2 text-xs text-slate-400" role="status">Searching…</p>}

      {renameTarget && (
        <Modal
          title="Rename project"
          subtitle="The original request text is never changed — only the project name."
          onClose={() => setRenameTarget(null)}
          footer={
            <>
              <button type="button" onClick={() => setRenameTarget(null)} className={SECONDARY_BTN}>
                Cancel
              </button>
              <button type="button" onClick={() => void submitRename()} disabled={busy === "rename"} className={PRIMARY_BTN}>
                {busy === "rename" ? "Saving…" : "Save name"}
              </button>
            </>
          }
        >
          <label htmlFor="rename-project" className="mb-1.5 block text-sm font-semibold text-slate-800">
            Project name
          </label>
          <input
            id="rename-project"
            value={renameTitle}
            onChange={(event) => setRenameTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void submitRename();
            }}
            className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100"
          />
        </Modal>
      )}

      {deleteTarget && (
        <Modal
          title="Delete this project?"
          subtitle="This removes the project, its analysis, documents, builds and generated files. This cannot be undone."
          onClose={() => setDeleteTarget(null)}
          footer={
            <>
              <button type="button" onClick={() => setDeleteTarget(null)} className={SECONDARY_BTN}>
                Keep project
              </button>
              <button
                type="button"
                onClick={() => void confirmDelete()}
                disabled={busy === "delete"}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:opacity-60"
              >
                {busy === "delete" ? "Deleting…" : "Delete permanently"}
              </button>
            </>
          }
        >
          <p className="text-sm leading-relaxed text-slate-600">
            You are about to delete <strong className="text-slate-900">{deleteTarget.name || deleteTarget.request_title || "this project"}</strong>. Export anything you need first from the project&apos;s tools.
          </p>
        </Modal>
      )}
    </div>
  );
}
