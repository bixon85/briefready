"use client";

import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import {
  ArrowRight,
  CheckCircle2,
  Clock3,
  FileText,
  Loader2,
  Plus,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import type { DashboardSummary, RequestRecord, UsageSummary } from "@/lib/types";

function StatCard({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: number | string;
  hint?: string;
  icon: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-[10.5px] font-semibold uppercase tracking-wide text-slate-400 xl:text-[10px] xl:tracking-normal min-[1400px]:text-[10.5px] min-[1400px]:tracking-wide">{label}</span>
        <span className="shrink-0 text-slate-400 xl:hidden min-[1400px]:block">{icon}</span>
      </div>
      <p className="mt-2 text-[26px] font-bold leading-none tracking-tight text-ink">{value}</p>
      {hint && <p className="mt-1.5 text-[11px] text-slate-400">{hint}</p>}
    </div>
  );
}

function statusLabel(record: RequestRecord): { text: string; tone: string } {
  if (record.status === "approved") return { text: "Approved", tone: "bg-emerald-50 text-emerald-700" };
  if (record.analysis_state === "failed") return { text: "Failed", tone: "bg-rose-50 text-rose-700" };
  if (record.analysis_state === "pending") return { text: "Pending", tone: "bg-slate-100 text-slate-500" };
  if (record.needs_review) return { text: "Needs review", tone: "bg-amber-50 text-amber-700" };
  return { text: "Draft", tone: "bg-slate-100 text-slate-500" };
}

export function Dashboard({
  summary,
  loading,
  error,
  onNew,
  onOpen,
  onViewAll,
}: {
  summary: DashboardSummary | null;
  loading: boolean;
  error: string;
  onNew: () => void;
  onOpen: (id: string) => void;
  onViewAll: () => void;
}) {
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  useEffect(() => {
    let alive = true;
    api
      .getUsageSummary()
      .then((data) => {
        if (alive) setUsage(data);
      })
      .catch(() => {
        if (alive) setUsage(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  if (loading && !summary) {
    return (
      <div className="flex h-full items-center justify-center text-slate-400">
        <Loader2 size={20} className="mr-2 animate-spin" /> Loading workspace...
      </div>
    );
  }
  if (error && !summary) {
    return (
      <div role="alert" className="m-6 rounded-lg bg-rose-50 p-3 text-[12px] text-rose-700">
        {error}
      </div>
    );
  }
  if (!summary) return null;

  const isEmpty = summary.total_requests === 0;

  return (
    <div className="thin-scroll flex-1 overflow-y-auto p-7">
      <div className="mx-auto max-w-[900px]">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-[24px] font-bold tracking-tight text-ink">Workspace overview</h1>
            <p className="mt-1 text-[12px] text-slate-400">
              Live counts from your saved requests. Nothing on this page is hardcoded.
            </p>
          </div>
          <button
            onClick={onNew}
            className="flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 text-[12px] font-semibold text-white shadow-sm transition hover:brightness-105"
          >
            <Plus size={14} /> New request
          </button>
        </div>

        {isEmpty ? (
          <div className="rounded-card border border-line bg-white p-10 text-center shadow-card">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              <Sparkles size={22} />
            </span>
            <h2 className="mt-4 text-[17px] font-bold text-ink">Your workspace is ready</h2>
            <p className="mx-auto mt-1.5 max-w-[420px] text-[12.5px] leading-relaxed text-slate-500">
              Create your first request to begin. Paste a client message and BriefReady will extract
              evidence-backed requirements, risks and clarification questions.
            </p>
            <button
              onClick={onNew}
              className="mx-auto mt-5 flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-[12px] font-semibold text-white transition hover:bg-indigo-700"
            >
              <Plus size={14} /> Create first request
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard
                label="All requests"
                value={summary.total_requests}
                hint={`${summary.analyzed_requests} analysed · ${summary.pending_requests} pending`}
                icon={<FileText size={16} />}
              />
              <StatCard
                label="Needs review"
                value={summary.needs_review_requests}
                hint="Analysed but not yet approved"
                icon={<ShieldAlert size={16} />}
              />
              <StatCard
                label="Approved"
                value={summary.approved_requests}
                hint="Brief approved by a human"
                icon={<CheckCircle2 size={16} />}
              />
              <StatCard
                label="Requirements"
                value={summary.total_requirements}
                hint={`${summary.confirmed_requirements} confirmed · ${summary.unclear_requirements} unclear · ${summary.missing_requirements} missing`}
                icon={<Clock3 size={16} />}
              />
            </div>

            {usage && (
              <div className="mt-6 rounded-card border border-line bg-white p-5 shadow-card">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-[13px] font-bold text-ink">AI usage</h2>
                  <span className="text-[10.5px] text-slate-400">
                    {usage.cost_note}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Calls</p>
                    <p className="mt-1 text-[20px] font-bold leading-none text-ink">{usage.calls}</p>
                    <p className="mt-1 text-[10.5px] text-slate-400">{usage.failed_calls} failed · {usage.retry_count} retries</p>
                  </div>
                  <div>
                    <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Total tokens</p>
                    <p className="mt-1 text-[20px] font-bold leading-none text-ink">{usage.total_tokens.toLocaleString()}</p>
                    <p className="mt-1 text-[10.5px] text-slate-400">{usage.input_tokens.toLocaleString()} in · {usage.output_tokens.toLocaleString()} out</p>
                  </div>
                  <div>
                    <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Avg latency</p>
                    <p className="mt-1 text-[20px] font-bold leading-none text-ink">
                      {usage.calls ? `${(usage.average_latency_ms / 1000).toFixed(1)}s` : "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Est. cost</p>
                    <p className="mt-1 text-[20px] font-bold leading-none text-ink">
                      {usage.average_estimated_cost == null
                        ? "—"
                        : `${usage.currency === "USD" ? "$" : ""}${usage.average_estimated_cost.toFixed(4)}`}
                    </p>
                    <p className="mt-1 text-[10.5px] text-slate-400">
                      {usage.average_estimated_cost == null ? "Not priced" : "Per call"}
                    </p>
                  </div>
                </div>
                {usage.by_provider_model.length > 0 && (
                  <div className="mt-3 space-y-1 border-t border-line pt-3">
                    {usage.by_provider_model.map((row) => (
                      <p key={`${row.provider}-${row.model}`} className="text-[11px] text-slate-500">
                        {row.provider} / {row.model}: {row.calls} calls · {row.total_tokens.toLocaleString()} tokens
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}

            {usage && (
              <div className="mt-6 rounded-card border border-line bg-white p-5 shadow-card">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-[13px] font-bold text-ink">AI usage</h2>
                  <span className="text-[10.5px] text-slate-400">
                    {usage.cost_note}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Calls</p>
                    <p className="mt-1 text-[20px] font-bold leading-none text-ink">{usage.calls}</p>
                    <p className="mt-1 text-[10.5px] text-slate-400">{usage.failed_calls} failed · {usage.retry_count} retries</p>
                  </div>
                  <div>
                    <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Total tokens</p>
                    <p className="mt-1 text-[20px] font-bold leading-none text-ink">{usage.total_tokens.toLocaleString()}</p>
                    <p className="mt-1 text-[10.5px] text-slate-400">{usage.input_tokens.toLocaleString()} in · {usage.output_tokens.toLocaleString()} out</p>
                  </div>
                  <div>
                    <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Avg latency</p>
                    <p className="mt-1 text-[20px] font-bold leading-none text-ink">
                      {usage.calls ? `${(usage.average_latency_ms / 1000).toFixed(1)}s` : "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Est. cost</p>
                    <p className="mt-1 text-[20px] font-bold leading-none text-ink">
                      {usage.average_estimated_cost == null
                        ? "—"
                        : `${usage.currency === "USD" ? "$" : ""}${usage.average_estimated_cost.toFixed(4)}`}
                    </p>
                    <p className="mt-1 text-[10.5px] text-slate-400">
                      {usage.average_estimated_cost == null ? "Not priced" : "Per call"}
                    </p>
                  </div>
                </div>
                {usage.by_provider_model.length > 0 && (
                  <div className="mt-3 space-y-1 border-t border-line pt-3">
                    {usage.by_provider_model.map((row) => (
                      <p key={`${row.provider}-${row.model}`} className="text-[11px] text-slate-500">
                        {row.provider} / {row.model}: {row.calls} calls · {row.total_tokens.toLocaleString()} tokens
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="mt-6 rounded-card border border-line bg-white shadow-card">
              <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
                <h2 className="text-[13px] font-bold text-ink">Recent requests</h2>
                <button
                  onClick={onViewAll}
                  className="flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-700"
                >
                  View all <ArrowRight size={12} />
                </button>
              </div>
              <div className="divide-y divide-line">
                {summary.recent_requests.map((record) => {
                  const badge = statusLabel(record);
                  return (
                    <button
                      key={record.id}
                      onClick={() => onOpen(record.id)}
                      className="flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-slate-50"
                    >
                      <FileText size={15} className="shrink-0 text-indigo-400" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-medium text-slate-700">
                          {record.title}
                        </span>
                        <span className="block truncate text-[11px] text-slate-400">
                          {record.client_name || "No client"} ·{" "}
                          {record.analysis_summary?.requirement_count
                            ? `${record.analysis_summary.requirement_count} requirements · ${record.analysis_summary.finding_count ?? 0} findings`
                            : "Not analysed yet"}
                        </span>
                      </span>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.tone}`}>
                        {badge.text}
                      </span>
                      <span className="hidden shrink-0 text-[10px] text-slate-400 sm:block">
                        {new Date(record.updated_at).toLocaleDateString()}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
