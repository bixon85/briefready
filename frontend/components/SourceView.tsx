"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { Requirement } from "@/lib/types";

const HIGHLIGHT: Record<string, string> = {
  confirmed: "bg-emerald-100/80 text-emerald-800 decoration-emerald-300",
  unclear: "bg-amber-100/90 text-amber-800 decoration-amber-300",
  missing: "bg-rose-100 text-rose-800 decoration-rose-300",
};

export function highlightSource(
  raw: string,
  requirements: Requirement[],
  onHighlightClick?: (id: string) => void,
  activeId?: string | null
): ReactNode[] {
  const ranges = requirements
    .flatMap((req) =>
      req.evidence
        .filter((e) => e.source === "client_brief" && e.end > e.start)
        .map((e) => ({ ...e, status: req.status, label: req.label || req.type, id: req.id }))
    )
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const nodes: ReactNode[] = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.start < cursor) continue;
    if (range.start > cursor) nodes.push(raw.slice(cursor, range.start));
    nodes.push(
      <mark
        key={`${range.start}-${range.end}`}
        data-req-id={range.id}
        role="button"
        tabIndex={0}
        aria-label={`${range.label} · ${range.status}. Open requirement.`}
        title={`${range.label} · ${range.status} (click to open requirement)`}
        onClick={() => onHighlightClick?.(range.id)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onHighlightClick?.(range.id);
          }
        }}
        className={`cursor-pointer rounded px-0.5 underline decoration-2 underline-offset-2 transition ${
          HIGHLIGHT[range.status] || HIGHLIGHT.unclear
        } ${activeId === range.id ? "ring-2 ring-indigo-400 ring-offset-1" : ""}`}
      >
        {raw.slice(range.start, range.end)}
      </mark>
    );
    cursor = range.end;
  }
  if (cursor < raw.length) nodes.push(raw.slice(cursor));
  return nodes;
}

export function SourceView({
  rawText,
  requirements,
  headline,
  activeRequirementId,
  onHighlightClick,
}: {
  rawText: string;
  requirements: Requirement[];
  headline?: string;
  activeRequirementId?: string | null;
  onHighlightClick?: (id: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!activeRequirementId || !container.current) return;
    const target = container.current.querySelector(`[data-req-id="${activeRequirementId}"]`);
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [activeRequirementId]);

  return (
    <div ref={container} className="space-y-5">
      <div>
        <h3 className="mb-2 text-[15px] font-semibold text-ink">Introduction</h3>
        <p className="whitespace-pre-wrap text-[13px] leading-[1.85] text-slate-600">
          {highlightSource(rawText, requirements, onHighlightClick, activeRequirementId)}
        </p>
      </div>
      <div>
        <h3 className="mb-2 text-[15px] font-semibold text-ink">What the analyser found</h3>
        <p className="text-[13px] leading-[1.8] text-slate-600">
          {headline || "Run the analysis to see evidence-linked requirements."}
        </p>
        <div className="mt-3 flex flex-wrap gap-2 text-[10px] font-medium">
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700">● Confirmed — has exact quote</span>
          <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-700">● Unclear — needs a decision</span>
          <span className="rounded-full bg-rose-50 px-2.5 py-1 text-rose-700">● Missing / Conflict — to be confirmed</span>
        </div>
      </div>
      <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4">
        <h4 className="mb-1.5 text-[13px] font-semibold text-indigo-900">Evidence rule</h4>
        <p className="text-[12px] leading-relaxed text-indigo-800/80">
          Nothing is marked confirmed unless its exact words appear in the client text above. Missing information
          becomes a question, never a commitment. Click any highlight to open its requirement.
        </p>
      </div>
    </div>
  );
}
