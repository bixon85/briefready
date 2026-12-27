"use client";

import { CheckSquare, Square } from "lucide-react";
import type { Requirement } from "@/lib/types";

export function ChecklistPanel({
  requirements,
  checkedIds,
  onToggle,
}: {
  requirements: Requirement[];
  checkedIds: string[];
  onToggle: (id: string) => void;
}) {
  const confirmed = requirements.filter((r) => r.status === "confirmed" && !r.conflict_flag && !r.exclusion);
  return (
    <div className="rounded-xl border border-line bg-slate-50/60 p-3.5">
      <div className="mb-2 flex items-center gap-2">
        <CheckSquare size={14} className="text-indigo-500" />
        <h4 className="text-[12px] font-semibold text-ink">Deliverables checklist</h4>
        <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-[9.5px] text-slate-500">
          {confirmed.length} confirmed only
        </span>
      </div>
      {confirmed.length === 0 ? (
        <p className="text-[11px] text-slate-400">No confirmed deliverables yet.</p>
      ) : (
        <div className="space-y-1.5">
          {confirmed.map((req) => {
            const checked = checkedIds.includes(req.id);
            return (
              <button
                key={req.id}
                onClick={() => onToggle(req.id)}
                className="flex w-full items-start gap-2 rounded-lg bg-white px-2.5 py-2 text-left transition hover:ring-1 hover:ring-indigo-100"
              >
                {checked ? (
                  <CheckSquare size={14} className="mt-0.5 shrink-0 text-indigo-600" />
                ) : (
                  <Square size={14} className="mt-0.5 shrink-0 text-slate-300" />
                )}
                <span className={`text-[11.5px] leading-snug ${checked ? "text-slate-400 line-through" : "text-slate-700"}`}>
                  {req.statement}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <p className="mt-2 text-[10px] text-slate-400">
        Unclear and missing items never enter this checklist.
      </p>
    </div>
  );
}
