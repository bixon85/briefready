"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Cable, ClipboardList, FileText, FlaskConical, Hammer, ListChecks, Sparkles } from "lucide-react";
import { studioApi } from "@/lib/studio-api";
import { Badge, Empty, ErrorText, Spinner } from "./studio/ui";
import { PlanPanel } from "./studio/PlanPanel";
import { SrsPanel } from "./studio/SrsPanel";
import { PromptsPanel } from "./studio/PromptsPanel";
import { BuilderPanel } from "./studio/BuilderPanel";
import { ProvidersPanel } from "./studio/ProvidersPanel";
import { TestsPanel } from "./studio/TestsPanel";

type TabKey = "plan" | "srs" | "prompts" | "builder" | "providers" | "tests";

const TABS: { key: TabKey; label: string; icon: any; hint: string }[] = [
  { key: "plan", label: "Plan Mode", icon: ClipboardList, hint: "Clarify, plan, approve baseline" },
  { key: "srs", label: "SRS Studio", icon: FileText, hint: "Generate, edit, validate, export" },
  { key: "prompts", label: "Prompt Studio", icon: ListChecks, hint: "Seven master prompt groups" },
  { key: "builder", label: "App Builder", icon: Hammer, hint: "Plan, build, preview, edit, test" },
  { key: "providers", label: "AI Providers", icon: Cable, hint: "Models, keys, routing" },
  { key: "tests", label: "Test Reports", icon: FlaskConical, hint: "Results and traceability" },
];

