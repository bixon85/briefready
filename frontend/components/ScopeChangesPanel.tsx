"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  GitCompareArrows,
  History,
  Info,
  Loader2,
  Lock,
  MinusCircle,
  Send,
  X,
  XCircle,
} from "lucide-react";
import { api } from "@/lib/api";
import type {
  MeResponse,
  ScopeCategory,
  ScopeChangeItem,
  ScopeChangeSet,
  SourceMessage,
} from "@/lib/types";

const CATEGORY_STYLE: Record<ScopeCategory, string> = {
  added: "bg-emerald-50 text-emerald-700 border-emerald-200",
  removed: "bg-rose-50 text-rose-700 border-rose-200",
  modified: "bg-amber-50 text-amber-800 border-amber-200",
  resolved: "bg-sky-50 text-sky-700 border-sky-200",
  conflict: "bg-orange-50 text-orange-800 border-orange-200",
  unchanged: "bg-slate-100 text-slate-600 border-slate-200",
  still_unresolved: "bg-violet-50 text-violet-700 border-violet-200",
};

const STATUS_STYLE: Record<string, string> = {
  proposed: "bg-indigo-50 text-indigo-700",
  reviewing: "bg-amber-50 text-amber-800",
  approved: "bg-emerald-50 text-emerald-700",
  rejected: "bg-rose-50 text-rose-700",
  superseded: "bg-slate-100 text-slate-500",
};

const DECISION_STYLE: Record<string, string> = {
  pending: "bg-slate-100 text-slate-600",
  accepted: "bg-emerald-50 text-emerald-700",
  rejected: "bg-rose-50 text-rose-700",
  not_required: "bg-slate-100 text-slate-500",
};

const IMPACT_HIDDEN = new Set(["classified_as", "area", "requirement_type", "category", "basis"]);

type Check = "ok" | "mismatch" | "none";

function evidenceCheck(text: string, quote: string | null | undefined, start: number | null | undefined, end: number | null | undefined): Check {
  if (!quote) return "none";
  if (typeof start !== "number" || typeof end !== "number" || start < 0 || end < start || end > text.length) return "mismatch";
  return text.slice(start, end) === quote ? "ok" : "mismatch";
}

