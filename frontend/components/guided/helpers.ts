import { authHeaders } from "@/lib/auth";
import type { Analysis, Brief, ProjectAccessResponse, RequestRecord } from "@/lib/types";

export const STEP_TITLES: Record<number, string> = {
  1: "Describe your idea",
  2: "Review what we understood",
  3: "Answer a few questions",
  4: "Confirm your project scope",
  5: "Create your SRS document",
  6: "Prepare the development plan",
  7: "Build your application",
  8: "Preview, test and export",
};

export const STEP_SHORT_TITLES: Record<number, string> = {
  1: "Describe your idea",
  2: "Review requirements",
  3: "Answer questions",
  4: "Confirm scope",
  5: "SRS document",
  6: "Development plan",
  7: "Build application",
  8: "Preview & export",
};

export const STEP_INTRO: Record<number, string> = {
  1: "Paste the client request or describe the application you want to create.",
  2: "Here is what we understood. Check these items against your original request.",
  3: "Choose the option that best matches what you need.",
  4: "This is the agreed starting point for your project. You can edit it before approval.",
  5: "BriefReady has prepared a structured SRS from the approved project scope.",
  6: "BriefReady has organized the work needed to build the application.",
  7: "Review the build plan before creating the files.",
  8: "Open the preview, check test results and download your project files.",
};

export const PRIMARY_BTN =
  "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-violet-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-violet-300 disabled:shadow-none";
export const SECONDARY_BTN =
  "inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-violet-200 hover:bg-violet-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
