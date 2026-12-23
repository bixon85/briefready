"use client";

import Link from "next/link";
import { CircleHelp, FolderOpen, House, PanelsTopLeft, Settings2, Sparkles } from "lucide-react";

export type RailView = "home" | "requests" | "new" | "analysis";

export function IconRail({
  active,
  onHome,
  onRequests,
  onHelp,
  onSettings,
}: {
  active: RailView;
  onHome: () => void;
  onRequests: () => void;
  onHelp: () => void;
  onSettings: () => void;
}) {
  const items = [
    { key: "home" as const, icon: House, label: "Home", onClick: onHome },
    { key: "requests" as const, icon: FolderOpen, label: "Requests", onClick: onRequests },
  ];

  const renderItem = ({ key, icon: Icon, label, onClick }: (typeof items)[number]) => {
    // The analysis workspace belongs to Home, so Home stays active there.
    const isActive = active === key || (key === "home" && active === "analysis");
    return (
      <button
        key={key}
        onClick={onClick}
        title={label}
        aria-label={label}
        aria-current={isActive ? "page" : undefined}
        className={`flex h-10 w-10 items-center justify-center rounded-xl transition ${
          isActive ? "bg-indigo-50 text-indigo-600" : "text-slate-400 hover:bg-slate-50 hover:text-slate-600"
        }`}
      >
        <Icon size={19} strokeWidth={1.8} />
      </button>
    );
  };

  return (
    <aside className="hidden w-[62px] shrink-0 flex-col items-center border-r border-line bg-white/75 py-5 md:flex">
      <button
        onClick={onHome}
        title="BriefReady home"
        aria-label="BriefReady home"
        className="mb-7 flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm"
      >
        <Sparkles size={18} strokeWidth={2.2} />
      </button>
      <nav className="flex flex-col items-center gap-2" aria-label="Main navigation">
        {renderItem(items[0])}
        <Link
          href="/studio"
          title="Project Studio"
          aria-label="Project Studio"
          className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 transition hover:bg-indigo-50 hover:text-indigo-600"
        >
          <PanelsTopLeft size={19} strokeWidth={1.8} />
        </Link>
        {renderItem(items[1])}
      </nav>
      <div className="mt-auto flex flex-col items-center gap-2">
        <button
          onClick={onHelp}
          title="Help"
          aria-label="Help"
          className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-50 hover:text-slate-600"
        >
          <CircleHelp size={18} />
        </button>
        <button
          onClick={onSettings}
          title="Settings"
          aria-label="Settings"
          className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-50 hover:text-slate-600"
        >
          <Settings2 size={18} />
        </button>
      </div>
    </aside>
  );
}
