"use client";

import { useMemo } from "react";
import { ArrowRight, FileText, Loader2, Plus, Search } from "lucide-react";
import type { RequestRecord } from "@/lib/types";

export type RequestFilter = "all" | "review" | "approved";

function matchesFilter(record: RequestRecord, filter: RequestFilter): boolean {
  if (filter === "review") return Boolean(record.needs_review);
  if (filter === "approved") return record.status === "approved";
  return true;
}

function matchesQuery(record: RequestRecord, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [record.title, record.client_name, record.original_text]
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

function badge(record: RequestRecord): { text: string; tone: string } {
  if (record.status === "approved") return { text: "Approved", tone: "bg-emerald-50 text-emerald-700" };
  if (record.analysis_state === "failed") return { text: "Failed", tone: "bg-rose-50 text-rose-700" };
  if (record.analysis_state === "pending") return { text: "Pending", tone: "bg-slate-100 text-slate-500" };
  if (record.needs_review) return { text: "Needs review", tone: "bg-amber-50 text-amber-700" };
  return { text: "Draft", tone: "bg-slate-100 text-slate-500" };
}

export function RequestList({
  requests,
  loading,
  filter,
  query,
  onFilter,
  onQuery,
  onOpen,
  onNew,
}: {
  requests: RequestRecord[];
  loading: boolean;
  filter: RequestFilter;
  query: string;
  onFilter: (filter: RequestFilter) => void;
  onQuery: (query: string) => void;
  onOpen: (id: string) => void;
  onNew: () => void;
}) {
  const counts = useMemo(
    () => ({
      all: requests.length,
      review: requests.filter((r) => matchesFilter(r, "review")).length,
      approved: requests.filter((r) => matchesFilter(r, "approved")).length,
    }),
    [requests]
  );
  const visible = useMemo(
    () => requests.filter((r) => matchesFilter(r, filter) && matchesQuery(r, query)),
    [requests, filter, query]
  );

  const tabs: { key: RequestFilter; label: string }[] = [
    { key: "all", label: "All requests" },
    { key: "review", label: "Needs review" },
    { key: "approved", label: "Approved" },
  ];

  return (
    <div className="thin-scroll flex-1 overflow-y-auto p-7">
      <div className="mx-auto max-w-[900px]">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-[24px] font-bold tracking-tight text-ink">Requests</h1>
            <p className="mt-1 text-[12px] text-slate-400">
              Saved requests from the database. Select one to open its analysis.
            </p>
          </div>
          <button
            onClick={onNew}
            className="flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 text-[12px] font-semibold text-white shadow-sm transition hover:brightness-105"
          >
            <Plus size={14} /> New request
          </button>
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-line bg-white p-0.5">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                onClick={() => onFilter(tab.key)}
                className={`rounded-md px-3 py-1.5 text-[11.5px] font-semibold transition ${
                  filter === tab.key ? "bg-indigo-50 text-indigo-700" : "text-slate-500 hover:text-slate-700"
                }`}
              >
                {tab.label}
                <span className="ml-1.5 rounded bg-white px-1.5 py-0.5 text-[10px] text-slate-500">
                  {counts[tab.key]}
                </span>
              </button>
            ))}
          </div>
          <div className="relative ml-auto w-full sm:w-[240px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(event) => onQuery(event.target.value)}
              placeholder="Search title, client or text..."
              aria-label="Search requests"
              className="h-9 w-full rounded-lg border border-line bg-white pl-8 pr-3 text-[12px] outline-none placeholder:text-slate-400 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-50"
            />
          </div>
        </div>

        <div className="rounded-card border border-line bg-white shadow-card">
          {loading ? (
            <div className="flex items-center justify-center px-5 py-12 text-[12px] text-slate-400">
              <Loader2 size={16} className="mr-2 animate-spin" /> Loading requests...
            </div>
          ) : visible.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-[13px] font-semibold text-slate-600">
                {requests.length === 0 ? "No requests yet" : "No requests match this view"}
              </p>
              <p className="mt-1 text-[11.5px] text-slate-400">
                {requests.length === 0
                  ? "Create your first request to start an evidence-backed analysis."
                  : "Try a different filter or clear the search."}
              </p>
              {requests.length === 0 && (
                <button
                  onClick={onNew}
                  className="mx-auto mt-4 flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 text-[11.5px] font-semibold text-white hover:bg-indigo-700"
                >
                  <Plus size={13} /> New request
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-line">
              {visible.map((record) => {
                const state = badge(record);
                return (
                  <button
                    key={record.id}
                    onClick={() => onOpen(record.id)}
                    className="flex w-full items-center gap-3 px-5 py-3.5 text-left transition hover:bg-slate-50"
                  >
                    <FileText size={15} className="shrink-0 text-indigo-400" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-slate-700">{record.title}</span>
                      <span className="mt-0.5 block truncate text-[11px] text-slate-400">
                        {record.client_name || "No client"} ·{" "}
                        {record.analysis_summary?.requirement_count
                          ? `${record.analysis_summary.confirmed_count ?? 0} confirmed, ${record.analysis_summary.unclear_count ?? 0} unclear, ${record.analysis_summary.missing_count ?? 0} missing`
                          : "Not analysed yet"}
                      </span>
                    </span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${state.tone}`}>
                      {state.text}
                    </span>
                    <span className="hidden shrink-0 text-[10px] text-slate-400 md:block">
                      {new Date(record.updated_at).toLocaleDateString()}
                    </span>
                    <ArrowRight size={13} className="shrink-0 text-slate-300" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
