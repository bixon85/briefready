"use client";

import { useEffect, useState } from "react";
import { BarChart3, Cable, FlaskConical, Plus, Users } from "lucide-react";
import { api } from "@/lib/api";
import { studioApi } from "@/lib/studio-api";
import type { DashboardSummary, MeResponse } from "@/lib/types";
import { Dashboard } from "@/components/Dashboard";
import { TeamPanel } from "@/components/TeamPanel";
import { ProvidersPanel } from "@/components/studio/ProvidersPanel";
import { TestsPanel } from "@/components/studio/TestsPanel";
import { Badge, Notice, SectionCard, Spinner, PRIMARY_BTN, SECONDARY_BTN } from "./ui";

type WorkspaceTab = "overview" | "team" | "providers" | "tests";

export function WorkspaceView({
  me,
  projects,
  onNewProject,
  onOpenProject,
  onViewAllProjects,
  notify,
}: {
  me: MeResponse;
  projects: any[];
  onNewProject: () => void;
  onOpenProject: (projectId: string) => void;
  onViewAllProjects: () => void;
  notify: (message: string) => void;
}) {
  const [tab, setTab] = useState<WorkspaceTab>("overview");
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState("");
  const [testProjectId, setTestProjectId] = useState("");
  const [deployments, setDeployments] = useState<any[]>([]);
  const [deployError, setDeployError] = useState("");

  useEffect(() => {
    let alive = true;
    setSummaryLoading(true);
    api
      .getDashboard()
      .then((data) => {
        if (alive) setSummary(data);
      })
      .catch((err) => {
        if (alive) setSummaryError(err instanceof Error ? err.message : "Could not load the workspace overview");
      })
      .finally(() => {
        if (alive) setSummaryLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!testProjectId) return;
    let alive = true;
    setDeployError("");
    studioApi
      .listDeployments(testProjectId)
      .then((list) => {
        if (alive) setDeployments(list || []);
      })
      .catch((err) => {
        if (alive) {
          setDeployments([]);
          setDeployError(err instanceof Error ? err.message : "Could not load deployment records");
        }
      });
    return () => {
      alive = false;
    };
  }, [testProjectId]);

  useEffect(() => {
    if (tab !== "tests") return;
    if (testProjectId && projects.some((project) => (project.request_id || project.id) === testProjectId)) return;
    const first = projects[0];
    if (first) setTestProjectId(first.request_id || first.id);
  }, [tab, projects, testProjectId]);

  const tabs: { key: WorkspaceTab; label: string; icon: React.ReactNode }[] = [
    { key: "overview", label: "Overview", icon: <BarChart3 size={15} aria-hidden="true" /> },
    { key: "team", label: "Team & access", icon: <Users size={15} aria-hidden="true" /> },
    { key: "providers", label: "AI settings", icon: <Cable size={15} aria-hidden="true" /> },
    { key: "tests", label: "Test reports", icon: <FlaskConical size={15} aria-hidden="true" /> },
  ];

  return (
    <div className="mx-auto w-full max-w-[1180px]">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-violet-700">Workspace</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-[30px]">Workspace overview</h1>
          <p className="mt-1.5 text-sm text-slate-500">
            {me.workspace.name} · you are <strong className="font-semibold text-slate-700">{me.role_label || me.role}</strong>. Manage your team, AI
            providers, usage and test reports here.
          </p>
        </div>
        <button type="button" onClick={onNewProject} disabled={!me.permissions.includes("request.create")} className={PRIMARY_BTN}>
          <Plus size={16} aria-hidden="true" /> New project
        </button>
      </header>

      <nav aria-label="Workspace sections" className="thin-scroll mb-5 flex gap-1.5 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm">
        {tabs.map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => setTab(item.key)}
              className={`inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                active ? "bg-violet-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          );
        })}
      </nav>

      {tab === "overview" && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <Dashboard
            summary={summary}
            loading={summaryLoading}
            error={summaryError}
            onNew={onNewProject}
            onOpen={onOpenProject}
            onViewAll={onViewAllProjects}
          />
        </div>
      )}

      {tab === "team" && (
        <div className="space-y-3">
          <Notice tone="slate">
            Members, invitations, project-level access overrides and the workspace audit trail are enforced by the backend.
            Changes apply immediately.
          </Notice>
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm [&>div]:max-h-none [&>div]:max-w-none [&>div]:rounded-none [&>div]:border-0 [&>div]:shadow-none">
            <TeamPanel
              me={me}
              projectId={null}
              initialTab="members"
              onClose={() => setTab("overview")}
              notify={notify}
            />
          </div>
        </div>
      )}

      {tab === "providers" && (
        <div className="space-y-3">
          <Notice tone="slate">
            AI providers run in this order when configured: OpenAI → Gemini → Groq → Ollama → deterministic rules. Keys are stored
            server-side only and never sent to the browser. No paid API calls happen unless you test or generate something.
          </Notice>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <ProvidersPanel />
          </div>
        </div>
      )}

      {tab === "tests" && (
        <div className="space-y-4">
          <SectionCard
            title="Test reports"
            subtitle="Persisted requirement test runs for a project, with honest NOT_AUTOMATED rows and traceability."
            actions={
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                Project
                <select
                  value={testProjectId}
                  onChange={(event) => setTestProjectId(event.target.value)}
                  className="max-w-[240px] rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-violet-400"
                  aria-label="Select project for test reports"
                >
                  {projects.length === 0 && <option value="">No projects yet</option>}
                  {projects.map((project) => {
                    const id = project.request_id || project.id;
                    return (
                      <option key={id} value={id}>
                        {project.name || project.request_title || "Untitled project"}
                      </option>
                    );
                  })}
                </select>
              </label>
            }
          >
            {testProjectId ? (
              <TestsPanel projectId={testProjectId} refreshKey={0} />
            ) : (
              <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-4 text-sm text-slate-500">
                No projects yet. Create and build a project first, then its test reports will appear here.
              </p>
            )}
          </SectionCard>

          {testProjectId && (
            <SectionCard
              title="Deployment history"
              subtitle="Local deployment records only. BriefReady never claims a public deployment unless one was verified."
            >
              {deployError ? (
                <Notice tone="amber">{deployError}</Notice>
              ) : deployments.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-4 text-sm text-slate-500">
                  No deployment records for this project. Generated files can be downloaded from Step 8 or the project&apos;s export
                  center.
                </p>
              ) : (
                <ul className="space-y-2">
                  {deployments.map((deployment) => (
                    <li key={deployment.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs">
                      <span className="font-semibold text-slate-700">{deployment.status || "recorded"}</span>
                      <span className="text-slate-500">{deployment.created_at ? new Date(deployment.created_at).toLocaleString() : ""}</span>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          )}
        </div>
      )}
    </div>
  );
}