export function Studio() {
  const [projects, setProjects] = useState<any[]>([]);
  const [summary, setSummary] = useState<any | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [tab, setTab] = useState<TabKey>("plan");
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (preferred?: string) => {
    setError("");
    try {
      const [projectList, summaryData] = await Promise.all([studioApi.listProjects(), studioApi.getSummary()]);
      setProjects(projectList);
      setSummary(summaryData);
      setSelectedId((current) => {
        const wanted = preferred || current;
        if (wanted && projectList.some((project) => project.id === wanted)) return wanted;
        return projectList[0]?.id || "";
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load Studio data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const fromQuery = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("project") || "" : "";
    void load(fromQuery);
  }, [load]);

  // Deep link support: /studio?tab=srs&project=<id> opens that section directly.
  const [autoStartPlan, setAutoStartPlan] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requested = params.get("tab");
    if (requested && TABS.some((item) => item.key === requested)) {
      setTab(requested as TabKey);
    }
    setAutoStartPlan(params.get("autostart") === "1");
  }, []);

  const refreshAll = useCallback(() => {
    setRefreshKey((key) => key + 1);
    void load(selectedId);
  }, [load, selectedId]);

  const selected = projects.find((project) => project.id === selectedId) || null;

  return (
    <div className="min-h-screen p-3 md:p-5">
      <div className="mx-auto flex max-w-[1700px] gap-4">
        <aside className="hidden w-64 shrink-0 flex-col rounded-2xl border border-slate-200 bg-white/90 p-3 shadow-sm lg:flex">
          <div className="flex items-center gap-2.5 px-1 pb-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm">
              <Sparkles size={18} />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-slate-900">BriefReady Studio</p>
              <p className="text-[10px] text-slate-500">Plan → SRS → Prompts → Build</p>
            </div>
          </div>
          <Link href="/" className="mb-3 flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-[11px] font-semibold text-slate-600 hover:bg-slate-50">
            <ArrowLeft size={13} /> Requirement Analysis
          </Link>

          <div className="mb-2 flex items-center justify-between px-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            <span>Projects</span>
            <Badge>{projects.length}</Badge>
          </div>
          <div className="thin-scroll min-h-0 flex-1 space-y-1 overflow-y-auto">
            {projects.length === 0 && !loading && <p className="px-2 py-2 text-[11px] leading-relaxed text-slate-400">No analysed requests yet. Create and analyse one in Requirement Analysis.</p>}
            {projects.map((project) => (
              <button
                key={project.id}
                onClick={() => { setSelectedId(project.id); setRefreshKey((key) => key + 1); }}
                className={`w-full rounded-xl border px-2.5 py-2 text-left transition ${selectedId === project.id ? "border-indigo-200 bg-indigo-50" : "border-transparent hover:bg-slate-50"}`}
              >
                <p className="truncate text-xs font-semibold text-slate-700">{project.name}</p>
                <p className="mt-0.5 truncate text-[10px] text-slate-400">{project.project_type || "software"} · {new Date(project.updated_at).toLocaleDateString()}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {project.baseline_version ? <Badge tone="green">baseline v{project.baseline_version}</Badge> : <Badge tone="amber">no baseline</Badge>}
                  {project.srs_version ? <Badge tone="indigo">SRS v{project.srs_version}</Badge> : null}
                </div>
              </button>
            ))}
          </div>

          {summary && (
            <div className="mt-3 grid grid-cols-2 gap-1.5 border-t border-slate-100 pt-3 text-[10px]">
              {[
                ["Projects", summary.projects],
                ["Baselines", summary.approved_baselines],
                ["SRS approved", summary.srs_approved],
                ["Builds ready", summary.builds_ready],
                ["Active builds", summary.active_builds],
                ["Prompt groups", summary.prompt_groups],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-lg bg-slate-50 px-2 py-1.5">
                  <p className="text-slate-400">{label}</p>
                  <p className="text-sm font-bold text-slate-700">{value}</p>
                </div>
              ))}
            </div>
          )}
        </aside>

        <main className="min-w-0 flex-1 space-y-4">
          <header className="rounded-2xl border border-slate-200 bg-white/90 p-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Link href="/" className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-600 lg:hidden">← Analysis</Link>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-indigo-600">Project Studio</p>
                </div>
                <h1 className="mt-1 truncate text-xl font-bold tracking-tight text-slate-900">{selected?.name || "BriefReady Studio"}</h1>
                <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-500">
                  One connected journey: approved baseline → SRS → seven development prompts → approved build → editable files → isolated preview → requirement tests → ZIP export.
                </p>
              </div>
              <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
                <select
                  value={selectedId}
                  onChange={(event) => { setSelectedId(event.target.value); setRefreshKey((key) => key + 1); }}
                  className="max-w-[280px] rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-indigo-400"
                  aria-label="Select project"
                >
                  {projects.length === 0 && <option value="">No projects yet</option>}
                  {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
                </select>
              </div>
            </div>
            {selected && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <Badge tone="indigo">{selected.project_type || "software"}</Badge>
                <Badge tone={selected.baseline_version ? "green" : "amber"}>{selected.baseline_version ? `Baseline v${selected.baseline_version}` : "No approved baseline"}</Badge>
                <Badge tone={selected.srs_status === "approved" ? "green" : "amber"}>{selected.srs_version ? `SRS v${selected.srs_version} · ${selected.srs_status}` : "No SRS"}</Badge>
                <Badge>{selected.prompt_group_count || 0} prompt rows</Badge>
                <Badge>{selected.build_count || 0} builds</Badge>
                {selected.needs_review && <Badge tone="amber">Requirements need review</Badge>}
              </div>
            )}
          </header>

          <ErrorText error={error} />

          {loading ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-4"><Spinner label="Loading projects…" /></div>
          ) : (
            <>
              <nav role="tablist" aria-label="Studio sections" className="thin-scroll flex gap-1.5 overflow-x-auto rounded-2xl border border-slate-200 bg-white/90 p-1.5 shadow-sm">
                {TABS.map(({ key, label, icon: Icon, hint }) => (
                  <button
                    key={key}
                    role="tab"
                    aria-selected={tab === key}
                    onClick={() => setTab(key)}
                    title={hint}
                    className={`flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition ${tab === key ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"}`}
                  >
                    <Icon size={14} />
                    {label}
                  </button>
                ))}
              </nav>

              {tab === "providers" ? (
                <ProvidersPanel />
              ) : projects.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <Empty title="No analysed projects yet" detail="Go back to Requirement Analysis, create a request and run analysis. The request will appear here as a project ready for Plan Mode." />
                  <div className="mt-3 flex justify-center"><Link href="/" className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700">Open Requirement Analysis</Link></div>
                </div>
              ) : (
                <>
                  {selectedId && tab === "plan" && <PlanPanel projectId={selectedId} refreshKey={refreshKey} onChanged={refreshAll} autoStart={autoStartPlan} />}
                  {selectedId && tab === "srs" && <SrsPanel projectId={selectedId} refreshKey={refreshKey} onChanged={refreshAll} />}
                  {selectedId && tab === "prompts" && <PromptsPanel projectId={selectedId} refreshKey={refreshKey} onChanged={refreshAll} />}
                  {selectedId && tab === "builder" && <BuilderPanel projectId={selectedId} refreshKey={refreshKey} onChanged={refreshAll} />}
                  {tab === "tests" && (selectedId ? <TestsPanel projectId={selectedId} refreshKey={refreshKey} /> : <Empty title="No project selected" detail="Select a project to view its test reports." />)}
                </>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
