"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Download,
  FileText,
  History,
  ListChecks,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import { studioApi } from "@/lib/studio-api";
import type { Analysis, MeResponse } from "@/lib/types";
import {
  cn,
  downloadSrsPdf,
  formatDateTime,
  humanize,
  isAfter,
  latestAnswerAt,
  type VerifiedDownload,
} from "../helpers";
import {
  Badge,
  EmptyState,
  GuidedFooter,
  LoadingCard,
  Modal,
  Notice,
  SectionCard,
  StepScaffold,
  PRIMARY_BTN,
  QUIET_BTN,
  SECONDARY_BTN,
  type Tone,
} from "../ui";

function statusTone(status?: string | null): Tone {
  const value = String(status || "").toUpperCase();
  if (["APPROVED", "CONFIRMED", "CLIENT_CONFIRMED", "PASS", "PASSED", "TRACED_TO_SOURCE", "EVIDENCE_BACKED"].includes(value)) return "green";
  if (["TBD", "OPEN", "NEEDS_CONFIRMATION", "DRAFT", "FAIL", "FAILED", "UNVERIFIED"].includes(value)) return "amber";
  if (["PROPOSED", "TEAM_PROPOSED"].includes(value)) return "violet";
  return "slate";
}

function statusLabel(status?: string | null): string {
  const value = String(status || "").toUpperCase();
  if (value === "TBD" || value === "OPEN" || value === "NEEDS_CONFIRMATION") return "Needs confirmation";
  if (value === "TEAM_PROPOSED" || value === "PROPOSED") return "Team suggestion";
  if (value === "CLIENT_CONFIRMED") return "Client confirmed";
  if (value === "CONFIRMED") return "Confirmed";
  return humanize(status || "");
}

function hasTbdToken(text: string): boolean {
  return /\bTBD-\d+\b|\bTBD\b/.test(String(text || ""));
}

function renderInline(text: string): ReactNode {
  const parts = String(text ?? "").split(/(TBD-\d+|\bTBD\b|CLIENT_CONFIRMED|TEAM_PROPOSED|PROPOSED)/g);
  return parts.map((part, index) => {
    if (/^TBD(-\d+)?$/.test(part)) {
      return (
        <mark key={index} className="rounded bg-amber-200/80 px-1 py-0.5 text-[0.92em] font-semibold text-amber-950">
          {part === "TBD" ? "TBD — needs confirmation" : part}
        </mark>
      );
    }
    if (part === "TEAM_PROPOSED" || part === "PROPOSED") {
      return (
        <span key={index} className="rounded bg-violet-100 px-1 py-0.5 text-[0.92em] font-semibold text-violet-800">
          Team suggestion
        </span>
      );
    }
    if (part === "CLIENT_CONFIRMED") {
      return (
        <span key={index} className="rounded bg-emerald-100 px-1 py-0.5 text-[0.92em] font-semibold text-emerald-800">
          Client confirmed
        </span>
      );
    }
    return <span key={index}>{part}</span>;
  });
}

function listItemText(item: any): string {
  if (typeof item === "string") return item;
  return String(item?.text ?? item?.label ?? "");
}

function listItemStatus(item: any): string {
  return typeof item === "object" && item ? String(item.status || "") : "";
}

