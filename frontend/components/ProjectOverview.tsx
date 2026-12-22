"use client";

import { AlertTriangle, CheckCircle2, Cpu, ShieldAlert, Users } from "lucide-react";
import type { Analysis } from "@/lib/types";

const STATUS_LABEL: Record<string, string> = {
  complete: "Complete",
  needs_more_information: "Needs more information",
  needs_review: "Needs review",
};

export function ProjectOverview({ analysis }: { analysis: Analysis }) {
  const overview = analysis.project_overview;
  const summary = analysis.summary;
  const meta = analysis.analysis_metadata;
  const security = analysis.security_record;
  if (!overview && !summary) return null;

  const status = overview?.status || analysis.status || "complete";
  const counts = [
    ["Confirmed", summary?.confirmed_count ?? 0],
    ["Unclear", summary?.unclear_count ?? 0],
    ["Missing decisions", summary?.missing_count ?? 0],
    ["Findings", summary?.finding_count ?? 0],
    ["Questions", summary?.question_count ?? 0],
    ["Dependencies", analysis.dependencies?.length ?? 0],
  ] as const;

  return (
    <section
      data-testid="project-overview"
      className="mb-4 space-y-3 rounded-xl border border-line bg-slate-50/60 p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Project overview</p>
          <h2 className="mt-0.5 text-[15px] font-bold text-ink">
            {overview?.project_type || overview?.primary_domain || "Project"}
          </h2>
          <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500">
            {overview?.purpose || summary?.headline}
          </p>
        </div>
        <span
          data-testid="analysis-status"
          className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${
            status === "needs_more_information"
              ? "bg-amber-100 text-amber-800"
              : status === "needs_review"
                ? "bg-rose-50 text-rose-700"
                : "bg-emerald-50 text-emerald-700"
          }`}
        >
          {STATUS_LABEL[status] || status}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6" data-testid="overview-counts">
        {counts.map(([label, value]) => (
          <div key={label} className="rounded-lg border border-line bg-white px-2.5 py-2">
            <p className="text-[15px] font-bold leading-none text-ink">{value}</p>
            <p className="mt-1 text-[9.5px] leading-tight text-slate-400">{label}</p>
          </div>
        ))}
      </div>

      {overview?.roles && overview.roles.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" data-testid="overview-roles">
          <Users size={12} className="text-slate-400" />
          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Roles</span>
          {overview.roles.map((role) => (
            <span key={role} className="rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700">
              {role}
            </span>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-2 text-[10px] text-slate-500">
        <span className="flex items-center gap-1">
          <Cpu size={11} />
          Engine: {analysis.engine}
        </span>
        {meta?.llm_model && (
          <span>
            LLM: {meta.llm_provider}/{meta.llm_model}
            {meta.llm?.structured_output ? ` (${meta.llm.structured_output})` : ""}
          </span>
        )}
        <span>Validation: {analysis.validation_mode || meta?.validation_mode || "deterministic_overlap"}</span>
        {meta?.segmenter && <span>Segmenter: {meta.segmenter}</span>}
        <span>Prompt: {analysis.prompt_version || meta?.prompt_version || "v1"}</span>
        <span>Model: {analysis.model_name} {analysis.model_version}</span>
      </div>

      {security?.detected && (
        <div
          data-testid="security-record"
          className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[10.5px] leading-relaxed text-amber-900"
        >
          <p className="flex items-center gap-1.5 font-semibold">
            <ShieldAlert size={13} /> Prompt-injection guard record
          </p>
          <p className="mt-1">
            {security.span_count ?? security.masked_span_count ?? security.masked_spans?.length ?? security.spans?.length ?? 0} instruction span(s) masked before extraction; original text preserved
            verbatim. Categories: {security.categories.join(", ") || "untrusted_instruction"}.
          </p>
          <ul className="mt-1.5 space-y-1">
            {(security.masked_spans || security.spans || []).map((span, index) => (
              <li key={`${span.start}-${index}`} className="rounded bg-white/70 px-2 py-1">
                <span className="font-mono text-[9.5px] text-amber-700">[{span.start}–{span.end}]</span>{" "}
                <span className="italic">&ldquo;{span.text}&rdquo;</span> — {span.reason}
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-[9.5px] text-amber-700">{security.policy}</p>
        </div>
      )}

      {status === "needs_more_information" && (
        <p className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[10.5px] text-amber-900">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />
          This request is too underspecified to confirm scope. Focused discovery questions were generated; no
          features, roles or platforms were invented.
        </p>
      )}
      {status === "complete" && (
        <p className="flex items-center gap-1.5 text-[10px] text-emerald-700">
          <CheckCircle2 size={12} /> Scope extracted from the client&apos;s exact words; open decisions remain for
          human review.
        </p>
      )}
    </section>
  );
}
