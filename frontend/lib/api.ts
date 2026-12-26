import type {
  Analysis, AskAnswer, Brief, ClientReply, Comment, DashboardSummary, Dependency, Feedback, ProposedChange, Question, RequestRecord,
  Requirement, RuntimeConfig, ScopeChange, ScopeComparison, ScopeLedger, UsageSummary,
} from "./types";

const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options?.headers || {}) },
    cache: "no-store",
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(detail || `Request failed: ${response.status}`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const api = {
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
  saveBrief: (id: string, content: Record<string, string>) =>
    request<Brief>(`/api/requests/${id}/brief`, { method: "PATCH", body: JSON.stringify({ content }) }),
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
  addClientReply: (id: string, text: string) =>
    request<ClientReply>(`/api/requests/${id}/client-replies`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  listClientReplies: (id: string) => request<ClientReply[]>(`/api/requests/${id}/client-replies`),
  createScopeComparison: (id: string, payload: { new_analysis_id: string; baseline_brief_version: number }) =>
    request<ScopeComparison>(`/api/requests/${id}/scope-comparison`, {
      method: "POST",
      body: JSON.stringify({ request_id: id, ...payload }),
    }),
  listScopeChanges: (id: string) => request<ScopeChange[]>(`/api/requests/${id}/scope-changes`),
  reviewScopeChange: (changeId: string, decision: string, note: string) =>
    request<ScopeChange>(`/api/scope-changes/${changeId}/review`, {
      method: "POST",
      body: JSON.stringify({ decision, note }),
    }),
  getComments: (id: string) => request<Comment[]>(`/api/requests/${id}/comments`),
  addComment: (id: string, author: string, body: string) =>
    request<Comment>(`/api/requests/${id}/comments`, {
      method: "POST",
      body: JSON.stringify({ author, body }),
    }),
  exportUrl: (id: string, format: "md" | "txt" = "md", scope: "brief" | "questions" = "brief") =>
    `${BASE}/api/requests/${id}/export?format=${format}&scope=${scope}`,
};
