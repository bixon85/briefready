"use client";

import { CircleAlert, Copy, Send } from "lucide-react";
import type { Finding } from "@/lib/types";

export function ConflictView({
  findings,
  onAskClient,
}: {
  findings: Finding[];
  onAskClient: (finding: Finding) => void;
}) {
  const conflicts = findings.filter((f) => f.type === "conflict");
  if (conflicts.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-line py-10 text-center">
        <CircleAlert size={22} className="mx-auto mb-2 text-slate-300" />
        <p className="text-[12px] font-medium text-slate-500">No conflicts found</p>
        <p className="mt-1 text-[11px] text-slate-400">Contradictory statements would appear here side by side.</p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {conflicts.map((finding) => {
        const quotes = finding.evidence.map((e) => e.quote);
        return (
          <div key={finding.id} className="overflow-hidden rounded-xl border border-rose-100 bg-white">
            <div className="flex items-center gap-2 border-b border-rose-100 bg-rose-50/60 px-3.5 py-2.5">
              <CircleAlert size={14} className="text-rose-500" />
              <span className="text-[12px] font-semibold text-rose-800">{finding.issue}</span>
              <span className="ml-auto rounded bg-rose-100 px-1.5 py-0.5 text-[9px] font-semibold text-rose-700">
                ⚠ Conflict
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 p-3.5">
              {(quotes.length ? quotes : [finding.trigger_text]).map((quote, index) => (
                <div key={index} className="rounded-lg border border-line bg-slate-50/70 p-3">
                  <p className="mb-1.5 text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                    Statement {index + 1}
                  </p>
                  <p className="text-[12px] leading-relaxed text-slate-700">
                    {quote.split(new RegExp(`(${finding.trigger_text || "XXX"})`, "gi")).map((part, i) =>
                      part.toLowerCase() === (finding.trigger_text || "").toLowerCase() ? (
                        <mark key={i} className="rounded bg-rose-100 px-0.5 text-rose-800">{part}</mark>
                      ) : part
                    )}
                  </p>
                </div>
              ))}
            </div>
            <div className="border-t border-line px-3.5 py-3">
              <p className="text-[11px] leading-relaxed text-slate-600">
                <span className="font-semibold">Why it matters: </span>{finding.why_it_matters}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                <span className="font-semibold">What could go wrong: </span>{finding.what_could_go_wrong}
              </p>
              <div className="mt-3 flex items-center gap-2">
                <button
                  onClick={() => navigator.clipboard?.writeText(finding.clarification_question)}
                  className="flex h-7 items-center gap-1.5 rounded-lg border border-line px-2.5 text-[10.5px] font-medium text-slate-600 hover:border-indigo-200"
                >
                  <Copy size={12} /> Copy question
                </button>
                <button
                  onClick={() => onAskClient(finding)}
                  className="flex h-7 items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 text-[10.5px] font-semibold text-white hover:bg-indigo-700"
                >
                  <Send size={12} /> Mark “ask client”
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
