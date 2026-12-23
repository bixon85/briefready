"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, FileText, MoreHorizontal, PanelsTopLeft, Plus, RefreshCw, Trash2 } from "lucide-react";
import type { RequestRecord } from "@/lib/types";
import type { RequestFilter } from "./RequestList";

const folders: { name: string; color: string; key: RequestFilter }[] = [
  { name: "All Requests", color: "text-indigo-500 bg-indigo-50", key: "all" },
  { name: "Needs Review", color: "text-amber-500 bg-amber-50", key: "review" },
  { name: "Approved", color: "text-emerald-500 bg-emerald-50", key: "approved" },
];

function statusText(record: RequestRecord): string {
  if (record.status === "approved") return "Approved";
  if (record.analysis_state === "failed") return "Failed";
  if (record.analysis_state === "pending") return "Pending";
  if (record.needs_review) return "Needs review";
  return "Draft";
}

export function Sidebar({
  requests,
  selectedId,
  activeFilter,
  onSelect,
  onNew,
  onFilter,
  onRefresh,
  onRename,
  onDelete,
}: {
  requests: RequestRecord[];
  selectedId: string | null;
  activeFilter: RequestFilter;
  onSelect: (id: string) => void;
  onNew: () => void;
  onFilter: (filter: RequestFilter) => void;
  onRefresh: () => void;
  onRename: (record: RequestRecord) => void;
  onDelete: (record: RequestRecord) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [rowMenuId, setRowMenuId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const rowMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen && !rowMenuId) return;
    const close = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menuOpen && menuRef.current && !menuRef.current.contains(target)) setMenuOpen(false);
      if (rowMenuId && rowMenuRef.current && !rowMenuRef.current.contains(target)) setRowMenuId(null);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menuOpen, rowMenuId]);

  const counts: Record<RequestFilter, number> = {
    all: requests.length,
    review: requests.filter((r) => r.needs_review).length,
    approved: requests.filter((r) => r.status === "approved").length,
  };

  const analyzed = requests.filter((r) => r.analysis_state === "done").length;
  const pending = requests.filter((r) => r.analysis_state === "pending").length;
  const failed = requests.filter((r) => r.analysis_state === "failed").length;

  return (
    <aside className="hidden w-[268px] shrink-0 flex-col border-r border-line bg-[#fbfbfe] lg:flex">
      <div className="p-3">
        <div className="flex w-full items-center gap-2.5 rounded-xl border border-line bg-white px-2.5 py-2 text-left shadow-sm">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-xs font-bold text-white">
            B
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold text-ink">BriefReady</span>
            <span className="block truncate text-[10px] text-muted">Team Calfus</span>
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between px-4 pb-2 pt-1">
        <h2 className="text-[19px] font-bold tracking-tight text-ink">Home</h2>
        <div className="relative" ref={menuRef}>
          <button
            onClick={() => setMenuOpen((value) => !value)}
            aria-label="Workspace menu"
            aria-expanded={menuOpen}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100"
          >
            <MoreHorizontal size={17} />
          </button>
          {menuOpen && (
            <div className="absolute right-0 z-20 mt-1 w-44 rounded-lg border border-line bg-white p-1 shadow-lg">
              <button
                onClick={() => {
                  setMenuOpen(false);
                  onNew();
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[11.5px] text-slate-600 hover:bg-slate-50"
              >
                <Plus size={13} /> New request
              </button>
              <button
                onClick={() => {
                  setMenuOpen(false);
                  onRefresh();
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[11.5px] text-slate-600 hover:bg-slate-50"
              >
                <RefreshCw size={13} /> Refresh requests
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="px-3 pb-2">
        <Link
          href="/studio"
          className="flex w-full items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50/70 px-2.5 py-2 text-[12px] font-semibold text-indigo-700 transition hover:bg-indigo-100"
        >
          <PanelsTopLeft size={14} />
          Project Studio
          <span className="ml-auto text-[9px] font-medium uppercase tracking-wide text-indigo-400">SRS · Build</span>
        </Link>
      </div>

      <div className="flex items-center justify-between px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
        <span>Folders</span>
        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
          {requests.length}
        </span>
      </div>

      <div className="space-y-0.5 px-2.5">
        {folders.map((folder) => (
          <button
            key={folder.key}
            onClick={() => onFilter(folder.key)}
            aria-current={activeFilter === folder.key ? "true" : undefined}
            className={`group flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition ${
              activeFilter === folder.key ? "bg-white shadow-sm ring-1 ring-indigo-100" : "hover:bg-white"
            }`}
          >
            <span className={`flex h-5 w-5 items-center justify-center rounded-md ${folder.color}`}>
              <FileText size={11} />
            </span>
            <span className="flex-1 truncate text-[12.5px] font-medium text-slate-600">{folder.name}</span>
            <span className="text-[10px] text-slate-400">{counts[folder.key]}</span>
          </button>
        ))}
      </div>

      <div className="mt-3 flex items-center justify-between px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
        <span>Requests</span>
        <button onClick={onNew} title="New request" aria-label="New request" className="rounded-md p-0.5 hover:bg-slate-100 hover:text-indigo-500">
          <Plus size={14} />
        </button>
      </div>

      <div className="thin-scroll min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2.5 pb-3">
        {requests.length === 0 && (
          <p className="px-3 py-2 text-[11px] leading-relaxed text-slate-400">
            No requests yet. Create one to start the analysis.
          </p>
        )}
        {requests.map((record) => (
          <div key={record.id} className="relative">
            <button
              onClick={() => onSelect(record.id)}
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 pr-7 text-left transition ${
                selectedId === record.id ? "bg-white shadow-sm ring-1 ring-indigo-100" : "hover:bg-white/80"
              }`}
            >
              <FileText size={13} className={selectedId === record.id ? "text-indigo-500" : "text-slate-400"} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] text-slate-600">{record.title}</span>
                <span className="block truncate text-[9.5px] text-slate-400">
                  {new Date(record.updated_at).toLocaleDateString()} · {statusText(record)}
                </span>
              </span>
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  record.status === "approved"
                    ? "bg-emerald-400"
                    : record.needs_review
                      ? "bg-amber-400"
                      : record.analysis_state === "failed"
                        ? "bg-rose-400"
                        : "bg-slate-300"
                }`}
              />
            </button>
            <button
              onClick={() => setRowMenuId(rowMenuId === record.id ? null : record.id)}
              aria-label={`Actions for ${record.title}`}
              className="absolute right-1 top-1.5 flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <MoreHorizontal size={13} />
            </button>
            {rowMenuId === record.id && (
              <div
                ref={rowMenuRef}
                className="absolute right-1 top-8 z-20 w-32 rounded-lg border border-line bg-white p-1 shadow-lg"
              >
                <button
                  onClick={() => {
                    setRowMenuId(null);
                    onSelect(record.id);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[11px] text-slate-600 hover:bg-slate-50"
                >
                  Open
                </button>
                <button
                  onClick={() => {
                    setRowMenuId(null);
                    onRename(record);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[11px] text-slate-600 hover:bg-slate-50"
                >
                  Rename
                </button>
                <button
                  onClick={() => {
                    setRowMenuId(null);
                    onDelete(record);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[11px] text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 size={12} /> Delete
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="border-t border-line px-4 py-3">
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          Analysis status
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-white px-1 py-1.5 ring-1 ring-line">
            <p className="text-[13px] font-bold text-slate-700">{analyzed}</p>
            <p className="text-[9px] uppercase tracking-wide text-slate-400">Analysed</p>
          </div>
          <div className="rounded-lg bg-white px-1 py-1.5 ring-1 ring-line">
            <p className="text-[13px] font-bold text-slate-700">{pending}</p>
            <p className="text-[9px] uppercase tracking-wide text-slate-400">Pending</p>
          </div>
          <div className="rounded-lg bg-white px-1 py-1.5 ring-1 ring-line">
            <p className="text-[13px] font-bold text-slate-700">{failed}</p>
            <p className="text-[9px] uppercase tracking-wide text-slate-400">Failed</p>
          </div>
        </div>
      </div>
    </aside>
  );
}
