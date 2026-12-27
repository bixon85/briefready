"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CircleHelp,
  Clipboard,
  FileText,
  FolderOpen,
  GitCompareArrows,
  House,
  Loader2,
  PanelsTopLeft,
  Play,
  Plus,
  Settings2,
  Sparkles,
  X,
} from "lucide-react";
import { ApiError, api, authHeaders, setStoredWorkspace } from "@/lib/api";
import type {
  Analysis,
  Brief,
  Comment,
  DashboardSummary,
  Dependency,
  Finding,
  MeResponse,
  ProposedChange,
  RequestRecord,
  RuntimeConfig,
  ScopeLedger,
} from "@/lib/types";
import { AuthScreen } from "./AuthScreen";
import { Dashboard } from "./Dashboard";
import { GuidedHome } from "./GuidedHome";
import { BriefEditor } from "./BriefEditor";
import { ChecklistPanel } from "./ChecklistPanel";
import { FindingsPanel, type FindingsTab } from "./FindingsPanel";
import { IconRail } from "./IconRail";
import { ProjectIntelligencePanel } from "./ProjectIntelligencePanel";
import { RequestList, type RequestFilter } from "./RequestList";
import { RequirementsView } from "./RequirementsView";
import { ProjectOverview } from "./ProjectOverview";
import { ScopeChangesPanel } from "./ScopeChangesPanel";
import { Sidebar } from "./Sidebar";
import { SourceView } from "./SourceView";
import { TeamPanel } from "./TeamPanel";
import { TopBar } from "./TopBar";
import { VoiceChat, type ChatOpenTarget } from "./VoiceChat";

const EXAMPLES = [
  {
    label: "Vague e-commerce brief",
    text: "Build a modern e-commerce website quickly, with product listings and online payment.",
  },
  {
    label: "Conflicting deadlines",
    text: "Build a booking app. Delivery in 15 days. Later we agreed delivery in 30 days. It must be easy and fast.",
  },
  {
    label: "Mobile app",
    text: "Create an Android and iOS food delivery application with customer login, restaurant listings, order tracking and push notifications.",
  },
  {
    label: "AI / ML project",
    text: "Build a machine-learning model to detect fraudulent financial transactions. It must be accurate and scalable.",
  },
  {
    label: "IoT project",
    text: "Build a smart irrigation system using soil sensors and automatic watering. Farmers need a mobile dashboard.",
  },
];

const MAX_INPUT_CHARS = 8000;
// Actions that can be granted or denied per project. Everything else
// (workspace administration, creating requests, provider settings) stays workspace-level.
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

type View = "home" | "requests" | "new" | "analysis";
type TeamTab = "members" | "invitations" | "access" | "audit";