// ---------------------------------------------------------------------------
// Read-only document blocks
// ---------------------------------------------------------------------------
function DocBlocks({ blocks, depth = 0 }: { blocks: any[]; depth?: number }) {
  return (
    <div className={cn("space-y-3", depth > 0 && "mt-2")}>
      {(blocks || []).map((block, index) => {
        if (!block) return null;
        if (block.type === "paragraph") {
          const text = String(block.text || "");
          const flagged = hasTbdToken(text) || ["TBD", "NEEDS_CONFIRMATION"].includes(String(block.status || "").toUpperCase());
          return (
            <div key={index} className={cn("rounded-xl px-3.5 py-3 text-sm leading-relaxed", flagged ? "border border-amber-200 bg-amber-50/70 text-amber-950" : "bg-slate-50/70 text-slate-700")}>
              {flagged && (
                <span className="mb-1.5 inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                  <AlertTriangle size={11} aria-hidden="true" /> Needs confirmation
                </span>
              )}
              <p className="whitespace-pre-wrap break-words">{renderInline(text)}</p>
            </div>
          );
        }
        if (block.type === "list") {
          return (
            <ul key={index} className="space-y-1.5 pl-1">
              {(block.items || []).map((item: any, itemIndex: number) => {
                const text = listItemText(item);
                const status = listItemStatus(item);
                const flagged = hasTbdToken(text) || ["TBD", "OPEN", "NEEDS_CONFIRMATION"].includes(status.toUpperCase());
                return (
                  <li key={itemIndex} className={cn("flex items-start gap-2.5 rounded-xl px-3 py-2 text-sm leading-relaxed", flagged ? "border border-amber-200 bg-amber-50/70 text-amber-950" : "text-slate-700")}>
                    <span className={cn("mt-2 h-1.5 w-1.5 shrink-0 rounded-full", flagged ? "bg-amber-500" : "bg-violet-400")} aria-hidden="true" />
                    <span className="min-w-0 flex-1 break-words">
                      {renderInline(text)}
                      {status && (
                        <span className="ml-2 inline-block align-middle">
                          <Badge tone={statusTone(status)}>{statusLabel(status)}</Badge>
                        </span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          );
        }
        if (block.type === "table") {
          return (
            <figure key={index} className="min-w-0">
              {block.caption && <figcaption className="mb-1.5 text-xs font-semibold text-slate-500">{block.caption}</figcaption>}
              <div className="thin-scroll max-w-full overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      {(block.headers || []).map((header: string, hi: number) => (
                        <th key={hi} scope="col" className="whitespace-nowrap border-b border-slate-200 px-3 py-2 font-semibold">
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(block.rows || []).map((row: any[], ri: number) => (
                      <tr key={ri} className="border-b border-slate-100 last:border-0">
                        {(row || []).map((cell: any, ci: number) => {
                          const text = String(cell ?? "");
                          const flagged = hasTbdToken(text);
                          return (
                            <td key={ci} className={cn("max-w-[340px] px-3 py-2 align-top leading-relaxed", flagged ? "bg-amber-50/80 font-medium text-amber-950" : "text-slate-700")}>
                              <span className="break-words">{renderInline(text)}</span>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </figure>
          );
        }
        if (block.type === "subsection") {
          return (
            <section key={index} className={cn("rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4", depth > 0 && "bg-slate-50/40")}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-slate-900">
                  {block.number ? `${block.number} ` : ""}
                  {block.title}
                </h4>
                {block.status && <Badge tone={statusTone(block.status)}>{statusLabel(block.status)}</Badge>}
              </div>
              <DocBlocks blocks={block.blocks || []} depth={depth + 1} />
            </section>
          );
        }
        return null;
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Structured section editor
// ---------------------------------------------------------------------------
function cleanBlocks(blocks: any[]): any[] {
  return (blocks || []).map((block) => {
    if (!block || typeof block !== "object") return block;
    if (block.type === "list") {
      const items = (block.items || [])
        .map((item: any) => (typeof item === "string" ? item : item))
        .filter((item: any) => listItemText(item).trim().length > 0);
      return { ...block, items };
    }
    if (block.type === "table") {
      const rows = (block.rows || []).filter((row: any[]) => (row || []).some((cell) => String(cell ?? "").trim().length > 0));
      return { ...block, rows };
    }
    if (block.type === "subsection") {
      return { ...block, blocks: cleanBlocks(block.blocks || []) };
    }
    return block;
  });
}

function EditableBlocks({ blocks, onChange }: { blocks: any[]; onChange: (next: any[]) => void }) {
  const updateBlock = (index: number, next: any) => onChange(blocks.map((block, i) => (i === index ? next : block)));

  return (
    <div className="space-y-4">
      {blocks.map((block, index) => {
        if (!block) return null;
        if (block.type === "paragraph") {
          return (
            <div key={index} className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Paragraph {block.status ? `· ${statusLabel(block.status)}` : ""}</span>
                {hasTbdToken(block.text || "") && <Badge tone="amber">Contains TBD — needs confirmation</Badge>}
              </div>
              <textarea
                aria-label={`Paragraph ${index + 1}`}
                value={block.text || ""}
                onChange={(event) => updateBlock(index, { ...block, text: event.target.value })}
                rows={Math.min(12, Math.max(3, Math.ceil(String(block.text || "").length / 95)))}
                className="thin-scroll w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm leading-relaxed text-slate-800 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-100"
              />
            </div>
          );
        }
        if (block.type === "list") {
          const items: any[] = block.items || [];
          const setItems = (next: any[]) => updateBlock(index, { ...block, items: next });
          return (
            <div key={index} className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Bullet list ({items.length})</span>
                <button type="button" onClick={() => setItems([...items, ""])} className={QUIET_BTN}>
                  <Plus size={13} aria-hidden="true" /> Add bullet
                </button>
              </div>
              <div className="space-y-2">
                {items.map((item, itemIndex) => {
                  const text = listItemText(item);
                  const update = (nextText: string) => {
                    const next = [...items];
                    next[itemIndex] = typeof item === "object" && item ? { ...item, text: nextText } : nextText;
                    setItems(next);
                  };
                  return (
                    <div key={itemIndex} className="flex items-start gap-2">
                      <textarea
                        aria-label={`Bullet ${itemIndex + 1}`}
                        value={text}
                        onChange={(event) => update(event.target.value)}
                        rows={2}
                        className="thin-scroll min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm leading-relaxed text-slate-800 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-100"
                      />
                      <button
                        type="button"
                        onClick={() => setItems(items.filter((_, i) => i !== itemIndex))}
                        aria-label={`Remove bullet ${itemIndex + 1}`}
                        className="mt-1 rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
                {items.length === 0 && <p className="text-xs text-slate-400">This list is empty. Add a bullet or keep the section as is.</p>}
              </div>
            </div>
          );
        }
        if (block.type === "table") {
          const rows: any[][] = block.rows || [];
          const headers: string[] = block.headers || [];
          const columnCount = Math.max(headers.length, ...rows.map((row) => (row || []).length), 1);
          const setRows = (next: any[][]) => updateBlock(index, { ...block, rows: next });
          const setCell = (rowIndex: number, colIndex: number, value: string) => {
            const next = rows.map((row, ri) => {
              if (ri !== rowIndex) return row;
              const copy = [...(row || [])];
              while (copy.length < columnCount) copy.push("");
              copy[colIndex] = value;
              return copy;
            });
            setRows(next);
          };
          return (
            <div key={index} className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Table{block.caption ? ` · ${block.caption}` : ""}</span>
                <button
                  type="button"
                  onClick={() => setRows([...rows, Array.from({ length: columnCount }, () => "")])}
                  className={QUIET_BTN}
                >
                  <Plus size={13} aria-hidden="true" /> Add row
                </button>
              </div>
              <div className="thin-scroll max-w-full overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      {Array.from({ length: columnCount }).map((_, ci) => (
                        <th key={ci} className="min-w-[140px] border-b border-slate-200 px-2.5 py-2 font-semibold">
                          {headers[ci] || `Column ${ci + 1}`}
                        </th>
                      ))}
                      <th className="w-8 border-b border-slate-200 px-1 py-2" aria-label="Row actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, ri) => (
                      <tr key={ri} className="border-b border-slate-100 last:border-0">
                        {Array.from({ length: columnCount }).map((_, ci) => (
                          <td key={ci} className="p-1.5 align-top">
                            <textarea
                              aria-label={`Row ${ri + 1}, column ${ci + 1}`}
                              value={String(row?.[ci] ?? "")}
                              onChange={(event) => setCell(ri, ci, event.target.value)}
                              rows={2}
                              className="thin-scroll w-full min-w-[130px] rounded-lg border border-slate-200 px-2 py-1.5 text-xs leading-relaxed text-slate-800 outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100"
                            />
                          </td>
                        ))}
                        <td className="p-1.5 align-top">
                          <button
                            type="button"
                            onClick={() => setRows(rows.filter((_, i) => i !== ri))}
                            aria-label={`Remove row ${ri + 1}`}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                          >
                            <Trash2 size={13} aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {rows.length === 0 && <p className="mt-2 text-xs text-slate-400">No rows yet. Generated tables should not be empty — add a row before saving.</p>}
            </div>
          );
        }
        if (block.type === "subsection") {
          return (
            <div key={index} className="rounded-2xl border border-violet-100 bg-violet-50/30 p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold text-slate-900">
                  {block.number ? `${block.number} ` : ""}
                  {block.title}
                </p>
                {block.status && <Badge tone={statusTone(block.status)}>{statusLabel(block.status)}</Badge>}
              </div>
              <EditableBlocks blocks={block.blocks || []} onChange={(next) => updateBlock(index, { ...block, blocks: next })} />
            </div>
          );
        }
        return <p key={index} className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">This block type ({String(block.type)}) is read-only here.</p>;
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Validation, TBD, traceability details
// ---------------------------------------------------------------------------
function ValidationPanel({ validation }: { validation: any }) {
  const checks: any[] = validation?.checks || [];
  const passed = validation?.checks_passed ?? 0;
  const total = validation?.checks_total ?? checks.length;
  return (
    <SectionCard
      title={
        <span className="flex items-center gap-2">
          <ListChecks size={17} className="text-violet-600" aria-hidden="true" /> Validation
        </span>
      }
      subtitle="Structural checks run on this SRS version. Passing them confirms completeness and traceability — not that every decision is resolved."
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={validation?.passed ? "green" : "red"} icon>
          {validation?.passed ? "Validation passed" : "Validation failed"}
        </Badge>
        <span className="text-sm font-semibold text-slate-700">
          {passed} / {total} checks passed
        </span>
      </div>
      <div className="mt-3 space-y-1.5">
        {checks.map((check: any) => (
          <details key={check.name} className={cn("rounded-xl border px-3 py-2", check.passed ? "border-slate-200 bg-white" : "border-rose-200 bg-rose-50/60")}>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm">
              <span className={cn("font-medium", check.passed ? "text-slate-700" : "font-semibold text-rose-900")}>{humanize(check.name)}</span>
              <span className={cn("inline-flex shrink-0 items-center gap-1 text-xs font-bold", check.passed ? "text-emerald-700" : "text-rose-700")}>
                {check.passed ? <CheckCircle2 size={14} aria-hidden="true" /> : <CircleAlert size={14} aria-hidden="true" />}
                {check.passed ? "Passed" : "Failed"}
              </span>
            </summary>
            <p className={cn("mt-1.5 text-xs leading-relaxed", check.passed ? "text-slate-500" : "text-rose-800")}>{check.detail || "No detail recorded."}</p>
          </details>
        ))}
      </div>
      {validation?.note && <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600">{validation.note}</p>}
      {validation?.semantic && (
        <p className="mt-2 text-xs leading-relaxed text-slate-500">
          Semantic review: {typeof validation.semantic === "string" ? validation.semantic : JSON.stringify(validation.semantic)}
        </p>
      )}
    </SectionCard>
  );
}

function TraceabilityDetails({ doc }: { doc: any }) {
  const frs: any[] = doc.functional_requirements || doc.content?.functional_requirements || [];
  const trace: any[] = doc.traceability || doc.content?.traceability || [];
  const traceById = useMemo(() => {
    const map = new Map<string, any>();
    for (const row of trace) map.set(String(row.srs_requirement_id || ""), row);
    return map;
  }, [trace]);

  return (
    <SectionCard
      title={
        <span className="flex items-center gap-2">
          <FileText size={17} className="text-violet-600" aria-hidden="true" /> Functional requirements &amp; traceability ({frs.length})
        </span>
      }
      subtitle="Every functional requirement keeps a unique ID, its source requirement link and the evidence behind it: an exact quote from the request or the human-approved answer that confirmed it."
    >
      {frs.length === 0 ? (
        <p className="text-sm text-slate-500">No functional requirements were recorded in this SRS version.</p>
      ) : (
        <div className="thin-scroll max-h-[520px] space-y-2.5 overflow-y-auto pr-1">
          {frs.map((fr) => {
            const traceRow = traceById.get(String(fr.id || ""));
            const evidence: any[] = fr.evidence || traceRow?.evidence || [];
            const acceptance = String(fr.acceptance_criteria || "");
            const needsAcceptance = hasTbdToken(acceptance);
            return (
              <article key={fr.id} className="rounded-xl border border-slate-200 bg-white p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-violet-50 px-2 py-0.5 font-mono text-xs font-bold text-violet-800">{fr.id}</span>
                  <Badge tone={statusTone(fr.status)}>{statusLabel(fr.status || "CONFIRMED")}</Badge>
                  {fr.approval_state && <Badge tone={fr.approval_state === "APPROVED_BASELINE" ? "green" : "slate"}>{humanize(fr.approval_state)}</Badge>}
                  {traceRow?.status && <Badge tone={statusTone(traceRow.status)}>{humanize(traceRow.status)}</Badge>}
                  {needsAcceptance && (
                    <Badge tone="amber" icon>
                      Needs confirmation
                    </Badge>
                  )}
                </div>
                <p className="mt-2 text-sm font-semibold leading-snug text-slate-900">{fr.statement || fr.title || fr.description}</p>
                <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs leading-relaxed text-slate-500 sm:grid-cols-2">
                  <div>
                    <dt className="inline font-semibold text-slate-600">Source requirement IDs: </dt>
                    <dd className="inline break-words">{(fr.source_requirement_ids || traceRow?.source_requirement_ids || []).join(", ") || "None recorded"}</dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold text-slate-600">SRS section: </dt>
                    <dd className="inline">{fr.section || traceRow?.section || "—"}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="inline font-semibold text-slate-600">Acceptance criteria: </dt>
                    <dd className="inline">{acceptance ? renderInline(acceptance) : "Not recorded"}</dd>
                  </div>
                  {evidence.length > 0 && (
                    <div className="sm:col-span-2">
                      <dt className="font-semibold text-slate-600">Evidence behind this requirement:</dt>
                      <dd className="mt-1 space-y-1">
                        {evidence.map((ev, index) => {
                          // Human-approved answers are first-class evidence: they
                          // have no client quote, only the answer, the question it
                          // settled, the approver and the timestamp.
                          if (ev?.type === "human_approval" || (!ev?.quote && (ev?.answer || ev?.approved_by))) {
                            const approvedAt = formatDateTime(ev.approved_at);
                            const approver = ev.approved_by ? `Approved by ${ev.approved_by}` : "Approved by a human";
                            return (
                              <div key={index} className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-slate-700">
                                <p className="font-medium text-slate-800">
                                  Human-approved answer: “{ev.answer || "Not recorded"}”
                                </p>
                                {ev.question && <p className="mt-0.5 text-slate-600">Resolved question: “{ev.question}”</p>}
                                <p className="mt-0.5 text-slate-500">
                                  {approver}
                                  {approvedAt ? ` · ${approvedAt}` : ""}
                                  {ev.question_id ? ` · question ${ev.question_id}` : ""}
                                </p>
                              </div>
                            );
                          }
                          if (ev?.quote) {
                            return (
                              <p key={index} className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-slate-700">
                                “{ev.quote}”
                                {typeof ev.start_char === "number" && typeof ev.end_char === "number" && (
                                  <span className="ml-1 text-slate-400">
                                    (characters {ev.start_char}–{ev.end_char})
                                  </span>
                                )}
                              </p>
                            );
                          }
                          return (
                            <p key={index} className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-slate-500">
                              No source quote or human approval is attached to this evidence row.
                            </p>
                          );
                        })}
                      </dd>
                    </div>
                  )}
                </dl>
              </article>
            );
          })}
        </div>
      )}
    </SectionCard>
  );
}

// ---------------------------------------------------------------------------
// Main Step 5 component
// ---------------------------------------------------------------------------
export function Step5Srs({
  projectId,
  requestId,
  projectName,
  me,
  can,
  onBack,
  onGoToScope,
  onContinue,
  onExit,
  onProjectChanged,
  notify,
}: {
  projectId: string;
  requestId: string;
  projectName: string;
  me: MeResponse;
  can: (action: string) => boolean;
  onBack: () => void;
  onGoToScope: () => void;
  onContinue: () => void;
  onExit: () => void;
  onProjectChanged?: () => void | Promise<void>;
  notify?: (message: string) => void;
}) {
  const [project, setProject] = useState<any | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [docs, setDocs] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sectionId, setSectionId] = useState("1.1");
  const [fullView, setFullView] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editBlocks, setEditBlocks] = useState<any[]>([]);
  const [confirmAction, setConfirmAction] = useState<"" | "approve" | "regenerate">("");
  const [confirmError, setConfirmError] = useState("");
  const [pdfState, setPdfState] = useState<VerifiedDownload | null>(null);
  const [pdfError, setPdfError] = useState("");
  const [showTbds, setShowTbds] = useState(true);
  const sectionTopRef = useRef<HTMLDivElement>(null);

  const canEdit = can("studio.edit");
  const canApprove = can("studio.approve");

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [projectData, analysisData, srsList] = await Promise.all([
        studioApi.getProject(projectId),
        api.getAnalysis(requestId).catch(() => null),
        studioApi.listSrs(projectId),
      ]);
      setProject(projectData);
      setAnalysis(analysisData);
      setDocs(srsList || []);
      setSelectedId((current) => {
        if (current && (srsList || []).some((doc) => doc.id === current)) return current;
        return srsList?.[0]?.id || "";
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load the SRS document");
    } finally {
      setLoading(false);
    }
  }, [projectId, requestId]);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = useMemo(() => docs.find((doc) => doc.id === selectedId) || null, [docs, selectedId]);
  const sections: any[] = selected?.content?.sections || [];
  const sectionIndex = Math.max(0, sections.findIndex((section) => section.id === sectionId));
  const section = sections[sectionIndex] || sections[0] || null;

  useEffect(() => {
    // Keep the selected section valid whenever the document changes.
    if (!sections.length) return;
    if (!sections.some((item) => item.id === sectionId)) {
      const preferred = sections.find((item) => item.id === "1.1") || sections[0];
      setSectionId(preferred.id);
    }
  }, [sections, sectionId]);

  useEffect(() => {
    setEditing(false);
    setEditBlocks([]);
    setPdfState(null);
    setPdfError("");
    setError("");
    setNotice("");
  }, [selected?.id]);

  const validation = selected?.validation || selected?.content?.validation || {};
  const tbdList: any[] = selected?.tbd_list || selected?.content?.tbd_list || [];
  const revisionList: any[] = selected?.content?.revisions || [];
  const latestAnswer = useMemo(() => latestAnswerAt(analysis), [analysis]);
  const baseline = project?.baseline || null;
  const latestApproved = docs.find((doc) => doc.status === "approved") || null;

  const staleReasons = useMemo(() => {
    const reasons: string[] = [];
    if (!selected) return reasons;
    if (baseline?.baseline_id && selected.baseline_id && selected.baseline_id !== baseline.baseline_id) {
      reasons.push(`A newer approved baseline (v${baseline.version}) exists. This SRS was generated from baseline v${selected.content?.meta?.baseline_version ?? "an earlier version"}.`);
    }
    if (latestAnswer && selected.created_at && isAfter(latestAnswer, selected.created_at)) {
      reasons.push("Your earlier answer changed after this SRS version was created.");
    }
    return reasons;
  }, [selected, baseline, latestAnswer]);

  const statusLabelTop = selected
    ? selected.status === "approved"
      ? "Approved"
      : validation?.passed
        ? "Validated draft"
        : "Draft"
    : "Draft";

  const goToSection = (nextId: string, options?: { scroll?: boolean }) => {
    setFullView(false);
    setEditing(false);
    setEditBlocks([]);
    setSectionId(nextId);
    if (options?.scroll !== false) {
      window.setTimeout(() => sectionTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 30);
    }
  };

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------
  const generateFirst = async () => {
    setBusy("generate");
    setError("");
    try {
      const created = await studioApi.generateSrs(projectId);
      const list = await studioApi.listSrs(projectId);
      setDocs(list || []);
      if (created?.id) setSelectedId(created.id);
      setNotice(`SRS draft v${created.version} created from approved baseline v${created.content?.meta?.baseline_version ?? baseline?.version ?? 1}.`);
      notify?.(`SRS draft v${created.version} created.`);
      await onProjectChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the SRS document. Your approved scope is unchanged — retry.");
    } finally {
      setBusy("");
    }
  };

  const regenerate = async () => {
    setBusy("regenerate");
    setConfirmError("");
    try {
      const created = await studioApi.generateSrs(projectId);
      const list = await studioApi.listSrs(projectId);
      setDocs(list || []);
      if (created?.id) setSelectedId(created.id);
      setConfirmAction("");
      setNotice(`New draft v${created.version} created. Earlier versions are preserved and unchanged.`);
      notify?.(`SRS draft v${created.version} created.`);
      await onProjectChanged?.();
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : "Could not create a new draft version");
    } finally {
      setBusy("");
    }
  };

  const runValidation = async () => {
    if (!selected) return;
    setBusy("validate");
    setError("");
    setNotice("");
    try {
      const updated = await studioApi.patchSrs(projectId, selected.id, {
        sections: selected.content?.sections || [],
        note: "Validation re-run",
        author: me.user.name || me.user.email || "project owner",
      });
      setDocs((current) => current.map((doc) => (doc.id === updated.id ? updated : doc)));
      setNotice(updated.validation?.passed ? `Validation passed: ${updated.validation.checks_passed}/${updated.validation.checks_total} checks.` : "Validation found issues — review the Validation panel.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not run validation");
    } finally {
      setBusy("");
    }
  };

  const approve = async (autoContinue = false) => {
    if (!selected) return;
    setBusy("approve");
    setConfirmError("");
    setError("");
    try {
      const updated = await studioApi.approveSrs(projectId, selected.id);
      setDocs((current) => current.map((doc) => (doc.id === updated.id ? updated : doc)));
      setConfirmAction("");
      setNotice(`SRS v${updated.version} approved and frozen. You can now prepare the development plan.`);
      notify?.(`SRS v${updated.version} approved.`);
      await onProjectChanged?.();
      if (autoContinue) onContinue();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not approve the SRS";
      setConfirmError(message);
      if (autoContinue) setError(message);
    } finally {
      setBusy("");
    }
  };

  const exportPdf = async () => {
    if (!selected) return;
    setBusy("pdf");
    setPdfError("");
    setPdfState(null);
    try {
      const result = await downloadSrsPdf(projectId, selected.id, `srs-v${selected.version}.pdf`);
      setPdfState(result);
      notify?.(`SRS PDF downloaded (${Math.round(result.size / 1024)} KB, verified).`);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : "PDF export failed. The SRS is safe in the app — retry export.");
    } finally {
      setBusy("");
    }
  };

  const startEdit = () => {
    if (!section || !selected) return;
    if (selected.status === "approved") {
      setError("Approved SRS is immutable. Create a new draft version to make changes.");
      return;
    }
    if (!canEdit) return;
    setEditBlocks(JSON.parse(JSON.stringify(section.blocks || [])));
    setEditing(true);
    setError("");
    setNotice("");
  };

  const saveSection = async () => {
    if (!selected || !section) return;
    setBusy("save");
    setError("");
    try {
      const nextSections = sections.map((item) => (item.id === section.id ? { ...item, blocks: cleanBlocks(editBlocks) } : item));
      const updated = await studioApi.patchSrs(projectId, selected.id, {
        sections: nextSections,
        note: `Edited section ${section.id}`,
        author: me.user.name || me.user.email || "project owner",
      });
      setDocs((current) => current.map((doc) => (doc.id === updated.id ? updated : doc)));
      setEditing(false);
      setEditBlocks([]);
      const v = updated.validation || {};
      setNotice(
        v.passed
          ? `Section saved. Validation passed (${v.checks_passed}/${v.checks_total} checks) and revisions were updated.`
          : `Section saved, but validation now has failing checks (${v.checks_passed}/${v.checks_total}). Review the Validation panel.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Not saved yet. Retry saving; your edits are still here.");
    } finally {
      setBusy("");
    }
  };

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------
  if (loading) {
    return (
      <StepScaffold step={5} title="Your software specification" intro="Loading your SRS document…" onExit={onExit}>
        <LoadingCard label="Loading SRS documents…" />
      </StepScaffold>
    );
  }

  if (loadError) {
    return (
      <StepScaffold step={5} title="Your software specification" intro="We could not load the SRS documents." onExit={onExit}>
        <Notice
          tone="red"
          title="SRS could not be loaded"
          action={
            <button type="button" onClick={() => void load()} className={PRIMARY_BTN}>
              <RefreshCw size={15} aria-hidden="true" /> Retry
            </button>
          }
        >
          {loadError}
        </Notice>
        <GuidedFooter onBack={onBack} />
      </StepScaffold>
    );
  }

  if (!baseline) {
    return (
      <StepScaffold step={5} title="Your software specification" intro="An SRS can only be generated from an approved project baseline." onExit={onExit}>
        <Notice
          tone="amber"
          title="Approve your project scope first"
          action={
            <button type="button" onClick={onGoToScope} className={PRIMARY_BTN}>
              Go to Step 4 — Confirm scope
            </button>
          }
        >
          Step 5 creates the specification from your approved baseline, not from a draft. Return to Step 4 and approve the project scope.
        </Notice>
        <GuidedFooter onBack={onBack} />
      </StepScaffold>
    );
  }

  // No SRS generated yet for this approved baseline.
  if (!selected) {
    return (
      <StepScaffold
        step={5}
        title="Your software specification"
        intro="BriefReady will prepare a structured SRS from the approved project scope. Nothing is invented: open decisions stay marked “Needs confirmation”."
        onExit={onExit}
        headerAside={<span className="text-xs font-semibold text-slate-500">Baseline v{baseline.version} approved</span>}
        footer={
          <GuidedFooter
            onBack={onBack}
            backLabel="Back to scope"
            onNext={() => void generateFirst()}
            nextLabel={busy === "generate" ? "Creating your SRS…" : "Create my SRS document"}
            busy={busy === "generate"}
          />
        }
      >
        {error && (
          <Notice
            tone="red"
            title="Could not create the SRS"
            action={
              <button type="button" onClick={() => void generateFirst()} disabled={busy === "generate"} className={SECONDARY_BTN}>
                <RefreshCw size={14} aria-hidden="true" /> Retry
              </button>
            }
          >
            {error} Your approved scope is unchanged.
          </Notice>
        )}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_6px_24px_rgba(76,66,140,0.05)] sm:p-7">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="green" icon>
              Baseline v{baseline.version} approved
            </Badge>
            <Badge tone="violet">29 standard sections</Badge>
            <Badge tone="amber">Open decisions stay visible</Badge>
          </div>
          <h2 className="mt-4 text-lg font-bold text-slate-900">What your SRS will include</h2>
          <ul className="mt-3 grid gap-2.5 text-sm leading-relaxed text-slate-600 sm:grid-cols-2">
            {[
              ["All 29 IEEE-style sections", "Cover, revision history, product scope, system features, interfaces, non-functional needs and appendices."],
              ["Unique functional requirement IDs", "Every FR links back to its source requirement and the exact quote from your original request."],
              ["Explicit open decisions", "Unresolved items appear as TBD — needs confirmation, never replaced with invented values."],
              ["Validation & traceability", "Automated structural checks plus a traceability map you can review before approval."],
            ].map(([title, detail]) => (
              <li key={title} className="flex items-start gap-2 rounded-xl bg-slate-50/80 px-3 py-2.5">
                <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
                <span>
                  <span className="block font-semibold text-slate-800">{title}</span>
                  <span className="text-xs text-slate-500">{detail}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs leading-relaxed text-slate-500">
            The document is generated by the deterministic SRS composer from baseline v{baseline.version} (ID {baseline.baseline_id || baseline.id}). Regenerating later creates a new
            version; approved versions are never overwritten.
          </p>
        </div>
      </StepScaffold>
    );
  }

  const selectedSection = section;
  const versionChips = [...docs].sort((a, b) => (b.version || 0) - (a.version || 0));
  const disabledApproveReason = selected.status === "approved"
    ? "This SRS version is already approved and immutable."
    : !validation?.passed
      ? "Validation must pass before this SRS can be approved."
      : !canApprove
        ? "Your role cannot approve SRS documents. Ask a workspace owner or admin for approval access."
        : "";

  return (
    <StepScaffold
      step={5}
      title="Your software specification"
      intro="BriefReady has prepared a structured SRS from the approved project scope. Review it section by section, edit drafts, validate and approve."
      onExit={onExit}
      width="wide"
      stickyFooter
      headerAside={<span className="text-xs font-semibold text-slate-500">Baseline v{selected.content?.meta?.baseline_version ?? baseline.version} approved</span>}
      footer={(() => {
        const canQuickApprove = !latestApproved && selected.status !== "approved" && Boolean(validation?.passed) && canApprove;
        return (
          <GuidedFooter
            onBack={onBack}
            backLabel="Back to scope"
            onNext={canQuickApprove ? () => void approve(true) : onContinue}
            nextLabel={canQuickApprove ? "Approve SRS & continue" : "Continue to development plan"}
            busy={busy === "approve"}
            nextDisabled={!latestApproved && !canQuickApprove}
            nextReason={
              !latestApproved && !canQuickApprove
                ? !validation?.passed
                  ? "All SRS validation checks must pass before approving."
                  : !canApprove
                    ? "Your role cannot approve SRS documents. Ask a workspace owner or admin."
                    : "Approve your SRS document first."
                : selected.status !== "approved" && latestApproved
                  ? `Continuing will use the approved SRS v${latestApproved.version}. Your selected draft v${selected.version} stays saved.`
                  : undefined
            }
            status={
              latestApproved
                ? `Approved SRS v${latestApproved.version} is ready for Step 6.`
                : canQuickApprove
                  ? "One click approves & freezes this SRS and moves straight to Step 6."
                  : "Approve this SRS to unlock the development plan."
            }
          />
        );
      })()}
    >
      {notice && (
        <Notice tone="green" title="Saved">
          {notice}
        </Notice>
      )}
      {error && (
        <Notice tone="red" title="Something needs attention">
          {error}
        </Notice>
      )}

      {staleReasons.length > 0 && (
        <Notice
          tone="amber"
          title="This SRS needs an update"
          action={
            <button type="button" onClick={() => { setConfirmError(""); setConfirmAction("regenerate"); }} disabled={busy !== "" || !canEdit} className={SECONDARY_BTN}>
              <RefreshCw size={14} aria-hidden="true" /> Generate updated draft
            </button>
          }
        >
          Your earlier answer changed. Review and regenerate this document to include the update. Previously approved versions stay intact. {staleReasons.join(" ")}
        </Notice>
      )}

      {/* Document header */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_6px_24px_rgba(76,66,140,0.05)] sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-violet-700">Software Requirements Specification</p>
            <h2 className="mt-1 text-xl font-bold leading-tight text-slate-900 sm:text-2xl">{selected.content?.meta?.project_name || projectName}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge tone="slate">SRS v{selected.version}</Badge>
              <Badge tone={selected.status === "approved" ? "green" : validation?.passed ? "blue" : "amber"} icon={selected.status === "approved"}>
                {statusLabelTop}
              </Badge>
              <Badge tone="green">Baseline v{selected.content?.meta?.baseline_version ?? baseline.version}</Badge>
              <span className="text-xs text-slate-500">
                Provider: {selected.provider || "deterministic"} / {selected.model || "deterministic-v1"}
              </span>
            </div>
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <button type="button" onClick={() => void exportPdf()} disabled={busy === "pdf"} className={SECONDARY_BTN}>
              {busy === "pdf" ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Download size={15} aria-hidden="true" />}
              {busy === "pdf" ? "Exporting…" : "Export PDF"}
            </button>
            <button
              type="button"
              onClick={() => { setConfirmError(""); setConfirmAction("regenerate"); }}
              disabled={!canEdit}
              title={!canEdit ? "Your role cannot generate SRS drafts" : undefined}
              className={SECONDARY_BTN}
            >
              <RefreshCw size={15} aria-hidden="true" /> New draft version
            </button>
            {selected.status !== "approved" && (
              <button
                type="button"
                onClick={() => void runValidation()}
                disabled={busy === "validate" || !canEdit}
                title={!canEdit ? "Your role cannot re-run validation" : "Re-run the validation checks without changing content"}
                className={SECONDARY_BTN}
              >
                {busy === "validate" ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <RotateCcw size={15} aria-hidden="true" />}
                Validate SRS
              </button>
            )}
            {selected.status !== "approved" && (
              <button
                type="button"
                onClick={() => { setConfirmError(""); setConfirmAction("approve"); }}
                disabled={!validation?.passed || !canApprove || busy === "approve"}
                title={disabledApproveReason || "Approve and freeze this SRS version"}
                className={PRIMARY_BTN}
              >
                <ShieldCheck size={16} aria-hidden="true" /> Approve SRS
              </button>
            )}
          </div>
        </div>

        {pdfState && (
          <p role="status" className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
            <CheckCircle2 size={14} aria-hidden="true" /> Downloaded {pdfState.filename} · {Math.round(pdfState.size / 1024)} KB · {pdfState.detail}
          </p>
        )}
        {pdfError && (
          <div className="mt-3">
            <Notice
              tone="red"
              title="PDF export failed"
              action={
                <button type="button" onClick={() => void exportPdf()} disabled={busy === "pdf"} className={SECONDARY_BTN}>
                  <RefreshCw size={14} aria-hidden="true" /> Retry export
                </button>
              }
            >
              {pdfError}
            </Notice>
          </div>
        )}
        {selected.status !== "approved" && !validation?.passed && (
          <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs leading-relaxed text-rose-800">
            {validation?.checks_passed ?? 0}/{validation?.checks_total ?? 0} checks pass. Approval is blocked until every validation check passes — see the Validation panel for the failing
            checks. Saving a section re-runs validation automatically.
          </p>
        )}
        {selected.status === "approved" && (
          <p className="mt-3 flex items-start gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs leading-relaxed text-emerald-800">
            <ShieldCheck size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            Approved and immutable{selected.approved_at ? ` on ${formatDateTime(selected.approved_at)}` : ""}. To make further changes, generate a new draft version — this approved snapshot
            stays intact.
          </p>
        )}

        {versionChips.length > 1 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
            <span className="mr-1 text-xs font-semibold text-slate-500">Versions:</span>
            {versionChips.map((doc) => (
              <button
                key={doc.id}
                type="button"
                onClick={() => setSelectedId(doc.id)}
                aria-pressed={doc.id === selected.id}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500",
                  doc.id === selected.id ? "border-violet-300 bg-violet-50 text-violet-800" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                )}
              >
                v{doc.version} · {doc.status === "approved" ? "Approved" : doc.validation?.passed ? "Validated draft" : "Draft"}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Document body */}
      <div ref={sectionTopRef} className="grid gap-4 sm:gap-5 lg:grid-cols-[250px_minmax(0,1fr)]">
        {/* Outline */}
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">Sections ({sections.length})</h3>
              <button type="button" onClick={() => setFullView((v) => !v)} className={QUIET_BTN}>
                {fullView ? "Section view" : "View full document"}
              </button>
            </div>
            <label htmlFor="srs-section-mobile" className="mb-1 block text-xs font-semibold text-slate-500 lg:hidden">
              Jump to section
            </label>
            <select
              id="srs-section-mobile"
              value={selectedSection?.id || ""}
              onChange={(event) => goToSection(event.target.value)}
              className="mb-2 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 outline-none focus:border-violet-400 focus:ring-4 focus:ring-violet-100 lg:hidden"
            >
              {sections.map((item) => {
                const rawTitle = String(item.title || item.id || "").trim();
                const num = String(item.number || "").trim();
                const label = num && !rawTitle.startsWith(num) ? `${num} ${rawTitle}` : rawTitle;
                return (
                  <option key={item.id} value={item.id}>
                    {label}
                  </option>
                );
              })}
            </select>
            <nav aria-label="SRS sections" className="thin-scroll hidden max-h-[62vh] space-y-0.5 overflow-y-auto pr-1 lg:block">
              {sections.map((item) => {
                const active = !fullView && selectedSection?.id === item.id;
                const status = String(item.status || "").toUpperCase();
                const dotTone = status === "TBD" ? "bg-amber-500" : status === "PROPOSED" ? "bg-violet-500" : "bg-emerald-500";
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => goToSection(item.id, { scroll: false })}
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      "flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] leading-snug transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500",
                      active ? "bg-violet-50 font-semibold text-violet-800" : "text-slate-600 hover:bg-slate-50",
                    )}
                  >
                    <span className={cn("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", dotTone)} aria-hidden="true" />
                    <span className="min-w-0 flex-1 break-words">{item.title || item.id}</span>
                    {status === "TBD" && <span className="sr-only">— needs confirmation</span>}
                  </button>
                );
              })}
            </nav>
            <div className="mt-2 hidden items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-2 text-[11px] text-slate-400 lg:flex lg:flex-wrap">
              <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Confirmed</span>
              <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Needs confirmation</span>
              <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-violet-500" /> Team suggestion</span>
            </div>
          </div>
        </aside>

        {/* Main document viewer */}
        <div className="min-w-0 space-y-4 sm:space-y-5">
          {fullView ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Full document</h2>
                  <p className="text-xs text-slate-500">All {sections.length} sections in order — read-only view.</p>
                </div>
                <button type="button" onClick={() => setFullView(false)} className={SECONDARY_BTN}>
                  <ChevronLeft size={15} aria-hidden="true" /> Back to section view
                </button>
              </div>
              <div className="space-y-7">
                {sections.map((item) => (
                  <article key={item.id} id={`full-${item.id}`}>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-bold text-slate-900">{item.title}</h3>
                      <Badge tone={statusTone(item.status)}>{statusLabel(item.status)}</Badge>
                    </div>
                    <DocBlocks blocks={item.blocks || []} />
                  </article>
                ))}
              </div>
            </section>
          ) : selectedSection ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-400">
                    Section {sectionIndex + 1} of {sections.length}
                  </p>
                  <h2 className="mt-0.5 text-lg font-bold leading-snug text-slate-900">{selectedSection.title}</h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={statusTone(selectedSection.status)}>{statusLabel(selectedSection.status)}</Badge>
                  {selected.status !== "approved" && !editing && (
                    <button
                      type="button"
                      onClick={startEdit}
                      disabled={!canEdit}
                      title={!canEdit ? "Your role cannot edit SRS drafts" : "Edit this section's text"}
                      className={SECONDARY_BTN}
                    >
                      <Pencil size={14} aria-hidden="true" /> Edit section
                    </button>
                  )}
                  {selected.status === "approved" && (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-500" title="Approved SRS is immutable">
                      <ShieldCheck size={13} aria-hidden="true" /> Read-only (approved)
                    </span>
                  )}
                </div>
              </div>

              {editing ? (
                <div className="space-y-4">
                  <Notice tone="violet">Editing section “{selectedSection.title}”. Saving updates this draft and re-runs validation. The approved baseline and original request are never changed.</Notice>
                  <EditableBlocks blocks={editBlocks} onChange={setEditBlocks} />
                  <div className="sticky bottom-2 z-10 flex flex-wrap items-center gap-2 rounded-2xl border border-violet-200 bg-white/95 p-3 shadow-lg backdrop-blur">
                    <button type="button" onClick={() => void saveSection()} disabled={busy === "save"} className={PRIMARY_BTN}>
                      {busy === "save" ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
                      {busy === "save" ? "Saving section…" : "Save section"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(false);
                        setEditBlocks([]);
                        setError("");
                      }}
                      disabled={busy === "save"}
                      className={SECONDARY_BTN}
                    >
                      <X size={15} aria-hidden="true" /> Cancel editing
                    </button>
                    <span className="text-xs text-slate-500">Draft v{selected.version} · changes are not saved until you click Save section.</span>
                  </div>
                </div>
              ) : (
                <DocBlocks blocks={selectedSection.blocks || []} />
              )}

              <div className="mt-5 flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <button
                  type="button"
                  onClick={() => sectionIndex > 0 && goToSection(sections[sectionIndex - 1].id)}
                  disabled={sectionIndex <= 0 || editing}
                  className={SECONDARY_BTN}
                >
                  <ArrowLeft size={15} aria-hidden="true" /> Previous section
                </button>
                <span className="text-center text-xs text-slate-400">
                  {selectedSection.number ? `Section ${selectedSection.number}` : selectedSection.id}
                </span>
                <button
                  type="button"
                  onClick={() => sectionIndex < sections.length - 1 && goToSection(sections[sectionIndex + 1].id)}
                  disabled={sectionIndex >= sections.length - 1 || editing}
                  className={SECONDARY_BTN}
                >
                  Next section <ArrowRight size={15} aria-hidden="true" />
                </button>
              </div>
            </section>
          ) : (
            <EmptyState title="No sections in this SRS" detail="The document content is empty. Generate a new draft version to rebuild all 29 template sections." />
          )}

          <div className="grid gap-4 sm:gap-5 xl:grid-cols-2">
            <ValidationPanel validation={validation} />

            <SectionCard
              title={
                <span className="flex items-center gap-2">
                  <AlertTriangle size={17} className="text-amber-600" aria-hidden="true" /> Open decisions — needs confirmation ({tbdList.length})
                </span>
              }
              subtitle="Every TBD is carried openly from the approved baseline. None of these are invented answers or hidden footnotes."
              actions={
                tbdList.length > 0 ? (
                  <button type="button" onClick={() => setShowTbds((v) => !v)} className={QUIET_BTN} aria-expanded={showTbds}>
                    {showTbds ? "Hide list" : "Show list"}
                  </button>
                ) : undefined
              }
            >
              {tbdList.length === 0 ? (
                <p className="rounded-xl bg-emerald-50 px-3 py-3 text-sm text-emerald-800">No open decisions are recorded in this SRS version.</p>
              ) : showTbds ? (
                <ul className="thin-scroll max-h-[360px] space-y-2 overflow-y-auto pr-1">
                  {tbdList.map((item) => (
                    <li key={item.id} className="rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => item.section && sections.some((s) => s.id === item.section) && goToSection(item.section)}
                          className="font-mono text-xs font-bold text-amber-900 underline-offset-2 hover:underline"
                        >
                          {item.id}
                        </button>
                        <div className="flex items-center gap-1.5">
                          <Badge tone="amber">Needs confirmation</Badge>
                          <span className="text-[11px] text-amber-700">Section {item.section || "—"}</span>
                        </div>
                      </div>
                      <p className="mt-1 text-sm leading-snug text-amber-950">{item.question}</p>
                      {item.impact && <p className="mt-1 text-xs leading-relaxed text-amber-800">{item.impact}</p>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500">{tbdList.length} open decisions are folded. Show the list to review them.</p>
              )}
            </SectionCard>
          </div>

          <TraceabilityDetails doc={selected} />

          {revisionList.length > 0 && (
            <details className="rounded-2xl border border-slate-200 bg-white/80 px-4 py-3">
              <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
                <History size={15} aria-hidden="true" /> Revision history ({revisionList.length})
              </summary>
              <ul className="mt-2 space-y-1.5">
                {[...revisionList].reverse().map((rev, index) => (
                  <li key={index} className="flex flex-wrap items-baseline gap-x-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
                    <span className="font-semibold text-slate-800">v{rev.version}</span>
                    <span className="text-xs text-slate-400">{rev.date}</span>
                    <span className="min-w-0 flex-1">{rev.description}</span>
                    <span className="text-xs text-slate-400">{rev.author}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </div>

      {/* Approve confirmation */}
      {confirmAction === "approve" && (
      <Modal
        title={`Approve SRS v${selected.version}?`}
        subtitle="Approval freezes this SRS version. Approved SRS documents are immutable — later edits require a new draft version."
        onClose={() => { if (busy !== "approve") setConfirmAction(""); }}
        size="md"
        footer={
          <>
            <button type="button" onClick={() => setConfirmAction("")} disabled={busy === "approve"} className={SECONDARY_BTN}>
              Cancel
            </button>
            <button type="button" onClick={() => void approve()} disabled={busy === "approve" || !validation?.passed || !canApprove} className={PRIMARY_BTN}>
              {busy === "approve" ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <ShieldCheck size={16} aria-hidden="true" />}
              {busy === "approve" ? "Approving SRS…" : `Approve SRS v${selected.version}`}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-sm leading-relaxed text-slate-600">
          <div className="rounded-xl border border-violet-100 bg-violet-50/50 px-4 py-3">
            <p className="text-base font-bold text-slate-900">{selected.content?.meta?.project_name || projectName}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Badge tone="slate">SRS v{selected.version}</Badge>
              <Badge tone="green">Baseline v{selected.content?.meta?.baseline_version ?? baseline.version}</Badge>
              <Badge tone={validation?.passed ? "green" : "red"}>
                {validation?.checks_passed ?? 0}/{validation?.checks_total ?? 0} checks passed
              </Badge>
              <Badge tone="amber">{tbdList.length} TBD item{tbdList.length === 1 ? "" : "s"}</Badge>
            </div>
          </div>
          <p>
            <strong className="text-slate-800">Structural validation ≠ semantic completeness.</strong> The {validation?.checks_total ?? 0} checks confirm the document structure and
            traceability, while {tbdList.length} open decision{tbdList.length === 1 ? "" : "s"} remain marked “Needs confirmation”.
          </p>
          <ul className="space-y-1.5">
            <li className="flex items-start gap-2"><Check size={15} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" /> Freezes SRS v{selected.version} as an immutable snapshot linked to baseline v{selected.content?.meta?.baseline_version ?? baseline.version}.</li>
            <li className="flex items-start gap-2"><Check size={15} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" /> Records an audit event and unlocks the development plan with the seven developer instructions.</li>
            <li className="flex items-start gap-2"><Check size={15} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" /> Later changes require a new draft version; version {selected.version} is never overwritten.</li>
          </ul>
          {confirmError && <Notice tone="red" title="SRS was not approved">{confirmError}</Notice>}
        </div>
      </Modal>
      )}

      {/* Regenerate confirmation */}
      {confirmAction === "regenerate" && (
      <Modal
        title="Generate a new SRS draft version?"
        subtitle="A new draft is generated from the latest approved baseline. Earlier drafts and approved versions stay intact."
        onClose={() => { if (busy !== "regenerate") setConfirmAction(""); }}
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setConfirmAction("")} disabled={busy === "regenerate"} className={SECONDARY_BTN}>
              Cancel
            </button>
            <button type="button" onClick={() => void regenerate()} disabled={busy === "regenerate"} className={PRIMARY_BTN}>
              {busy === "regenerate" ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={16} aria-hidden="true" />}
              {busy === "regenerate" ? "Generating draft…" : "Generate new draft"}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-sm leading-relaxed text-slate-600">
          <p>
            The new draft (v{Math.max(0, ...docs.map((doc) => Number(doc.version) || 0)) + 1}) is built from the latest approved baseline v{baseline.version}
            {baseline?.baseline_id ? ` (${String(baseline.baseline_id).slice(0, 8)}…)` : ""} and the answers captured at approval time.
          </p>
          <p>Manual edits made only in older drafts are not copied into the new draft. Nothing is deleted: you can switch back to any previous version at any time.</p>
          {confirmError && <Notice tone="red" title="New draft was not created">{confirmError}</Notice>}
        </div>
      </Modal>
      )}
    </StepScaffold>
  );
}
