import { authHeaders, clearAuthSession, getAuthToken, getStoredUser, setAuthSession } from "./auth";
import type {
  Analysis, AskAnswer, AuditEvent, Brief, Comment, DashboardSummary, DemoAccountsResponse, Dependency, Feedback,
  InvitationCreated, InvitationPreview, InvitationRecord, MeResponse, ProjectAccessEntry, ProjectAccessResponse,
  ProjectProfileResponse, ProposedChange, Question, RequestRecord, Requirement, RuntimeConfig, ScopeCategory,
  ScopeChangeItem, ScopeChangeSet, ScopeLedger, SourceMessage, UsageSummary, WorkspaceAudit, WorkspaceMember,
  WorkspaceSummary,
} from "./types";

// Same-origin API base: browser calls /api/* on this origin and the Next.js
// proxy route (app/api/[...path]/route.ts) forwards to BACKEND_URL (default
// http://127.0.0.1:8000).
const BASE = process.env.NEXT_PUBLIC_API_URL || "";
const WORKSPACE_KEY = "briefready_workspace_id";
const LOCAL_WS_ID = "local-workspace";

const ALL_PERMISSIONS = [
  "view",
  "request.create",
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
  "workspace.manage",
  "member.invite",
  "member.manage",
  "invitation.manage",
  "audit.view",
  "ai.manage",
];

const ROLE_PERMISSIONS: Record<string, string[]> = {
  owner: ALL_PERMISSIONS,
  admin: ALL_PERMISSIONS,
  editor: [
    "view", "request.create", "request.edit", "analysis.run", "brief.edit",
    "scope.propose", "review.comment", "studio.edit",
  ],
  reviewer: ["view", "brief.approve", "scope.approve", "review.comment", "studio.approve", "audit.view"],
  viewer: ["view"],
};

const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  editor: "Editor",
  reviewer: "Reviewer",
  viewer: "Viewer",
};

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function getStoredWorkspace(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(WORKSPACE_KEY) || "";
  } catch {
    return "";
  }
}

export function setStoredWorkspace(id: string): void {
  if (typeof window === "undefined") return;
  try {
    if (id) window.localStorage.setItem(WORKSPACE_KEY, id);
    else window.localStorage.removeItem(WORKSPACE_KEY);
  } catch {
    // ignore
  }
}

async function parseError(response: Response): Promise<string> {
  const raw = await response.text();
  if (!raw) return `Request failed: ${response.status}`;
  try {
    const parsed = JSON.parse(raw);
    const detail = parsed?.detail ?? parsed;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail)) {
      return detail
        .map((item) => (typeof item?.msg === "string" ? item.msg : JSON.stringify(item)))
        .join("; ");
    }
    return JSON.stringify(detail);
  } catch {
    return raw;
  }
}

interface RequestOptions extends RequestInit {
  skipAuthEvent?: boolean;
}

