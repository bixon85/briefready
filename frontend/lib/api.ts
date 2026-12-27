import type {
  Analysis, AskAnswer, AuditEvent, Brief, Comment, DashboardSummary, DemoAccountsResponse, Dependency, Feedback,
  InvitationCreated, InvitationPreview, InvitationRecord, MeResponse, ProjectAccessEntry, ProjectAccessResponse,
  ProjectProfileResponse, ProposedChange, Question, RequestRecord, Requirement, RuntimeConfig, ScopeChangeSet,
  ScopeLedger, SourceMessage, UsageSummary, WorkspaceAudit, WorkspaceMember, WorkspaceSummary,
} from "./types";

// Same-origin API base: the browser calls /api/* on this origin and the
// Next.js route handler (app/api/[...path]/route.ts) proxies to BACKEND_URL.
// NEXT_PUBLIC_API_URL, if set, must be a relative same-origin base (e.g. "");
// never put a backend hostname, credentials or secrets in a NEXT_PUBLIC_* value.
const BASE = process.env.NEXT_PUBLIC_API_URL || "";
const WORKSPACE_KEY = "briefready_workspace_id";
const TOKEN_KEY = "briefready_token";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  editor: "Editor",
  reviewer: "Reviewer",
  viewer: "Viewer",
};

