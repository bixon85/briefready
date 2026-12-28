"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  Download,
  ExternalLink,
  FileText,
  FlaskConical,
  GitCompareArrows,
  History,
  Info,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { AuthScreen } from "@/components/AuthScreen";
import { ApiError, api, setStoredWorkspace } from "@/lib/api";
import { studioApi } from "@/lib/studio-api";
import type { MeResponse, RuntimeConfig } from "@/lib/types";
import { HomeView } from "./HomeView";
import { ProjectsView } from "./ProjectsView";
import { WorkspaceView } from "./WorkspaceView";
import { ProjectTools, TOOL_LABELS, type ToolKey } from "./ProjectTools";
import { Step1Describe } from "./steps/Step1Describe";
import { Step2Review } from "./steps/Step2Review";
import { Step3Questions } from "./steps/Step3Questions";
import { Step4Scope } from "./steps/Step4Scope";
import { Step5Srs } from "./steps/Step5Srs";
import { Step6Plan } from "./steps/Step6Plan";
import { Step7Build } from "./steps/Step7Build";
import { Step8Preview } from "./steps/Step8Preview";
import { AppShell, Modal, Notice, Spinner, PRIMARY_BTN, SECONDARY_BTN, type GlobalDestination } from "./ui";
import { BriefReadyGuideCard, BriefReadyToast } from "./BriefReadyGuide";
import { STEP_INTRO, STEP_TITLES, deriveProjectStep, readRememberedStep, rememberStep } from "./helpers";

// Actions that the backend can grant or deny per project. Everything else
// (workspace administration, creating requests) stays workspace-level.
const PROJECT_SCOPED_ACTIONS = new Set([
  "view",
  "request.edit",
  "analysis.run",
  "brief.edit",
  "brief.approve",
  "scope.propose",
  "scope.approve",
  "review.comment",
  "project.delete",
  "project.access.manage",
  "studio.edit",
  "studio.approve",
]);

const PROJECT_TOOL_KEYS: ToolKey[] = ["findings", "scope-history", "versions", "exports", "team"];

const TOOL_HINTS: Record<ToolKey, string> = {
  findings: "Risk radar, conflicts, assumptions, dependencies, QA and comments",
  "scope-history": "Living Scope Ledger, client replies and scope decisions",
  versions: "Brief, SRS, prompt, build and generated file history",
  exports: "ZIP, SRS PDF, developer instructions PDF, brief and test report",
  team: "Members, invitations, project access and audit trail",
};

function toolIcon(key: ToolKey): ReactNode {
  if (key === "findings") return <Sparkles size={15} aria-hidden="true" />;
  if (key === "scope-history") return <GitCompareArrows size={15} aria-hidden="true" />;
  if (key === "versions") return <History size={15} aria-hidden="true" />;
  if (key === "exports") return <Download size={15} aria-hidden="true" />;
  if (key === "team") return <Users size={15} aria-hidden="true" />;
  return <FileText size={15} aria-hidden="true" />;
}

type ViewName = "home" | "projects" | "workspace";

type Route =
  | { name: "home" }
  | { name: "projects" }
  | { name: "workspace" }
  | { name: "new" }
  | { name: "step"; projectId: string; step: number | null }
  | { name: "tools"; projectId: string; tool: ToolKey };

function isToolKey(value: string | null): value is ToolKey {
  return Boolean(value && Object.prototype.hasOwnProperty.call(TOOL_LABELS, value));
}

function parseLocation(): Route {
  if (typeof window === "undefined") return { name: "home" };
  const params = new URLSearchParams(window.location.search);
  const project = (params.get("project") || "").trim();
  const tool = params.get("tool");
  if (project && isToolKey(tool)) return { name: "tools", projectId: project, tool };
  if (project) {
    const raw = params.get("step");
    const numeric = Number(raw);
    const step = raw && Number.isFinite(numeric) && numeric >= 1 && numeric <= 8 ? Math.floor(numeric) : null;
    return { name: "step", projectId: project, step };
  }
  const view = params.get("view");
  if (view === "new") return { name: "new" };
  if (view === "projects" || view === "workspace") return { name: view };
  return { name: "home" };
}

