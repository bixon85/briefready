"use client";

import { ArrowRight, Link2 } from "lucide-react";
import type { Dependency } from "@/lib/types";

export function DependencyView({ dependencies }: { dependencies: Dependency[] }) {
  if (dependencies.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-line py-10 text-center">
        <Link2 size={22} className="mx-auto mb-2 text-slate-300" />
        <p className="text-[12px] font-medium text-slate-500">No dependencies detected</p>
      </div>
    );
  }
  return (
    <div className="space-y-2.5">
      <p className="text-[11px] text-slate-400">Resolve in this order before scope can be finalised.</p>
      {dependencies.map((dependency, index) => (
        <div key={dependency.id} className="rounded-xl border border-line bg-white p-3.5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-50 text-[10px] font-bold text-indigo-600">
              {index + 1}
            </span>
            <span className="text-[12px] font-semibold capitalize text-ink">
              {dependency.from_requirement.replace(/_/g, " ")}
            </span>
            <ArrowRight size={13} className="text-slate-300" />
            <span className="text-[12px] font-semibold text-indigo-700">{dependency.to_decision}</span>
            <span className={`ml-auto rounded px-1.5 py-0.5 text-[9px] font-semibold ${
              dependency.kind === "explicit" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
            }`}>
              {dependency.kind === "explicit" ? "Client-stated" : "Suggested"}
            </span>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">{dependency.reason || dependency.explanation}</p>
          {dependency.evidence?.[0]?.quote && (
            <p className="mt-1.5 rounded-md bg-slate-50 px-2 py-1.5 text-[10px] italic leading-relaxed text-slate-400">
              “{dependency.evidence[0].quote}”
            </p>
          )}
          {(dependency.from_requirement_id || dependency.to_requirement_id) && (
            <p className="mt-1.5 break-all text-[8.5px] text-slate-400">
              Requirement links: {dependency.from_requirement_id || "—"} → {dependency.to_requirement_id || "—"}
              {dependency.provenance ? ` · ${dependency.provenance.replace(/_/g, " ")}` : ""}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
