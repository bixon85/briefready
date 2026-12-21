"use client";

import { Check, CircleAlert, CircleHelp, ShieldCheck, Lightbulb, UserCheck } from "lucide-react";
import type { EvidenceStatus, Status } from "@/lib/types";

const STATUS_STYLE: Record<Status, { icon: typeof Check; label: string; cls: string }> = {
  confirmed: { icon: Check, label: "Confirmed", cls: "bg-emerald-50 text-emerald-700 border-emerald-100" },
  unclear: { icon: CircleHelp, label: "Unclear", cls: "bg-amber-50 text-amber-700 border-amber-100" },
  missing: { icon: CircleAlert, label: "Missing", cls: "bg-rose-50 text-rose-700 border-rose-100" },
};

const EVIDENCE_STYLE: Record<EvidenceStatus, { icon: typeof Check; label: string; cls: string }> = {
  evidence_backed: { icon: ShieldCheck, label: "Evidence-backed", cls: "bg-emerald-50 text-emerald-700" },
  needs_confirmation: { icon: CircleHelp, label: "Needs confirmation", cls: "bg-slate-100 text-slate-500" },
  suggested_idea: { icon: Lightbulb, label: "Suggested idea", cls: "bg-violet-50 text-violet-700" },
  human_approved: { icon: UserCheck, label: "Human approved", cls: "bg-indigo-50 text-indigo-700" },
};

export function StatusBadge({ status }: { status: Status }) {
  const style = STATUS_STYLE[status] || STATUS_STYLE.unclear;
  const Icon = style.icon;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9.5px] font-semibold ${style.cls}`}>
      <Icon size={11} /> {style.label}
    </span>
  );
}

export function ConflictBadge({ conflict }: { conflict: boolean }) {
  if (!conflict) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[9.5px] font-semibold text-rose-700">
      <CircleAlert size={11} /> Conflict
    </span>
  );
}

export function EvidenceTag({ status }: { status: EvidenceStatus }) {
  const style = EVIDENCE_STYLE[status] || EVIDENCE_STYLE.needs_confirmation;
  const Icon = style.icon;
  return (
    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-medium ${style.cls}`}>
      <Icon size={10} /> {style.label}
    </span>
  );
}