export const QUIET_BTN =
  "inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-violet-700 transition hover:bg-violet-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 disabled:cursor-not-allowed disabled:opacity-40";

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export function formatDate(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function formatDateTime(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function humanize(value?: string | null): string {
  if (!value) return "";
  return String(value)
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^./, (char) => char.toUpperCase());
}

export function sentenceCase(value?: string | null): string {
  if (!value) return "";
  const text = String(value).replace(/_/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ---------------------------------------------------------------------------
// Stage persistence (browser-only convenience; the database remains the
// source of truth for every project artifact).
// ---------------------------------------------------------------------------
const STEP_PREFIX = "briefready_step_";
const DRAFT_PREFIX = "briefready_idea_draft_";

export function rememberStep(projectId: string, step: number): void {
  if (typeof window === "undefined" || !projectId) return;
  try {
    window.localStorage.setItem(`${STEP_PREFIX}${projectId}`, String(Math.min(8, Math.max(1, step))));
  } catch {
    // Storage may be unavailable; navigation still works.
  }
}

export function readRememberedStep(projectId: string): number | null {
  if (typeof window === "undefined" || !projectId) return null;
  try {
    const raw = window.localStorage.getItem(`${STEP_PREFIX}${projectId}`);
    const value = raw ? Number(raw) : NaN;
    return Number.isFinite(value) && value >= 1 && value <= 8 ? value : null;
  } catch {
    return null;
  }
}

export function saveIdeaDraft(text: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${DRAFT_PREFIX}new`, text);
  } catch {
    // ignore
  }
}

export function readIdeaDraft(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(`${DRAFT_PREFIX}new`) || "";
  } catch {
    return "";
  }
}

export function clearIdeaDraft(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(`${DRAFT_PREFIX}new`);
  } catch {
    // ignore
  }
}

/** Derive the furthest meaningful stage from real persisted project fields. */
export function deriveProjectStep(project: Record<string, any> | null | undefined): number {
  if (!project) return 1;
  if (!project.baseline_version) {
    if (project.analysis_state !== "done") return 1;
    return 2;
  }
  if (!project.srs_version) return 5;
  if (project.srs_status !== "approved") return 5;
  if ((project.prompt_group_count || 0) < 7) return 6;
  if (!project.build_count) return 7;
  return 8;
}

export function projectStageSummary(project: Record<string, any>): string {
  if (!project.baseline_version) {
    if (project.analysis_state === "done") return "Requirements analysed · scope not approved yet";
    if (project.analysis_state === "failed") return "Analysis needs a retry";
    return "Idea saved · analysis pending";
  }
  if (!project.srs_version) return `Scope baseline v${project.baseline_version} approved · SRS not created`;
  if (project.srs_status !== "approved") return `SRS v${project.srs_version} is a draft`;
  if ((project.prompt_group_count || 0) < 7) return `SRS v${project.srs_version} approved · developer instructions pending`;
  if (!project.build_count) return `SRS v${project.srs_version} approved · build not planned`;
  return `SRS v${project.srs_version} approved · ${project.build_count} build${project.build_count === 1 ? "" : "s"}`;
}

export function projectStatusTone(project: Record<string, any>): "green" | "amber" | "slate" | "red" {
  if (project.lifecycle_status === "approved") return "green";
  if (project.analysis_state === "failed") return "red";
  if (project.needs_review || project.analysis_state !== "done") return "amber";
  return "slate";
}

export function projectStatusLabel(project: Record<string, any>): string {
  if (project.lifecycle_status === "approved") return "Approved";
  if (project.analysis_state === "failed") return "Analysis failed";
  if (project.needs_review) return "Needs review";
  if (project.analysis_state !== "done") return "Analysing";
  return "In progress";
}

/** Latest persisted question answer timestamp in the analysis (used for stale checks). */
export function latestAnswerAt(analysis: Analysis | null | undefined): string {
  let latest = "";
  for (const question of analysis?.questions || []) {
    const stamp = String(question.answered_at || "");
    if (stamp && stamp > latest) latest = stamp;
  }
  return latest;
}

export function isAfter(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  const ta = new Date(a).getTime();
  const tb = new Date(b).getTime();
  return Number.isFinite(ta) && Number.isFinite(tb) && ta > tb;
}

export function hasPermission(me: { permissions?: string[] } | null | undefined, access: ProjectAccessResponse | null, action: string): boolean {
  if (!me) return false;
  if (access) {
    const entry = access.members.find((member) => member.effective_permissions?.includes("view") && member);
    void entry;
    // Project access includes every member; GuidedApp resolves the signed-in member's row.
  }
  return Boolean(me.permissions?.includes(action));
}

// ---------------------------------------------------------------------------
// Verified downloads
// ---------------------------------------------------------------------------
export interface VerifiedDownload {
  filename: string;
  size: number;
  contentType: string;
  verified: boolean;
  detail: string;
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

function looksLikePdf(bytes: Uint8Array): boolean {
  if (bytes.length < 1000) return false;
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 5));
  if (head !== "%PDF-") return false;
  const tailStart = Math.max(0, bytes.length - 2048);
  const tail = new TextDecoder("latin1").decode(bytes.slice(tailStart));
  return tail.includes("%%EOF");
}

function looksLikeZip(bytes: Uint8Array): boolean {
  if (bytes.length < 22) return false;
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04)) return false;
  const tailStart = Math.max(0, bytes.length - 65557);
  for (let i = tailStart; i <= bytes.length - 4; i += 1) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) return true;
  }
  return false;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function fetchVerifiedDownload(
  path: string,
  options: {
    method?: string;
    body?: string;
    fallbackName: string;
    kind: "pdf" | "zip" | "text" | "json";
    expectedSize?: number;
  },
): Promise<VerifiedDownload> {
  const method = (options.method || "GET").toUpperCase();
  const headers: Record<string, string> = {
    ...authHeaders(),
  };
  if (method !== "GET" && method !== "HEAD") {
    const csrf = readCookie("briefready_csrf");
    if (csrf) headers["X-CSRF-Token"] = csrf;
    headers["Content-Type"] = "application/json";
  }
  if (typeof window !== "undefined") {
    const workspaceId = window.localStorage.getItem("briefready_workspace_id") || "";
    if (workspaceId) headers["X-Workspace-Id"] = workspaceId;
  }
  const response = await fetch(path, { method, body: options.body, headers, credentials: "include", cache: "no-store" });
  if (!response.ok) {
    let message = `Download failed (${response.status})`;
    try {
      const text = await response.text();
      const parsed = JSON.parse(text);
      const detail = parsed?.detail ?? parsed;
      message = typeof detail === "string" ? detail : JSON.stringify(detail);
    } catch {
      // keep default message
    }
    throw new Error(message);
  }
  const contentType = response.headers.get("content-type") || "";
  const disposition = response.headers.get("content-disposition") || "";
  const match = disposition.match(/filename\*?=(?:UTF-8''|")?([^";]+)"?/i);
  const filename = (match?.[1] ? decodeURIComponent(match[1].replace(/"/g, "")) : "") || options.fallbackName;
  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let verified = false;
  let detail = "";
  if (options.kind === "pdf") {
    verified = contentType.toLowerCase().includes("pdf") && looksLikePdf(bytes);
    detail = verified ? "Valid PDF signature and end marker" : "Response is not a valid PDF";
  } else if (options.kind === "zip") {
    verified = looksLikeZip(bytes);
    detail = verified ? "Valid ZIP archive signature" : "Response is not a valid ZIP archive";
  } else if (options.kind === "json") {
    try {
      JSON.parse(new TextDecoder().decode(bytes));
      verified = bytes.length > 0;
      detail = verified ? "Valid JSON report" : "Report is empty";
    } catch {
      verified = false;
      detail = "Response is not valid JSON";
    }
  } else {
    verified = bytes.length > 0 && !contentType.toLowerCase().includes("application/json");
    detail = verified ? "Response received" : "Response is empty or an error payload";
  }
  if (verified && options.expectedSize !== undefined && bytes.length !== options.expectedSize) {
    verified = false;
    detail = `Byte length mismatch (expected ${options.expectedSize}, received ${bytes.length})`;
  }
  if (!verified) throw new Error(`Download verification failed: ${detail}`);
  triggerBlobDownload(new Blob([bytes], { type: contentType || "application/octet-stream" }), filename);
  return { filename, size: bytes.length, contentType, verified, detail };
}

export async function downloadSrsPdf(projectId: string, srsId: string, fallbackName: string): Promise<VerifiedDownload> {
  const base = process.env.NEXT_PUBLIC_API_URL || "";
  return fetchVerifiedDownload(`${base}/api/projects/${projectId}/srs/${srsId}/export/pdf`, {
    method: "POST",
    fallbackName,
    kind: "pdf",
  });
}

export async function downloadZipVerified(projectId: string, buildId: string, fallbackName: string, expectedSize?: number): Promise<VerifiedDownload> {
  const base = process.env.NEXT_PUBLIC_API_URL || "";
  return fetchVerifiedDownload(`${base}/api/projects/${projectId}/export/zip/download?build_id=${encodeURIComponent(buildId)}`, {
    fallbackName,
    kind: "zip",
    expectedSize,
  });
}

export async function downloadPromptsPdf(projectId: string, fallbackName: string): Promise<VerifiedDownload> {
  const base = process.env.NEXT_PUBLIC_API_URL || "";
  return fetchVerifiedDownload(`${base}/api/projects/${projectId}/prompt-groups/export/pdf`, {
    method: "POST",
    fallbackName,
    kind: "pdf",
  });
}

export function slugify(value: string): string {
  return (value || "project")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "project";
}

export function briefToMarkdown(brief: Brief | null | undefined, title: string): string {
  if (!brief) return "";
  const content = brief.content || {};
  const orderedKeys = [
    "title",
    "project_summary",
    "confirmed_scope",
    "open_decisions",
    "deliverables_checklist",
    "responsibilities",
    "clarification_questions",
    "approval_note",
    "risk_summary",
  ];
  const keys = [...orderedKeys.filter((key) => content[key]), ...Object.keys(content).filter((key) => !orderedKeys.includes(key))];
  const lines = [`# ${title}`, "", `Brief version ${brief.version} · ${brief.approved ? "Approved" : "Draft"}`, ""];
  for (const key of keys) {
    const value = String(content[key] || "").trim();
    if (!value) continue;
    if (key === "title") continue;
    lines.push(`## ${humanize(key)}`, "", value, "");
  }
  return lines.join("\n");
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to legacy copy
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function buildTestReport(payload: {
  project: { id: string; name: string; baseline_version?: number | null };
  build: Record<string, any> | null;
  run: Record<string, any>;
  srs: Record<string, any> | null;
}): Record<string, any> {
  const { project, build, run, srs } = payload;
  const testCases = run.results?.test_cases || [];
  const passed = testCases.filter((item: any) => item.status === "PASS").length;
  const failed = testCases.filter((item: any) => ["FAIL", "FAILED", "ERROR"].includes(item.status)).length;
  const manual = testCases.filter((item: any) => item.kind === "manual" || item.status === "NOT_AUTOMATED").length;
  const blocked = testCases.filter((item: any) => item.status === "BLOCKED").length;
  return {
    report: "BriefReady project test report",
    generated_at: new Date().toISOString(),
    project: { id: project.id, name: project.name, baseline_version: project.baseline_version ?? null },
    build: build ? { id: build.id, status: build.status, baseline_id: build.baseline_id, srs_id: build.srs_id, created_at: build.created_at } : null,
    srs: srs ? { id: srs.id, version: srs.version, status: srs.status } : null,
    test_run: {
      id: run.id || run.run_id,
      status: run.status,
      started_at: run.started_at,
      finished_at: run.finished_at,
      persisted_totals: { total: run.total, passed: run.passed, failed: run.failed, skipped: run.skipped },
      derived_from_rows: { passed, failed, manual_not_automated: manual, blocked },
      results: run.results,
      traceability: run.traceability,
    },
    note: "Manual and NOT_AUTOMATED requirements are not counted as passed. This report is generated from the persisted BriefReady test run.",
  };
}

export function requestDisplayTitle(record: Partial<RequestRecord> | Record<string, any> | null | undefined, fallback = "Untitled project"): string {
  if (!record) return fallback;
  const value = record as Record<string, any>;
  return String(value.request_title || value.title || value.name || fallback);
}