function formatWhen(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function impactValue(value: unknown): string {
  if (Array.isArray(value)) return value.map((entry) => (typeof entry === "object" ? JSON.stringify(entry) : String(entry))).join(", ");
  if (value && typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function ScopeChangesPanel({
  requestId,
  requestText,
  me,
  canPropose,
  canApprove,
  notify,
  onFinalized,
}: {
  requestId: string;
  requestText: string;
  me: MeResponse;
  canPropose: boolean;
  canApprove: boolean;
  notify: (message: string) => void;
  onFinalized: () => void | Promise<void>;
}) {
  const [messages, setMessages] = useState<SourceMessage[]>([]);
  const [changeSets, setChangeSets] = useState<ScopeChangeSet[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [active, setActive] = useState<ScopeChangeSet | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [authorLabel, setAuthorLabel] = useState("Client");
  const [sending, setSending] = useState(false);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [itemBusy, setItemBusy] = useState<string | null>(null);
  const [bulkReason, setBulkReason] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [finalizeReason, setFinalizeReason] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [setBusy, setSetBusy] = useState<"finalize" | "reject" | null>(null);
  const [error, setError] = useState("");

  const loadDetail = useCallback(async (changeSetId: string) => {
    setDetailLoading(true);
    try {
      const detail = await api.getScopeChange(changeSetId);
      setActive(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the scope change");
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setActive(null);
    setActiveId(null);
    setReasons({});
    setBulkReason("");
    setFinalizeReason("");
    setRejectReason("");
    Promise.all([api.getMessages(requestId), api.listScopeChanges(requestId)])
      .then(async ([messageData, list]) => {
        if (cancelled) return;
        setMessages(messageData.messages);
        setChangeSets(list);
        if (list.length > 0) {
          setActiveId(list[0].id);
          const detail = await api.getScopeChange(list[0].id);
          if (!cancelled) setActive(detail);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load client replies");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [requestId]);

  const syncChangeSet = useCallback((updated: ScopeChangeSet) => {
    setActive(updated);
    const { items: _items, result_brief: _resultBrief, ...summary } = updated;
    setChangeSets((current) => {
      const exists = current.some((row) => row.id === updated.id);
      const next = exists
        ? current.map((row) => (row.id === updated.id ? { ...row, ...summary } : row))
        : [{ ...summary }, ...current];
      return next.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    });
  }, []);

  const selectChangeSet = async (changeSetId: string) => {
    setActiveId(changeSetId);
    setError("");
    setReasons({});
    setBulkReason("");
    setFinalizeReason("");
    setRejectReason("");
    await loadDetail(changeSetId);
  };

  const submitReply = async () => {
    const text = replyText.trim();
    if (!text || sending) return;
    setSending(true);
    setError("");
    try {
      const created = await api.sendReply(requestId, text, authorLabel.trim() || "Client");
      setReplyText("");
      setActiveId(created.id);
      setActive(created);
      setChangeSets((current) => [
        {
          ...created,
          items: undefined,
          result_brief: undefined,
        },
        ...current.filter((row) => row.id !== created.id),
      ]);
      const messageData = await api.getMessages(requestId).catch(() => null);
      if (messageData) setMessages(messageData.messages);
      notify(
        created.items && created.items.length > 0
          ? `Reply stored. ${created.items.length} item(s) compared with approved brief v${created.baseline_version}.`
          : `Reply stored. It was compared with approved brief v${created.baseline_version}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not store the client reply");
    } finally {
      setSending(false);
    }
  };

  const decideItem = async (item: ScopeChangeItem, decision: "accept" | "reject") => {
    if (!active || itemBusy) return;
    const reason = (reasons[item.id] || "").trim();
    if (decision === "reject" && !reason) {
      setError("A reason is required when rejecting a proposed change.");
      return;
    }
    setItemBusy(item.id);
    setError("");
    try {
      const updated = await api.decideScopeItem(active.id, item.id, decision, reason);
      syncChangeSet(updated);
      setReasons((current) => ({ ...current, [item.id]: "" }));
      notify(`Item ${decision === "accept" ? "accepted" : "rejected"} — saved to the ledger.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record the decision");
    } finally {
      setItemBusy(null);
    }
  };

  const pendingDecidable = useMemo(
    () => (active?.items || []).filter((item) => item.decidable && item.decision === "pending"),
    [active],
  );

  const bulkDecide = async (decision: "accept" | "reject") => {
    if (!active || bulkBusy || pendingDecidable.length === 0) return;
    const reason = bulkReason.trim();
    if (decision === "reject" && !reason) {
      setError("A reason is required when rejecting proposed changes.");
      return;
    }
    setBulkBusy(true);
    setError("");
    try {
      const updated = await api.decideScopeBulk(
        active.id,
        pendingDecidable.map((item) => item.id),
        decision,
        reason,
      );
      syncChangeSet(updated);
      setBulkReason("");
      notify(`${pendingDecidable.length} item(s) ${decision === "accept" ? "accepted" : "rejected"}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record the bulk decision");
    } finally {
      setBulkBusy(false);
    }
  };

  const finalize = async () => {
    if (!active || setBusy) return;
    if (active.pending_decisions > 0) {
      setError("Every decidable item must be accepted or rejected before finalizing.");
      return;
    }
    if (active.accepted_count < 1) {
      setError("At least one item must be accepted before finalizing a new brief version.");
      return;
    }
    setSetBusy("finalize");
    setError("");
    try {
      const updated = await api.finalizeScopeChange(active.id, finalizeReason.trim());
      syncChangeSet(updated);
      setFinalizeReason("");
      notify(`Approved brief v${updated.result_version ?? updated.result_brief?.version ?? "?"} created from this change set.`);
      await onFinalized();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not finalize the change set");
    } finally {
      setSetBusy(null);
    }
  };

  const rejectSet = async () => {
    if (!active || setBusy) return;
    const reason = rejectReason.trim();
    if (!reason) {
      setError("Please give a reason before rejecting the whole proposal.");
      return;
    }
    setSetBusy("reject");
    setError("");
    try {
      const updated = await api.rejectScopeChange(active.id, reason);
      syncChangeSet(updated);
      setRejectReason("");
      notify("Proposal rejected. The approved baseline was not changed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reject the change set");
    } finally {
      setSetBusy(null);
    }
  };

  const items = active?.items || [];
  const replyBody = active?.source_reply?.body || "";
  const openForDecisions = active ? ["proposed", "reviewing"].includes(active.status) : false;
  const canFinalize = openForDecisions && Boolean(active) && (active?.pending_decisions ?? 0) === 0 && (active?.accepted_count ?? 0) >= 1;

  return (
    <div className="space-y-5" data-testid="scope-panel">
      <section className="rounded-xl border border-line bg-slate-50/60 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Living Scope Ledger</p>
            <h2 className="mt-0.5 text-[15px] font-bold text-ink">Client replies &amp; scope changes</h2>
            <p className="mt-1 max-w-[620px] text-[11.5px] leading-relaxed text-slate-500">
              Every client reply is stored once and never edited. It is compared with the latest approved brief without
              altering it; accepted changes become a new immutable brief version only when you finalize.
            </p>
          </div>
          <span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-500 ring-1 ring-line">
            Signed in as {me.user.name} · {me.role_label}
          </span>
        </div>
      </section>

      {/* Immutable message timeline */}
      <section className="rounded-xl border border-line bg-white p-4" data-testid="scope-messages">
        <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          <History size={12} /> Message history ({messages.length})
        </div>
        {messages.length === 0 && !loading ? (
          <p className="text-[11.5px] text-slate-400">No messages recorded yet.</p>
        ) : (
          <ol className="space-y-2.5">
            {messages.map((message) => (
              <li
                key={message.id}
                data-testid={`scope-message-${message.sequence}`}
                className="rounded-lg border border-line bg-slate-50/70 p-3"
              >
                <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                  <span className="rounded bg-white px-1.5 py-0.5 font-semibold text-slate-500 ring-1 ring-line">
                    #{message.sequence} · {message.kind === "initial_request" ? "Initial request" : "Client reply"}
                  </span>
                  <span className="font-medium text-slate-600">{message.author_label}</span>
                  <span>{formatWhen(message.created_at)}</span>
                  <span className="ml-auto flex items-center gap-1 text-emerald-700" title="Messages are immutable; replies never rewrite earlier text.">
                    <Lock size={10} /> Immutable
                  </span>
                </div>
                <p className="mt-1.5 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-slate-700">
                  {message.body}
                </p>
              </li>
            ))}
          </ol>
        )}

        <div className="mt-4 border-t border-line pt-3">
          <label className="block">
            <span className="mb-1.5 block text-[11.5px] font-semibold text-slate-700">
              Add a client reply or change request
            </span>
            <textarea
              value={replyText}
              onChange={(event) => setReplyText(event.target.value)}
              rows={3}
              disabled={!canPropose}
              data-testid="scope-reply-input"
              placeholder="Paste the client's reply exactly as received, e.g. “Also add a wishlist. Remove the cookie banner.”"
              className="thin-scroll w-full resize-y rounded-xl border border-line px-3.5 py-2.5 text-[12.5px] leading-relaxed outline-none placeholder:text-slate-400 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-50 disabled:bg-slate-50 disabled:text-slate-400"
            />
          </label>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[10.5px] text-slate-500">
              Author
              <input
                value={authorLabel}
                onChange={(event) => setAuthorLabel(event.target.value)}
                disabled={!canPropose}
                className="h-7 w-[130px] rounded-lg border border-line px-2 text-[11px] outline-none focus:border-indigo-300 disabled:bg-slate-50"
              />
            </label>
            <span className="text-[10px] text-slate-400">
              {canPropose
                ? "Needs an analysis and at least one approved brief version (the baseline)."
                : "Your role can read the ledger but cannot add client replies."}
            </span>
            <button
              type="button"
              onClick={() => void submitReply()}
              disabled={!canPropose || sending || !replyText.trim()}
              data-testid="scope-reply-submit"
              className="ml-auto flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={12} />}
              {sending ? "Comparing..." : "Store reply & compare"}
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div role="alert" data-testid="scope-error" className="flex items-start gap-2 rounded-lg bg-rose-50 p-3 text-[11.5px] text-rose-700">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss error" className="text-rose-400 hover:text-rose-600">
            <X size={13} />
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-10 text-[12px] text-slate-400">
          <Loader2 size={16} className="mr-2 animate-spin" /> Loading scope ledger...
        </div>
      ) : changeSets.length === 0 ? (
        <section className="rounded-xl border border-dashed border-line bg-white p-8 text-center">
          <GitCompareArrows size={20} className="mx-auto text-slate-300" />
          <p className="mt-2 text-[12.5px] font-semibold text-slate-600">No scope change proposals yet</p>
          <p className="mx-auto mt-1 max-w-[440px] text-[11.5px] leading-relaxed text-slate-400">
            Paste a client reply above. BriefReady will classify each change as Added, Removed, Modified, Resolved,
            Still unresolved, Conflict or Unchanged against the latest approved brief — with the exact quote behind it.
          </p>
        </section>
      ) : (
        <>
          {/* Proposal history */}
          <section className="rounded-xl border border-line bg-white p-3" data-testid="scope-change-list">
            <div className="mb-2 px-1 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">
              Proposals &amp; history ({changeSets.length})
            </div>
            <div className="flex flex-wrap gap-2">
              {changeSets.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => void selectChangeSet(row.id)}
                  data-testid={`scope-change-${row.id}`}
                  className={`rounded-lg border px-3 py-2 text-left transition ${
                    row.id === activeId
                      ? "border-indigo-300 bg-indigo-50/70 ring-1 ring-indigo-200"
                      : "border-line bg-white hover:border-indigo-200"
                  }`}
                >
                  <span className="flex items-center gap-2 text-[11px] font-semibold text-slate-700">
                    vs brief v{row.baseline_version}
                    <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase ${STATUS_STYLE[row.status] || "bg-slate-100 text-slate-500"}`}>
                      {row.status}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-[9.5px] text-slate-400">
                    {formatWhen(row.created_at)}
                    {row.result_version ? ` · became v${row.result_version}` : ""}
                  </span>
                </button>
              ))}
            </div>
          </section>

          {detailLoading || !active ? (
            <div className="flex items-center justify-center py-10 text-[12px] text-slate-400">
              <Loader2 size={16} className="mr-2 animate-spin" /> Loading proposal...
            </div>
          ) : (
            <section className="space-y-4" data-testid="scope-detail">
              <div className="rounded-xl border border-line bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        data-testid="scope-status"
                        className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${STATUS_STYLE[active.status] || "bg-slate-100 text-slate-600"}`}
                      >
                        {active.status}
                      </span>
                      <span
                        data-testid="scope-baseline-version"
                        className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600"
                      >
                        Compared against approved brief v{active.baseline_version}
                      </span>
                      <span className="text-[10px] text-slate-400">engine: {active.engine}</span>
                    </div>
                    <p className="mt-2 text-[11.5px] text-slate-500">
                      Created {formatWhen(active.created_at)} · {active.items?.length ?? 0} classified item(s) ·{" "}
                      {active.pending_decisions} pending · {active.accepted_count} accepted · {active.rejected_count} rejected
                    </p>
                  </div>
                  {active.result_version && (
                    <span className="flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-700">
                      <CheckCircle2 size={13} /> Became approved brief v{active.result_version}
                    </span>
                  )}
                </div>

                {active.source_reply && (
                  <div className="mt-3 rounded-lg border border-line bg-slate-50/70 p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      Reply being compared · message #{active.source_reply.sequence} · {active.source_reply.author_label}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-slate-700">
                      {active.source_reply.body}
                    </p>
                  </div>
                )}

                {(active.decision_reason || active.decided_at) && !openForDecisions && (
                  <p className="mt-3 rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-500">
                    Decision: <strong className="text-slate-700">{active.status}</strong>
                    {active.decided_at ? ` on ${formatWhen(active.decided_at)}` : ""}
                    {active.decision_reason ? ` — “${active.decision_reason}”` : ""}
                  </p>
                )}
              </div>

              {/* Items */}
              {items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-line bg-white p-6 text-center text-[12px] text-slate-500">
                  No requirements were extracted from this reply to compare with the baseline.
                </div>
              ) : (
                <div className="space-y-3">
                  {items.map((item, index) => {
                    const reason = reasons[item.id] || "";
                    const pending = item.decidable && item.decision === "pending";
                    const requestBaselineCheck = evidenceCheck(
                      requestText,
                      item.baseline_quote,
                      item.baseline_start_char,
                      item.baseline_end_char,
                    );
                    const baselineInRequest = requestBaselineCheck === "ok";
                    const baselineInLedger =
                      !baselineInRequest &&
                      messages.some(
                        (message) =>
                          evidenceCheck(message.body, item.baseline_quote, item.baseline_start_char, item.baseline_end_char) === "ok",
                      );
                    const proposedCheck = evidenceCheck(
                      replyBody,
                      item.proposed_quote,
                      item.proposed_start_char,
                      item.proposed_end_char,
                    );
                    const impactEntries = Object.entries(item.impact || {}).filter(
                      ([key, value]) => !IMPACT_HIDDEN.has(key) && value !== "" && value !== null && value !== undefined,
                    );
                    return (
                      <article
                        key={item.id}
                        data-testid={`scope-item-${index}`}
                        data-category={item.category}
                        className="rounded-xl border border-line bg-white p-4"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${CATEGORY_STYLE[item.category] || "bg-slate-100 text-slate-600 border-slate-200"}`}>
                            {item.category_label}
                          </span>
                          <span className="text-[10px] text-slate-400">area: {item.area}</span>
                          <span className={`rounded-full px-2 py-0.5 text-[9.5px] font-semibold uppercase ${DECISION_STYLE[item.decision] || "bg-slate-100 text-slate-500"}`}>
                            {item.decision === "not_required" ? "Informational" : item.decision}
                          </span>
                          <span className="ml-auto text-[10px] text-slate-400">confidence {Math.round((item.confidence || 0) * 100)}%</span>
                        </div>

                        <div className="mt-3 grid gap-3 md:grid-cols-2">
                          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                            <p className="text-[9.5px] font-bold uppercase tracking-wide text-slate-400">
                              Approved baseline · v{active.baseline_version}
                            </p>
                            {item.baseline_statement ? (
                              <>
                                <p className="mt-1 text-[12px] font-medium leading-snug text-slate-700">
                                  {item.baseline_statement}
                                </p>
                                <div className="mt-1 flex flex-wrap gap-1.5 text-[9.5px] text-slate-500">
                                  {item.baseline_type && <span className="rounded bg-white px-1.5 py-0.5 ring-1 ring-line">type: {item.baseline_type}</span>}
                                  {item.baseline_status && <span className="rounded bg-white px-1.5 py-0.5 ring-1 ring-line">status: {item.baseline_status}</span>}
                                </div>
                                {item.baseline_quote && (
                                  <blockquote className="mt-2 rounded-md border-l-2 border-slate-300 bg-white px-2.5 py-1.5 text-[11px] leading-relaxed text-slate-600">
                                    “{item.baseline_quote}”
                                    <span className="mt-0.5 block font-mono text-[9px] text-slate-400">
                                      offsets [{item.baseline_start_char}–{item.baseline_end_char}] ·{" "}
                                      {baselineInRequest
                                        ? "matches original request"
                                        : baselineInLedger
                                          ? "matches a stored client reply"
                                          : "not found at these offsets in stored text"}
                                    </span>
                                  </blockquote>
                                )}
                              </>
                            ) : (
                              <p className="mt-1 text-[11.5px] italic text-slate-400">Not present in the approved baseline.</p>
                            )}
                          </div>

                          <div className="rounded-lg border border-indigo-100 bg-indigo-50/40 p-3">
                            <p className="text-[9.5px] font-bold uppercase tracking-wide text-indigo-400">
                              Proposed from client reply
                            </p>
                            {item.proposed_statement ? (
                              <>
                                <p className="mt-1 text-[12px] font-medium leading-snug text-slate-800">
                                  {item.proposed_statement}
                                </p>
                                <div className="mt-1 flex flex-wrap gap-1.5 text-[9.5px] text-slate-500">
                                  {item.proposed_type && <span className="rounded bg-white px-1.5 py-0.5 ring-1 ring-line">type: {item.proposed_type}</span>}
                                  {item.proposed_status && <span className="rounded bg-white px-1.5 py-0.5 ring-1 ring-line">status: {item.proposed_status}</span>}
                                </div>
                                {item.proposed_quote && (
                                  <blockquote className="mt-2 rounded-md border-l-2 border-indigo-300 bg-white px-2.5 py-1.5 text-[11px] leading-relaxed text-slate-700">
                                    “{item.proposed_quote}”
                                    <span className="mt-0.5 block font-mono text-[9px] text-slate-400">
                                      offsets [{item.proposed_start_char}–{item.proposed_end_char}] ·{" "}
                                      {proposedCheck === "ok" ? "exact match in reply" : proposedCheck === "mismatch" ? "not found at these offsets" : "no quote"}
                                    </span>
                                  </blockquote>
                                )}
                              </>
                            ) : (
                              <p className="mt-1 text-[11.5px] italic text-slate-400">No new or changed requirement proposed.</p>
                            )}
                          </div>
                        </div>

                        {item.rationale && (
                          <p className="mt-3 text-[11.5px] leading-relaxed text-slate-600">
                            <span className="font-semibold text-slate-700">Why this classification: </span>
                            {item.rationale}
                          </p>
                        )}

                        {impactEntries.length > 0 && (
                          <div className="mt-2 rounded-lg bg-slate-50 p-2.5">
                            <p className="text-[9.5px] font-bold uppercase tracking-wide text-slate-400">Evidence-based impact</p>
                            <dl className="mt-1 grid gap-x-4 gap-y-0.5 text-[10.5px] text-slate-600 sm:grid-cols-[140px_1fr]">
                              {impactEntries.map(([key, value]) => (
                                <div key={key} className="contents">
                                  <dt className="font-medium text-slate-400">{key.replace(/_/g, " ")}</dt>
                                  <dd className="break-words">{impactValue(value)}</dd>
                                </div>
                              ))}
                            </dl>
                          </div>
                        )}

                        {item.decision !== "pending" || !item.decidable ? (
                          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-2.5 text-[10.5px] text-slate-500">
                            {!item.decidable || item.decision === "not_required" ? (
                              <>
                                <Info size={12} className="text-slate-400" />
                                {item.category === "conflict"
                                  ? "Conflict flagged for clarification with the client — no accept/reject decision is required against the baseline."
                                  : "Informational only — no accept/reject decision is required."}
                              </>
                            ) : item.decision === "accepted" ? (
                              <>
                                <CheckCircle2 size={12} className="text-emerald-600" />
                                Accepted
                                {item.decision_reason ? ` — “${item.decision_reason}”` : ""}
                                {item.decided_at ? ` · ${formatWhen(item.decided_at)}` : ""}
                                {item.resulting_version ? ` · included in brief v${item.resulting_version}` : ""}
                              </>
                            ) : (
                              <>
                                <XCircle size={12} className="text-rose-600" />
                                Rejected
                                {item.decision_reason ? ` — “${item.decision_reason}”` : ""}
                                {item.decided_at ? ` · ${formatWhen(item.decided_at)}` : ""}
                                <span className="text-slate-400">· kept in history, not in the brief</span>
                              </>
                            )}
                          </div>
                        ) : canApprove && openForDecisions ? (
                          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                            <input
                              value={reason}
                              onChange={(event) => setReasons((current) => ({ ...current, [item.id]: event.target.value }))}
                              placeholder="Decision reason (required to reject)"
                              data-testid={`scope-reason-${index}`}
                              aria-label={`Decision reason for item ${index + 1}`}
                              className="h-8 min-w-[190px] flex-1 rounded-lg border border-line px-2.5 text-[11px] outline-none placeholder:text-slate-400 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-50"
                            />
                            <button
                              type="button"
                              disabled={itemBusy === item.id}
                              data-testid={`scope-accept-${index}`}
                              onClick={() => void decideItem(item, "accept")}
                              className="flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              {itemBusy === item.id ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Accept
                            </button>
                            <button
                              type="button"
                              disabled={itemBusy === item.id || !reason.trim()}
                              data-testid={`scope-reject-${index}`}
                              title={reason.trim() ? "Reject this item" : "Enter a reason to reject this item"}
                              onClick={() => void decideItem(item, "reject")}
                              className="flex h-8 items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <X size={12} /> Reject
                            </button>
                          </div>
                        ) : (
                          <div className="mt-3 flex items-center gap-1.5 border-t border-line pt-2.5 text-[10.5px] text-slate-400">
                            <Clock size={11} />
                            {canApprove
                              ? "This change set is closed for decisions."
                              : "Awaiting a reviewer with approve permission (owner/admin, or a granted reviewer/editor)."}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}

              {/* Bulk decisions + finalize */}
              {canApprove && openForDecisions && items.length > 0 && (
                <div className="space-y-4 rounded-xl border border-line bg-white p-4">
                  <div>
                    <p className="text-[11.5px] font-bold text-ink">Bulk decisions</p>
                    <p className="mt-0.5 text-[10.5px] text-slate-400">
                      Apply one decision to all pending decidable items. Rejections require a reason.
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <input
                        value={bulkReason}
                        onChange={(event) => setBulkReason(event.target.value)}
                        placeholder="Bulk reason (required to reject all pending)"
                        data-testid="scope-bulk-reason"
                        className="h-8 min-w-[200px] flex-1 rounded-lg border border-line px-2.5 text-[11px] outline-none placeholder:text-slate-400 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-50"
                      />
                      <button
                        type="button"
                        disabled={bulkBusy || pendingDecidable.length === 0}
                        data-testid="scope-bulk-accept"
                        onClick={() => void bulkDecide("accept")}
                        className="flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-40"
                      >
                        {bulkBusy ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />}
                        Accept all pending ({pendingDecidable.length})
                      </button>
                      <button
                        type="button"
                        disabled={bulkBusy || pendingDecidable.length === 0 || !bulkReason.trim()}
                        data-testid="scope-bulk-reject"
                        title={bulkReason.trim() ? "Reject all pending items" : "Enter a bulk reason first"}
                        onClick={() => void bulkDecide("reject")}
                        className="flex h-8 items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <XCircle size={12} /> Reject all pending
                      </button>
                    </div>
                  </div>

                  <div className="border-t border-line pt-3">
                    <p className="text-[11.5px] font-bold text-ink">Finalize this change set</p>
                    <p className="mt-0.5 text-[10.5px] leading-relaxed text-slate-400">
                      Creates a new immutable approved Brief version from the accepted items only. Rejected items stay in
                      history. Finalize is available once no decisions are pending and at least one item is accepted.
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <input
                        value={finalizeReason}
                        onChange={(event) => setFinalizeReason(event.target.value)}
                        placeholder="Optional approval note"
                        data-testid="scope-finalize-reason"
                        className="h-8 min-w-[200px] flex-1 rounded-lg border border-line px-2.5 text-[11px] outline-none placeholder:text-slate-400 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-50"
                      />
                      <button
                        type="button"
                        disabled={!canFinalize || setBusy !== null}
                        data-testid="scope-finalize"
                        onClick={() => void finalize()}
                        title={
                          canFinalize
                            ? "Create the new approved brief version"
                            : active.pending_decisions > 0
                              ? "Decide every pending item first"
                              : "Accept at least one item first"
                        }
                        className="flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {setBusy === "finalize" ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />}
                        Finalize as new brief v{active.baseline_version + 1}
                      </button>
                    </div>
                    {!canFinalize && (
                      <p className="mt-1.5 flex items-center gap-1 text-[10px] text-slate-400">
                        <MinusCircle size={11} />
                        {active.pending_decisions > 0
                          ? `${active.pending_decisions} item(s) still pending.`
                          : "No accepted items yet — accept at least one change first."}
                      </p>
                    )}
                  </div>

                  <div className="border-t border-line pt-3">
                    <p className="text-[11.5px] font-bold text-ink">Reject the whole proposal</p>
                    <p className="mt-0.5 text-[10.5px] text-slate-400">
                      The approved brief stays exactly as it is; this proposal remains in history as rejected.
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <input
                        value={rejectReason}
                        onChange={(event) => setRejectReason(event.target.value)}
                        placeholder="Reason for rejecting the whole proposal"
                        data-testid="scope-reject-set-reason"
                        className="h-8 min-w-[200px] flex-1 rounded-lg border border-line px-2.5 text-[11px] outline-none placeholder:text-slate-400 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-50"
                      />
                      <button
                        type="button"
                        disabled={!rejectReason.trim() || setBusy !== null}
                        data-testid="scope-reject-set"
                        onClick={() => void rejectSet()}
                        className="flex h-8 items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {setBusy === "reject" ? <Loader2 size={12} className="animate-spin" /> : <XCircle size={12} />}
                        Reject proposal
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {!canApprove && openForDecisions && (
                <p className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-800">
                  <Lock size={12} /> Read-only for your role: decisions and finalization need the “approve scope
                  changes” permission.
                </p>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