export function getStoredToken(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function setStoredToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function authHeaders(): Record<string, string> {
  const token = getStoredToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function readCookie(name: string): string {
  if (typeof document === "undefined") return "";
  const prefix = `${name}=`;
  for (const part of document.cookie.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      try {
        return decodeURIComponent(trimmed.slice(prefix.length));
      } catch {
        return trimmed.slice(prefix.length);
      }
    }
  }
  return "";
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
    // Storage can be unavailable in private modes; the backend still selects a default workspace.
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
  /** Set to false on auth endpoints so a 401 does not trigger the global sign-in screen event. */
  skipAuthEvent?: boolean;
}

async function request<T>(path: string, options?: RequestOptions): Promise<T> {
  const method = (options?.method || "GET").toUpperCase();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((options?.headers as Record<string, string> | undefined) || {}),
  };
  if (!SAFE_METHODS.has(method)) {
    const csrf = readCookie("briefready_csrf");
    if (csrf) headers["X-CSRF-Token"] = csrf;
  }
  const workspaceId = getStoredWorkspace();
  if (workspaceId) headers["X-Workspace-Id"] = workspaceId;
  const token = getStoredToken();
  if (token && !headers["Authorization"]) headers["Authorization"] = `Bearer ${token}`;

  const response = await fetch(`${BASE}${path}`, {
    ...options,
    method,
    headers,
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) {
    const message = await parseError(response);
    if (
      response.status === 401 &&
      options?.skipAuthEvent !== true &&
      typeof window !== "undefined"
    ) {
      window.dispatchEvent(new CustomEvent("briefready:unauthorized"));
    }
    throw new ApiError(message, response.status);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

const workspacePath = (base: string) => {
  const id = getStoredWorkspace();
  return id ? `${base}${base.includes("?") ? "&" : "?"}workspace_id=${encodeURIComponent(id)}` : base;
};

export const api = {
  // -------------------------------------------------------------------------
  // Identity, sessions and workspaces (mapped onto wecodecoders Bearer auth)
  // -------------------------------------------------------------------------
  demoAccounts: () => request<DemoAccountsResponse>("/api/auth/demo-accounts", { skipAuthEvent: true }),
  register: async (payload: { email: string; password: string; name?: string; invite_token?: string }) => {
    setStoredWorkspace("");
    setStoredToken("");
    await request<{ id: string; email: string; name: string; created_at: string }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email: payload.email, password: payload.password, name: payload.name || "" }),
      skipAuthEvent: true,
    });
    const loginRes = await request<{ id: string; email: string; name: string; token: string; expires_at: string }>(
      "/api/auth/login",
      {
        method: "POST",
        body: JSON.stringify({ email: payload.email, password: payload.password }),
        skipAuthEvent: true,
      },
    );
    if (loginRes?.token) setStoredToken(loginRes.token);
    if (payload.invite_token) {
      await request(`/api/auth/invitations/${encodeURIComponent(payload.invite_token)}/accept`, {
        method: "POST",
        skipAuthEvent: true,
      }).catch(() => undefined);
    }
    const me = await request<MeResponse>("/api/auth/me-full", { skipAuthEvent: true });
    if (me?.workspace?.id) setStoredWorkspace(me.workspace.id);
    return me;
  },
  login: async (email: string, password: string) => {
    setStoredWorkspace("");
    setStoredToken("");
    const loginRes = await request<{ id: string; email: string; name: string; token: string; expires_at: string }>(
      "/api/auth/login",
      {
        method: "POST",
        body: JSON.stringify({ email, password }),
        skipAuthEvent: true,
      },
    );
    if (loginRes?.token) setStoredToken(loginRes.token);
    const me = await request<MeResponse>("/api/auth/me-full", { skipAuthEvent: true });
    if (me?.workspace?.id) setStoredWorkspace(me.workspace.id);
    return me;
  },
  logout: async () => {
    try {
      await request<{ status?: string; ok?: boolean }>("/api/auth/logout", { method: "POST", skipAuthEvent: true });
    } finally {
      setStoredToken("");
      setStoredWorkspace("");
    }
    return { ok: true };
  },
  me: async (): Promise<MeResponse> => {
    try {
      const me = await request<MeResponse>("/api/auth/me-full", { skipAuthEvent: true });
      if (me?.workspace?.id) setStoredWorkspace(me.workspace.id);
      return me;
    } catch (err) {
      if (err instanceof ApiError && err.status === 403 && getStoredWorkspace()) {
        setStoredWorkspace("");
        const me = await request<MeResponse>("/api/auth/me-full", { skipAuthEvent: true });
        if (me?.workspace?.id) setStoredWorkspace(me.workspace.id);
        return me;
      }
      if (err instanceof ApiError && err.status === 401) {
        setStoredToken("");
      }
      throw err;
    }
  },
  refreshSession: async () => {
    const res = await request<MeResponse & { token?: string }>("/api/auth/refresh", { method: "POST" });
    if (res?.token) setStoredToken(res.token);
    return res;
  },
  switchWorkspace: async (workspaceId: string): Promise<MeResponse> => {
    setStoredWorkspace(workspaceId);
    return request<MeResponse>("/api/auth/me-full", { skipAuthEvent: true });
  },
  invitationPreview: (token: string) =>
    request<InvitationPreview>(`/api/auth/invitations/${encodeURIComponent(token)}`, { skipAuthEvent: true }),
  acceptInvitation: (token: string) =>
    request<{ accepted: boolean; workspace: { id: string; name: string; slug: string; role: string } }>(
      `/api/auth/invitations/${encodeURIComponent(token)}/accept`,
      { method: "POST", skipAuthEvent: true },
    ),
  listWorkspaces: async (): Promise<WorkspaceSummary[]> => {
    const me = await request<MeResponse>("/api/auth/me-full", { skipAuthEvent: true });
    return me.workspaces || [];
  },
  createWorkspace: async (name: string): Promise<WorkspaceSummary> => {
    const created = await request<{ id: string }>("/api/workspaces", { method: "POST", body: JSON.stringify({ name }) });
    return request<WorkspaceSummary>(`/api/workspaces/${created.id}`);
  },
  renameWorkspace: (workspaceId: string, name: string) =>
    request<WorkspaceSummary>(`/api/workspaces/${workspaceId}`, { method: "PATCH", body: JSON.stringify({ name }) }),
  listMembers: async (workspaceId: string): Promise<WorkspaceMember[]> => {
    const rows = await request<any[]>(`/api/workspaces/${workspaceId}/members`);
    return (rows || []).map((row) => ({
      user_id: row.user_id,
      email: row.email || "",
      name: row.name || (row.email ? String(row.email).split("@")[0] : ""),
      role: row.role || "viewer",
      role_label: row.role_label || ROLE_LABELS[row.role] || String(row.role || "Viewer"),
      status: row.status || "active",
      accepted_at: row.accepted_at || row.created_at || null,
      created_at: row.created_at || "",
      is_owner: Boolean(row.is_owner ?? row.role === "owner"),
    }));
  },
  updateMemberRole: (workspaceId: string, userId: string, role: string) =>
    request<WorkspaceMember>(`/api/workspaces/${workspaceId}/members/${userId}`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    }),
  removeMember: (workspaceId: string, userId: string) =>
    request<{ removed?: boolean }>(`/api/workspaces/${workspaceId}/members/${userId}`, { method: "DELETE" }),
  listInvitations: async (workspaceId: string): Promise<InvitationRecord[]> => {
    const rows = await request<any[]>(`/api/workspaces/${workspaceId}/invitations`);
    return (rows || []).map((row) => {
      const status = row.status || (row.revoked ? "revoked" : row.accepted ? "accepted" : "pending");
      return {
        id: row.id,
        workspace_id: row.workspace_id,
        email: row.email,
        role: row.role,
        status,
        invited_by: row.invited_by || "",
        expires_at: row.expires_at || "",
        accepted_at: row.accepted_at || null,
        revoked_at: row.revoked ? (row.revoked_at || row.expires_at || "") : null,
        created_at: row.created_at || "",
      };
    });
  },
  createInvitation: async (workspaceId: string, email: string, role: string): Promise<InvitationCreated> => {
    const row = await request<any>(`/api/workspaces/${workspaceId}/invitations`, {
      method: "POST",
      body: JSON.stringify({ email, role }),
    });
    if (row?.invitation) return row as InvitationCreated;
    const token = String(row?.token || "");
    const status = row?.revoked ? "revoked" : row?.accepted ? "accepted" : "pending";
    return {
      invitation: {
        id: row.id,
        workspace_id: row.workspace_id,
        email: row.email,
        role: row.role,
        status,
        invited_by: row.invited_by || "",
        expires_at: row.expires_at || "",
        accepted_at: null,
        revoked_at: null,
        created_at: row.created_at || "",
      },
      token,
      invite_path: `/?invite=${encodeURIComponent(token)}`,
      note: "Share this link once with the invited collaborator. It expires in 7 days.",
    };
  },
  revokeInvitation: (workspaceId: string, invitationId: string) =>
    request<{ revoked?: boolean }>(`/api/workspaces/${workspaceId}/invitations/${invitationId}/revoke`, {
      method: "POST",
    }),
  getProjectAccess: (projectId: string) =>
    request<ProjectAccessResponse>(`/api/projects/${projectId}/access`),
  setProjectAccess: (
    projectId: string,
    userId: string,
    payload: { role: string | null; permissions: string[]; denied: boolean },
  ) =>
    request<ProjectAccessEntry>(`/api/projects/${projectId}/access/${userId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  clearProjectAccess: (projectId: string, userId: string) =>
    request<{ removed: boolean }>(`/api/projects/${projectId}/access/${userId}`, { method: "DELETE" }),
  getWorkspaceAudit: (workspaceId: string, limit = 150, projectId?: string) =>
    request<WorkspaceAudit>(
      `/api/workspaces/${workspaceId}/audit?limit=${limit}${projectId ? `&project_id=${encodeURIComponent(projectId)}` : ""}`,
    ),

  // -------------------------------------------------------------------------
  // Requests, analysis and briefs (Round 2 workflow, unchanged behaviour)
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
  saveBrief: (id: string, content: Record<string, string>, baseVersion?: number) =>
    request<Brief>(`/api/requests/${id}/brief`, {
      method: "PATCH",
      // Optimistic concurrency: the API rejects with 409 when another editor
      // already created a newer version, so edits are never silently lost.
      body: JSON.stringify(baseVersion === undefined ? { content } : { content, base_version: baseVersion }),
    }),
  approve: (id: string) => request<Brief>(`/api/requests/${id}/approve`, { method: "POST" }),
  answerQuestion: (id: string, questionId: string, answer: string) =>
    request<Question>(`/api/requests/${id}/questions/${questionId}`, {
      method: "PATCH",
      body: JSON.stringify({ answer }),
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
    `${BASE}${workspacePath(`/api/requests/${id}/export?format=${format}&scope=${scope}`)}`,

  // -------------------------------------------------------------------------
  // Living Scope Ledger + language/domain profile (Round 3)
  // -------------------------------------------------------------------------
  sendReply: (requestId: string, text: string, authorLabel = "Client") =>
    request<ScopeChangeSet>(`/api/requests/${requestId}/replies`, {
      method: "POST",
      body: JSON.stringify({ text, author_label: authorLabel }),
    }),
  getMessages: (requestId: string) =>
    request<{ messages: SourceMessage[] }>(`/api/requests/${requestId}/messages`),
  listScopeChanges: (requestId: string) =>
    request<ScopeChangeSet[]>(`/api/requests/${requestId}/scope-change-sets`),
  // Original wecodecoders question-loop endpoints (preserved)
  startQuestionLoop: (requestId: string, analysisId?: string) =>
    request<Record<string, any>>(`/api/requests/${requestId}/question-loop/start`, {
      method: "POST",
      body: JSON.stringify({ analysis_id: analysisId || null }),
    }),
  getNextLoopQuestions: (requestId: string) =>
    request<Record<string, any>>(`/api/requests/${requestId}/question-loop/next`),
  submitLoopAnswer: (requestId: string, questionId: string, answer: string) =>
    request<Record<string, any>>(`/api/requests/${requestId}/question-loop/answer`, {
      method: "POST",
      body: JSON.stringify({ question_id: questionId, answer }),
    }),
  getLoopStatus: (requestId: string) =>
    request<Record<string, any>>(`/api/requests/${requestId}/question-loop/status`),
  getLoopSrsData: (requestId: string) =>
    request<Record<string, any>>(`/api/requests/${requestId}/question-loop/srs-data`),
  stopQuestionLoop: (requestId: string, reason = "Stopped by user") =>
    request<Record<string, any>>(`/api/requests/${requestId}/question-loop/stop`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  getScopeChange: (changeSetId: string) =>
    request<ScopeChangeSet>(`/api/scope-changes/${changeSetId}`),
  decideScopeItem: (changeSetId: string, itemId: string, decision: "accept" | "reject", reason: string) =>
    request<ScopeChangeSet>(`/api/scope-changes/${changeSetId}/items/${itemId}/decision`, {
      method: "POST",
      body: JSON.stringify({ decision, reason }),
    }),
  decideScopeBulk: (changeSetId: string, itemIds: string[], decision: "accept" | "reject", reason: string) =>
    request<ScopeChangeSet>(`/api/scope-changes/${changeSetId}/decide`, {
      method: "POST",
      body: JSON.stringify({ item_ids: itemIds, decision, reason }),
    }),
  finalizeScopeChange: (changeSetId: string, reason: string) =>
    request<ScopeChangeSet>(`/api/scope-changes/${changeSetId}/finalize`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  rejectScopeChange: (changeSetId: string, reason: string) =>
    request<ScopeChangeSet>(`/api/scope-changes/${changeSetId}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  confirmProjectProfile: (
    requestId: string,
    payload: { domain_override: string; domain_confirmed: boolean; reanalyze?: boolean },
  ) =>
    request<ProjectProfileResponse>(`/api/requests/${requestId}/project-profile`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
};

export type { AuditEvent };
