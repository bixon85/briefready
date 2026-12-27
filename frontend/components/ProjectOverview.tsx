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
    { label: "Confirmed", value: summary?.confirmed_count ?? 0, hint: "Stated and backed by an exact quote", tone: "text-emerald-600" },
    { label: "Unclear", value: summary?.unclear_count ?? 0, hint: "Vague or not measurable yet", tone: "text-amber-600" },
    { label: "Missing decisions", value: summary?.missing_count ?? 0, hint: "Not provided by the client", tone: "text-rose-600" },
    { label: "Findings", value: summary?.finding_count ?? 0, hint: "Risks or gaps raised", tone: "text-indigo-600" },
    { label: "Questions", value: summary?.question_count ?? 0, hint: "What to ask the client", tone: "text-violet-600" },
    { label: "Dependencies", value: analysis.dependencies?.length ?? 0, hint: "Decisions to settle first", tone: "text-sky-600" },
  ];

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
        {counts.map(({ label, value, hint, tone }) => (
          <div key={label} className="rounded-lg border border-line bg-white px-2.5 py-2" title={hint}>
            <p className={`text-[16px] font-bold leading-none ${tone}`}>{value}</p>
            <p className="mt-1 text-[10px] font-semibold leading-tight text-slate-600">{label}</p>
            <p className="mt-0.5 text-[9px] leading-tight text-slate-400">{hint}</p>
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

      <details className="border-t border-line pt-2 text-[10.5px] text-slate-500">
        <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-slate-500">
          <Cpu size={11} /> How this analysis was produced
        </summary>
        <dl className="mt-1.5 grid gap-x-4 gap-y-1 sm:grid-cols-2">
          <div>
            <dt className="font-semibold text-slate-600">Engine</dt>
            <dd>
              {analysis.engine === "deterministic"
                ? "Deterministic rules extract requirements and check every quote against the original text."
                : `${analysis.engine}: AI proposals are merged with deterministic rules; every accepted quote and offset is re-checked against the original text.`}
            </dd>
          </div>
          {meta?.llm_model && (
            <div>
              <dt className="font-semibold text-slate-600">AI model</dt>
              <dd>
                {meta.llm_provider}/{meta.llm_model}
                {meta.llm?.structured_output ? ` (structured output: ${meta.llm.structured_output})` : " (no AI proposal was accepted for this result)"}
                {typeof meta.llm?.latency_ms === "number" ? ` · ${meta.llm.latency_ms} ms` : ""}
              </dd>
            </div>
          )}
          {meta?.llm?.fallback_used && (
            <div>
              <dt className="font-semibold text-slate-600">Fallback</dt>
              <dd data-testid="llm-fallback-status">
                Deterministic rules produced this result; provider output was not used (reason: {meta.llm.fallback_reason || "not_available"}).
              </dd>
            </div>
          )}
          <div>
            <dt className="font-semibold text-slate-600">Meaning check</dt>
            <dd>{analysis.validation_mode || meta?.validation_mode || "deterministic_overlap"} - compares each quote with its requirement using word overlap (no NLI model installed).</dd>
          </div>
          {meta?.segmenter && (
            <div>
              <dt className="font-semibold text-slate-600">Sentence splitter</dt>
              <dd>{meta.segmenter} - how the request was split into source segments.</dd>
            </div>
          )}
          <div>
            <dt className="font-semibold text-slate-600">Prompt / model version</dt>
            <dd>{analysis.prompt_version || meta?.prompt_version || "v1"} · {analysis.model_name} {analysis.model_version}</dd>
          </div>
        </dl>
      </details>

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