function buildAppUrl(params: { view?: ViewName | "new"; projectId?: string; step?: number; tool?: ToolKey }): string {
  const query = new URLSearchParams();
  if (params.projectId) {
    query.set("project", params.projectId);
    if (params.tool) query.set("tool", params.tool);
    else if (params.step) query.set("step", String(params.step));
  } else if (params.view && params.view !== "home") {
    query.set("view", params.view);
  }
  const search = query.toString();
  return search ? `/?${search}` : "/";
}

/** Existing projects resume at the remembered stage, or the furthest real stage, never at Step 1. */
function chooseProjectStep(project: Record<string, any> | null | undefined, projectId: string): number {
  const remembered = readRememberedStep(projectId);
  const derived = deriveProjectStep(project);
  return Math.min(8, Math.max(2, remembered || derived));
}

interface ProjectAccessState {
  projectId: string;
  status: "loading" | "ready" | "error";
  permissions: Set<string>;
  denied: boolean;
  message: string;
}

export function GuidedApp() {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authError, setAuthError] = useState("");
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [route, setRoute] = useState<Route>({ name: "home" });
  const [config, setConfig] = useState<RuntimeConfig | null>(null);

  const [projects, setProjects] = useState<any[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState("");

  const [access, setAccess] = useState<ProjectAccessState | null>(null);
  const [accessNonce, setAccessNonce] = useState(0);
  const [fetchedProject, setFetchedProject] = useState<{ projectId: string; data: any } | null>(null);

  const [stepDirty, setStepDirty] = useState(false);
  const [toast, setToast] = useState("");
  const toastTimer = useRef<number | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  // -------------------------------------------------------------------------
  // Routing (query string is the source of truth, so reload + Back work)
  // -------------------------------------------------------------------------
  useEffect(() => {
    setRoute(parseLocation());
    const onPop = () => {
      setRoute(parseLocation());
      setAccountOpen(false);
      setProjectMenuOpen(false);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const applyUrl = useCallback((url: string, mode: "push" | "replace" = "push") => {
    if (mode === "replace") window.history.replaceState({}, "", url);
    else window.history.pushState({}, "", url);
    setRoute(parseLocation());
    setAccountOpen(false);
    setProjectMenuOpen(false);
  }, []);

  // -------------------------------------------------------------------------
  // Authentication
  // -------------------------------------------------------------------------
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const invite = params.get("invite");
    if (invite) setInviteToken(invite);
    api
      .me()
      .then((data) => setMe(data))
      .catch((err) => {
        // 401 simply means "not signed in" - the AuthScreen handles it.
        if (!(err instanceof ApiError && err.status === 401)) {
          setAuthError(err instanceof Error ? err.message : "Could not restore your session");
        }
      })
      .finally(() => setAuthChecking(false));
    const onUnauthorized = () => {
      setMe(null);
      setAccess(null);
      setAccountOpen(false);
      setProjectMenuOpen(false);
      setHelpOpen(false);
    };
    window.addEventListener("briefready:unauthorized", onUnauthorized);
    return () => window.removeEventListener("briefready:unauthorized", onUnauthorized);
  }, []);

  const handleAuthenticated = useCallback((data: MeResponse) => {
    setAuthError("");
    setInviteToken(null);
    setMe(data);
    const url = new URL(window.location.href);
    if (url.searchParams.has("invite")) {
      url.searchParams.delete("invite");
      window.history.replaceState({}, "", `${url.pathname}${url.search}`);
      setRoute(parseLocation());
    }
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Even if the session had already expired, clear the local state.
    }
    setStoredWorkspace("");
    setMe(null);
    setProjects([]);
    setConfig(null);
    setAccess(null);
    setFetchedProject(null);
    setAccountOpen(false);
    setProjectMenuOpen(false);
    setHelpOpen(false);
    setStepDirty(false);
  }, []);

  // -------------------------------------------------------------------------
  // Data loading
  // -------------------------------------------------------------------------
  const loadProjects = useCallback(async (quiet = false) => {
    if (!quiet) setProjectsLoading(true);
    setProjectsError("");
    try {
      const list = await studioApi.listProjects();
      setProjects(list || []);
    } catch (err) {
      setProjectsError(err instanceof Error ? err.message : "Could not load your projects");
    } finally {
      if (!quiet) setProjectsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!me) return;
    void loadProjects();
    api
      .getConfig()
      .then((data) => setConfig(data))
      .catch(() => setConfig(null));
  }, [me, loadProjects]);

  const activeProjectId = route.name === "step" || route.name === "tools" ? route.projectId : "";

  // Resolve the signed-in member's effective permissions for the active project
  // so project-level role overrides, extra grants and denials steer the UI the
  // same way the backend policy does.
  useEffect(() => {
    if (!me || !activeProjectId) {
      setAccess(null);
      return;
    }
    let cancelled = false;
    const projectId = activeProjectId;
    const userId = me.user.id;
    setAccess({ projectId, status: "loading", permissions: new Set(), denied: false, message: "" });
    api
      .getProjectAccess(projectId)
      .then((data) => {
        if (cancelled) return;
        const mine = (data.members || []).find((member) => member.user_id === userId);
        const denied = !mine || Boolean(mine.denied);
        setAccess({
          projectId,
          status: "ready",
          permissions: new Set(mine?.effective_permissions || []),
          denied,
          message: denied ? "Your account does not have access to this project. Ask a workspace owner or admin." : "",
        });
      })
      .catch((err) => {
        if (cancelled) return;
        const message =
          err instanceof ApiError && (err.status === 403 || err.status === 404)
            ? "You do not have access to this project, or it no longer exists in your workspace."
            : err instanceof Error
              ? err.message
              : "Could not verify your access to this project";
        setAccess({ projectId, status: "error", permissions: new Set(), denied: true, message });
      });
    return () => {
      cancelled = true;
    };
  }, [me, activeProjectId, accessNonce]);

  const can = useCallback(
    (action: string) => {
      if (!me) return false;
      if (activeProjectId && PROJECT_SCOPED_ACTIONS.has(action)) {
        return Boolean(
          access && access.projectId === activeProjectId && access.status === "ready" && !access.denied && access.permissions.has(action),
        );
      }
      return me.permissions.includes(action);
    },
    [me, activeProjectId, access],
  );

  const activeProjectFromList = useMemo(
    () => projects.find((item) => String(item.request_id || item.id) === activeProjectId) || null,
    [projects, activeProjectId],
  );

  useEffect(() => {
    if (!me || !activeProjectId || activeProjectFromList) return;
    let cancelled = false;
    studioApi
      .getProject(activeProjectId)
      .then((data) => {
        if (!cancelled) setFetchedProject({ projectId: activeProjectId, data });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [me, activeProjectId, activeProjectFromList]);

  const activeProject = activeProjectFromList || (fetchedProject?.projectId === activeProjectId ? fetchedProject.data : null);
  const activeProjectTitle = activeProject?.name || activeProject?.request_title || "Project";

  // -------------------------------------------------------------------------
  // Navigation helpers
  // -------------------------------------------------------------------------
  const goView = useCallback(
    (view: ViewName | "new") => {
      applyUrl(buildAppUrl({ view }));
      if (view !== "new") void loadProjects(true);
    },
    [applyUrl, loadProjects],
  );

  const goStep = useCallback(
    (projectId: string, step: number) => {
      const safeStep = Math.min(8, Math.max(2, Math.round(step)));
      rememberStep(projectId, safeStep);
      setStepDirty(false);
      applyUrl(buildAppUrl({ projectId, step: safeStep }));
    },
    [applyUrl],
  );

  const openProject = useCallback(
    (projectId: string) => {
      const project = projects.find((item) => String(item.request_id || item.id) === projectId) || null;
      goStep(projectId, chooseProjectStep(project, projectId));
    },
    [projects, goStep],
  );

  const openTools = useCallback(
    (projectId: string, tool: ToolKey) => {
      applyUrl(buildAppUrl({ projectId, tool }));
    },
    [applyUrl],
  );

  const backToGuidedStep = useCallback(
    (projectId: string) => {
      const project = projects.find((item) => String(item.request_id || item.id) === projectId) || null;
      goStep(projectId, chooseProjectStep(project, projectId));
    },
    [projects, goStep],
  );

  // Normalise `?project=<id>` without an explicit stage (and never reopen Step 1 for an existing project).
  useEffect(() => {
    if (route.name !== "step") return;
    if (route.step !== null && route.step >= 2) return;
    if (route.step === null && !activeProjectFromList && projectsLoading) return;
    const nextStep =
      route.step === null
        ? chooseProjectStep(activeProjectFromList, route.projectId)
        : Math.min(8, Math.max(2, route.step));
    const url = buildAppUrl({ projectId: route.projectId, step: nextStep });
    window.history.replaceState({}, "", url);
    rememberStep(route.projectId, nextStep);
    setRoute({ name: "step", projectId: route.projectId, step: nextStep });
  }, [route, activeProjectFromList, projectsLoading]);

  useEffect(() => {
    if (route.name === "step" && route.step !== null && route.step >= 2) {
      rememberStep(route.projectId, route.step);
    }
  }, [route]);

  const routeKey =
    route.name === "step"
      ? `step:${route.projectId}:${route.step}`
      : route.name === "tools"
        ? `tools:${route.projectId}:${route.tool}`
        : route.name;

  useEffect(() => {
    setStepDirty(false);
    setAccountOpen(false);
    setProjectMenuOpen(false);
  }, [routeKey]);

  // -------------------------------------------------------------------------
  // Shell menus
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!accountOpen && !projectMenuOpen) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.closest("[data-menu-root]") || target.closest('[aria-label^="Account menu"]')) return;
      setAccountOpen(false);
      setProjectMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAccountOpen(false);
        setProjectMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [accountOpen, projectMenuOpen]);

  if (authChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f7f6fc]">
        <Spinner label="Checking your session." />
      </div>
    );
  }

  if (!me) {
    return (
      <div className="relative">
        {authError && (
          <div
            role="alert"
            className="fixed inset-x-3 top-3 z-50 mx-auto max-w-md rounded-xl bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 shadow"
          >
            {authError}
          </div>
        )}
        <AuthScreen inviteToken={inviteToken} onAuthenticated={handleAuthenticated} />
      </div>
    );
  }

  const destination: GlobalDestination =
    route.name === "home" || route.name === "projects" || route.name === "workspace" ? route.name : "step";
  const headerTitle =
    route.name === "new" ? "New project" : route.name === "tools" || route.name === "step" ? activeProjectTitle : me.workspace.name;
  const savedLabel = route.name === "step" ? (stepDirty ? "Unsaved edits" : "Saved") : undefined;
  const hasProjectContext = Boolean(activeProjectId);
  const studioHref = hasProjectContext
    ? `/studio?project=${encodeURIComponent(activeProjectId)}&tab=builder`
    : "/studio?tab=overview";
  const advancedHref = hasProjectContext ? `/advanced?project=${encodeURIComponent(activeProjectId)}` : "/advanced";

  const projectMenu = hasProjectContext ? (
    <div className="relative shrink-0" data-menu-root="project">
      <button
        type="button"
        data-testid="project-more"
        aria-haspopup="menu"
        aria-expanded={projectMenuOpen}
        onClick={() => {
          setProjectMenuOpen((value) => !value);
          setAccountOpen(false);
        }}
        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
      >
        Project tools <ChevronDown size={13} aria-hidden="true" />
      </button>
      {projectMenuOpen && (
        <div
          role="menu"
          aria-label="Project tools"
          className="fixed inset-x-3 top-14 z-50 max-h-[calc(100vh-4.5rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-10 sm:w-[292px]"
        >
          <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-400">Advanced project tools</p>
          {PROJECT_TOOL_KEYS.map((key) => (
            <button
              key={key}
              type="button"
              role="menuitem"
              onClick={() => {
                setProjectMenuOpen(false);
                openTools(activeProjectId, key);
              }}
              className="flex w-full items-start gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-violet-50 hover:text-violet-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            >
              <span className="mt-0.5 shrink-0 text-violet-600">{toolIcon(key)}</span>
              <span className="min-w-0">
                <span className="block">{TOOL_LABELS[key]}</span>
                <span className="mt-0.5 block text-[11px] font-normal leading-relaxed text-slate-500">{TOOL_HINTS[key]}</span>
              </span>
            </button>
          ))}
          <div className="my-1.5 border-t border-slate-100" />
          <a
            href={advancedHref}
            role="menuitem"
            onClick={() => setProjectMenuOpen(false)}
            className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            Classic advanced workspace <ExternalLink size={13} aria-hidden="true" />
          </a>
          <a
            href={studioHref}
            role="menuitem"
            onClick={() => setProjectMenuOpen(false)}
            className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            Classic Studio (Plan / SRS / Builder) <ExternalLink size={13} aria-hidden="true" />
          </a>
        </div>
      )}
    </div>
  ) : undefined;

  const accountMenu = accountOpen ? (
    <div
      role="menu"
      aria-label="Account menu"
      data-menu-root="account"
      className="fixed inset-x-3 top-14 z-50 max-h-[calc(100vh-4.5rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-10 sm:w-[280px]"
    >
      <div className="rounded-xl bg-slate-50 px-3 py-2.5">
        <p className="truncate text-sm font-bold text-slate-900">{me.user.name || me.user.email}</p>
        <p className="truncate text-xs text-slate-500">{me.user.email}</p>
        <p className="mt-1 text-[11px] text-slate-500">
          {me.workspace.name} - {me.role_label || me.role}
        </p>
      </div>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          setAccountOpen(false);
          goView("workspace");
        }}
        className="mt-1.5 flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-violet-50 hover:text-violet-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
      >
        <BarChart3 size={14} aria-hidden="true" /> Workspace overview, team &amp; settings
      </button>
      <a
        href={advancedHref}
        role="menuitem"
        onClick={() => setAccountOpen(false)}
        className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
      >
        Classic advanced workspace <ExternalLink size={13} aria-hidden="true" />
      </a>
      <a
        href={studioHref}
        role="menuitem"
        onClick={() => setAccountOpen(false)}
        className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
      >
        Classic Studio (Plan / SRS / Builder) <ExternalLink size={13} aria-hidden="true" />
      </a>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          setAccountOpen(false);
          setHelpOpen(true);
        }}
        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
      >
        <Info size={14} aria-hidden="true" /> How BriefReady works
      </button>
      <div className="my-1.5 border-t border-slate-100" />
      <button
        type="button"
        role="menuitem"
        data-testid="logout"
        onClick={() => void handleLogout()}
        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-rose-700 transition hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
      >
        Sign out
      </button>
    </div>
  ) : undefined;

  const guideDestination =
    route.name === "new" ? "new" : route.name === "step" ? "step" : route.name === "tools" ? "tools" : route.name;
  const guideStep = route.name === "step" ? route.step : route.name === "new" ? 1 : null;
  const guideCard = <BriefReadyGuideCard destination={guideDestination} step={guideStep} toast={toast} />;
  const toastNode = <BriefReadyToast toast={toast} />;

  // -------------------------------------------------------------------------
  // Main content per destination / stage
  // -------------------------------------------------------------------------
  const stepTitle = (step: number) => `Step ${step} of 8 - ${STEP_TITLES[step] || ""}`;

  const renderStep = (projectId: string, step: number): ReactNode => {
    const exitToProjects = () => goView("projects");
    const projectChanged = () => {
      void loadProjects(true);
    };
    const backTo = (target: number) => () => goStep(projectId, target);

    switch (step) {
      case 2:
        return (
          <Step2Review
            requestId={projectId}
            can={can}
            onBack={() => {
              void loadProjects(true);
              goView("projects");
            }}
            onContinue={() => {
              void loadProjects(true);
              goStep(projectId, 3);
            }}
            onExit={exitToProjects}
            onDirtyChange={setStepDirty}
          />
        );
      case 3:
        return (
          <Step3Questions
            projectId={projectId}
            requestId={projectId}
            me={me}
            can={can}
            onBack={backTo(2)}
            onContinue={backTo(4)}
            onGoToSrs={backTo(5)}
            onExit={exitToProjects}
            onDirtyChange={setStepDirty}
            notify={notify}
          />
        );
      case 4:
        return (
          <Step4Scope
            projectId={projectId}
            requestId={projectId}
            projectName={activeProjectTitle}
            me={me}
            can={can}
            onBack={backTo(3)}
            onContinue={backTo(5)}
            onApproved={() => {
              void loadProjects(true);
            }}
            onExit={exitToProjects}
            onDirtyChange={setStepDirty}
            notify={notify}
          />
        );
      case 5:
        return (
          <Step5Srs
            projectId={projectId}
            requestId={projectId}
            projectName={activeProjectTitle}
            me={me}
            can={can}
            onBack={backTo(4)}
            onGoToScope={backTo(4)}
            onContinue={backTo(6)}
            onExit={exitToProjects}
            onProjectChanged={projectChanged}
            notify={notify}
          />
        );
      case 6:
        return (
          <Step6Plan
            projectId={projectId}
            requestId={projectId}
            projectName={activeProjectTitle}
            me={me}
            can={can}
            onBack={backTo(5)}
            onGoToSrs={backTo(5)}
            onGoToScope={backTo(4)}
            onContinue={backTo(7)}
            onExit={exitToProjects}
            onProjectChanged={projectChanged}
            notify={notify}
          />
        );
      case 7:
        return (
          <Step7Build
            projectId={projectId}
            projectName={activeProjectTitle}
            can={can}
            onBack={backTo(6)}
            onGoToSrs={backTo(5)}
            onGoToQuestions={backTo(3)}
            onContinue={() => {
              void loadProjects(true);
              goStep(projectId, 8);
            }}
            onExit={exitToProjects}
            onProjectChanged={projectChanged}
            notify={notify}
          />
        );
      case 8:
        return (
          <Step8Preview
            projectId={projectId}
            requestId={projectId}
            projectName={activeProjectTitle}
            can={can}
            onBack={backTo(7)}
            onImprove={() => goStep(projectId, 7)}
            onExit={exitToProjects}
            notify={notify}
          />
        );
      default:
        return (
          <div className="mx-auto w-full max-w-[880px] rounded-2xl border border-slate-200 bg-white p-4">
            <Spinner label="Opening your project." />
          </div>
        );
    }
  };

  let main: ReactNode;
  if (route.name === "home") {
    main = (
      <HomeView
        me={me}
        projects={projects}
        loading={projectsLoading}
        error={projectsError}
        onNewProject={() => goView("new")}
        onOpenProject={openProject}
        onViewAllProjects={() => goView("projects")}
        onRefresh={() => {
          void loadProjects();
        }}
      />
    );
  } else if (route.name === "projects") {
    main = (
      <ProjectsView
        me={me}
        projects={projects}
        loading={projectsLoading}
        error={projectsError}
        onNewProject={() => goView("new")}
        onOpenProject={openProject}
        onRefresh={() => loadProjects(true)}
        notify={notify}
      />
    );
  } else if (route.name === "workspace") {
    main = (
      <WorkspaceView
        me={me}
        projects={projects}
        onNewProject={() => goView("new")}
        onOpenProject={openProject}
        onViewAllProjects={() => goView("projects")}
        notify={notify}
      />
    );
  } else if (route.name === "new") {
    main = (
      <Step1Describe
        me={me}
        maxChars={config?.max_input_chars || 8000}
        onCreated={(projectId, title) => {
          notify(`Project "${title}" created and analysed.`);
          goStep(projectId, 2);
        }}
        onExit={() => goView("projects")}
        onDirtyChange={setStepDirty}
      />
    );
  } else {
    const projectId = route.projectId;
    const projectAccess = access && access.projectId === projectId ? access : null;

    if (!projectAccess || projectAccess.status === "loading") {
      main = (
        <div className="mx-auto w-full max-w-[880px]">
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-500">{activeProjectTitle}</p>
            <button
              type="button"
              onClick={() => goView("projects")}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 transition hover:bg-white hover:text-violet-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            >
              Exit to projects
            </button>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <Spinner label="Checking your access to this project." />
          </div>
        </div>
      );
    } else if (projectAccess.denied || projectAccess.status === "error") {
      main = (
        <div className="mx-auto w-full max-w-[720px] space-y-4">
          <Notice
            tone="red"
            title="This project is not available to your account"
            action={
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => goView("projects")} className={PRIMARY_BTN}>
                  Back to projects
                </button>
                <button
                  type="button"
                  onClick={() => setAccessNonce((value) => value + 1)}
                  className={SECONDARY_BTN}
                >
                  <RefreshCw size={14} aria-hidden="true" /> Retry access check
                </button>
              </div>
            }
          >
            {projectAccess.message || "You do not have access to this project."}
          </Notice>
        </div>
      );
    } else if (route.name === "tools") {
      main = (
        <ProjectTools
          projectId={projectId}
          projectName={activeProjectTitle}
          me={me}
          can={can}
          tool={route.tool}
          onSelectTool={(tool) => openTools(projectId, tool)}
          onBackToStep={() => backToGuidedStep(projectId)}
          notify={notify}
          onProjectChanged={() => loadProjects(true)}
        />
      );
    } else if (route.step === null || route.step < 2) {
      main = (
        <div className="mx-auto w-full max-w-[880px] rounded-2xl border border-slate-200 bg-white p-4">
          <Spinner label="Opening your project." />
        </div>
      );
    } else {
      main = renderStep(projectId, route.step);
    }
  }

  return (
    <>
      <AppShell
        destination={destination}
        projectName={headerTitle}
        savedLabel={savedLabel}
        userLabel={me.user.name || me.user.email}
        avatarLabel={(me.user.name || me.user.email || "U").trim().charAt(0).toUpperCase()}
        onNavigate={(target) => goView(target)}
        onOpenHelp={() => {
          setHelpOpen(true);
          setAccountOpen(false);
          setProjectMenuOpen(false);
        }}
        onOpenAccount={() => {
          setAccountOpen((value) => !value);
          setProjectMenuOpen(false);
        }}
        toast={toastNode}
        sidebarFooter={guideCard}
        accountMenu={accountMenu}
        projectMenu={projectMenu}
      >
        {main}
      </AppShell>

      {helpOpen && (
        <Modal
          title="How BriefReady works"
          subtitle="One guided journey from idea to a verified, downloadable application."
          onClose={() => setHelpOpen(false)}
          size="lg"
          footer={
            <button type="button" onClick={() => setHelpOpen(false)} className={PRIMARY_BTN}>
              Got it
            </button>
          }
        >
          <div className="space-y-4 text-sm leading-relaxed text-slate-600">
            <ol className="space-y-1.5">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((step) => (
                <li key={step} className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-violet-100 text-[11px] font-bold text-violet-700">
                    {step}
                  </span>
                  <span>
                    <strong className="text-slate-800">{STEP_TITLES[step]}</strong>
                    <span className="text-slate-500"> — {STEP_INTRO[step]}</span>
                  </span>
                </li>
              ))}
            </ol>
            <div className="rounded-xl border border-violet-100 bg-violet-50/60 px-3.5 py-3 text-xs leading-relaxed text-slate-600">
              <p className="flex items-start gap-2">
                <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
                Nothing becomes approved scope automatically. AI suggestions stay proposals until you confirm them, approved baselines and SRS versions are immutable, and manual
                requirements are never counted as passed.
              </p>
            </div>
            <div>
              <p className="font-bold text-slate-800">The three destinations</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                <strong>Home</strong> starts or resumes a project. <strong>Projects</strong> searches, filters and reopens projects at the saved stage.{" "}
                <strong>Workspace</strong> holds the overview, team and access, audit trail, AI provider settings, usage and test reports.
              </p>
            </div>
            <div>
              <p className="font-bold text-slate-800">Advanced tools stay reachable</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                Inside a project, open <strong>Project tools</strong> in the top bar for the Living Scope Ledger, findings details, version history, export center and team access.
                The classic workspace and Studio remain available for power users from the account menu.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs font-semibold">
              <a href={advancedHref} className="text-violet-700 underline-offset-2 hover:underline">
                Advanced workspace
              </a>
              <span aria-hidden="true" className="text-slate-300">
                -
              </span>
              <a href={studioHref} className="text-violet-700 underline-offset-2 hover:underline">
                Studio (Plan, SRS, Prompts, Builder)
              </a>
              <span aria-hidden="true" className="text-slate-300">
                -
              </span>
              <button type="button" onClick={() => setHelpOpen(false)} className="text-violet-700 underline-offset-2 hover:underline">
                Close help
              </button>
            </div>
            <p className="flex items-start gap-2 text-xs leading-relaxed text-slate-500">
              <ShieldCheck size={14} className="mt-0.5 shrink-0 text-violet-600" aria-hidden="true" />
              Keyboard: Tab moves through controls, Enter or Space activates them, and Back buttons return to the previous stage with saved values. Browser Back works too.
            </p>
          </div>
        </Modal>
      )}
    </>
  );
}
