// Same-origin API base via the Next.js /api proxy (see app/api/[...path]/route.ts).
const BASE = process.env.NEXT_PUBLIC_API_URL || "";

function csrfHeaders(method: string): Record<string, string> {
  const headers: Record<string, string> = {};
  if (typeof document === "undefined") return headers;
  if (["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())) return headers;
  const match = document.cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith("briefready_csrf="));
  if (match) headers["X-CSRF-Token"] = decodeURIComponent(match.slice("briefready_csrf=".length));
  return headers;
}

function authFetch(path: string, options?: RequestInit): Promise<Response> {
  const method = (options?.method || "GET").toUpperCase();
  const workspaceId = typeof window !== "undefined" ? window.localStorage.getItem("briefready_workspace_id") || "" : "";
  const token = typeof window !== "undefined" ? window.localStorage.getItem("briefready_token") || "" : "";
  return fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(workspaceId ? { "X-Workspace-Id": workspaceId } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...csrfHeaders(method),
      ...(options?.headers || {}),
    },
    credentials: "include",
    cache: "no-store",
  });
}

export type AnyRecord = Record<string, any>;

async function errorMessage(response: Response): Promise<string> {
  const raw = await response.text();
  if (!raw) return `Request failed: ${response.status}`;
  try {
    const parsed = JSON.parse(raw);
    const detail = parsed?.detail ?? parsed;
    return typeof detail === "string" ? detail : JSON.stringify(detail);
  } catch {
    return raw;
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await authFetch(path, options);
  if (!response.ok) {
    if (response.status === 401 && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("briefready:unauthorized"));
    }
    throw new Error(await errorMessage(response));
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

async function download(path: string, options: RequestInit | undefined, fallbackName: string): Promise<void> {
  const response = await authFetch(path, options);
  if (!response.ok) throw new Error(await errorMessage(response));
  const disposition = response.headers.get("content-disposition") || "";
  const match = disposition.match(/filename="?([^";]+)"?/i);
  const filename = match?.[1] || fallbackName;
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

const post = (body: AnyRecord = {}) => ({ method: "POST", body: JSON.stringify(body) });
const patch = (body: AnyRecord) => ({ method: "PATCH", body: JSON.stringify(body) });

export const studioApi = {
  listProjects: () => request<AnyRecord[]>("/api/projects"),
  getSummary: () => request<AnyRecord>("/api/studio/summary"),
  getProject: (projectId: string) => request<AnyRecord>(`/api/projects/${projectId}`),

  listSessions: (projectId: string) => request<AnyRecord[]>(`/api/projects/${projectId}/planning-sessions`),
  createSession: (projectId: string) => request<AnyRecord>(`/api/projects/${projectId}/planning-sessions`, post({})),
  postPlanMessage: (projectId: string, sessionId: string, content: string) =>
    request<AnyRecord>(`/api/projects/${projectId}/planning-sessions/${sessionId}/messages`, post({ content })),
  postPlanAnswer: (projectId: string, sessionId: string, payload: AnyRecord) =>
    request<AnyRecord>(`/api/projects/${projectId}/planning-sessions/${sessionId}/answers`, post(payload)),
  generatePlan: (projectId: string, sessionId: string) =>
    request<AnyRecord>(`/api/projects/${projectId}/planning-sessions/${sessionId}/plan`, post({})),
  stopPlanSession: (projectId: string, sessionId: string) =>
    request<AnyRecord>(`/api/projects/${projectId}/planning-sessions/${sessionId}/stop`, post({})),
  approvePlan: (projectId: string, sessionId: string, approvedBy: string) =>
    request<AnyRecord>(`/api/projects/${projectId}/planning-sessions/${sessionId}/approve`, post({ approved_by: approvedBy })),

  listSrs: (projectId: string) => request<AnyRecord[]>(`/api/projects/${projectId}/srs`),
  generateSrs: (projectId: string) => request<AnyRecord>(`/api/projects/${projectId}/srs/generate`, post({})),
  patchSrs: (projectId: string, srsId: string, payload: AnyRecord) =>
    request<AnyRecord>(`/api/projects/${projectId}/srs/${srsId}`, patch(payload)),
  approveSrs: (projectId: string, srsId: string) =>
    request<AnyRecord>(`/api/projects/${projectId}/srs/${srsId}/approve`, post({})),
  downloadSrsPdf: (projectId: string, srsId: string, filename: string) =>
    download(`/api/projects/${projectId}/srs/${srsId}/export/pdf`, { method: "POST" }, filename),
  srsTraceability: (projectId: string, srsId: string) =>
    request<AnyRecord>(`/api/projects/${projectId}/srs/${srsId}/traceability`),

  listPrompts: (projectId: string, includeHistory = false) =>
    request<AnyRecord[]>(`/api/projects/${projectId}/prompt-groups${includeHistory ? "?include_history=true" : ""}`),
  generatePrompts: (projectId: string, srsId?: string) =>
    request<AnyRecord[]>(`/api/projects/${projectId}/prompt-groups/generate`, post({ srs_id: srsId || null })),
  patchPrompt: (projectId: string, groupId: string, payload: AnyRecord) =>
    request<AnyRecord>(`/api/projects/${projectId}/prompt-groups/${groupId}`, patch(payload)),
  approvePrompt: (projectId: string, groupId: string) =>
    request<AnyRecord>(`/api/projects/${projectId}/prompt-groups/${groupId}/approve`, post({})),
  regeneratePrompt: (projectId: string, groupId: string) =>
    request<AnyRecord>(`/api/projects/${projectId}/prompt-groups/${groupId}/regenerate`, post({})),
  downloadPromptsPdf: (projectId: string, filename: string) =>
    download(`/api/projects/${projectId}/prompt-groups/export/pdf`, { method: "POST" }, filename),

  listBuilds: (projectId: string) => request<AnyRecord[]>(`/api/projects/${projectId}/builds`),
  planBuild: (projectId: string) => request<AnyRecord>(`/api/projects/${projectId}/builds/plan`, post({})),
  approveBuildPlan: (projectId: string, buildId: string) =>
    request<AnyRecord>(`/api/projects/${projectId}/builds/approve-plan`, post({ build_id: buildId })),
  startBuild: (projectId: string, buildId: string) =>
    request<AnyRecord>(`/api/projects/${projectId}/builds`, post({ build_id: buildId })),
  getBuild: (projectId: string, buildId: string) =>
    request<AnyRecord>(`/api/projects/${projectId}/builds/${buildId}`),
  cancelBuild: (projectId: string, buildId: string) =>
    request<AnyRecord>(`/api/projects/${projectId}/builds/${buildId}/cancel`, post({})),
  retryBuild: (projectId: string, buildId: string) =>
    request<AnyRecord>(`/api/projects/${projectId}/builds/${buildId}/retry`, post({})),
  getBuildEvents: (projectId: string, buildId: string, after = 0) =>
    request<AnyRecord>(`/api/projects/${projectId}/builds/${buildId}/events?after=${after}`),

  listFiles: (projectId: string) => request<AnyRecord[]>(`/api/projects/${projectId}/files`),
  getFile: (projectId: string, fileId: string) =>
    request<AnyRecord>(`/api/projects/${projectId}/files/${fileId}`),
  patchFile: (projectId: string, fileId: string, content: string, note = "Manual edit") =>
    request<AnyRecord>(`/api/projects/${projectId}/files/${fileId}`, patch({ content, note })),
  fileVersions: (projectId: string, fileId: string) =>
    request<AnyRecord[]>(`/api/projects/${projectId}/files/${fileId}/versions`),
  fileVersion: (projectId: string, fileId: string, version: number) =>
    request<AnyRecord>(`/api/projects/${projectId}/files/${fileId}/versions/${version}`),
  restoreFile: (projectId: string, fileId: string, version: number) =>
    request<AnyRecord>(`/api/projects/${projectId}/files/${fileId}/restore`, post({ version })),
  chatEdit: (projectId: string, buildId: string, instruction: string) =>
    request<AnyRecord>(`/api/projects/${projectId}/builds/${buildId}/chat`, post({ instruction })),

  startPreview: (projectId: string, buildId: string) =>
    request<AnyRecord>(`/api/projects/${projectId}/preview/start`, post({ build_id: buildId })),
  previewStatus: (projectId: string) => request<AnyRecord>(`/api/projects/${projectId}/preview/status`),
  stopPreview: (projectId: string) => request<AnyRecord>(`/api/projects/${projectId}/preview/stop`, post({})),

  listTests: (projectId: string) => request<AnyRecord[]>(`/api/projects/${projectId}/tests`),
  runTests: (projectId: string, buildId?: string) =>
    request<AnyRecord>(`/api/projects/${projectId}/tests/run`, post({ build_id: buildId || null })),
  getTest: (projectId: string, runId: string) =>
    request<AnyRecord>(`/api/projects/${projectId}/tests/${runId}`),

  exportZip: (projectId: string, buildId: string) =>
    request<AnyRecord>(`/api/projects/${projectId}/export/zip`, post({ build_id: buildId })),
  downloadZip: (projectId: string, buildId: string, filename: string) =>
    download(`/api/projects/${projectId}/export/zip/download?build_id=${encodeURIComponent(buildId)}`, undefined, filename),
  deploy: (projectId: string, payload: AnyRecord) =>
    request<AnyRecord>(`/api/projects/${projectId}/deploy`, post(payload)),
  listDeployments: (projectId: string) => request<AnyRecord[]>(`/api/projects/${projectId}/deployments`),

  getProviders: () => request<AnyRecord>("/api/ai/providers"),
  testProvider: (provider: string, mode: string) =>
    request<AnyRecord>(`/api/ai/providers/${provider}/test`, post({ mode })),
  providerModels: (provider: string) => request<AnyRecord>(`/api/ai/providers/${provider}/models`),
  saveCredential: (provider: string, apiKey: string, validate = false) =>
    request<AnyRecord>(`/api/ai/providers/${provider}/credentials`, post({ api_key: apiKey, validate })),
  deleteCredential: (provider: string) =>
    request<AnyRecord>(`/api/ai/providers/${provider}/credentials`, { method: "DELETE" }),
  patchAiSettings: (payload: AnyRecord) => request<AnyRecord>("/api/ai/settings", patch(payload)),
};
