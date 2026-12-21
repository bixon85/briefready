"use client";

import { Check, Save } from "lucide-react";

const SECTIONS: { key: string; label: string; rows: number }[] = [
  { key: "overview", label: "Overview", rows: 3 },
  { key: "goals", label: "Goals", rows: 4 },
  { key: "scope", label: "Confirmed scope", rows: 5 },
  { key: "out_of_scope", label: "Out of scope", rows: 2 },
  { key: "acceptance", label: "Acceptance criteria", rows: 4 },
  { key: "open_questions", label: "Open questions", rows: 5 },
  { key: "assumptions", label: "Assumptions & approval note", rows: 3 },
  { key: "risk_summary", label: "Risk summary", rows: 2 },
];

export function BriefView({
  content,
  onChange,
  onSave,
  onApprove,
  approved,
  dirty,
  saving,
}: {
  content: Record<string, string>;
  onChange: (key: string, value: string) => void;
  onSave: () => void;
  onApprove: () => void;
  approved: boolean;
  dirty: boolean;
  saving: boolean;
}) {
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-[15px] font-semibold text-ink">{content.title || "Scope Brief"}</h3>
          <p className="mt-0.5 text-[11px] text-slate-400">
            Edit freely — your changes are saved and copied exactly as written.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onSave}
            disabled={!dirty || saving}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-[11px] font-medium text-slate-600 transition enabled:hover:border-indigo-200 disabled:opacity-50"
          >
            <Save size={13} /> {saving ? "Saving..." : "Save edits"}
          </button>
          <button
            onClick={onApprove}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-[11px] font-semibold text-white transition hover:bg-emerald-700"
          >
            <Check size={13} /> {approved ? "Approved" : "Approve"}
          </button>
        </div>
      </div>

      {SECTIONS.map((section) => (
        <label key={section.key} className="block">
          <span className="mb-1.5 block text-[12px] font-semibold text-ink">{section.label}</span>
          <textarea
            value={content[section.key] ?? ""}
            onChange={(event) => onChange(section.key, event.target.value)}
            rows={section.rows}
            className="thin-scroll w-full resize-y rounded-xl border border-line bg-white px-3.5 py-2.5 text-[12.5px] leading-relaxed text-slate-600 outline-none transition focus:border-indigo-300 focus:ring-2 focus:ring-indigo-50"
          />
        </label>
      ))}
    </div>
  );
}
