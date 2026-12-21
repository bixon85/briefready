"use client";

import { Quote, ShieldCheck } from "lucide-react";
import type { Dependency, Finding, Requirement } from "@/lib/types";
import { ConflictBadge, EvidenceTag, StatusBadge } from "./StatusBadge";

function typeLabel(type: string): string {
  const words = (type || "requirement").replace(/_/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function RequirementsView({
  requirements,
  findings,
  activeId,
  onSelect,
  dependencies = [],
}: {
  requirements: Requirement[];
  findings: Finding[];
  activeId?: string | null;
  onSelect?: (id: string) => void;
  dependencies?: Dependency[];
}) {
  if (requirements.length === 0) {
    return <p className="py-10 text-center text-[13px] text-slate-400">No requirements extracted yet.</p>;
  }
  return (
    <div className="space-y-2.5">
      {requirements.map((req) => {
        // A confirmed item can share a source segment with vague wording that
        // belongs to a different phrase. Only show a chip on a confirmed card
        // when the finding's trigger actually occurs in that item's evidence.
        const linked = findings.filter((f) => {
          if (!req.finding_ids.includes(f.id)) return false;
          if (req.status !== "confirmed") return true;
          // Confirmed scope is evidence-backed: ambiguity/vague-term chips on
          // the same source segment belong to other phrases, not to this item.
          if (/unclear|vague|ambig|acceptance/i.test(`${f.type} ${f.dimension} ${f.title}`)) return false;
          const trigger = (f.trigger_text || "").toLowerCase();
          return trigger.length > 0 && (req.quote || req.statement).toLowerCase().includes(trigger);
        });
        return (
          <button
            key={req.id}
            onClick={() => onSelect?.(req.id)}
            className={`block w-full rounded-xl border bg-white p-3.5 text-left transition hover:border-indigo-200 hover:shadow-sm ${
              activeId === req.id ? "border-indigo-300 ring-2 ring-indigo-50" : "border-line"
            }`}
          >
            <div className="flex flex-wrap items-start gap-2">
              <StatusBadge status={req.status} />
              <ConflictBadge conflict={req.conflict_flag} />
              <EvidenceTag status={req.evidence_status} />
              {req.quote_found && req.semantic_support === "supported" && (
                <span className="flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[9px] font-medium text-emerald-700">
                  <ShieldCheck size={10} /> Evidence verified
                </span>
              )}
              {req.evidence_status === "suggested_idea" && (
                <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700">
                  Suggested idea — not client scope
                </span>
              )}
              <span className="ml-auto text-[10px] text-slate-400">
                {typeLabel(req.type)}
                {req.priority ? ` · ${req.priority}` : ""}
              </span>
            </div>
            <p className="mt-2 text-[13px] font-semibold leading-snug text-ink">{req.statement}</p>
            {req.quote ? (
              <div className="mt-2 flex gap-2 rounded-lg bg-slate-50 px-3 py-2">
                <Quote size={12} className="mt-0.5 shrink-0 text-slate-400" />
                <p className="text-[11.5px] italic leading-relaxed text-slate-500">“{req.quote}”</p>
              </div>
            ) : (
              <p className="mt-2 rounded-lg bg-rose-50/60 px-3 py-2 text-[11px] text-rose-700">
                No source quote — this is a missing decision, not a commitment.
              </p>
            )}
            <p className="mt-2 text-[10.5px] leading-relaxed text-slate-400">
              {req.reason} · Semantic support: {req.semantic_support}
            </p>
            {req.why_it_matters && (
              <p className="mt-1.5 text-[10.5px] leading-relaxed text-indigo-600">Why it matters: {req.why_it_matters}</p>
            )}
            {linked.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {linked.map((finding) => (
                  <span key={finding.id} className="rounded-md bg-amber-50 px-2 py-0.5 text-[9.5px] text-amber-700">
                    {finding.title}
                  </span>
                ))}
              </div>
            )}
            {dependencies.some((dep) => dep.from_requirement === req.statement) && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {dependencies
                  .filter((dep) => dep.from_requirement === req.statement)
                  .slice(0, 3)
                  .map((dep) => (
                    <span key={dep.id} className="rounded-md bg-indigo-50 px-2 py-0.5 text-[9.5px] text-indigo-700">
                      Depends on: {dep.to_decision} ({dep.kind === "explicit" ? "client-stated" : "suggested"})
                    </span>
                  ))}
              </div>
            )}
          </button>
        );
      })}
    </div>
  );
}