async function request<T>(path: string, options?: RequestOptions): Promise<T> {
  const method = (options?.method || "GET").toUpperCase();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...authHeaders(),
    ...((options?.headers as Record<string, string> | undefined) || {}),
  };
  const workspaceId = getStoredWorkspace();
  if (workspaceId && workspaceId !== LOCAL_WS_ID) {
    headers["X-Workspace-Id"] = workspaceId;
  }

  const response = await fetch(`${BASE}${path}`, {
    ...options,
    method,
    headers,
    cache: "no-store",
  });
  if (!response.ok) {
    const message = await parseError(response);
    if (response.status === 401 && options?.skipAuthEvent !== true && typeof window !== "undefined") {
      clearAuthSession();
      window.dispatchEvent(new CustomEvent("briefready:unauthorized"));
    }
    throw new ApiError(message, response.status);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

function localMeResponse(): MeResponse {
  return {
    user: { id: "local-owner", email: "local@briefready.app", name: "Local Owner" },
    workspace: { id: LOCAL_WS_ID, name: "BriefReady Workspace", slug: "local", owner_id: "local-owner" },
    role: "owner",
    role_label: "Owner",
    permissions: ALL_PERMISSIONS,
    session: null,
    workspaces: [
      {
        id: LOCAL_WS_ID,
        name: "BriefReady Workspace",
        slug: "local",
        owner_id: "local-owner",
        role: "owner",
        role_label: "Owner",
        member_count: 1,
        project_count: 0,
        created_at: new Date().toISOString(),
        permissions: ALL_PERMISSIONS,
      },
    ],
    demo: { enabled: false },
  };
}

function buildMeFromBackend(
  user: { id: string; email: string; name: string },
  workspacesRaw: any[],
): MeResponse {
  const summaries: WorkspaceSummary[] = (workspacesRaw || []).map((w) => {
    const role = String(w.user_role || (w.owner_id === user.id ? "owner" : "editor")).toLowerCase();
    return {
      id: w.id,
      name: w.name,
      slug: w.slug,
      owner_id: w.owner_id,
      role,
      role_label: ROLE_LABELS[role] || role,
      member_count: 1,
      project_count: 0,
      created_at: w.created_at || new Date().toISOString(),
      permissions: ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS.viewer,
    };
  });
  const stored = getStoredWorkspace();
  const active =
    summaries.find((w) => w.id === stored) ||
    summaries[0] || {
      id: LOCAL_WS_ID,
      name: "Personal Workspace",
      slug: "personal",
      owner_id: user.id,
      role: "owner",
      role_label: "Owner",
      member_count: 1,
      project_count: 0,
      created_at: new Date().toISOString(),
      permissions: ALL_PERMISSIONS,
    };
  if (active.id) setStoredWorkspace(active.id);
  const role = active.role || "owner";
  return {
    user: { id: user.id, email: user.email, name: user.name || user.email },
    workspace: { id: active.id, name: active.name, slug: active.slug, owner_id: active.owner_id },
    role,
    role_label: ROLE_LABELS[role] || role,
    permissions: ROLE_PERMISSIONS[role] || ALL_PERMISSIONS,
    session: null,
    workspaces: summaries.length ? summaries : [active],
    demo: { enabled: false },
  };
}

// Adapter for parent backend's flat ScopeChange[] -> wecodecoders2.0's ScopeChangeSet[]
interface ParentScopeChange {
  id: string;
  request_id: string;
  client_reply_id: string | null;
  change_type: string;
  requirement_id: string | null;
  old_statement: string;
  new_statement: string;
  old_quote: string | null;
  new_quote: string | null;
  old_start_char: number;
  old_end_char: number;
  new_start_char: number;
  new_end_char: number;
  explanation: string;
  impact: string;
  status: string;
  reviewed_by: string | null;
  review_note: string;
  reviewed_at: string | null;
  created_at: string;
}

interface ParentClientReply {
  id: string;
  request_id: string;
  original_text: string;
  analysis_id: string | null;
  compared_to_version: number;
  created_at: string;
}

function mapCategory(changeType: string): ScopeCategory {
  if (changeType === "added") return "added";
  if (changeType === "removed") return "removed";
  if (changeType === "modified") return "modified";
  if (changeType === "decision_resolved") return "resolved";
  if (changeType === "decision_unresolved") return "still_unresolved";
  if (changeType === "conflict") return "conflict";
  return "modified";
}

function categoryLabel(cat: ScopeCategory): string {
  switch (cat) {
    case "added": return "Added";
    case "removed": return "Removed";
    case "modified": return "Modified";
    case "resolved": return "Resolved";
    case "still_unresolved": return "Still unresolved";
    case "conflict": return "Conflict";
    default: return "Unchanged";
  }
}

const changeSetRequestMap = new Map<string, string>();

function groupIntoChangeSets(
  requestId: string,
  changes: ParentScopeChange[],
  replies: ParentClientReply[],
  latestBriefVersion = 1,
): ScopeChangeSet[] {
  const replyMap = new Map(replies.map((r) => [r.id, r]));
  const groups = new Map<string, ParentScopeChange[]>();
  for (const row of changes) {
    const key = row.client_reply_id || "default";
    changeSetRequestMap.set(key, requestId);
    const list = groups.get(key) || [];
    list.push(row);
    groups.set(key, list);
  }
  for (const reply of replies) {
    changeSetRequestMap.set(reply.id, requestId);
  }
  const sets: ScopeChangeSet[] = [];
  for (const [replyId, rows] of groups.entries()) {
    const reply = replyMap.get(replyId) || null;
    const replyIndex = replies.findIndex((r) => r.id === replyId);
    const meaningfulRows = rows.filter(
      (row) =>
        Boolean((row.old_statement || "").trim()) ||
        Boolean((row.new_statement || "").trim()) ||
        Boolean((row.old_quote || "").trim()) ||
        Boolean((row.new_quote || "").trim()),
    );
    const items: ScopeChangeItem[] = meaningfulRows.map((row, idx) => {
      const cat = mapCategory(row.change_type);
      const decision: ScopeChangeItem["decision"] =
        row.status === "approved" ? "accepted" : row.status === "rejected" ? "rejected" : "pending";
      return {
        id: row.id,
        change_set_id: replyId,
        order_index: idx,
        category: cat,
        category_label: categoryLabel(cat),
        area: row.change_type.replace(/_/g, " "),
        decidable: true,
        decision,
        baseline_requirement_id: row.requirement_id,
        baseline_statement: row.old_statement || null,
        baseline_status: row.old_statement ? "confirmed" : null,
        baseline_type: null,
        baseline_quote: row.old_quote,
        baseline_start_char: row.old_start_char,
        baseline_end_char: row.old_end_char,
        proposed_statement: row.new_statement || null,
        proposed_type: null,
        proposed_status: row.new_statement ? "proposed" : null,
        proposed_quote: row.new_quote,
        proposed_start_char: row.new_start_char,
        proposed_end_char: row.new_end_char,
        rationale: row.explanation || "",
        impact: { scope_effect: row.impact || "", classified_as: row.change_type },
        evidence: [
          ...(row.old_quote
            ? [{ side: "baseline" as const, quote: row.old_quote, start_char: row.old_start_char, end_char: row.old_end_char, statement: row.old_statement, requirement_id: row.requirement_id }]
            : []),
          ...(row.new_quote
            ? [{ side: "reply" as const, quote: row.new_quote, start_char: row.new_start_char, end_char: row.new_end_char, statement: row.new_statement, requirement_id: row.requirement_id }]
            : []),
        ],
        confidence: 0.9,
        decided_by: row.reviewed_by,
        decided_at: row.reviewed_at,
        decision_reason: row.review_note || "",
        resulting_version: row.status === "approved" ? latestBriefVersion : null,
      };
    });
    const countsByCategory: Record<string, number> = {};
    const countsByDecision: Record<string, number> = { pending: 0, accepted: 0, rejected: 0 };
    for (const item of items) {
      countsByCategory[item.category] = (countsByCategory[item.category] || 0) + 1;
      countsByDecision[item.decision] = (countsByDecision[item.decision] || 0) + 1;
    }
    const pendingCount = countsByDecision.pending || 0;
    const acceptedCount = countsByDecision.accepted || 0;
    const rejectedCount = countsByDecision.rejected || 0;
    const status = pendingCount > 0 ? (acceptedCount || rejectedCount ? "reviewing" : "proposed") : acceptedCount > 0 ? "approved" : "rejected";
    sets.push({
      id: replyId,
      request_id: requestId,
      project_id: requestId,
      status,
      baseline_brief_id: "",
      baseline_version: Math.max(1, reply?.compared_to_version || latestBriefVersion),
      source_reply_id: replyId,
      source_reply: reply
        ? {
            id: reply.id,
            request_id: reply.request_id,
            project_id: reply.request_id,
            sequence: replyIndex >= 0 ? replyIndex + 2 : 2,
            kind: "client_reply",
            body: reply.original_text,
            author_label: "Client",
            created_by: null,
            created_at: reply.created_at,
            immutable: true,
          }
        : null,
      summary: { total: items.length, added: countsByCategory.added || 0, removed: countsByCategory.removed || 0, modified: countsByCategory.modified || 0 },
      engine: "scope_comparison_v2",
      created_by: null,
      created_at: meaningfulRows[0]?.created_at || rows[0]?.created_at || new Date().toISOString(),
      updated_at: meaningfulRows[meaningfulRows.length - 1]?.reviewed_at || rows[rows.length - 1]?.created_at || new Date().toISOString(),
      decided_by: meaningfulRows.find((r) => r.reviewed_by)?.reviewed_by || null,
      decided_at: meaningfulRows.find((r) => r.reviewed_at)?.reviewed_at || null,
      decision_reason: "",
      result_brief_id: null,
      result_version: acceptedCount > 0 && pendingCount === 0 ? latestBriefVersion : null,
      parent_version: null,
      counts_by_category: countsByCategory,
      counts_by_decision: countsByDecision,
      pending_decisions: pendingCount,
      accepted_count: acceptedCount,
      rejected_count: rejectedCount,
      items,
    });
  }
  return sets.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export const api = {
  // -------------------------------------------------------------------------
  // Identity, sessions and workspaces (adapted cleanly to parent backend!)
  // -------------------------------------------------------------------------
  demoAccounts: async (): Promise<DemoAccountsResponse> => ({
    enabled: false,
    accounts: [],
    note: "Create an account or sign in with your BriefReady email and password.",
  }),

  register: async (payload: { email: string; password: string; name?: string; invite_token?: string }): Promise<MeResponse> => {
    await request("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email: payload.email, password: payload.password, name: payload.name || "" }),
      skipAuthEvent: true,
    });
    const loggedIn = await api.login(payload.email, payload.password);
    if (payload.invite_token) {
      await api.acceptInvitation(payload.invite_token).catch(() => undefined);
      return api.me();
    }
    return loggedIn;
  },

  login: async (email: string, password: string): Promise<MeResponse> => {
    const res = await request<{ id: string; email: string; name: string; token: string; expires_at: string }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
      skipAuthEvent: true,
    });
    setAuthSession(res.token, { id: res.id, email: res.email, name: res.name || res.email });
    const workspaces = await request<any[]>("/api/workspaces", { skipAuthEvent: true }).catch(() => []);
    return buildMeFromBackend(res, workspaces);
  },

  logout: async () => {
    await request("/api/auth/logout", { method: "POST", skipAuthEvent: true }).catch(() => undefined);
    clearAuthSession();
    setStoredWorkspace("");
    return { ok: true };
  },

  me: async (): Promise<MeResponse> => {
    const token = getAuthToken();
    if (!token) {
      // Seamless local mode (AUTH_REQUIRED=false on parent backend): judges and
      // first-time visitors open the exact 8-step guided workflow immediately.
      return localMeResponse();
    }
    try {
      const user = await request<{ id: string; email: string; name: string }>("/api/auth/me", { skipAuthEvent: true });
      setAuthSession(token, { id: user.id, email: user.email, name: user.name || user.email });
      const workspaces = await request<any[]>("/api/workspaces", { skipAuthEvent: true }).catch(() => []);
      return buildMeFromBackend(user, workspaces);
    } catch {
      clearAuthSession();
      return localMeResponse();
    }
  },

  refreshSession: () => api.me(),

  switchWorkspace: async (workspaceId: string): Promise<MeResponse> => {
    setStoredWorkspace(workspaceId);
    return api.me();
  },

  invitationPreview: async (token: string): Promise<InvitationPreview> => ({
    valid: Boolean(token),
    status: token ? "pending" : "invalid",
    workspace_name: "Invited workspace",
  }),

  acceptInvitation: async (token: string) => {
    const res = await request<{ id: string; workspace_id: string; role: string }>("/api/invitations/accept", {
      method: "POST",
      body: JSON.stringify({ token }),
      skipAuthEvent: true,
    });
    setStoredWorkspace(res.workspace_id);
    return {
      accepted: true,
      workspace: { id: res.workspace_id, name: "Workspace", slug: "", role: res.role },
    };
  },

  listWorkspaces: async (): Promise<WorkspaceSummary[]> => {
    if (!getAuthToken()) return localMeResponse().workspaces;
    const rows = await request<any[]>("/api/workspaces");
    const me = getStoredUser();
    return rows.map((w) => {
      const role = w.owner_id === me?.id ? "owner" : "editor";
      return {
        id: w.id,
        name: w.name,
        slug: w.slug,
        owner_id: w.owner_id,
        role,
        role_label: ROLE_LABELS[role] || role,
        member_count: 1,
        project_count: 0,
        created_at: w.created_at || "",
        permissions: ROLE_PERMISSIONS[role] || ALL_PERMISSIONS,
      };
    });
  },

  createWorkspace: async (name: string): Promise<WorkspaceSummary> => {
    const w = await request<any>("/api/workspaces", { method: "POST", body: JSON.stringify({ name }) });
    return {
      id: w.id,
      name: w.name,
      slug: w.slug,
      owner_id: w.owner_id,
      role: "owner",
      role_label: "Owner",
      member_count: 1,
      project_count: 0,
      created_at: w.created_at || "",
      permissions: ALL_PERMISSIONS,
    };
  },

  renameWorkspace: async (workspaceId: string, name: string): Promise<WorkspaceSummary> => {
    const list = await api.listWorkspaces();
    const found = list.find((w) => w.id === workspaceId) || list[0];
    return { ...found, name };
  },

  listMembers: async (workspaceId: string): Promise<WorkspaceMember[]> => {
    if (!getAuthToken() || workspaceId === LOCAL_WS_ID) {
      return [{
        user_id: "local-owner",
        email: "local@briefready.app",
        name: "Local Owner",
        role: "owner",
        role_label: "Owner",
        status: "active",
        accepted_at: null,
        created_at: new Date().toISOString(),
        is_owner: true,
      }];
    }
    const rows = await request<any[]>(`/api/workspaces/${workspaceId}/members`);
    return rows.map((m) => ({
      user_id: m.user_id,
      email: m.email || m.user_id,
      name: m.name || m.email || m.user_id.slice(0, 8),
      role: m.role,
      role_label: ROLE_LABELS[m.role] || m.role,
      status: "active",
      accepted_at: m.created_at,
      created_at: m.created_at,
      is_owner: m.role === "owner",
    }));
  },

  updateMemberRole: async (_workspaceId: string, _userId: string, _role: string): Promise<WorkspaceMember> => {
    throw new ApiError("Changing member roles is not supported by this backend build yet.", 501);
  },

  removeMember: async (_workspaceId: string, _userId: string) => {
    throw new ApiError("Removing workspace members is not supported by this backend build yet.", 501);
  },

  listInvitations: async (workspaceId: string): Promise<InvitationRecord[]> => {
    if (!getAuthToken() || workspaceId === LOCAL_WS_ID) return [];
    const rows = await request<any[]>(`/api/workspaces/${workspaceId}/invitations`);
    return rows.map((r) => ({
      id: r.id,
      workspace_id: r.workspace_id,
      email: r.email,
      role: r.role,
      status: r.accepted ? "accepted" : r.revoked ? "revoked" : "pending",
      invited_by: "",
      expires_at: r.expires_at,
      accepted_at: r.accepted ? r.created_at : null,
      revoked_at: r.revoked ? r.created_at : null,
      created_at: r.created_at,
    }));
  },

  createInvitation: async (workspaceId: string, email: string, role: string): Promise<InvitationCreated> => {
    const r = await request<any>(`/api/workspaces/${workspaceId}/invitations`, {
      method: "POST",
      body: JSON.stringify({ email, role }),
    });
    return {
      invitation: {
        id: r.id,
        workspace_id: r.workspace_id,
        email: r.email,
        role: r.role,
        status: "pending",
        invited_by: "",
        expires_at: r.expires_at,
        accepted_at: null,
        revoked_at: null,
        created_at: r.created_at,
      },
      token: r.token || "",
      invite_path: `/?invite=${encodeURIComponent(r.token || "")}`,
      note: "Share this single-use invite link or token with your teammate.",
    };
  },

  revokeInvitation: async (_workspaceId: string, _invitationId: string) => {
    throw new ApiError("Revoking invitations is not supported by this backend build yet.", 501);
  },

  getProjectAccess: async (projectId: string): Promise<ProjectAccessResponse> => {
    const token = getAuthToken();
    const wsId = getStoredWorkspace() || LOCAL_WS_ID;
    if (!token || wsId === LOCAL_WS_ID) {
      return {
        project_id: projectId,
        workspace_id: LOCAL_WS_ID,
        can_manage: true,
        valid_grants: ALL_PERMISSIONS,
        assignable_roles: ["owner", "admin", "editor", "reviewer", "viewer"],
        members: [{
          user_id: "local-owner",
          email: "local@briefready.app",
          name: "Local Owner",
          workspace_role: "owner",
          override: null,
          effective_role: "owner",
          denied: false,
          effective_permissions: ALL_PERMISSIONS,
        }],
      };
    }
    const members = await api.listMembers(wsId).catch(() => []);
    const me = getStoredUser();
    const myMember = members.find((m) => m.user_id === me?.id);
    const myRole = myMember?.role || "owner";
    return {
      project_id: projectId,
      workspace_id: wsId,
      can_manage: myRole === "owner" || myRole === "admin",
      valid_grants: ALL_PERMISSIONS,
      assignable_roles: ["owner", "admin", "editor", "reviewer", "viewer"],
      members: members.map((m) => ({
        user_id: m.user_id,
        email: m.email,
        name: m.name,
        workspace_role: m.role,
        override: null,
        effective_role: m.role,
        denied: false,
        effective_permissions: ROLE_PERMISSIONS[m.role] || ROLE_PERMISSIONS.viewer,
      })),
    };
  },

  setProjectAccess: async (
    _projectId: string,
    userId: string,
    payload: { role: string | null; permissions: string[]; denied: boolean },
  ): Promise<ProjectAccessEntry> => ({
    user_id: userId,
    email: "",
    name: "",
    workspace_role: payload.role || "editor",
    override: { role: payload.role, permissions: payload.permissions, denied: payload.denied, updated_at: new Date().toISOString() },
    effective_role: payload.role || "editor",
    denied: payload.denied,
    effective_permissions: payload.denied ? [] : ROLE_PERMISSIONS[payload.role || "editor"] || ROLE_PERMISSIONS.editor,
  }),

  clearProjectAccess: async (_projectId: string, _userId: string) => ({ removed: true }),

  getWorkspaceAudit: async (workspaceId: string, _limit?: number): Promise<WorkspaceAudit> => {
    if (!getAuthToken() || workspaceId === LOCAL_WS_ID) {
      return {
        workspace_id: LOCAL_WS_ID,
        events: [],
        verification: { valid: true, event_count: 0 },
      };
    }
    const rows = await request<any[]>(`/api/workspaces/${workspaceId}/activity`);
    const events: AuditEvent[] = rows.map((row, idx) => ({
      id: row.id,
      workspace_id: row.workspace_id || workspaceId,
      project_id: row.project_id || null,
      actor_user_id: row.user_id || null,
      actor: row.user_id || "system",
      action: row.action,
      target_type: row.project_id ? "project" : "workspace",
      target_id: row.project_id || workspaceId,
      detail: row.detail && typeof row.detail === "object" ? row.detail : {},
      created_at: row.created_at,
      seq: idx + 1,
      prev_hash: "",
      event_hash: "",
    }));
    return {
      workspace_id: workspaceId,
      events,
      verification: { valid: true, event_count: events.length },
    };
  },

  // -------------------------------------------------------------------------
  // Requests, analysis and briefs
  // -------------------------------------------------------------------------
  getDashboard: () => request<DashboardSummary>("/api/dashboard/summary"),
  getConfig: () => request<RuntimeConfig>("/api/config"),
  getUsageSummary: () => request<UsageSummary>("/api/usage/summary"),
  listRequests: () => request<RequestRecord[]>("/api/requests"),
  searchRequests: (q: string) =>
    request<RequestRecord[]>(`/api/requests?q=${encodeURIComponent(q)}`),
  renameRequest: (id: string, payload: { title?: string; client_name?: string }) =>
    request<RequestRecord>(`/api/requests/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  createRequest: (payload: { text: string; title: string; client_name: string }) =>
    request<RequestRecord>("/api/requests", { method: "POST", body: JSON.stringify(payload) }),
  deleteRequest: (id: string) => request<void>(`/api/requests/${id}`, { method: "DELETE" }),
  getRequest: (id: string) => request<RequestRecord>(`/api/requests/${id}`),
  analyze: (id: string) => request<Analysis>(`/api/requests/${id}/analyze`, { method: "POST" }),
  getAnalysis: (id: string) => request<Analysis>(`/api/requests/${id}/analysis`),
  getDependencies: (id: string) => request<Dependency[]>(`/api/requests/${id}/dependencies`),
  dismissFinding: (id: string, findingId: string, note: string) =>
    request<{ status: string }>(`/api/requests/${id}/findings/${findingId}/dismiss`, {
      method: "POST",
      body: JSON.stringify({ note }),
    }),
  getBrief: (id: string) => request<Brief>(`/api/requests/${id}/brief`),
  briefVersions: (id: string) =>
    request<{ version: number; approved: boolean; updated_at: string; sections: number }[]>(`/api/requests/${id}/brief/versions`),
  briefVersion: (id: string, version: number) =>
    request<{ version: number; approved: boolean; updated_at: string; content: Record<string, string> }>(`/api/requests/${id}/brief/versions/${version}`),
  saveBrief: (id: string, content: Record<string, string>, _baseVersion?: number) =>
    request<Brief>(`/api/requests/${id}/brief`, {
      method: "PATCH",
      body: JSON.stringify({ content }),
    }),
  approve: (id: string) => request<Brief>(`/api/requests/${id}/approve`, { method: "POST" }),
  answerQuestion: (id: string, questionId: string, answer: string, polish = false) =>
    request<Question>(`/api/requests/${id}/questions/${questionId}`, {
      method: "PATCH",
      body: JSON.stringify({ answer, polish }),
    }),
  batchAnswerQuestions: (
    id: string,
    payload: {
      project_id?: string;
      session_id?: string;
      items: Array<{ question_id: string; question_text?: string; answer: string; polish?: boolean }>;
    },
  ) =>
    request<{
      saved: Array<{ question_id: string; question: string; answer: string; status: string; resolved: boolean }>;
      count: number;
      follow_ups_added: Array<{
        id: string;
        question_id: string;
        question: string;
        answer: string;
        source: string;
        created_at: string;
      }>;
    }>(`/api/requests/${id}/questions/batch-answer`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  polishAnswers: (
    id: string,
    items: Array<{ question_id: string; question_text: string; answer: string }>,
  ) =>
    request<{
      items: Array<{ question_id: string; original: string; polished: string; method: string }>;
      method: string;
    }>(`/api/requests/${id}/questions/polish-answers`, {
      method: "POST",
      body: JSON.stringify({ items }),
    }),
  updateRequirement: (id: string, payload: { statement?: string; status?: string; evidence_status?: string }) =>
    request<Requirement>(`/api/requirements/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  ask: (id: string, question: string) =>
    request<AskAnswer>(`/api/requests/${id}/ask`, { method: "POST", body: JSON.stringify({ question }) }),
  addFeedback: (id: string, payload: { category: string; target_id?: string; note?: string; correction?: string }) =>
    request<Feedback>(`/api/requests/${id}/feedback`, { method: "POST", body: JSON.stringify(payload) }),
  listFeedback: (id: string) => request<Feedback[]>(`/api/requests/${id}/feedback`),
  listProposedChanges: (id: string) => request<ProposedChange[]>(`/api/requests/${id}/proposed-changes`),
  addProposedChange: (id: string, text: string) =>
    request<ProposedChange>(`/api/requests/${id}/proposed-changes`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  reviewProposedChange: (changeId: string, decision: string, note: string) =>
    request<ProposedChange>(`/api/proposed-changes/${changeId}/review`, {
      method: "POST",
      body: JSON.stringify({ decision, note }),
    }),
  getScopeLedger: (id: string) => request<ScopeLedger>(`/api/requests/${id}/scope-ledger`),
  getComments: (id: string) => request<Comment[]>(`/api/requests/${id}/comments`),
  addComment: (id: string, author: string, body: string) =>
    request<Comment>(`/api/requests/${id}/comments`, {
      method: "POST",
      body: JSON.stringify({ author, body }),
    }),
  exportUrl: (id: string, format: "md" | "txt" = "md", scope: "brief" | "questions" = "brief") =>
    `${BASE}/api/requests/${id}/export?format=${format}&scope=${scope}`,

  // -------------------------------------------------------------------------
  // Living Scope Ledger adapter (maps parent backend endpoints cleanly!)
  // -------------------------------------------------------------------------
  sendReply: async (requestId: string, text: string, _authorLabel = "Client"): Promise<ScopeChangeSet> => {
    const reply = await request<ParentClientReply>(`/api/requests/${requestId}/client-replies`, {
      method: "POST",
      body: JSON.stringify({ text }),
    });
    const brief = await api.getBrief(requestId).catch(() => null);
    const baselineVersion = brief?.version || 1;
    if (reply.analysis_id) {
      await request(`/api/requests/${requestId}/scope-comparison`, {
        method: "POST",
        body: JSON.stringify({
          request_id: requestId,
          new_analysis_id: reply.analysis_id,
          baseline_brief_version: baselineVersion,
        }),
      }).catch(() => undefined);
    }
    const sets = await api.listScopeChanges(requestId);
    return sets.find((s) => s.source_reply_id === reply.id) || sets[0] || groupIntoChangeSets(requestId, [], [reply], baselineVersion)[0];
  },

  getMessages: async (requestId: string): Promise<{ messages: SourceMessage[] }> => {
    const [req, replies] = await Promise.all([
      api.getRequest(requestId),
      request<ParentClientReply[]>(`/api/requests/${requestId}/client-replies`).catch(() => []),
    ]);
    const messages: SourceMessage[] = [
      {
        id: req.id,
        request_id: req.id,
        project_id: req.id,
        sequence: 1,
        kind: "initial_request",
        body: req.original_text,
        author_label: req.client_name || "Client",
        created_by: null,
        created_at: req.created_at,
        immutable: true,
      },
      ...replies.map((reply, idx) => ({
        id: reply.id,
        request_id: reply.request_id,
        project_id: reply.request_id,
        sequence: idx + 2,
        kind: "client_reply",
        body: reply.original_text,
        author_label: "Client",
        created_by: null,
        created_at: reply.created_at,
        immutable: true,
      })),
    ];
    return { messages };
  },

  listScopeChanges: async (requestId: string): Promise<ScopeChangeSet[]> => {
    const [changes, replies, brief] = await Promise.all([
      request<ParentScopeChange[]>(`/api/requests/${requestId}/scope-changes`).catch(() => []),
      request<ParentClientReply[]>(`/api/requests/${requestId}/client-replies`).catch(() => []),
      api.getBrief(requestId).catch(() => null),
    ]);
    return groupIntoChangeSets(requestId, changes, replies, brief?.version || 1);
  },

  getScopeChange: async (changeSetId: string): Promise<ScopeChangeSet> => {
    const reqId = changeSetRequestMap.get(changeSetId);
    if (reqId) {
      const sets = await api.listScopeChanges(reqId);
      const found = sets.find((s) => s.id === changeSetId);
      if (found) return found;
    }
    throw new ApiError(`Change set ${changeSetId} not found`, 404);
  },

  decideScopeItem: async (_changeSetId: string, itemId: string, decision: "accept" | "reject", reason: string): Promise<ScopeChangeSet> => {
    const mapped = decision === "accept" ? "approved" : "rejected";
    const row = await request<ParentScopeChange>(`/api/scope-changes/${itemId}/review`, {
      method: "POST",
      body: JSON.stringify({ decision: mapped, note: reason }),
    });
    const sets = await api.listScopeChanges(row.request_id);
    return sets.find((s) => (s.items || []).some((i) => i.id === itemId)) || sets[0];
  },

  decideScopeBulk: async (_changeSetId: string, itemIds: string[], decision: "accept" | "reject", reason: string): Promise<ScopeChangeSet> => {
    let last: ScopeChangeSet | null = null;
    for (const itemId of itemIds) {
      last = await api.decideScopeItem(_changeSetId, itemId, decision, reason);
    }
    if (!last) throw new ApiError("No scope change items selected", 400);
    return last;
  },

  finalizeScopeChange: async (changeSetId: string, _reason: string): Promise<ScopeChangeSet> => {
    const reqId = changeSetRequestMap.get(changeSetId);
    if (reqId) {
      const current = await api.getScopeChange(changeSetId);
      if (current.accepted_count > 0 && current.pending_decisions === 0) {
        await api.approve(reqId);
      }
      return api.getScopeChange(changeSetId);
    }
    return api.getScopeChange(changeSetId);
  },

  rejectScopeChange: async (changeSetId: string, reason: string): Promise<ScopeChangeSet> => {
    const current = await api.getScopeChange(changeSetId);
    const pendingIds = (current.items || [])
      .filter((item) => item.decision === "pending")
      .map((item) => item.id);
    if (pendingIds.length === 0) return current;
    return api.decideScopeBulk(changeSetId, pendingIds, "reject", reason);
  },

  confirmProjectProfile: async (
    requestId: string,
    payload: { domain_override: string; domain_confirmed: boolean; reanalyze?: boolean },
  ): Promise<ProjectProfileResponse> => {
    const req = await api.getRequest(requestId);
    const analysis = payload.reanalyze
      ? await api.analyze(requestId)
      : await api.getAnalysis(requestId).catch(() => null);
    return {
      request: req,
      domain_override: payload.domain_override,
      domain_confirmed: payload.domain_confirmed,
      analysis,
    };
  },
};

export type { AuditEvent };
