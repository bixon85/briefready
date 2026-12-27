"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, Building2, Check, Copy, FolderPlus, LogOut, Mail, ShieldCheck, UserPlus, Users, X } from "lucide-react";
import { api } from "@/lib/api";
import {
  clearAuthSession,
  getActiveWorkspaceId,
  setActiveWorkspaceId,
  setAuthSession,
  type AuthUser,
} from "@/lib/auth";

type WorkspaceItem = { id: string; name: string; slug: string; owner_id: string; description: string; created_at: string; updated_at: string };
type MemberItem = { id: string; workspace_id: string; user_id: string; role: string; created_at: string; email?: string | null; name?: string | null };
type ProjectItem = { id: string; name: string; slug: string; project_type: string; lifecycle_status: string; user_role: string };
type ActivityItem = { id: string; action: string; user_id: string; project_id: string | null; detail: Record<string, any>; created_at: string };

export function CollaborationModal({
  open,
  onClose,
  user,
  onUserChange,
  activeWorkspaceId,
  onWorkspaceChange,
  currentProjectId,
  currentProjectTitle,
  onNotify,
}: {
  open: boolean;
  onClose: () => void;
  user: AuthUser | null;
  onUserChange: (user: AuthUser | null) => void;
  activeWorkspaceId: string;
  onWorkspaceChange: (workspaceId: string, name: string) => void;
  currentProjectId: string | null;
  currentProjectTitle?: string;
  onNotify: (msg: string) => void;
}) {
  const [tab, setTab] = useState<"account" | "workspaces" | "team" | "activity">("account");
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [workspaces, setWorkspaces] = useState<WorkspaceItem[]>([]);
  const [wsName, setWsName] = useState("");
  const [wsDesc, setWsDesc] = useState("");
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("editor");
  const [createdToken, setCreatedToken] = useState("");
  const [acceptToken, setAcceptToken] = useState("");
  const [copiedToken, setCopiedToken] = useState(false);

  const loadWorkspaces = useCallback(async () => {
    if (!user) return;
    try {
      const list = await api.listWorkspaces();
      setWorkspaces(list);
      const saved = activeWorkspaceId || getActiveWorkspaceId();
      if (list.length > 0 && !list.some((w) => w.id === saved)) {
        setActiveWorkspaceId(list[0].id);
        onWorkspaceChange(list[0].id, list[0].name);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load workspaces");
    }
  }, [user, activeWorkspaceId, onWorkspaceChange]);

  const loadWorkspaceDetails = useCallback(async (wsId: string) => {
    if (!user || !wsId) return;
    try {
      const [m, p, a] = await Promise.all([
        api.listWorkspaceMembers(wsId).catch(() => []),
        api.listWorkspaceProjects(wsId).catch(() => []),
        api.listWorkspaceActivity(wsId).catch(() => []),
      ]);
      setMembers(m);
      setProjects(p);
      setActivity(a);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load workspace details");
    }
  }, [user]);

  useEffect(() => {
    if (!open) return;
    setError("");
    if (user) {
      if (tab === "account") setTab("workspaces");
      void loadWorkspaces();
    } else {
      setTab("account");
    }
  }, [open, user, loadWorkspaces]);

  useEffect(() => {
    if (open && user && activeWorkspaceId) {
      void loadWorkspaceDetails(activeWorkspaceId);
    }
  }, [open, user, activeWorkspaceId, loadWorkspaceDetails]);

  if (!open) return null;

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (authMode === "register") {
        await api.register({ email: email.trim(), password, name: name.trim() });
      }
      const loginRes = await api.login({ email: email.trim(), password });
      const authUser: AuthUser = { id: loginRes.id, email: loginRes.email, name: loginRes.name };
      setAuthSession(loginRes.token, authUser);
      onUserChange(authUser);
      setPassword("");
      setTab("workspaces");
      onNotify(authMode === "register" ? "Account created & signed in" : "Signed in");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    try {
      await api.logout().catch(() => undefined);
    } finally {
      clearAuthSession();
      onUserChange(null);
      onWorkspaceChange("", "");
      setWorkspaces([]);
      setMembers([]);
      setProjects([]);
      setActivity([]);
      setTab("account");
      setBusy(false);
      onNotify("Signed out");
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wsName.trim()) return;
    setBusy(true);
    setError("");
    try {
      const ws = await api.createWorkspace({ name: wsName.trim(), description: wsDesc.trim() });
      setWsName("");
      setWsDesc("");
      setActiveWorkspaceId(ws.id);
      onWorkspaceChange(ws.id, ws.name);
      await loadWorkspaces();
      await loadWorkspaceDetails(ws.id);
      onNotify(`Workspace "${ws.name}" created`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create workspace");
    } finally {
      setBusy(false);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !inviteEmail.trim()) return;
    setBusy(true);
    setError("");
    setCreatedToken("");
    try {
      const inv = await api.createInvitation(activeWorkspaceId, { email: inviteEmail.trim(), role: inviteRole });
      setInviteEmail("");
      setCreatedToken(inv.token || "");
      await loadWorkspaceDetails(activeWorkspaceId);
      onNotify("Invitation created");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create invitation");
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!acceptToken.trim()) return;
    setBusy(true);
    setError("");
    try {
      const membership = await api.acceptInvitation(acceptToken.trim());
      setAcceptToken("");
      await loadWorkspaces();
      setActiveWorkspaceId(membership.workspace_id);
      await loadWorkspaceDetails(membership.workspace_id);
      onNotify(`Joined workspace as ${membership.role}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid or expired invitation token");
    } finally {
      setBusy(false);
    }
  };

  const handleAssignCurrentProject = async () => {
    if (!activeWorkspaceId || !currentProjectId) return;
    setBusy(true);
    setError("");
    try {
      await api.assignProjectToWorkspace(activeWorkspaceId, currentProjectId);
      await loadWorkspaceDetails(activeWorkspaceId);
      onNotify("Project shared with workspace");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not assign project");
    } finally {
      setBusy(false);
    }
  };

  const activeWs = workspaces.find((w) => w.id === activeWorkspaceId) || null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Account and collaborative workspaces"
      onClick={onClose}
    >
      <div
        className="max-h-[85vh] w-full max-w-[600px] overflow-hidden rounded-2xl border border-line bg-white shadow-xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <ShieldCheck size={17} />
            </span>
            <div>
              <h2 className="text-[14.5px] font-bold text-ink">Team & Workspaces</h2>
              <p className="text-[10.5px] text-slate-400">
                {user ? `Signed in as ${user.name || user.email}` : "Optional sign-in for secure team collaboration"}
              </p>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
            <X size={16} />
          </button>
        </div>

        <div className="flex gap-1 border-b border-line bg-slate-50/70 px-4 py-2 text-[11px] font-semibold">
          {(["account", "workspaces", "team", "activity"] as const).map((t) => {
            const disabled = t !== "account" && !user;
            return (
              <button
                key={t}
                type="button"
                disabled={disabled}
                onClick={() => setTab(t)}
                className={`rounded-lg px-3 py-1.5 capitalize transition ${
                  tab === t
                    ? "bg-white text-indigo-700 shadow-sm"
                    : disabled
                      ? "cursor-not-allowed text-slate-300"
                      : "text-slate-500 hover:text-slate-700"
                }`}
              >
                {t}
              </button>
            );
          })}
        </div>

        <div className="thin-scroll flex-1 overflow-y-auto p-5 space-y-4">
          {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-[11px] text-rose-700">{error}</p>}

          {tab === "account" && (
            user ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                  <p className="text-[12px] font-semibold text-emerald-900">{user.name || "Team member"}</p>
                  <p className="text-[11px] text-emerald-700">{user.email}</p>
                  <p className="mt-1 text-[10px] text-emerald-700/80">
                    Protected session active. Bearer token attached to workspace requests.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-2 text-[11.5px] font-semibold text-rose-700 hover:bg-rose-50"
                >
                  <LogOut size={13} /> Sign out
                </button>
              </div>
            ) : (
              <form onSubmit={handleAuth} className="space-y-3">
                <div className="flex gap-1 rounded-lg bg-slate-100 p-1 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setAuthMode("login")}
                    className={`flex-1 rounded-md py-1.5 ${authMode === "login" ? "bg-white text-indigo-700 shadow-sm" : "text-slate-500"}`}
                  >
                    Sign in
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthMode("register")}
                    className={`flex-1 rounded-md py-1.5 ${authMode === "register" ? "bg-white text-indigo-700 shadow-sm" : "text-slate-500"}`}
                  >
                    Create account
                  </button>
                </div>
                {authMode === "register" && (
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-semibold text-slate-600">Full name</span>
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                      placeholder="Samarth Darak"
                      className="h-9 w-full rounded-lg border border-line px-3 text-[12px] outline-none focus:border-indigo-400"
                    />
                  </label>
                )}
                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-slate-600">Email</span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    placeholder="you@team.com"
                    className="h-9 w-full rounded-lg border border-line px-3 text-[12px] outline-none focus:border-indigo-400"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[11px] font-semibold text-slate-600">Password</span>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    minLength={8}
                    placeholder="Minimum 8 characters"
                    className="h-9 w-full rounded-lg border border-line px-3 text-[12px] outline-none focus:border-indigo-400"
                  />
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-lg bg-indigo-600 py-2 text-[12px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {busy ? "Working…" : authMode === "register" ? "Create account & sign in" : "Sign in"}
                </button>
              </form>
            )
          )}

          {tab === "workspaces" && user && (
            <div className="space-y-4">
              <div className="space-y-2">
                <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Your workspaces</p>
                {workspaces.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-line p-3 text-[11px] text-slate-500">
                    No workspaces yet. Create one below or accept an invite under the Team tab.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {workspaces.map((ws) => (
                      <button
                        key={ws.id}
                        type="button"
                        onClick={() => {
                          setActiveWorkspaceId(ws.id);
                          onWorkspaceChange(ws.id, ws.name);
                        }}
                        className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition ${
                          activeWorkspaceId === ws.id ? "border-indigo-400 bg-indigo-50/70" : "border-line hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <Building2 size={15} className="text-indigo-600" />
                          <div>
                            <p className="text-[12px] font-semibold text-ink">{ws.name}</p>
                            <p className="text-[10px] text-slate-400">{ws.description || ws.slug}</p>
                          </div>
                        </div>
                        {activeWorkspaceId === ws.id && (
                          <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[9.5px] font-semibold text-white">Active</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {activeWs && currentProjectId && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-indigo-100 bg-indigo-50/50 p-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-indigo-900">Share current project</p>
                    <p className="truncate text-[10px] text-indigo-700">
                      Attach “{currentProjectTitle || currentProjectId}” to {activeWs.name}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAssignCurrentProject}
                    disabled={busy}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[10.5px] font-semibold text-white hover:bg-indigo-700"
                  >
                    <FolderPlus size={12} /> Assign
                  </button>
                </div>
              )}

              {activeWs && projects.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
                    Shared projects in {activeWs.name} · {projects.length}
                  </p>
                  {projects.map((proj) => (
                    <div key={proj.id} className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-[11px]">
                      <span className="font-medium text-ink">{proj.name}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-semibold text-slate-600">
                        {proj.user_role}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleCreateWorkspace} className="space-y-2 border-t border-line pt-3">
                <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Create new workspace</p>
                <input
                  value={wsName}
                  onChange={(e) => setWsName(e.target.value)}
                  required
                  placeholder="Workspace name (e.g. Calfus Agency)"
                  className="h-9 w-full rounded-lg border border-line px-3 text-[12px] outline-none focus:border-indigo-400"
                />
                <input
                  value={wsDesc}
                  onChange={(e) => setWsDesc(e.target.value)}
                  placeholder="Optional description"
                  className="h-9 w-full rounded-lg border border-line px-3 text-[12px] outline-none focus:border-indigo-400"
                />
                <button
                  type="submit"
                  disabled={busy || !wsName.trim()}
                  className="rounded-lg bg-slate-900 px-3 py-2 text-[11.5px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  Create workspace
                </button>
              </form>
            </div>
          )}

          {tab === "team" && user && (
            <div className="space-y-4">
              {!activeWs ? (
                <p className="text-[11.5px] text-slate-500">Select or create a workspace first.</p>
              ) : (
                <>
                  <div>
                    <p className="mb-2 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
                      <Users size={12} /> Members of {activeWs.name} · {members.length}
                    </p>
                    <div className="space-y-1.5">
                      {members.map((m) => (
                        <div key={m.id} className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-[11px]">
                          <div>
                            <p className="font-semibold text-ink">{m.name || m.email || m.user_id.slice(0, 8)}</p>
                            {m.email && <p className="text-[10px] text-slate-400">{m.email}</p>}
                          </div>
                          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[9.5px] font-semibold uppercase text-indigo-700">
                            {m.role}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <form onSubmit={handleInvite} className="space-y-2 border-t border-line pt-3">
                    <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
                      <UserPlus size={12} /> Invite collaborator
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="email"
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        required
                        placeholder="teammate@example.com"
                        className="h-9 min-w-0 flex-1 rounded-lg border border-line px-3 text-[12px] outline-none focus:border-indigo-400"
                      />
                      <select
                        value={inviteRole}
                        onChange={(e) => setInviteRole(e.target.value)}
                        className="h-9 rounded-lg border border-line bg-white px-2.5 text-[11.5px]"
                      >
                        <option value="editor">Editor</option>
                        <option value="reviewer">Reviewer</option>
                        <option value="viewer">Viewer</option>
                        <option value="admin">Admin</option>
                      </select>
                      <button
                        type="submit"
                        disabled={busy}
                        className="rounded-lg bg-indigo-600 px-3 text-[11.5px] font-semibold text-white hover:bg-indigo-700"
                      >
                        Invite
                      </button>
                    </div>
                    {createdToken && (
                      <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2">
                        <Mail size={13} className="shrink-0 text-emerald-700" />
                        <code className="min-w-0 flex-1 truncate text-[10px] text-emerald-900">{createdToken}</code>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(createdToken);
                            setCopiedToken(true);
                            window.setTimeout(() => setCopiedToken(false), 1800);
                          }}
                          className="inline-flex items-center gap-1 rounded bg-white px-2 py-1 text-[9.5px] font-semibold text-emerald-700"
                        >
                          {copiedToken ? <Check size={11} /> : <Copy size={11} />}
                          {copiedToken ? "Copied" : "Copy token"}
                        </button>
                      </div>
                    )}
                  </form>
                </>
              )}

              <form onSubmit={handleAcceptInvite} className="space-y-2 border-t border-line pt-3">
                <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Accept an invitation token</p>
                <div className="flex gap-2">
                  <input
                    value={acceptToken}
                    onChange={(e) => setAcceptToken(e.target.value)}
                    placeholder="Paste invite token…"
                    className="h-9 min-w-0 flex-1 rounded-lg border border-line px-3 text-[11.5px] outline-none focus:border-indigo-400"
                  />
                  <button
                    type="submit"
                    disabled={busy || !acceptToken.trim()}
                    className="rounded-lg border border-line bg-white px-3 text-[11.5px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Join
                  </button>
                </div>
              </form>
            </div>
          )}

          {tab === "activity" && user && (
            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
                <Activity size={12} /> Immutable activity history
              </p>
              {activity.length === 0 ? (
                <p className="text-[11px] text-slate-500">No activity recorded for this workspace yet.</p>
              ) : (
                activity.map((item) => (
                  <div key={item.id} className="rounded-lg border border-line bg-slate-50/50 px-3 py-2 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink">{item.action.replace(/_/g, " ")}</span>
                      <span className="text-[9.5px] text-slate-400">{new Date(item.created_at).toLocaleString()}</span>
                    </div>
                    {Object.keys(item.detail || {}).length > 0 && (
                      <p className="mt-0.5 truncate text-[10px] text-slate-500">{JSON.stringify(item.detail)}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