export function Workspace() {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [teamTab, setTeamTab] = useState<TeamTab>("members");
  const [view, setView] = useState<View>("home");
  const [requests, setRequests] = useState<RequestRecord[]>([]);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [requestsView, setRequestsView] = useState<"overview" | "list">("overview");
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [config, setConfig] = useState<RuntimeConfig | null>(null);
  const [filter, setFilter] = useState<RequestFilter>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [dependencies, setDependencies] = useState<Dependency[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [proposedChanges, setProposedChanges] = useState<ProposedChange[]>([]);
  const [ledger, setLedger] = useState<ScopeLedger | null>(null);
  const [projectPerms, setProjectPerms] = useState<{
    projectId: string;
    permissions: Set<string>;
    denied: boolean;
    effectiveRole: string;
  } | null>(null);
  const [tab, setTab] = useState<"source" | "requirements" | "brief" | "scope">("source");
  const [showFindings, setShowFindings] = useState(false);
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState("");
  const [modal, setModal] = useState<"help" | "settings" | "rename" | "delete" | "team" | null>(null);
  const [renameTarget, setRenameTarget] = useState<RequestRecord | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<RequestRecord | null>(null);
  const [searchResults, setSearchResults] = useState<RequestRecord[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const creatingRef = useRef(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const [activeRequirementId, setActiveRequirementId] = useState<string | null>(null);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [findingsFocus, setFindingsFocus] = useState<{ tab: FindingsTab; nonce: number } | null>(null);

  const [title, setTitle] = useState("");
  const [clientName, setClientName] = useState("");
  const [rawText, setRawText] = useState("");

  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [tab, selectedId]);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 2600);
  }, []);

  const refreshRequests = useCallback(async () => {
    try {
      setRequests(await api.listRequests());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load requests");
    }
  }, []);

  const refreshSummary = useCallback(async () => {
    try {
      setSummary(await api.getDashboard());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load dashboard");
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const invite = params.get("invite");
    if (invite) setInviteToken(invite);
    api
      .me()
      .then((data) => setMe(data))
      .catch((err) => {
        // 401 simply means "not signed in" — the AuthScreen handles it.
        if (!(err instanceof ApiError && err.status === 401)) {
          setError(err instanceof Error ? err.message : "Could not restore your session");
        }
      })
      .finally(() => setAuthChecking(false));
    const onUnauthorized = () => {
      setMe(null);
      setModal(null);
    };
    window.addEventListener("briefready:unauthorized", onUnauthorized);
    return () => window.removeEventListener("briefready:unauthorized", onUnauthorized);
  }, []);

  useEffect(() => {
    if (!me) return;
    void refreshRequests();
    void refreshSummary();
    api.getConfig().then(setConfig).catch(() => setConfig(null));
  }, [me, refreshRequests, refreshSummary]);

  const permissions = useMemo(() => new Set(me?.permissions || []), [me]);

  // Resolve the signed-in member's effective permissions for the selected project,
  // so project-level role overrides, extra grants and denials steer the UI exactly
  // like the backend policy does.
  useEffect(() => {
    if (!me || !selectedId) {
      setProjectPerms(null);
      return;
    }
    let cancelled = false;
    const projectId = selectedId;
    const userId = me.user.id;
    api
      .getProjectAccess(projectId)
      .then((access) => {
        if (cancelled) return;
        const mine = access.members.find((member) => member.user_id === userId);
        setProjectPerms({
          projectId,
          permissions: new Set(mine?.effective_permissions || []),
          denied: mine?.denied ?? true,
          effectiveRole: mine?.effective_role || me.role,
        });
      })
      .catch(() => {
        // Denied or unavailable: fail closed for project-scoped actions.
        if (!cancelled) {
          setProjectPerms({ projectId, permissions: new Set(), denied: true, effectiveRole: me.role });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [me, selectedId]);

  const can = useCallback(
    (action: string) => {
      if (selectedId && PROJECT_SCOPED_ACTIONS.has(action)) {
        if (!projectPerms || projectPerms.projectId !== selectedId) return false;
        return projectPerms.permissions.has(action);
      }
      return permissions.has(action);
    },
    [permissions, projectPerms, selectedId],
  );

  const resetWorkspaceState = useCallback(() => {
    setRequests([]);
    setSummary(null);
    setSelectedId(null);
    setProjectPerms(null);
    setAnalysis(null);
    setBrief(null);
    setComments([]);
    setDependencies([]);
    setProposedChanges([]);
    setLedger(null);
    setTitle("");
    setClientName("");
    setRawText("");
    setView("home");
    setTab("source");
    setModal(null);
    setError("");
    setSummaryLoading(true);
  }, []);

  const handleAuthenticated = useCallback(
    (data: MeResponse) => {
      resetWorkspaceState();
      setMe(data);
      setInviteToken(null);
      if (window.location.search.includes("invite=")) {
        window.history.replaceState({}, "", window.location.pathname);
      }
    },
    [resetWorkspaceState],
  );

  const handleLogout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Even if the session had already expired, clear the local state.
    }
    setStoredWorkspace("");
    resetWorkspaceState();
    setMe(null);
  }, [resetWorkspaceState]);

  const handleSwitchWorkspace = useCallback(
    async (workspaceId: string) => {
      if (!me || workspaceId === me.workspace.id) return;
      setLoading(true);
      try {
        const data = await api.switchWorkspace(workspaceId);
        resetWorkspaceState();
        setMe(data);
        notify(`Switched to ${data.workspace.name}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not switch workspace");
      } finally {
        setLoading(false);
      }
    },
    [me, notify, resetWorkspaceState],
  );

  useEffect(() => {
    if (window.matchMedia("(min-width: 1280px)").matches) setShowFindings(true);
  }, []);

  useEffect(() => {
    const needle = query.trim();
    if (!needle) {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }
    setSearchLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        setSearchResults(await api.searchRequests(needle));
      } catch {
        setSearchResults([]);
      } finally {
        setSearchLoading(false);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!modal) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setModal(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modal]);

  const refreshLedger = useCallback(async (id: string) => {
    setLedger(await api.getScopeLedger(id).catch(() => null));
  }, []);

  const loadRequest = useCallback(async (id: string) => {
    setSelectedId(id);
    setView("analysis");
    setLoading(true);
    setError("");
    setTab("source");
    setActiveRequirementId(null);
    try {
      const record = await api.getRequest(id);
      const ready = record.analysis_state === "done";
      const [analysisResult, briefResult, commentResult, dependencyResult, changeResult, ledgerResult] = await Promise.all([
        ready ? api.getAnalysis(id).catch(() => null) : Promise.resolve(null),
        ready ? api.getBrief(id).catch(() => null) : Promise.resolve(null),
        api.getComments(id).catch(() => []),
        ready ? api.getDependencies(id).catch(() => []) : Promise.resolve([]),
        api.listProposedChanges(id).catch(() => []),
        api.getScopeLedger(id).catch(() => null),
      ]);
      setAnalysis(analysisResult);
      setBrief(briefResult);
      setComments(commentResult);
      setDependencies(dependencyResult);
      setProposedChanges(changeResult);
      setLedger(ledgerResult);
      const checked = (briefResult?.content?.checklist_checked as unknown as string) || "";
      setCheckedIds(checked ? checked.split(",") : []);
      setDirty(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load request");
    } finally {
      setLoading(false);
    }
  }, []);

  const selected = requests.find((record) => record.id === selectedId) || null;

  // Deep links from the guided app open the classic advanced workspace straight
  // on a project (and optional brief/scope tab or Findings category):
  //   /advanced?project=<requestId>&tab=scope
  //   /advanced?project=<requestId>&findings=conflicts
  const deepLinkApplied = useRef(false);
  useEffect(() => {
    if (!me || deepLinkApplied.current || requests.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const projectId = params.get("project");
    if (!projectId || !requests.some((record) => record.id === projectId)) return;
    deepLinkApplied.current = true;
    const requestedTab = params.get("tab");
    const requestedFindings = params.get("findings") || "";
    const findingTabs: FindingsTab[] = ["radar", "conflicts", "firewall", "dependencies", "questions", "ask", "quality", "changes", "comments"];
    const focusTab = findingTabs.find((item) => item === requestedFindings) || null;
    const openFindings = Boolean(requestedFindings);
    void loadRequest(projectId).then(() => {
      if (requestedTab && ["source", "requirements", "brief", "scope"].includes(requestedTab)) {
        setTab(requestedTab as "source" | "requirements" | "brief" | "scope");
      }
      if (openFindings) {
        setShowFindings(true);
        if (focusTab) setFindingsFocus({ tab: focusTab, nonce: Date.now() });
      }
    });
  }, [me, requests, loadRequest]);

  const openFromChat = useCallback(
    async (requestId: string, target: ChatOpenTarget) => {
      await loadRequest(requestId);
      if (target === "requirements") {
        setTab("requirements");
      } else if (target === "evidence") {
        setTab("source");
      } else if (target === "brief") {
        setTab("brief");
      } else {
        setShowFindings(true);
        setFindingsFocus({
          tab: target === "questions" ? "questions" : "radar",
          nonce: Date.now(),
        });
      }
    },
    [loadRequest]
  );

  const handleAnalyze = async () => {
    if (!selected) return;
    if (!can("analysis.run")) {
      notify("Your role cannot run analysis");
      return;
    }
    setAnalyzing(true);
    setError("");
    try {
      const result = await api.analyze(selected.id);
      setAnalysis(result);
      setDependencies(result.dependencies || (await api.getDependencies(selected.id)));
      setBrief(await api.getBrief(selected.id));
      setProposedChanges(await api.listProposedChanges(selected.id));
      await refreshLedger(selected.id);
      await Promise.all([refreshRequests(), refreshSummary()]);
      if (result.intent?.intent === "modification") notify("Proposed change saved; approved brief unchanged");
      setTab("requirements");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Analysis failed. Original text is safe. Retry");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleCreate = async () => {
    await submitRequest(rawText);
  };

  const submitRequest = async (text: string, openStudio = false) => {
    if (creatingRef.current) return;
    if (!can("request.create")) {
      setError("Your role cannot create requests.");
      return;
    }
    if (!text.trim()) {
      setError("Paste a client brief first.");
      return;
    }
    if (text.length > MAX_INPUT_CHARS) {
      setError(`Input is too long (${text.length}/${MAX_INPUT_CHARS} characters).`);
      return;
    }
    creatingRef.current = true;
    setLoading(true);
    setError("");
    try {
      const created = await api.createRequest({
        text,
        title: title.trim() || text.trim().split(/\s+/).slice(0, 6).join(" ") || "Untitled request",
        client_name: clientName.trim(),
      });
      // Show the workspace straight away so the analysis progress is visible
      // instead of leaving the user on the form until the model finishes.
      setRequests((prev) => [created, ...prev.filter((record) => record.id !== created.id)]);
      setAnalyzing(true);
      await loadRequest(created.id);
      const result = await api.analyze(created.id);
      setAnalysis(result);
      setDependencies(result.dependencies || []);
      setBrief(await api.getBrief(created.id));
      setProposedChanges(await api.listProposedChanges(created.id));
      await refreshLedger(created.id);
      await Promise.all([refreshRequests(), refreshSummary()]);
      if (result.intent?.intent === "modification") notify("Proposed change saved; approved brief unchanged");
      setTab("requirements");
      if (openStudio) {
        // From the guided home, continue straight into Plan Mode for this
        // project and start the planning session automatically.
        window.location.assign(`/studio?tab=plan&project=${created.id}&autostart=1`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create request");
    } finally {
      creatingRef.current = false;
      setLoading(false);
      setAnalyzing(false);
    }
  };

  const handleCopy = async () => {
    if (!selected) return;
    try {
      if (dirty) await handleSaveBrief();
      const response = await fetch(api.exportUrl(selected.id, "md"), { credentials: "include", headers: authHeaders() });
      const text = await response.text();
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Clipboard access is unavailable in this browser.");
    }
  };

  const download = async (url: string, filename: string, message: string) => {
    const response = await fetch(url, { credentials: "include", headers: authHeaders() });
    if (!response.ok) throw new Error("Export failed");
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);
    notify(message);
  };

  const handleExport = async () => {
    if (!selected) return;
    try {
      if (dirty) await handleSaveBrief();
      const slug = (selected.title || "brief").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
      await download(api.exportUrl(selected.id, "md", "brief"), `${slug}.md`, "Brief downloaded");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not export brief");
    }
  };

  const handleExportQuestions = async () => {
    if (!selected) return;
    try {
      const slug = (selected.title || "questions").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
      await download(api.exportUrl(selected.id, "md", "questions"), `${slug}-questions.md`, "Questions downloaded");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not export questions");
    }
  };

  const openRename = (record: RequestRecord) => {
    setRenameTarget(record);
    setRenameTitle(record.title);
    setModal("rename");
  };

  const submitRename = async () => {
    if (!renameTarget) return;
    const nextTitle = renameTitle.trim();
    if (!nextTitle) {
      setError("Title cannot be empty.");
      return;
    }
    try {
      await api.renameRequest(renameTarget.id, { title: nextTitle });
      setModal(null);
      setRenameTarget(null);
      await Promise.all([refreshRequests(), refreshSummary()]);
      notify("Request renamed");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not rename request");
    }
  };

  const openDelete = (record: RequestRecord) => {
    setDeleteTarget(record);
    setModal("delete");
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    if (!can("project.delete")) {
      setModal(null);
      notify("Your role cannot delete requests");
      return;
    }
    try {
      await api.deleteRequest(deleteTarget.id);
      const wasSelected = selectedId === deleteTarget.id;
      setDeleteTarget(null);
      setModal(null);
      if (wasSelected) {
        setSelectedId(null);
        setAnalysis(null);
        setBrief(null);
        setComments([]);
        setDependencies([]);
        setProposedChanges([]);
        setView("requests");
      }
      await Promise.all([refreshRequests(), refreshSummary()]);
      notify("Request deleted");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete request");
    }
  };

  const handleBriefChange = (key: string, value: string) => {
    if (!brief) return;
    setBrief({ ...brief, content: { ...brief.content, [key]: value } });
    setDirty(true);
  };

  const handleSaveBrief = async () => {
    if (!selected || !brief) return;
    if (!can("brief.edit")) {
      setDirty(false);
      notify("Your role cannot edit briefs");
      return;
    }
    setSaving(true);
    try {
      setBrief(await api.saveBrief(selected.id, brief.content, brief.version));
      await refreshLedger(selected.id);
      setDirty(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not save brief";
      setError(message);
      if (message.toLowerCase().includes("brief changed since version")) {
        notify("Another editor saved a newer brief version. Reload before saving your edits.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async () => {
    if (!selected) return;
    if (!can("brief.approve")) {
      notify("Your role cannot approve briefs");
      return;
    }
    if (dirty) await handleSaveBrief();
    try {
      setBrief(await api.approve(selected.id));
      await refreshLedger(selected.id);
      await Promise.all([refreshRequests(), refreshSummary()]);
      notify("Brief approved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not approve brief");
    }
  };

  const handleAnswer = async (questionId: string, answer: string) => {
    if (!selected || !answer.trim()) return;
    if (!can("request.edit")) {
      notify("Your role cannot answer questions");
      return;
    }
    try {
      await api.answerQuestion(selected.id, questionId, answer);
      // An answer can add conditional follow-ups, retire a question, confirm a
      // missing decision and append a recomposed draft brief version. Reload
      // all affected server state so the UI reflects the deterministic rules.
      const [freshAnalysis, freshBrief, freshLedger] = await Promise.all([
        api.getAnalysis(selected.id).catch(() => null),
        api.getBrief(selected.id).catch(() => null),
        api.getScopeLedger(selected.id).catch(() => null),
      ]);
      if (freshAnalysis) setAnalysis(freshAnalysis);
      if (freshBrief) {
        setBrief(freshBrief);
        setDirty(false);
        const checked = (freshBrief.content?.checklist_checked as unknown as string) || "";
        setCheckedIds(checked ? checked.split(",") : []);
      }
      setLedger(freshLedger);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save answer");
    }
  };

  const handleComment = async (body: string) => {
    if (!selected) return;
    if (!can("review.comment")) {
      notify("Your role cannot comment");
      return;
    }
    try {
      const comment = await api.addComment(selected.id, "You", body);
      setComments((current) => [...current, comment]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add comment");
    }
  };

  const handleAskClient = async (finding: Finding) => {
    if (!selected) return;
    const question = analysis?.questions.find((q) => q.finding_id === finding.id);
    if (question) await handleAnswer(question.id, "Ask client");
    await navigator.clipboard?.writeText(finding.clarification_question);
  };

  const handleFeedback = async (category: string, targetId: string, note: string) => {
    if (!selected) return;
    try {
      await api.addFeedback(selected.id, {
        category,
        target_id: targetId,
        note,
        correction: note,
      });
      notify("Feedback saved for review");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save feedback");
    }
  };

  const handleAddChange = async (text: string) => {
    if (!selected) return;
    if (!can("scope.propose")) {
      notify("Your role cannot propose scope changes");
      return;
    }
    try {
      const change = await api.addProposedChange(selected.id, text);
      setProposedChanges((current) => [...current, change]);
      await refreshLedger(selected.id);
      notify("Proposed change saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record proposed change");
    }
  };

  const handleReviewChange = async (changeId: string, decision: string, note: string) => {
    try {
      const updated = await api.reviewProposedChange(changeId, decision, note);
      setProposedChanges((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      if (selected) await refreshLedger(selected.id);
      notify(`Change ${updated.status}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not review proposed change");
    }
  };

  const handleDismiss = async (findingId: string, note: string) => {
    if (!selected) return;
    if (!can("review.comment")) {
      notify("Your role cannot dismiss findings");
      return;
    }
    try {
      await api.dismissFinding(selected.id, findingId, note);
      setDismissedIds((current) => [...current, findingId]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not dismiss finding");
    }
  };

  const handleToggleCheck = (id: string) => {
    const next = checkedIds.includes(id) ? checkedIds.filter((item) => item !== id) : [...checkedIds, id];
    setCheckedIds(next);
    if (brief) {
      setBrief({ ...brief, content: { ...brief.content, checklist_checked: next.join(",") } });
      setDirty(true);
    }
  };

  const handleRequirementSelect = (id: string) => {
    setActiveRequirementId(id);
    setTab("source");
  };

  const handleHighlightClick = (id: string) => {
    setActiveRequirementId(id);
    setTab("requirements");
  };

  const startNew = () => {
    if (!can("request.create")) {
      notify("Your role cannot create new requests");
      return;
    }
    setSelectedId(null);
    setAnalysis(null);
    setBrief(null);
    setComments([]);
    setDependencies([]);
    setProposedChanges([]);
    setTab("source");
    setError("");
    setTitle("");
    setClientName("");
    setRawText("");
    setView("new");
  };

  const openFilter = (next: RequestFilter) => {
    setFilter(next);
    setView("requests");
  };

  const openRequests = () => setView("requests");
  const openHome = () => setView("home");

  const handleSearch = () => {
    setFilter("all");
    setView("requests");
  };

  const openTeam = (tab: TeamTab = "members") => {
    setTeamTab(tab);
    setModal("team");
  };

  const handleScopeFinalized = async () => {
    if (!selectedId) return;
    try {
      const [record, analysisResult, briefResult] = await Promise.all([
        api.getRequest(selectedId),
        api.getAnalysis(selectedId).catch(() => null),
        api.getBrief(selectedId).catch(() => null),
      ]);
      setRequests((prev) => prev.map((item) => (item.id === record.id ? { ...item, ...record } : item)));
      if (analysisResult) setAnalysis(analysisResult);
      if (briefResult) {
        setBrief(briefResult);
        const checked = (briefResult.content?.checklist_checked as unknown as string) || "";
        setCheckedIds(checked ? checked.split(",") : []);
        setDirty(false);
      }
      await refreshLedger(selectedId);
      await Promise.all([refreshRequests(), refreshSummary()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not refresh the brief after finalizing");
    }
  };

  const handleProfileUpdated = (nextAnalysis: Analysis | null, record?: RequestRecord) => {
    if (nextAnalysis) setAnalysis(nextAnalysis);
    if (record) {
      setRequests((prev) => prev.map((item) => (item.id === record.id ? { ...item, ...record } : item)));
    }
  };

  const heading =
    view === "home"
      ? "Overview"
      : view === "requests"
        ? "Requests"
        : view === "new"
          ? "New request"
          : selected?.title || "Request";

  if (authChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center text-[12.5px] text-slate-500">
        <Loader2 size={18} className="mr-2 animate-spin text-indigo-500" /> Restoring your workspace session...
      </div>
    );
  }

  if (!me) {
    return (
      <>
        <AuthScreen inviteToken={inviteToken} onAuthenticated={handleAuthenticated} />
        {error && (
          <div role="alert" className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-rose-600 px-4 py-2 text-[11.5px] font-medium text-white shadow-lg">
            {error}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="flex min-h-screen items-stretch p-4 lg:p-5">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-indigo-600 focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white">
        Skip to main content
      </a>
      <div className="flex h-[calc(100vh-40px)] min-h-[620px] w-full overflow-hidden rounded-[22px] border border-white/70 bg-white/85 shadow-shell backdrop-blur-sm">
        <IconRail
          active={view}
          onHome={openHome}
          onRequests={openRequests}
          onHelp={() => setModal("help")}
          onSettings={() => setModal("settings")}
        />
        <Sidebar
          requests={requests}
          selectedId={selectedId}
          activeFilter={filter}
          onSelect={loadRequest}
          onNew={startNew}
          onFilter={openFilter}
          onRefresh={() => {
            void refreshRequests();
            void refreshSummary();
            notify("Requests refreshed");
          }}
          onRename={openRename}
          onDelete={openDelete}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar
            title={heading}
            hasRequest={view === "analysis" && Boolean(selected)}
            query={query}
            onQuery={setQuery}
            onSearch={handleSearch}
            searchResults={searchResults}
            searchLoading={searchLoading}
            onOpenResult={loadRequest}
            onHome={openHome}
            onRequests={openRequests}
            onNew={startNew}
            onToggleComments={() => setShowFindings((value) => !value)}
            onExport={handleExport}
            onExportQuestions={handleExportQuestions}
            onDelete={() => selected && openDelete(selected)}
            me={me}
            onSwitchWorkspace={(workspaceId) => void handleSwitchWorkspace(workspaceId)}
            onOpenTeam={() => openTeam("members")}
            onLogout={() => void handleLogout()}
            canCreate={can("request.create")}
            canDelete={can("project.delete")}
            crumbs={
              view === "home"
                ? [{ label: "Home" }]
                : view === "requests"
                  ? [{ label: "Home", onClick: openHome }, { label: "Requests" }]
                  : view === "new"
                    ? [{ label: "Home", onClick: openHome }, { label: "New request" }]
                    : [{ label: "Home", onClick: openHome }, { label: selected?.title || "Request" }]
            }
          />

          <div className="flex items-center gap-1 border-b border-line bg-white px-3 py-2 md:hidden">
            <button
              onClick={openHome}
              className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold ${
                view === "home" ? "bg-indigo-50 text-indigo-700" : "text-slate-500"
              }`}
            >
              <House size={14} /> Home
            </button>
            <button
              onClick={openRequests}
              className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold ${
                view === "requests" ? "bg-indigo-50 text-indigo-700" : "text-slate-500"
              }`}
            >
              <FolderOpen size={14} /> Requests
            </button>
            <button
              onClick={startNew}
              className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold ${
                view === "new" ? "bg-indigo-50 text-indigo-700" : "text-slate-500"
              }`}
            >
              <Plus size={14} /> New
            </button>
            <button
              onClick={() => setModal("help")}
              aria-label="Help"
              className="ml-auto flex h-8 w-8 items-center justify-center rounded-lg text-slate-500"
            >
              <CircleHelp size={15} />
            </button>
            <button
              onClick={() => setModal("settings")}
              aria-label="Settings"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500"
            >
              <Settings2 size={15} />
            </button>
          </div>

          <div className="flex min-h-0 flex-1 gap-4 p-4">
            <main id="main-content" className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-card border border-line bg-white shadow-card">
              {view === "home" ? (
                <GuidedHome
                  maxChars={config?.max_input_chars ?? MAX_INPUT_CHARS}
                  loading={loading}
                  error={error}
                  onSubmit={(text) => void submitRequest(text, true)}
                  onVoice={startNew}
                  projectId={requests[0]?.id}
                  onUnderstand={() => {
                    if (requests[0]) void loadRequest(requests[0].id);
                    else openRequests();
                  }}
                />
              ) : view === "requests" ? (
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="flex items-center gap-1.5 px-4 pt-3">
                    <button
                      type="button"
                      onClick={() => setRequestsView("overview")}
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${requestsView === "overview" ? "bg-indigo-50 text-indigo-700" : "text-slate-500 hover:bg-slate-50"}`}
                    >
                      Overview
                    </button>
                    <button
                      type="button"
                      onClick={() => setRequestsView("list")}
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${requestsView === "list" ? "bg-indigo-50 text-indigo-700" : "text-slate-500 hover:bg-slate-50"}`}
                    >
                      All requests
                    </button>
                  </div>
                  {requestsView === "overview" ? (
                    <Dashboard
                      summary={summary}
                      loading={summaryLoading}
                      error={error}
                      onNew={startNew}
                      onOpen={loadRequest}
                      onViewAll={openRequests}
                    />
                  ) : (
                    <RequestList
                      requests={requests}
                      loading={loading}
                      filter={filter}
                      query={query}
                      onFilter={setFilter}
                      onQuery={setQuery}
                      onOpen={loadRequest}
                      onNew={startNew}
                    />
                  )}
                </div>
              ) : view === "new" || !selected ? (
                <div className="thin-scroll flex-1 overflow-y-auto p-7">
                  <div className="mx-auto max-w-[760px]">
                    <div className="mb-5 flex items-center gap-3">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                        <Sparkles size={19} />
                      </span>
                      <div>
                        <h1 className="text-[22px] font-bold tracking-tight text-ink">New request</h1>
                        <p className="text-[12px] text-slate-400">
                          Speak or paste the client message exactly as received — nothing is rewritten.
                        </p>
                      </div>
                    </div>

                    <VoiceChat
                      onRequestCreated={(record) =>
                        setRequests((prev) => [record, ...prev.filter((item) => item.id !== record.id)])
                      }
                      onAnalysisSaved={async () => {
                        await Promise.all([refreshRequests(), refreshSummary()]);
                      }}
                      onOpenRequest={openFromChat}
                    />

                    <div className="my-6 flex items-center gap-3">
                      <span className="h-px flex-1 bg-line" />
                      <span className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
                        Or paste a full client brief
                      </span>
                      <span className="h-px flex-1 bg-line" />
                    </div>

                    <div className="space-y-4">
                      <label className="block">
                        <span className="mb-1.5 block text-[12px] font-semibold text-ink">Request title</span>
                        <input
                          value={title}
                          onChange={(event) => setTitle(event.target.value)}
                          placeholder="e.g. Bakery e-commerce website"
                          className="h-10 w-full rounded-xl border border-line px-3.5 text-[13px] outline-none placeholder:text-slate-400 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-50"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1.5 block text-[12px] font-semibold text-ink">Client / workspace</span>
                        <input
                          value={clientName}
                          onChange={(event) => setClientName(event.target.value)}
                          placeholder="Optional client or team name"
                          className="h-10 w-full rounded-xl border border-line px-3.5 text-[13px] outline-none placeholder:text-slate-400 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-50"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1.5 flex items-center justify-between text-[12px] font-semibold text-ink">
                          Describe anything your client wants
                          <span className={`text-[10px] font-normal ${rawText.length > MAX_INPUT_CHARS ? "text-rose-600" : "text-slate-400"}`}>
                            {rawText.length} / {MAX_INPUT_CHARS}
                          </span>
                        </span>
                        <textarea
                          value={rawText}
                          onChange={(event) => setRawText(event.target.value)}
                          rows={7}
                          placeholder="Paste the client brief, email or chat message here..."
                          aria-label="Client brief"
                          className="thin-scroll w-full resize-y rounded-xl border border-line px-3.5 py-3 text-[13px] leading-relaxed outline-none placeholder:text-slate-400 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-50"
                        />
                      </label>

                      <div>
                        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                          Sample requests
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {EXAMPLES.map((example) => (
                            <button
                              key={example.label}
                              onClick={() => setRawText(example.text)}
                              className="rounded-lg border border-line bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50"
                            >
                              {example.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {error && (
                        <div role="alert" className="rounded-lg bg-rose-50 p-3 text-[11.5px] text-rose-700">
                          {error}
                        </div>
                      )}

                      <button
                        onClick={handleCreate}
                        disabled={loading || analyzing || !rawText.trim() || rawText.length > MAX_INPUT_CHARS}
                        className="flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-5 text-[12.5px] font-semibold text-white shadow-sm transition hover:brightness-105 disabled:opacity-60"
                      >
                        {(loading || analyzing) ? <Loader2 size={15} className="animate-spin" /> : <Play size={14} />}
                        {analyzing ? "Analysing..." : "Analyze request"}
                        <ArrowRight size={14} />
                      </button>
                    </div>

                    {requests.length > 0 && (
                      <div className="mt-9 border-t border-line pt-5">
                        <p className="mb-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                          Recent requests
                        </p>
                        <div className="space-y-2">
                          {requests.slice(0, 4).map((record) => (
                            <button
                              key={record.id}
                              onClick={() => loadRequest(record.id)}
                              className="flex w-full items-center gap-3 rounded-xl border border-line p-3 text-left transition hover:border-indigo-200"
                            >
                              <FileText size={15} className="text-indigo-400" />
                              <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-slate-700">
                                {record.title}
                              </span>
                              <span className="text-[10px] text-slate-400">
                                {new Date(record.updated_at).toLocaleDateString()}
                              </span>
                              <ArrowRight size={13} className="text-slate-300" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <div className="border-b border-line px-6 pb-0 pt-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h1 className="break-words text-[22px] font-bold leading-tight tracking-tight text-ink sm:text-[25px]">
                          {selected.title}
                        </h1>
                        <p className="mt-1 text-[11px] text-slate-400">
                          {selected.client_name || "No client"} · {analysis?.engine || "awaiting analysis"} engine ·
                          prompt {selected.prompt_version || analysis?.prompt_version || "v1"}
                        </p>
                      </div>
                      <span
                        className={`mt-1 shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                          brief?.approved || selected.status === "approved"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {brief?.approved || selected.status === "approved" ? "Approved" : "Draft"}
                      </span>
                    </div>

                    <div className="mt-4 flex gap-5">
                      {([
                        ["source", "Client Brief"],
                        ["requirements", "Requirements"],
                        ["brief", "Scope Brief"],
                        ["scope", "Scope Changes"],
                      ] as const).map(([key, label]) => (
                        <button
                          key={key}
                          data-testid={`tab-${key}`}
                          aria-pressed={tab === key}
                          onClick={() => setTab(key)}
                          className={`relative pb-3 text-[12px] font-semibold transition ${
                            tab === key ? "text-indigo-600" : "text-slate-400 hover:text-slate-600"
                          }`}
                        >
                          {label}
                          {key === "requirements" && analysis && (
                            <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] text-slate-500">
                              {analysis.requirements.length}
                            </span>
                          )}
                          {key === "scope" && (
                            <GitCompareArrows size={11} className="ml-1 inline-block align-[-1px] text-slate-300" />
                          )}
                          {tab === key && <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-indigo-500" />}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div ref={contentRef} className="thin-scroll min-h-0 flex-1 overflow-y-auto px-6 py-5">
                    {loading ? (
                      <div className="flex h-full items-center justify-center text-slate-400">
                        <Loader2 size={20} className="mr-2 animate-spin" /> Loading request...
                      </div>
                    ) : error ? (
                      <div role="alert" className="rounded-lg bg-rose-50 p-3 text-[12px] text-rose-700">
                        <p>{error}</p>
                        {selected && (
                          <button
                            onClick={() => void loadRequest(selected.id)}
                            className="mt-2 rounded-md bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 shadow-sm"
                          >
                            Retry loading request
                          </button>
                        )}
                      </div>
                    ) : tab === "source" ? (
                      <SourceView
                        rawText={selected.original_text}
                        requirements={analysis?.requirements || []}
                        headline={analysis?.summary.headline}
                        activeRequirementId={activeRequirementId}
                        onHighlightClick={handleHighlightClick}
                      />
                    ) : tab === "requirements" ? (
                      <div>
                        {analysis && <ProjectOverview analysis={analysis} />}
                        {analysis && (
                          <ProjectIntelligencePanel
                            request={selected}
                            analysis={analysis}
                            canEdit={can("brief.edit")}
                            onAnalysisUpdated={handleProfileUpdated}
                            notify={notify}
                          />
                        )}
                        <RequirementsView
                          requirements={analysis?.requirements || []}
                          findings={analysis?.findings || []}
                          activeId={activeRequirementId}
                          onSelect={handleRequirementSelect}
                          dependencies={dependencies}
                        />
                      </div>
                    ) : tab === "scope" ? (
                      <ScopeChangesPanel
                        requestId={selected.id}
                        requestText={selected.original_text}
                        me={me}
                        canPropose={can("scope.propose")}
                        canApprove={can("scope.approve")}
                        notify={notify}
                        onFinalized={handleScopeFinalized}
                      />
                    ) : brief ? (
                      <div className="space-y-5">
                        <BriefEditor
                          content={brief.content}
                          onChange={handleBriefChange}
                          onSave={handleSaveBrief}
                          onApprove={handleApprove}
                          approved={brief.approved}
                          dirty={dirty}
                          saving={saving}
                          canEdit={can("brief.edit")}
                          canApprove={can("brief.approve")}
                        />
                        <ChecklistPanel
                          requirements={analysis?.requirements || []}
                          checkedIds={checkedIds}
                          onToggle={handleToggleCheck}
                        />
                      </div>
                    ) : (
                      <p className="py-10 text-center text-[13px] text-slate-400">Run the analysis to draft a brief.</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3 sm:px-6">
                    <button
                      onClick={handleAnalyze}
                      disabled={analyzing || !can("analysis.run")}
                      title={can("analysis.run") ? "Run or re-run the analysis" : "Your role cannot run analysis"}
                      data-testid="analyze-button"
                      className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-3 text-[11px] font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 sm:px-3.5"
                    >
                      {analyzing ? <Loader2 size={13} className="animate-spin" /> : <Play size={12} />}
                      {analyzing ? "Analysing..." : analysis ? "Re-analyze" : "Analyze"}
                    </button>
                    <button
                      onClick={() => setTab("brief")}
                      disabled={!brief}
                      className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-line px-2.5 text-[11px] font-medium text-slate-600 hover:border-indigo-200 hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-50 sm:px-3"
                    >
                      <Sparkles size={12} /> View brief
                    </button>
                    <Link
                      href="/studio"
                      className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-line px-2.5 text-[11px] font-medium text-slate-600 transition hover:border-indigo-200 hover:text-indigo-600 sm:px-3"
                      title="Open the Project Studio: plan, SRS, prompts, build, preview, tests"
                    >
                      <PanelsTopLeft size={12} /> Project Studio
                    </Link>
                    <button
                      onClick={handleCopy}
                      disabled={!brief}
                      className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-line px-2.5 text-[11px] font-medium text-slate-600 hover:border-indigo-200 hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-50 sm:px-3"
                    >
                      <Clipboard size={12} /> {copied ? "Copied ✓" : "Copy brief"}
                    </button>
                    <div className="ml-auto whitespace-nowrap text-[10px] text-slate-400">
                      {analysis ? `Last analysed ${new Date(analysis.created_at).toLocaleString()}` : "Not analysed yet"}
                    </div>
                  </div>
                </>
              )}
            </main>

            <FindingsPanel
              visible={showFindings && view === "analysis" && Boolean(selected)}
              onClose={() => setShowFindings(false)}
              requestId={selected?.id || ""}
              hasAnalysis={Boolean(analysis)}
              qualityReport={analysis?.quality_report}
              requirements={analysis?.requirements || []}
              validationMode={analysis?.validation_mode}
              language={analysis?.language}
              onFeedback={(category, targetId, note) => void handleFeedback(category, targetId, note)}
              findings={analysis?.findings || []}
              questions={analysis?.questions || []}
              dependencies={dependencies}
              radar={
                analysis?.radar || {
                  scope_confidence: 0,
                  evidence_coverage: 0,
                  decision_readiness: 0,
                  requirement_stability: 0,
                }
              }
              radarExplanation={analysis?.radar_explanation}
              comments={comments}
              proposedChanges={proposedChanges}
              ledger={ledger}
              onAnswer={handleAnswer}
              onAddComment={handleComment}
              onAddChange={(text) => void handleAddChange(text)}
              onReviewChange={(changeId, decision, note) => void handleReviewChange(changeId, decision, note)}
              onAskClient={handleAskClient}
              onDismiss={handleDismiss}
              dismissedIds={dismissedIds}
              focus={findingsFocus}
            />
          </div>
        </div>
      </div>

      {toast && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-slate-900 px-4 py-2 text-[12px] font-medium text-white shadow-lg"
        >
          {toast}
        </div>
      )}

      {modal && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/30 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={
            modal === "help"
              ? "Help"
              : modal === "settings"
                ? "Settings"
                : modal === "team"
                  ? "Workspace and team"
                  : modal === "rename"
                    ? "Rename request"
                    : "Delete request"
          }
          onClick={() => setModal(null)}
        >
          <div
            className={`w-full rounded-2xl border border-line bg-white shadow-xl ${
              modal === "team"
                ? "max-w-[920px] overflow-hidden"
                : "max-h-[80vh] max-w-[520px] overflow-y-auto p-6"
            }`}
            onClick={(event) => event.stopPropagation()}
          >
            {modal === "team" ? (
              <TeamPanel
                me={me}
                projectId={selected?.id || null}
                projectTitle={selected?.title}
                initialTab={teamTab}
                onClose={() => setModal(null)}
                notify={notify}
              />
            ) : (
            <>
            <div className="flex items-start justify-between">
              <h2 className="text-[17px] font-bold text-ink">
                {modal === "help"
                  ? "How BriefReady works"
                  : modal === "settings"
                    ? "Settings"
                    : modal === "rename"
                      ? "Rename request"
                      : "Delete request"}
              </h2>
              <button
                onClick={() => setModal(null)}
                aria-label="Close dialog"
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100"
              >
                <X size={16} />
              </button>
            </div>
            {modal === "help" && (
              <div className="mt-4 space-y-3 text-[12.5px] leading-relaxed text-slate-600">
                <p><strong className="text-ink">1. Create a request.</strong> Paste the client message exactly as received. The original text is never modified.</p>
                <p><strong className="text-ink">2. Analyze.</strong> The model proposes requirements; the backend verifies every quote and its character offsets, then applies deterministic status rules.</p>
                <p><strong className="text-ink">3. Review findings.</strong> Risk Radar, Conflicts, Dependencies and Questions come from the saved analysis for this request.</p>
                <p><strong className="text-ink">4. Edit and approve.</strong> Edit the brief, save it, copy or export it. Only confirmed requirements appear in the deliverables checklist.</p>
                <p><strong className="text-ink">5. Record changes.</strong> Follow-up requests are saved as proposed changes in the Changes tab. Human review is required, and an approved brief is never overwritten silently.</p>
                <p className="rounded-lg bg-slate-50 p-3 text-[11.5px] text-slate-500">
                  <strong className="text-slate-600">Statuses:</strong> Confirmed means the quote exists in the original text and rules support it. Unclear means vague wording, weak support or a conflict. Missing means a relevant decision was never stated.
                </p>
                <p className="text-[11.5px] text-slate-500">
                  Ask BriefReady answers questions from the selected project only, citing saved quotes. Suggestions are
                  labelled and never become approved scope. Known limits: no public sharing or notifications; SQLite is
                  the verified database.
                </p>
                <p className="rounded-lg bg-slate-50 p-3 text-[11.5px] text-slate-500">
                  Shortcuts: <kbd className="rounded border border-line bg-white px-1">Ctrl/⌘ F</kbd> focuses search. Use the sidebar folders to filter requests.
                </p>
              </div>
            )}
            {modal === "settings" && (
              <div className="mt-4 space-y-2 text-[12.5px] text-slate-600">
                <div className="flex justify-between border-b border-line py-2">
                  <span className="text-slate-400">API base URL</span>
                  <span className="font-medium text-ink">{process.env.NEXT_PUBLIC_API_URL || "/api (same-origin proxy)"}</span>
                </div>
                <div className="flex justify-between border-b border-line py-2">
                  <span className="text-slate-400">Database</span>
                  <span className="font-medium text-ink">{config?.database || "—"}</span>
                </div>
                <div className="flex justify-between border-b border-line py-2">
                  <span className="text-slate-400">LLM provider</span>
                  <span className="font-medium text-ink">{config?.llm_provider || "—"}</span>
                </div>
                <div className="flex justify-between border-b border-line py-2">
                  <span className="text-slate-400">Model</span>
                  <span className="font-medium text-ink">{config?.llm_model || "—"}</span>
                </div>
                <div className="flex justify-between border-b border-line py-2">
                  <span className="text-slate-400">Max input</span>
                  <span className="font-medium text-ink">{config?.max_input_chars ?? MAX_INPUT_CHARS} characters</span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-slate-400">Prompt / model version</span>
                  <span className="font-medium text-ink">{config ? `${config.prompt_version} / ${config.model_version}` : "—"}</span>
                </div>
                <p className="pt-2 text-[11px] text-slate-400">
                  Runtime values come from the backend. Secrets are never exposed here.
                </p>
              </div>
            )}
            {modal === "rename" && (
              <form
                className="mt-4 space-y-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitRename();
                }}
              >
                <label className="block">
                  <span className="mb-1.5 block text-[12px] font-semibold text-ink">Request title</span>
                  <input
                    autoFocus
                    value={renameTitle}
                    onChange={(event) => setRenameTitle(event.target.value)}
                    className="h-10 w-full rounded-xl border border-line px-3.5 text-[13px] outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-50"
                  />
                </label>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setModal(null)}
                    className="h-8 rounded-lg border border-line px-3 text-[11.5px] font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!renameTitle.trim()}
                    className="h-8 rounded-lg bg-indigo-600 px-3.5 text-[11.5px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    Save title
                  </button>
                </div>
              </form>
            )}
            {modal === "delete" && (
              <div className="mt-4 space-y-4 text-[12.5px] text-slate-600">
                <p>
                  Delete <strong className="text-ink">{deleteTarget?.title}</strong>? This also removes its
                  analysis, brief and comments. This cannot be undone.
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setModal(null)}
                    className="h-8 rounded-lg border border-line px-3 text-[11.5px] font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void confirmDelete()}
                    className="h-8 rounded-lg bg-rose-600 px-3.5 text-[11.5px] font-semibold text-white hover:bg-rose-700"
                  >
                    Delete request
                  </button>
                </div>
              </div>
            )}
            </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
