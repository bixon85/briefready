"use client";

import { useEffect, useRef, useState } from "react";
import {
  ChevronRight,
  Download,
  FileQuestion,
  Loader2,
  LogOut,
  MoreHorizontal,
  PanelRight,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type { MeResponse, RequestRecord } from "@/lib/types";

export function TopBar({
  title,
  hasRequest,
  query,
  onQuery,
  onSearch,
  searchResults,
  searchLoading,
  onOpenResult,
  onHome,
  onRequests,
  onNew,
  onToggleComments,
  onExport,
  onExportQuestions,
  onDelete,
  crumbs,
  me,
  onSwitchWorkspace,
  onOpenTeam,
  onLogout,
  canCreate,
  canDelete,
}: {
  title: string;
  hasRequest: boolean;
  query: string;
  onQuery: (value: string) => void;
  onSearch: () => void;
  searchResults: RequestRecord[];
  searchLoading: boolean;
  onOpenResult: (id: string) => void;
  onHome: () => void;
  onRequests: () => void;
  onNew: () => void;
  onToggleComments: () => void;
  onExport: () => void;
  onExportQuestions: () => void;
  onDelete: () => void;
  crumbs?: { label: string; onClick?: () => void }[];
  me?: MeResponse | null;
  onSwitchWorkspace?: (workspaceId: string) => void;
  onOpenTeam?: () => void;
  onLogout?: () => void;
  canCreate?: boolean;
  canDelete?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [shortcutHint, setShortcutHint] = useState("Ctrl F");

  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcutHint("⌘ F");
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        inputRef.current?.focus();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!menuOpen && !searchOpen) return;
    const close = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menuOpen && menuRef.current && !menuRef.current.contains(target)) setMenuOpen(false);
      if (searchOpen && searchRef.current && !searchRef.current.contains(target)) setSearchOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menuOpen, searchOpen]);

  useEffect(() => {
    setActiveIndex(0);
  }, [searchResults]);

  const choose = (record: RequestRecord) => {
    setSearchOpen(false);
    onOpenResult(record.id);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setSearchOpen(false);
      return;
    }
    if (!searchOpen || searchResults.length === 0) {
      if (event.key === "Enter") {
        event.preventDefault();
        onSearch();
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % searchResults.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + searchResults.length) % searchResults.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(searchResults[activeIndex] || searchResults[0]);
    }
  };

  return (
    <header className="flex h-[62px] shrink-0 items-center gap-3 border-b border-line bg-white/70 px-4 sm:gap-4 sm:px-5">
      <div className="relative min-w-0 flex-1 sm:w-[170px] sm:flex-none xl:w-[230px]" ref={searchRef}>
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => {
            onQuery(event.target.value);
            setSearchOpen(true);
          }}
          onFocus={() => setSearchOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder="Search requests..."
          aria-label="Search requests"
          role="combobox"
          aria-expanded={searchOpen && Boolean(query.trim())}
          aria-controls="search-results"
          className="h-9 w-full rounded-lg border border-line bg-white/90 pl-9 pr-8 text-[12px] outline-none placeholder:text-slate-400 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-50 sm:pr-12"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              onQuery("");
              setSearchOpen(false);
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X size={13} />
          </button>
        ) : (
          <span className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-line px-1.5 py-0.5 text-[9px] text-slate-400 sm:block">
            {shortcutHint}
          </span>
        )}

        {searchOpen && query.trim() && (
          <div
            id="search-results"
            role="listbox"
            className="absolute left-0 top-10 z-40 w-[320px] max-w-[80vw] overflow-hidden rounded-xl border border-line bg-white shadow-xl"
          >
            {searchLoading ? (
              <div className="flex items-center gap-2 px-3 py-3 text-[11.5px] text-slate-400">
                <Loader2 size={13} className="animate-spin" /> Searching...
              </div>
            ) : searchResults.length === 0 ? (
              <div className="px-3 py-3 text-[11.5px] text-slate-400">
                No requests match “{query.trim()}”.
              </div>
            ) : (
              <div className="max-h-[300px] overflow-y-auto py-1">
                {searchResults.slice(0, 8).map((record, index) => (
                  <button
                    key={record.id}
                    role="option"
                    aria-selected={index === activeIndex}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => choose(record)}
                    className={`flex w-full items-center gap-2 px-3 py-2 text-left ${
                      index === activeIndex ? "bg-indigo-50" : "hover:bg-slate-50"
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-medium text-slate-700">
                        {record.title}
                      </span>
                      <span className="block truncate text-[10px] text-slate-400">
                        {record.client_name || "No client"} ·{" "}
                        {record.analysis_summary?.requirement_count
                          ? `${record.analysis_summary.requirement_count} requirements`
                          : "Not analysed yet"}
                      </span>
                    </span>
                    <ChevronRight size={12} className="shrink-0 text-slate-300" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="hidden min-w-0 shrink items-center gap-1.5 overflow-hidden whitespace-nowrap text-[11.5px] text-slate-400 md:flex">
        {(crumbs ?? [{ label: "Home", onClick: onHome }, { label: "Requests", onClick: onRequests }, { label: title }]).map((crumb, index, all) => (
          <span key={`${crumb.label}-${index}`} className="flex min-w-0 items-center gap-1.5">
            {index > 0 && <ChevronRight size={12} className="shrink-0" />}
            {crumb.onClick ? (
              <button onClick={crumb.onClick} className="shrink-0 hover:text-indigo-600">
                {crumb.label}
              </button>
            ) : (
              <span className={`min-w-0 truncate ${index === all.length - 1 ? "font-medium text-slate-600" : ""}`}>{crumb.label}</span>
            )}
          </span>
        ))}
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-2">
        {me && (
          <div className="flex items-center gap-1.5" data-testid="workspace-controls">
            <div className="hidden items-center gap-1.5 md:flex">
              {me.workspaces.length > 1 && onSwitchWorkspace ? (
                <select
                  aria-label="Active workspace"
                  data-testid="workspace-select"
                  value={me.workspace.id}
                  onChange={(event) => onSwitchWorkspace(event.target.value)}
                  className="h-8 max-w-[150px] rounded-lg border border-line bg-white px-2 text-[11px] font-medium text-slate-600 outline-none focus:border-indigo-300"
                >
                  {me.workspaces.map((workspace) => (
                    <option key={workspace.id} value={workspace.id}>
                      {workspace.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span
                  data-testid="workspace-name"
                  title={`Workspace: ${me.workspace.name}`}
                  className="max-w-[140px] truncate text-[11px] font-semibold text-slate-600"
                >
                  {me.workspace.name}
                </span>
              )}
              <span
                data-testid="role-badge"
                title={`Signed in as ${me.user.email}`}
                className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700"
              >
                {me.role_label}
              </span>
            </div>
            {onOpenTeam && (
              <button
                type="button"
                onClick={onOpenTeam}
                title="Workspace, members, project access and audit trail"
                aria-label="Open workspace and team panel"
                data-testid="open-team"
                className="flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white px-2 text-[11px] font-medium text-slate-500 hover:bg-slate-50"
              >
                <Users size={14} />
                <span className="hidden lg:inline">Team</span>
              </button>
            )}
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                title={`Sign out ${me.user.email}`}
                aria-label="Sign out"
                data-testid="logout"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-white text-slate-500 hover:bg-slate-50 hover:text-rose-600"
              >
                <LogOut size={14} />
              </button>
            )}
          </div>
        )}
        <button
          onClick={onNew}
          disabled={canCreate === false}
          title={canCreate === false ? "Your role cannot create requests" : "Create a new request"}
          data-testid="new-request"
          className="flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 px-3 text-[11px] font-semibold text-white shadow-sm transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus size={14} /> New
        </button>
        <button
          onClick={onExport}
          disabled={!hasRequest}
          title="Download the latest brief as Markdown"
          aria-label="Download brief"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-white text-slate-500 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Download size={15} />
        </button>
        <div className="relative" ref={menuRef}>
          <button
            onClick={() => setMenuOpen((value) => !value)}
            title="Request actions"
            aria-label="Request actions"
            aria-expanded={menuOpen}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-white text-slate-500 hover:bg-slate-50"
          >
            <MoreHorizontal size={16} />
          </button>
          {menuOpen && (
            <div className="absolute right-0 z-30 mt-1 w-52 rounded-lg border border-line bg-white p-1 shadow-lg">
              <button
                onClick={() => {
                  setMenuOpen(false);
                  onExport();
                }}
                disabled={!hasRequest}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[11.5px] text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Download size={13} /> Export brief (.md)
              </button>
              <button
                onClick={() => {
                  setMenuOpen(false);
                  onExportQuestions();
                }}
                disabled={!hasRequest}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[11.5px] text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <FileQuestion size={13} /> Export questions (.md)
              </button>
              <button
                onClick={() => {
                  setMenuOpen(false);
                  onDelete();
                }}
                disabled={!hasRequest || canDelete === false}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[11.5px] text-rose-600 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 size={13} /> Delete request
              </button>
            </div>
          )}
        </div>
        {hasRequest && (
          <button
            onClick={onToggleComments}
            title="Toggle findings panel"
            aria-label="Toggle findings panel"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-white text-indigo-500 hover:bg-indigo-50"
          >
            <PanelRight size={15} />
          </button>
        )}
      </div>
    </header>
  );
}
