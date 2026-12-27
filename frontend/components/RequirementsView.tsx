"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, Info, Quote, ShieldCheck } from "lucide-react";
import type { Dependency, Finding, Requirement } from "@/lib/types";
import { ConflictBadge, EvidenceTag, StatusBadge } from "./StatusBadge";

const STATUS_MEANING: Record<string, string> = {
  confirmed: "The client stated this explicitly and the exact words were found in their message.",
  unclear: "The client mentioned this, but it is vague or not measurable - it needs a clarifying decision.",
  missing: "The client did not provide this decision. It is a question to ask, not an agreed feature.",
};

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
  const [expanded, setExpanded] = useState<string | null>(null);
  if (requirements.length === 0) {
    return <p className="py-10 text-center text-[13px] text-slate-400">No requirements extracted yet.</p>;
  }
  const confirmed = requirements.filter((r) => r.status === "confirmed" && !r.conflict_flag);
  const unclear = requirements.filter((r) => r.status === "unclear" || r.conflict_flag);
  const missing = requirements.filter((r) => r.status === "missing");
  const suggested = requirements.filter((r) => r.evidence_status === "suggested_idea");
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="assumption-firewall">
        <div className="rounded-lg border border-emerald-100 bg-emerald-50/60 px-3 py-2">
          <p className="text-[14px] font-bold text-emerald-800">{confirmed.length}</p>
          <p className="text-[9.5px] text-emerald-700">Evidence-backed confirmed scope</p>
        </div>
        <div className="rounded-lg border border-amber-100 bg-amber-50/60 px-3 py-2">
          <p className="text-[14px] font-bold text-amber-800">{unclear.length}</p>
          <p className="text-[9.5px] text-amber-700">Unclear / conflicting — needs confirmation</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <p className="text-[14px] font-bold text-slate-700">{missing.length}</p>
          <p className="text-[9.5px] text-slate-500">Missing decisions — never commitments</p>
        </div>
        <div className="rounded-lg border border-indigo-100 bg-indigo-50/60 px-3 py-2">
          <p className="text-[14px] font-bold text-indigo-800">{suggested.length}</p>
          <p className="text-[9.5px] text-indigo-700">AI suggestions — separate from scope</p>
        </div>
      </div>
      <p className="text-[10px] leading-relaxed text-slate-400">
        Assumption firewall: only confirmed items with exact source quotes enter the scope brief and checklist.
        Unclear, missing and suggested items stay outside approved scope.
      </p>
      <div className="space-y-2.5">
        {requirements.map((req) => {
          const humanApproved = req.evidence_status === "human_approved" || Boolean(req.human_answer);
          const humanAnswer = req.human_answer || req.answer || "";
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
          const isOpen = expanded === req.id;
          return (
            <div
              key={req.id}
              role="button"
              tabIndex={0}
              onClick={() => onSelect?.(req.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect?.(req.id);
                }
              }}
              data-testid={`requirement-card-${req.status}`}
              className={`block w-full rounded-xl border bg-white p-3.5 text-left transition hover:border-indigo-200 hover:shadow-sm ${
                activeId === req.id ? "border-indigo-300 ring-2 ring-indigo-50" : "border-line"
              }`}
            >
              <div className="flex flex-wrap items-start gap-2">
                <StatusBadge status={req.status} />
                <ConflictBadge conflict={req.conflict_flag} />
                <EvidenceTag status={req.evidence_status} />
                {humanApproved && (
                  <span
                    data-testid="human-approved-badge"
                    className="flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700"
                  >
                    Human-approved answer
                  </span>
                )}
                {!humanApproved && req.quote_found && req.semantic_support === "supported" && (
                  <span className="flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[9px] font-medium text-emerald-700">
                    <ShieldCheck size={10} /> Evidence verified
                  </span>
                )}
                {req.evidence_status === "suggested_idea" && (
                  <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700">
                    Suggested idea — not client scope
                  </span>
                )}
                <span className="ml-auto flex flex-wrap items-center gap-1">
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-medium text-slate-600">{typeLabel(req.type)}</span>
                  {req.category && (
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-medium text-slate-600">{req.category.replace(/_/g, " ")}</span>
                  )}
                  {req.priority && (
                    <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[9.5px] font-medium text-indigo-600">priority: {req.priority}</span>
                  )}
                </span>
              </div>
              <p className="mt-2 text-[13.5px] font-semibold leading-snug text-ink">{req.statement}</p>
              <p className="mt-1 flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-600">
                <Info size={11} className="mt-0.5 shrink-0 text-indigo-400" />
                {req.status === "confirmed" && humanApproved
                  ? "Confirmed by a human answer to a clarifying question; the recorded answer is approved scope."
                  : STATUS_MEANING[req.status] || "Review this item before it enters the brief."}
              </p>
              {req.label && req.label !== req.statement && (
                <p className="mt-0.5 text-[10px] text-slate-400">{req.label}</p>
              )}
              {req.quote ? (
                <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Exact words from the client</p>
                  <p className="mt-1 flex gap-2">
                    <Quote size={12} className="mt-0.5 shrink-0 text-slate-400" />
                    <span className="text-[12px] italic leading-relaxed text-slate-700">&ldquo;{req.quote}&rdquo;</span>
                  </p>
                </div>
              ) : humanApproved ? (
                <div
                  data-testid="human-answer-block"
                  className="mt-2 rounded-lg border border-emerald-100 bg-emerald-50/60 px-3 py-2"
                >
                  <p className="text-[9px] font-semibold uppercase tracking-wide text-emerald-700">Human-approved answer</p>
                  <p className="mt-1 text-[12px] leading-relaxed text-emerald-900">
                    &ldquo;{humanAnswer || req.statement}&rdquo;
                  </p>
                  <p className="mt-1 text-[9.5px] leading-relaxed text-emerald-700">
                    This missing decision was answered by a human and moved into confirmed scope.
                    {req.approved_by ? ` Approved by ${req.approved_by}` : ""}
                    {req.approved_at ? ` · ${new Date(req.approved_at).toLocaleString()}` : ""}
                  </p>
                </div>
              ) : (
                <div className="mt-2 rounded-lg border border-rose-100 bg-rose-50/70 px-3 py-2">
                  <p className="text-[11px] font-semibold text-rose-700">No source quote - this is a missing decision, not a commitment.</p>
                  <p className="mt-0.5 text-[10.5px] text-rose-600">Ask the client before it can enter the brief.</p>
                </div>
              )}
              <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                <span className="font-semibold text-slate-600">Why:</span> {req.reason} ·{" "}
                <span className="font-semibold text-slate-600">Semantic support:</span> {req.semantic_support}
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
              <button
                type="button"
                data-testid={`requirement-details-${req.id}`}
                onClick={(event) => {
                  event.stopPropagation();
                  setExpanded(isOpen ? null : req.id);
                }}
                aria-expanded={isOpen}
                className="mt-2 inline-flex items-center gap-1 text-[10px] font-medium text-indigo-600"
              >
                {isOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                {isOpen ? "Hide details" : "Details"}
              </button>
              {isOpen && (
                <div
                  data-testid="requirement-detail-body"
                  className="mt-2 space-y-1 rounded-lg bg-slate-50 p-2.5 text-[10px] leading-relaxed text-slate-500"
                >
                  <p><span className="font-semibold text-slate-600">Description: </span>{req.text || req.statement}</p>
                  <p><span className="font-semibold text-slate-600">Type / category: </span>{req.type} / {req.category}</p>
                  <p>
                    <span className="font-semibold text-slate-600">Evidence: </span>
                    {req.quote ? (
                      <>
                        quote_found={String(req.quote_found)} · offsets {req.start_char}–{req.end_char} ·{" "}
                        {req.evidence[0]?.source || "client_brief"} · segment {req.evidence[0]?.segment_id || "—"}
                      </>
                    ) : humanApproved ? (
                      "human-approved answer (no client quote required)"
                    ) : (
                      "none (missing decision)"
                    )}
                  </p>
                  {humanApproved && (
                    <p>
                      <span className="font-semibold text-slate-600">Human answer: </span>
                      {humanAnswer || "—"}
                      {req.approved_by ? ` · approved by ${req.approved_by}` : ""}
                      {req.resolved_question_id ? ` · question ${req.resolved_question_id}` : ""}
                    </p>
                  )}
                  <p>
                    <span className="font-semibold text-slate-600">Validation: </span>
                    {req.semantic_support}
                    {req.semantic_support_detail?.method ? ` via ${req.semantic_support_detail.method}` : ""}
                    {req.semantic_support_detail?.note ? ` — ${req.semantic_support_detail.note}` : ""}
                  </p>
                  <p>
                    <span className="font-semibold text-slate-600">Assumption firewall: </span>
                    {req.evidence_status} · confidence {Math.round((req.confidence || 0) * 100)}%
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
