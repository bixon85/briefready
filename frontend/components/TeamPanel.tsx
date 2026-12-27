"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clipboard,
  History,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import type {
  InvitationRecord,
  MeResponse,
  ProjectAccessEntry,
  ProjectAccessResponse,
  WorkspaceAudit,
  WorkspaceMember,
} from "@/lib/types";

type TeamTab = "members" | "invitations" | "access" | "audit";

const ROLES = ["admin", "editor", "reviewer", "viewer"] as const;
const GRANT_LABELS: Record<string, string> = {
  approve_changes: "Approve changes",
  edit: "Edit",
  manage_members: "Manage members",
  manage_project: "Manage project",
  manage_providers: "Manage AI providers",
};

const ROLE_HELP: Record<string, string> = {
  owner: "Full control of the workspace, members and every project.",
  admin: "Full project access by default; cannot grant admin/owner or modify the owner or other admins.",
  editor: "Create, edit and propose scope changes. No approval by default — grantable per project.",
  reviewer: "Comment and audit only by default. Approval is grantable per project.",
  viewer: "Strictly read-only. Extra grants are ignored for viewers.",
};

function errText(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function when(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg border border-dashed border-line bg-slate-50/60 p-4 text-[11.5px] text-slate-400">{children}</p>;
}

export function TeamPanel({
  me,
  projectId,
  projectTitle,
  initialTab = "members",
  onClose,
  notify,
}: {
  me: MeResponse;
  projectId: string | null;
  projectTitle?: string;
  initialTab?: TeamTab;
  onClose: () => void;
  notify: (message: string) => void;
}) {
  const workspaceId = me.workspace.id;
  const perms = new Set(me.permissions);
  const canManageMembers = perms.has("member.manage");
  const canManageInvites = perms.has("invitation.manage");
  const canManageAccess = perms.has("project.access.manage");
  const canAudit = perms.has("audit.view");

  const tabs: { key: TeamTab; label: string; icon: React.ReactNode }[] = [
    { key: "members", label: "Members", icon: <Users size={13} /> },
    ...(canManageInvites ? [{ key: "invitations" as TeamTab, label: "Invitations", icon: <Mail size={13} /> }] : []),
    ...(projectId ? [{ key: "access" as TeamTab, label: "Project access", icon: <ShieldCheck size={13} /> }] : []),
    ...(canAudit ? [{ key: "audit" as TeamTab, label: "Audit trail", icon: <History size={13} /> }] : []),
  ];
  const [tab, setTab] = useState<TeamTab>(tabs.some((entry) => entry.key === initialTab) ? initialTab : "members");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Members state
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);

  // Invitations state
  const [invitations, setInvitations] = useState<InvitationRecord[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("editor");
  const [createdLink, setCreatedLink] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);

  // Project access state
  const [access, setAccess] = useState<ProjectAccessResponse | null>(null);
  const [drafts, setDrafts] = useState<Record<string, { role: string; permissions: string[]; denied: boolean }>>({});
  const [savingUser, setSavingUser] = useState<string | null>(null);

  // Audit state
  const [audit, setAudit] = useState<WorkspaceAudit | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);

  const loadMembers = useCallback(async () => {
    setMembersLoading(true);
    try {
      setMembers(await api.listMembers(workspaceId));
    } catch (err) {
      setError(errText(err, "Could not load workspace members"));
    } finally {
      setMembersLoading(false);
    }
  }, [workspaceId]);

  const loadInvitations = useCallback(async () => {
    if (!canManageInvites) return;
    try {
      setInvitations(await api.listInvitations(workspaceId));
    } catch (err) {
      setError(errText(err, "Could not load invitations"));
    }
  }, [canManageInvites, workspaceId]);

  const draftFrom = (member: ProjectAccessEntry) => ({
    role: member.override?.role || "",
    permissions: [...(member.override?.permissions || [])],
    denied: Boolean(member.override?.denied),
  });

  const loadAccess = useCallback(async () => {
    if (!projectId) return;
    try {
      const data = await api.getProjectAccess(projectId);
      setAccess(data);
      const next: Record<string, { role: string; permissions: string[]; denied: boolean }> = {};
      for (const member of data.members) next[member.user_id] = draftFrom(member);
      setDrafts(next);
    } catch (err) {
      setError(errText(err, "Could not load project access"));
    }
  }, [projectId]);

  const loadAudit = useCallback(async () => {
    if (!canAudit) return;
    setAuditLoading(true);
    try {
      setAudit(await api.getWorkspaceAudit(workspaceId, 200));
    } catch (err) {
      setError(errText(err, "Could not load the audit trail"));
    } finally {
      setAuditLoading(false);
    }
  }, [canAudit, workspaceId]);

  useEffect(() => {
    if (tab === "members") void loadMembers();
    if (tab === "invitations") void loadInvitations();
    if (tab === "access") void loadAccess();
    if (tab === "audit") void loadAudit();
  }, [tab, loadMembers, loadInvitations, loadAccess, loadAudit]);

  useEffect(() => {
    setError("");
  }, [tab]);

  const roleOptionsFor = (owner: boolean) => {
    if (me.role === "owner") return ROLES as readonly string[];
    if (owner) return ROLES as readonly string[];
    return ["editor", "reviewer", "viewer"];
  };

  const createInvite = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!inviteEmail.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const created = await api.createInvitation(workspaceId, inviteEmail.trim(), inviteRole);
      const link = `${window.location.origin}${created.invite_path}`;
      setCreatedLink(link);
      setCopiedLink(false);
      setInviteEmail("");
      notify(`Invitation created for ${created.invitation.email} as ${created.invitation.role}`);
      await loadInvitations();
    } catch (err) {
      setError(errText(err, "Could not create the invitation"));
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async () => {
    if (!createdLink) return;
    try {
      await navigator.clipboard.writeText(createdLink);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setError("Clipboard unavailable — select and copy the link manually.");
    }
  };

  const revokeInvite = async (invitationId: string) => {
    setBusy(true);
    setError("");
    try {
      await api.revokeInvitation(workspaceId, invitationId);
      notify("Invitation revoked");
      await loadInvitations();
    } catch (err) {
      setError(errText(err, "Could not revoke the invitation"));
    } finally {
      setBusy(false);
    }
  };

  const changeMemberRole = async (member: WorkspaceMember, role: string) => {
    if (role === member.role) return;
    setBusy(true);
    setError("");
    try {
      await api.updateMemberRole(workspaceId, member.user_id, role);
      notify(`${member.name} is now ${role}`);
      await loadMembers();
    } catch (err) {
      setError(errText(err, "Could not change the member role"));
    } finally {
      setBusy(false);
    }
  };

  const removeMember = async (member: WorkspaceMember) => {
    if (!window.confirm(`Remove ${member.name} (${member.email}) from this workspace?`)) return;
    setBusy(true);
    setError("");
    try {
      await api.removeMember(workspaceId, member.user_id);
      notify(`${member.name} was removed from the workspace`);
      await loadMembers();
    } catch (err) {
      setError(errText(err, "Could not remove the member"));
    } finally {
      setBusy(false);
    }
  };

  const toggleGrant = (userId: string, grant: string) => {
    setDrafts((current) => {
      const draft = current[userId] || { role: "", permissions: [], denied: false };
      const has = draft.permissions.includes(grant);
      return {
        ...current,
        [userId]: {
          ...draft,
          permissions: has ? draft.permissions.filter((item) => item !== grant) : [...draft.permissions, grant],
        },
      };
    });
  };

  const saveAccess = async (member: ProjectAccessEntry) => {
    if (!projectId) return;
    const draft = drafts[member.user_id] || draftFrom(member);
    setSavingUser(member.user_id);
    setError("");
    try {
      await api.setProjectAccess(projectId, member.user_id, {
        role: draft.role || null,
        permissions: draft.permissions,
        denied: draft.denied,
      });
      notify(`Project access updated for ${member.name}`);
      await loadAccess();
    } catch (err) {
      setError(errText(err, "Could not update project access"));
    } finally {
      setSavingUser(null);
    }
  };

  const clearAccess = async (member: ProjectAccessEntry) => {
    if (!projectId) return;
    setSavingUser(member.user_id);
    setError("");
    try {
      await api.clearProjectAccess(projectId, member.user_id);
      notify(`Project override cleared for ${member.name}`);
      await loadAccess();
    } catch (err) {
      setError(errText(err, "Could not clear the project override"));
    } finally {
      setSavingUser(null);
    }
  };

  const canEditMember = (member: WorkspaceMember) => {
    if (!canManageMembers) return false;
    if (member.role === "owner" || member.user_id === me.user.id) return false;
    if (me.role !== "owner" && member.role === "admin") return false;
    return true;
  };

  return (
    <div className="flex max-h-[78vh] w-full max-w-[920px] flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-xl" data-testid="team-panel">
      <div className="flex items-start justify-between gap-3 border-b border-line px-5 pt-4">
        <div>
          <h2 className="text-[17px] font-bold text-ink">Workspace &amp; collaboration</h2>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {me.workspace.name} · you are <strong className="text-slate-600">{me.role_label}</strong>. The backend
            enforces the same policy on every request.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close team panel"
          data-testid="team-close"
          className="rounded-md p-1 text-slate-400 hover:bg-slate-100"
        >
          <X size={16} />
        </button>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-line px-4 pt-2">
        {tabs.map((entry) => (
          <button
            key={entry.key}
            type="button"
            data-testid={`team-tab-${entry.key}`}
            onClick={() => setTab(entry.key)}
            className={`flex items-center gap-1.5 border-b-2 px-3 pb-2 pt-1.5 text-[11.5px] font-semibold transition ${
              tab === entry.key ? "border-indigo-500 text-indigo-600" : "border-transparent text-slate-400 hover:text-slate-600"
            }`}
          >
            {entry.icon} {entry.label}
          </button>
        ))}
      </div>

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-5">
        {me.user.id === "local-owner" && (
          <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-800">
            <strong>Local single-user mode.</strong> To create shared workspaces, invite teammates, or record per-user activity history, open the Account menu and click <strong>Sign out</strong> to sign in or register an account.
          </div>
        )}
        {error && (
          <div role="alert" className="mb-3 flex items-start gap-2 rounded-lg bg-rose-50 p-3 text-[11.5px] text-rose-700">
            <AlertTriangle size={13} className="mt-0.5 shrink-0" />
            <span className="flex-1">{error}</span>
            <button type="button" onClick={() => setError("")} aria-label="Dismiss error" className="text-rose-400">
              <X size={13} />
            </button>
          </div>
        )}

        {/* ------------------------------------------------------------------ */}
        {tab === "members" && (
          <div className="space-y-4" data-testid="team-members">
            <div className="rounded-lg bg-slate-50 p-3 text-[10.5px] leading-relaxed text-slate-500">
              <strong className="text-slate-600">Role matrix.</strong> {ROLE_HELP[me.role]}
              {!canManageMembers && " Only owners and admins with member-management permission can change roles or remove people."}
            </div>
            {membersLoading ? (
              <div className="flex items-center gap-2 text-[12px] text-slate-400"><Loader2 size={14} className="animate-spin" /> Loading members...</div>
            ) : members.length === 0 ? (
              <Empty>No members found.</Empty>
            ) : (
              <ul className="space-y-2">
                {members.map((member) => {
                  const editable = canEditMember(member);
                  const options = member.is_owner ? ["owner"] : roleOptionsFor(member.role === "admin");
                  return (
                    <li
                      key={member.user_id}
                      data-testid={`member-row-${member.email}`}
                      className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white p-3"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[12px] font-bold text-indigo-600">
                        {(member.name || member.email).slice(0, 1).toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] font-semibold text-slate-700">
                          {member.name}
                          {member.user_id === me.user.id && <span className="ml-1.5 text-[10px] font-medium text-indigo-500">(you)</span>}
                        </p>
                        <p className="truncate text-[10.5px] text-slate-400">{member.email}</p>
                      </div>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        member.is_owner ? "bg-violet-50 text-violet-700" : "bg-slate-100 text-slate-600"
                      }`}>
                        {member.role_label}
                      </span>
                      {editable ? (
                        <>
                          <select
                            value={member.role}
                            disabled={busy}
                            aria-label={`Role for ${member.email}`}
                            data-testid={`member-role-${member.email}`}
                            onChange={(event) => void changeMemberRole(member, event.target.value)}
                            className="h-8 rounded-lg border border-line bg-white px-2 text-[11px] text-slate-600 outline-none focus:border-indigo-300"
                          >
                            {options.map((role) => (
                              <option key={role} value={role}>{role}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={`Remove ${member.email}`}
                            onClick={() => void removeMember(member)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-line text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                          >
                            <Trash2 size={13} />
                          </button>
                        </>
                      ) : (
                        <Lock size={12} className="text-slate-300" />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* ------------------------------------------------------------------ */}
        {tab === "invitations" && (
          <div className="space-y-4" data-testid="team-invitations">
            <form onSubmit={createInvite} className="rounded-xl border border-line bg-slate-50/60 p-3">
              <p className="text-[11px] font-semibold text-slate-700">Invite a new member</p>
              <p className="mt-0.5 text-[10.5px] text-slate-400">
                Single-use link, expires automatically. Only a SHA-256 digest of the token is stored on the server; the
                raw token is shown once below.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                  placeholder="teammate@example.com"
                  data-testid="invite-email"
                  className="h-8 min-w-[200px] flex-1 rounded-lg border border-line bg-white px-2.5 text-[11.5px] outline-none focus:border-indigo-300"
                />
                <select
                  value={inviteRole}
                  onChange={(event) => setInviteRole(event.target.value)}
                  aria-label="Invitation role"
                  data-testid="invite-role"
                  className="h-8 rounded-lg border border-line bg-white px-2 text-[11px] text-slate-600 outline-none"
                >
                  {(me.role === "owner" ? ROLES : (["editor", "reviewer", "viewer"] as const)).map((role) => (
                    <option key={role} value={role}>{role}</option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={busy || !inviteEmail.trim()}
                  data-testid="invite-submit"
                  className="flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {busy ? <Loader2 size={12} className="animate-spin" /> : <UserPlus size={12} />} Create invitation
                </button>
              </div>
              {createdLink && (
                <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5" data-testid="invite-link-box">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">One-time invitation link</p>
                  <div className="mt-1 flex items-center gap-2">
                    <code className="min-w-0 flex-1 truncate rounded bg-white px-2 py-1 font-mono text-[10px] text-slate-600 ring-1 ring-emerald-100">
                      {createdLink}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyLink()}
                      className="flex h-7 shrink-0 items-center gap-1 rounded-md bg-white px-2 text-[10.5px] font-semibold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100"
                    >
                      {copiedLink ? <Check size={11} /> : <Clipboard size={11} />} {copiedLink ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <p className="mt-1 text-[10px] text-emerald-700/80">Share it out-of-band. It will not be shown again after you close this panel.</p>
                </div>
              )}
            </form>

            {invitations.length === 0 ? (
              <Empty>No invitations have been created for this workspace.</Empty>
            ) : (
              <ul className="space-y-2">
                {invitations.map((invitation) => (
                  <li key={invitation.id} data-testid={`invitation-row-${invitation.email}`} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white p-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12px] font-semibold text-slate-700">{invitation.email}</p>
                      <p className="text-[10px] text-slate-400">
                        role {invitation.role} · expires {when(invitation.expires_at)}
                        {invitation.accepted_at ? ` · accepted ${when(invitation.accepted_at)}` : ""}
                        {invitation.revoked_at ? ` · revoked ${when(invitation.revoked_at)}` : ""}
                      </p>
                    </div>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      invitation.status === "pending"
                        ? "bg-amber-50 text-amber-700"
                        : invitation.status === "accepted"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-slate-500"
                    }`}>
                      {invitation.status}
                    </span>
                    {invitation.status === "pending" && (
                      <button
                        type="button"
                        disabled={busy}
                        data-testid={`revoke-${invitation.email}`}
                        onClick={() => void revokeInvite(invitation.id)}
                        className="h-7 rounded-lg border border-line px-2.5 text-[10.5px] font-semibold text-rose-600 hover:border-rose-200 hover:bg-rose-50 disabled:opacity-40"
                      >
                        Revoke
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* ------------------------------------------------------------------ */}
        {tab === "access" && projectId && (
          <div className="space-y-4" data-testid="team-access">
            <div className="rounded-lg bg-slate-50 p-3 text-[10.5px] leading-relaxed text-slate-500">
              <strong className="text-slate-600">Project access overrides</strong> for{" "}
              <strong className="text-slate-600">{projectTitle || "the selected request"}</strong>. Overrides apply only to
              this project: optionally replace the member&apos;s role, add extra grants, or deny access entirely. The
              workspace owner can never be restricted or changed, and the viewer role ignores extra grants.
            </div>
            {!access ? (
              <div className="flex items-center gap-2 text-[12px] text-slate-400"><Loader2 size={14} className="animate-spin" /> Loading project access...</div>
            ) : !access.can_manage ? (
              <div className="space-y-2">
                <p className="text-[10.5px] text-slate-400">You can see your own effective access. Only owners, admins and members with “manage project” can edit overrides.</p>
                {access.members.map((member) => (
                  <div key={member.user_id} className="rounded-xl border border-line bg-white p-3 text-[11.5px]">
                    <p className="font-semibold text-slate-700">{member.name} <span className="font-normal text-slate-400">({member.email})</span></p>
                    <p className="mt-1 text-[10.5px] text-slate-500">
                      Effective role: <strong>{member.effective_role}</strong>
                      {member.denied ? " · access denied" : ` · ${member.effective_permissions.length} permission(s)`}
                    </p>
                    {!member.denied && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {member.effective_permissions.map((permission) => (
                          <span key={permission} className="rounded bg-slate-100 px-1.5 py-0.5 text-[9.5px] text-slate-500">{permission}</span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <ul className="space-y-3">
                {access.members.map((member) => {
                  const isOwner = member.workspace_role === "owner";
                  const isSelf = member.user_id === me.user.id;
                  const locked = isOwner || isSelf || (me.role !== "owner" && member.workspace_role === "admin");
                  const draft = drafts[member.user_id] || draftFrom(member);
                  const saving = savingUser === member.user_id;
                  return (
                    <li key={member.user_id} data-testid={`access-row-${member.email}`} className="rounded-xl border border-line bg-white p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[12px] font-semibold text-slate-700">
                            {member.name} <span className="font-normal text-slate-400">({member.email})</span>
                          </p>
                          <p className="text-[10px] text-slate-400">
                            workspace role: {member.workspace_role}
                            {member.override ? " · has a project override" : " · inherits workspace role"}
                          </p>
                        </div>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          member.denied ? "bg-rose-50 text-rose-700" : "bg-indigo-50 text-indigo-700"
                        }`}>
                          {member.denied ? "Access denied" : `Effective: ${member.effective_role}`}
                        </span>
                      </div>

                      {locked ? (
                        <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-slate-50 p-2 text-[10.5px] text-slate-400">
                          <Lock size={11} />
                          {isOwner
                            ? "Workspace owner — full access on every project and cannot be restricted."
                            : isSelf
                              ? "You cannot change your own project override."
                              : "Only the workspace owner can modify another admin's project access."}
                        </p>
                      ) : (
                        <div className="mt-3 space-y-2.5 border-t border-line pt-2.5">
                          <div className="flex flex-wrap items-center gap-3">
                            <label className="flex items-center gap-1.5 text-[10.5px] text-slate-500">
                              Role override
                              <select
                                value={draft.role}
                                data-testid={`access-role-${member.email}`}
                                onChange={(event) =>
                                  setDrafts((current) => ({ ...current, [member.user_id]: { ...draft, role: event.target.value } }))
                                }
                                className="h-7 rounded-lg border border-line bg-white px-1.5 text-[10.5px] text-slate-600 outline-none"
                              >
                                <option value="">Inherit ({member.workspace_role})</option>
                                {(me.role === "owner" ? ROLES : (["editor", "reviewer", "viewer"] as const)).map((role) => (
                                  <option key={role} value={role}>{role}</option>
                                ))}
                              </select>
                            </label>
                            <label className="flex items-center gap-1.5 text-[10.5px] font-semibold text-rose-600">
                              <input
                                type="checkbox"
                                checked={draft.denied}
                                data-testid={`access-denied-${member.email}`}
                                onChange={(event) =>
                                  setDrafts((current) => ({ ...current, [member.user_id]: { ...draft, denied: event.target.checked } }))
                                }
                              />
                              Deny access to this project
                            </label>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Extra grants</span>
                            {access.valid_grants.map((grant) => (
                              <label key={grant} className="flex items-center gap-1 text-[10.5px] text-slate-600">
                                <input
                                  type="checkbox"
                                  checked={draft.permissions.includes(grant)}
                                  disabled={draft.denied || draft.role === "viewer" || (member.workspace_role === "viewer" && !draft.role)}
                                  data-testid={`access-grant-${member.email}-${grant}`}
                                  onChange={() => toggleGrant(member.user_id, grant)}
                                />
                                {GRANT_LABELS[grant] || grant}
                              </label>
                            ))}
                          </div>
                          {(draft.role === "viewer" || (member.workspace_role === "viewer" && !draft.role)) && (
                            <p className="text-[10px] text-slate-400">Viewers remain strictly read-only — extra grants are ignored by the policy.</p>
                          )}
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={saving}
                              data-testid={`access-save-${member.email}`}
                              onClick={() => void saveAccess(member)}
                              className="flex h-7 items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 text-[10.5px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                            >
                              {saving ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />} Save override
                            </button>
                            {member.override && (
                              <button
                                type="button"
                                disabled={saving}
                                data-testid={`access-clear-${member.email}`}
                                onClick={() => void clearAccess(member)}
                                className="h-7 rounded-lg border border-line px-2.5 text-[10.5px] font-medium text-slate-500 hover:border-slate-300 disabled:opacity-50"
                              >
                                Clear override
                              </button>
                            )}
                            <span className="text-[10px] text-slate-400">
                              {member.denied ? "No permissions while denied." : `${member.effective_permissions.length} effective permission(s)`}
                            </span>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {/* ------------------------------------------------------------------ */}
        {tab === "audit" && (
          <div className="space-y-3" data-testid="team-audit">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void loadAudit()}
                disabled={auditLoading}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-line px-2.5 text-[11px] font-medium text-slate-600 hover:border-indigo-200 disabled:opacity-50"
              >
                {auditLoading ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Refresh
              </button>
              {audit && (() => {
                const hasHashes = audit.events.some((ev) => Boolean(ev.event_hash));
                return (
                  <span
                    data-testid="audit-chain-status"
                    className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[10.5px] font-semibold ${
                      !hasHashes
                        ? "bg-slate-100 text-slate-600"
                        : audit.verification.valid
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-rose-50 text-rose-700"
                    }`}
                  >
                    {!hasHashes ? (
                      <History size={12} />
                    ) : audit.verification.valid ? (
                      <CheckCircle2 size={12} />
                    ) : (
                      <AlertTriangle size={12} />
                    )}
                    {!hasHashes
                      ? `Activity history · ${audit.events.length} event(s)`
                      : audit.verification.valid
                        ? `Hash chain verified · ${audit.verification.event_count} event(s)`
                        : `Hash chain broken at ${audit.verification.broken_at}`}
                  </span>
                );
              })()}
              {audit?.verification.chain_head && (
                <span className="font-mono text-[9.5px] text-slate-400">
                  head {audit.verification.chain_head.slice(0, 16)}…
                </span>
              )}
            </div>
            {auditLoading && !audit ? (
              <div className="flex items-center gap-2 text-[12px] text-slate-400"><Loader2 size={14} className="animate-spin" /> Loading audit trail...</div>
            ) : !audit || audit.events.length === 0 ? (
              <Empty>No audit events recorded yet.</Empty>
            ) : (
              <ol className="space-y-1.5">
                {[...audit.events].reverse().map((event) => (
                  <li key={event.id} data-testid={`audit-event-${event.action}`} className="rounded-lg border border-line bg-white p-2.5">
                    <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                      <span className="font-mono text-slate-400">#{event.seq}</span>
                      <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-semibold text-indigo-700">{event.action}</span>
                      <span className="font-medium text-slate-600">{event.actor}</span>
                      <span>{when(event.created_at)}</span>
                      <span className="ml-auto font-mono text-[9px]" title={`prev ${event.prev_hash}\nevent ${event.event_hash}`}>
                        {event.event_hash.slice(0, 12)}…
                      </span>
                    </div>
                    <p className="mt-1 break-words text-[10.5px] text-slate-500">
                      <span className="text-slate-400">{event.target_type}</span> {event.target_id}
                      {Object.keys(event.detail || {}).length > 0 && (
                        <span className="ml-1 font-mono text-[9.5px] text-slate-400">
                          {JSON.stringify(event.detail)}
                        </span>
                      )}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
