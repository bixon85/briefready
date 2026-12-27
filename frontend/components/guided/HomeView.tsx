"use client";

import { ArrowRight, CheckCircle2, FolderKanban, Plus, Sparkles } from "lucide-react";
import type { MeResponse } from "@/lib/types";
import {
  cn,
  deriveProjectStep,
  formatDate,
  projectStageSummary,
  projectStatusLabel,
  projectStatusTone,
  STEP_TITLES,
} from "./helpers";
import { Badge, EmptyState, Notice, SectionCard, Spinner, PRIMARY_BTN, SECONDARY_BTN, type Tone } from "./ui";

const TONE_MAP: Record<string, Tone> = { green: "green", amber: "amber", slate: "slate", red: "red" };

export function HomeView({
  me,
  projects,
  loading,
  error,
  onNewProject,
  onOpenProject,
  onViewAllProjects,
  onRefresh,
}: {
  me: MeResponse;
  projects: any[];
  loading: boolean;
  error: string;
  onNewProject: () => void;
  onOpenProject: (projectId: string) => void;
  onViewAllProjects: () => void;
  onRefresh: () => void;
}) {
  const canCreate = me.permissions.includes("request.create");
  const recent = [...projects]
    .sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")))
    .slice(0, 5);
  const firstName = (me.user.name || me.user.email || "").split(/[\s@]/)[0];

  return (
    <div className="mx-auto w-full max-w-[880px]">
      <header className="mb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-violet-700">Home</p>
        <h1 className="mt-1 text-balance text-2xl font-bold leading-tight tracking-tight text-slate-900 sm:text-[32px]">
          {firstName ? `Welcome back, ${firstName}` : "Welcome to BriefReady"}
        </h1>
        <p className="mt-2 max-w-[640px] text-[15px] leading-relaxed text-slate-500">
          Tell BriefReady what you want to build, answer a few simple questions, review your specification and generate a
          starter application — one step at a time.
        </p>
      </header>

      {error && (
        <Notice tone="red" className="mb-5" action={<button type="button" onClick={onRefresh} className={SECONDARY_BTN}>Try again</button>}>
          {error}
        </Notice>
      )}

      <section className="mb-6 overflow-hidden rounded-3xl border border-violet-100 bg-gradient-to-br from-white via-white to-violet-50/70 p-6 shadow-[0_10px_36px_rgba(76,66,140,0.08)] sm:p-8">
        <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-600 text-white shadow-sm">
          <Sparkles size={20} aria-hidden="true" />
        </span>
        <h2 className="mt-4 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Start a new project</h2>
        <p className="mt-2 max-w-[560px] text-sm leading-relaxed text-slate-600">
          Describe your idea in plain language. BriefReady will extract the requirements, ask about anything unclear, and
          walk you through scope, SRS, development plan, build and preview.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button type="button" onClick={onNewProject} disabled={!canCreate} className={PRIMARY_BTN} data-testid="new-project">
            <Plus size={17} aria-hidden="true" /> New project
          </button>
          <span className="text-xs text-slate-500">Takes about 2 minutes to describe your idea.</span>
        </div>
        {!canCreate && (
          <p className="mt-3 text-xs text-amber-700">Your role cannot create new projects. Ask a workspace owner or admin for access.</p>
        )}
      </section>

      <SectionCard
        title="Continue a project"
        subtitle="Pick up where you left off. Your answers and documents are saved automatically."
        actions={
          projects.length > 0 ? (
            <button type="button" onClick={onViewAllProjects} className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 hover:underline">
              <FolderKanban size={14} aria-hidden="true" /> All projects
            </button>
          ) : undefined
        }
      >
        {loading && projects.length === 0 ? (
          <Spinner label="Loading your projects…" />
        ) : recent.length === 0 ? (
          <EmptyState
            title="No projects yet"
            detail="Your first project will appear here after you describe what you want to build."
            action={
              canCreate ? (
                <button type="button" onClick={onNewProject} className={SECONDARY_BTN}>
                  <Plus size={15} aria-hidden="true" /> New project
                </button>
              ) : undefined
            }
          />
        ) : (
          <ul className="space-y-2.5">
            {recent.map((project) => {
              const id = project.request_id || project.id;
              const step = deriveProjectStep(project);
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => onOpenProject(id)}
                    className="group flex w-full flex-col gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left transition hover:border-violet-300 hover:bg-violet-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 sm:flex-row sm:items-center sm:gap-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-bold text-slate-900">{project.name || project.request_title || "Untitled project"}</p>
                        <Badge tone={TONE_MAP[projectStatusTone(project)] || "slate"} icon>
                          {projectStatusLabel(project)}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500">
                        Step {step} of 8 · {STEP_TITLES[step]} — {projectStageSummary(project)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400">Updated {formatDate(project.updated_at)}</p>
                    </div>
                    <span className={cn("inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-violet-700 group-hover:underline")}>
                      Continue <ArrowRight size={14} aria-hidden="true" />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white/80 p-5">
        <h2 className="text-sm font-bold text-slate-900">How BriefReady works</h2>
        <ol className="mt-3 grid gap-2.5 sm:grid-cols-2">
          {[
            "Describe your idea in your own words.",
            "Review the requirements we extracted from your request.",
            "Answer a few simple questions, one at a time.",
            "Approve your project scope and generate your SRS.",
            "Get a development plan and seven developer prompt groups.",
            "Build, preview, test and download your application files.",
          ].map((line, index) => (
            <li key={line} className="flex items-start gap-2.5 text-sm leading-relaxed text-slate-600">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-violet-100 text-[11px] font-bold text-violet-700">
                {index + 1}
              </span>
              {line}
            </li>
          ))}
        </ol>
        <p className="mt-4 flex items-start gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-500">
          <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
          Nothing becomes approved scope until you confirm it. You can go back at any step and your answers are kept.
        </p>
      </section>
    </div>
  );
}
