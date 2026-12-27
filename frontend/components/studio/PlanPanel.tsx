"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, HelpCircle, Loader2, Send, Sparkles, Square } from "lucide-react";
import { studioApi } from "@/lib/studio-api";
import { Badge, Button, Card, Empty, ErrorText, Notice, Spinner, statusTone } from "./ui";

const GROUP_LABELS: Record<string, string> = {
  problem_objective: "Problem & objective",
  target_users: "Target users / personas",
  roles_permissions: "Roles & permissions",
  core_journeys: "Core user journeys",
  features: "Features",
  exclusions: "Exclusions",
  functional_requirements: "Functional requirements",
  nonfunctional_requirements: "Nonfunctional requirements",
  ui_pages: "UI pages",
  data_entities: "Data entities",
  external_integrations: "External integrations",
  technical_constraints: "Technical constraints",
  assumptions_dependencies: "Assumptions & dependencies",
  risks: "Risks",
  acceptance_criteria: "Acceptance criteria",
  unresolved_tbd: "Unresolved TBD",
  implementation_phases: "Recommended phases",
};

const BATCH_SIZE = 5;

function prettyCategory(category?: string): string {
  if (!category) return "scope";
  return category.replace(/_/g, " ");
}

export function PlanPanel({ projectId, refreshKey, onChanged, autoStart = false }: { projectId: string; refreshKey: number; onChanged: () => void; autoStart?: boolean }) {
  const [sessions, setSessions] = useState<any[]>([]);
  const [session, setSession] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [activeBatch, setActiveBatch] = useState(1);
  const [viewMode, setViewMode] = useState<"batch" | "focus">("batch");
  const [focusIndex, setFocusIndex] = useState(0);
  const autoStarted = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const list = await studioApi.listSessions(projectId);
      setSessions(list);
      setSession((current: any | null) => {
        if (current && list.some((item) => item.id === current.id)) {
          return list.find((item) => item.id === current.id) || null;
        }
        return list[0] || null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load planning sessions");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const allQuestions: any[] = useMemo(() => {
    if (Array.isArray(session?.all_questions) && session.all_questions.length > 0) {
      return session.all_questions;
    }
    return session?.open_questions || [];
  }, [session]);

  const qMeta = session?.question_meta || {
    total_questions: allQuestions.length,
    answered_count: allQuestions.filter((q) => q.answered).length,
    required_count: Math.min(5, allQuestions.length),
    first_five_answered: allQuestions.slice(0, 5).filter((q) => q.answered).length,
    batch_size: BATCH_SIZE,
    total_batches: Math.max(1, Math.ceil(allQuestions.length / BATCH_SIZE)),
    current_batch: 1,
    can_stop: allQuestions.slice(0, 5).every((q) => q.answered),
    can_generate_plan: allQuestions.slice(0, 5).every((q) => q.answered),
    source: "analysis",
    stopped_early: session?.status === "stopped",
  };

  const totalBatches = Math.max(1, qMeta.total_batches || Math.ceil(allQuestions.length / BATCH_SIZE));

  // Keep activeBatch aligned with newly loaded session
  useEffect(() => {
    if (!allQuestions.length) return;
    if (activeBatch > totalBatches) setActiveBatch(1);
    if (focusIndex >= allQuestions.length) setFocusIndex(0);
  }, [allQuestions.length, activeBatch, totalBatches, focusIndex]);

  const run = async (label: string, fn: () => Promise<any>) => {
    setBusy(label);
    setError("");
    try {
      const result = await fn();
      if (result && result.id && Array.isArray(result.messages)) setSession(result);
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusy("");
    }
  };

  const startSession = () =>
    run("start", async () => {
      const created = await studioApi.createSession(projectId);
      setAnswers({});
      setActiveBatch(1);
      setFocusIndex(0);
      return created;
    });

  useEffect(() => {
    if (!autoStart || autoStarted.current || loading) return;
    autoStarted.current = true;
    if (!session || session.status === "approved") {
      void startSession();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, loading, session]);

  const submitAnswer = async (question: any) => {
    const qid = question.question_id || question.id;
    const answer = (answers[qid] || "").trim();
    if (!answer || !session) return;
    await run("answer", async () => {
      await studioApi.postPlanAnswer(projectId, session.id, {
        question_id: qid,
        question: question.text,
        answer,
      });
      setAnswers((prev) => ({ ...prev, [qid]: "" }));
      const nextIdx = Math.min(allQuestions.length - 1, (question.position ? question.position - 1 : focusIndex) + 1);
      setFocusIndex(nextIdx);
      const nextBatch = Math.floor(nextIdx / BATCH_SIZE) + 1;
      if (nextBatch !== activeBatch && viewMode === "focus") {
        setActiveBatch(nextBatch);
      }
      return null;
    });
  };

  const stopAndGeneratePlan = () =>
    run("stop", async () => {
      if (!session) return null;
      if (session.status === "active") {
        await studioApi.stopSession(projectId, session.id);
      }
      return studioApi.generatePlan(projectId, session.id);
    });

  const addNote = async () => {
    const content = note.trim();
    if (!content || !session) return;
    await run("note", async () => {
      await studioApi.postPlanMessage(projectId, session.id, content);
      setNote("");
      return null;
    });
  };

  const batchQuestions = useMemo(() => {
    const start = (activeBatch - 1) * BATCH_SIZE;
    return allQuestions.slice(start, start + BATCH_SIZE);
  }, [allQuestions, activeBatch]);

  const visibleQuestions = viewMode === "focus"
    ? (allQuestions[focusIndex] ? [allQuestions[focusIndex]] : [])
    : batchQuestions;

  const progressPct = qMeta.total_questions > 0
    ? Math.round((qMeta.answered_count / qMeta.total_questions) * 100)
    : 0;

  const plan = session?.plan || {};
  const items: [string, any[]][] = Object.entries(plan.items || {});
  const summary = plan.summary || {};

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="space-y-4">
        <Card
          title="Plan Mode"
          subtitle="15 topic-specific questions generated in 1 call (5 per batch). Answer the first 5 required, then stop anytime or continue to 15."
          actions={
            <Button onClick={startSession} disabled={busy === "start"}>
              {busy === "start" ? "Starting…" : sessions.length ? "New session" : "Start planning"}
            </Button>
          }
        >
          <ErrorText error={error} />
          {loading ? (
            <Spinner label="Loading planning sessions…" />
          ) : !session ? (
            <Empty
              title="No planning session yet"
              detail="Start a session to answer 15 domain-specific requirement questions (5 at a time) and generate an approvable plan."
            />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={statusTone(session.status)}>{session.status}</Badge>
                <Badge tone="indigo">Plan v{session.plan_version || 0}</Badge>
                {session.baseline && <Badge tone="green">Baseline v{session.baseline.version}</Badge>}
                <Badge tone={qMeta.source === "gemini_llm" ? "green" : "amber"}>
                  <span className="inline-flex items-center gap-1">
                    <Sparkles size={10} />
                    {qMeta.source === "gemini_llm" ? "Gemini AI (1 call)" : qMeta.source === "deterministic_fallback" ? "Fallback rules" : "Analysis"}
                  </span>
                </Badge>
              </div>

              {session.baseline && (
                <Notice tone="green">
                  Baseline v{session.baseline.version} is approved and frozen. Later changes must be reviewed as proposed changes and never overwrite this baseline.
                </Notice>
              )}

              {/* Progress bar + batch selector */}
              {allQuestions.length > 0 && (
                <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-indigo-900">
                      {qMeta.answered_count} / {qMeta.total_questions} answered
                      <span className="ml-1.5 font-normal text-indigo-700">
                        · First {qMeta.required_count} required ({qMeta.first_five_answered}/{qMeta.required_count})
                      </span>
                    </span>
                    <div className="flex items-center gap-1 rounded-lg bg-white p-0.5 text-[10px] shadow-sm">
                      <button
                        type="button"
                        onClick={() => setViewMode("batch")}
                        className={`rounded-md px-2 py-1 font-semibold transition ${viewMode === "batch" ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-50"}`}
                      >
                        5 at a time
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode("focus")}
                        className={`rounded-md px-2 py-1 font-semibold transition ${viewMode === "focus" ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-50"}`}
                      >
                        One by one
                      </button>
                    </div>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-300"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {Array.from({ length: totalBatches }, (_, i) => i + 1).map((batchNum) => {
                      const start = (batchNum - 1) * BATCH_SIZE + 1;
                      const end = Math.min(allQuestions.length, batchNum * BATCH_SIZE);
                      const slice = allQuestions.slice(start - 1, end);
                      const doneInBatch = slice.filter((q) => q.answered).length;
                      const isLocked = batchNum > 1 && !qMeta.can_stop;
                      const isActive = viewMode === "batch" ? activeBatch === batchNum : Math.floor(focusIndex / BATCH_SIZE) + 1 === batchNum;
                      return (
                        <button
                          key={batchNum}
                          type="button"
                          disabled={isLocked}
                          onClick={() => {
                            setActiveBatch(batchNum);
                            setFocusIndex((batchNum - 1) * BATCH_SIZE);
                          }}
                          title={isLocked ? `Answer the first ${qMeta.required_count} required questions first` : `View questions ${start}–${end}`}
                          className={`rounded-lg border px-2.5 py-1 text-[10.5px] font-semibold transition ${
                            isActive
                              ? "border-indigo-500 bg-indigo-600 text-white shadow-sm"
                              : isLocked
                                ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400"
                                : "border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50"
                          }`}
                        >
                          Q{start}–{end} ({doneInBatch}/{slice.length})
                          {batchNum === 1 ? " · Required" : " · Optional"}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Question cards */}
              {visibleQuestions.length > 0 && session.status !== "approved" && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-indigo-700">
                      <HelpCircle size={13} />
                      {viewMode === "focus"
                        ? `Question ${focusIndex + 1} of ${allQuestions.length}`
                        : `Questions ${(activeBatch - 1) * BATCH_SIZE + 1}–${Math.min(allQuestions.length, activeBatch * BATCH_SIZE)} of ${allQuestions.length}`}
                    </h4>
                    {viewMode === "focus" && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={focusIndex <= 0}
                          onClick={() => setFocusIndex((i) => Math.max(0, i - 1))}
                          className="rounded-lg border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                          aria-label="Previous question"
                        >
                          <ChevronLeft size={14} />
                        </button>
                        <button
                          type="button"
                          disabled={focusIndex >= allQuestions.length - 1 || (focusIndex + 1 >= BATCH_SIZE && !qMeta.can_stop)}
                          onClick={() => setFocusIndex((i) => Math.min(allQuestions.length - 1, i + 1))}
                          className="rounded-lg border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                          aria-label="Next question"
                        >
                          <ChevronRight size={14} />
                        </button>
                      </div>
                    )}
                  </div>

                  {visibleQuestions.map((question: any) => {
                    const qid = question.question_id || question.id;
                    const value = answers[qid] ?? "";
                    const isAnswered = Boolean(question.answered);
                    const pos = question.position || 1;
                    return (
                      <div
                        key={qid}
                        className={`overflow-hidden rounded-2xl border p-3.5 shadow-sm transition ${
                          isAnswered
                            ? "border-emerald-200 bg-emerald-50/40"
                            : "border-indigo-200 bg-gradient-to-br from-indigo-50 via-white to-violet-50"
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white shadow-sm ${
                              isAnswered ? "bg-emerald-600" : "bg-indigo-600"
                            }`}
                          >
                            {isAnswered ? <CheckCircle2 size={13} /> : pos}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="mb-1 flex flex-wrap items-center gap-1.5">
                              <span className="rounded bg-indigo-100/80 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-indigo-700">
                                {prettyCategory(question.category)}
                              </span>
                              {question.required && !isAnswered && (
                                <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-rose-700">
                                  Required
                                </span>
                              )}
                              {isAnswered && (
                                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide text-emerald-700">
                                  Answered
                                </span>
                              )}
                            </div>
                            <p className="text-[12.5px] font-semibold leading-snug text-slate-800">{question.text}</p>
                            {question.rationale && (
                              <p className="mt-1 text-[10.5px] leading-relaxed text-slate-500">
                                Why this matters: {question.rationale}
                              </p>
                            )}
                          </div>
                        </div>

                        {isAnswered ? (
                          <div className="mt-2.5 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs text-slate-700">
                            <span className="font-semibold text-emerald-700">Answer: </span>
                            {question.answer}
                          </div>
                        ) : (
                          <>
                            {(question.options || []).length > 0 && (
                              <div className="mt-2.5 flex flex-wrap gap-1.5">
                                {(question.options as string[]).map((option) => {
                                  const chosen = value === option;
                                  return (
                                    <button
                                      key={option}
                                      type="button"
                                      onClick={() => setAnswers((prev) => ({ ...prev, [qid]: option }))}
                                      className={`rounded-full border px-2.5 py-1 text-[10.5px] transition ${
                                        chosen
                                          ? "border-indigo-500 bg-indigo-600 text-white shadow-sm"
                                          : "border-indigo-100 bg-white text-slate-600 hover:bg-indigo-50"
                                      }`}
                                    >
                                      {option}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                            <textarea
                              value={value}
                              onChange={(event) => setAnswers((prev) => ({ ...prev, [qid]: event.target.value }))}
                              rows={2}
                              aria-label={`Answer: ${question.text}`}
                              placeholder="Pick an option above or type your answer…"
                              className="mt-2.5 w-full resize-y rounded-xl border border-indigo-100 bg-white/90 px-3 py-2 text-xs leading-relaxed text-slate-700 shadow-inner outline-none transition placeholder:text-slate-300 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                            />
                            <div className="mt-2 flex items-center justify-between gap-2">
                              <span className="text-[10px] text-slate-400">
                                Stored with this session · no extra API call
                              </span>
                              <button
                                type="button"
                                onClick={() => submitAnswer(question)}
                                disabled={busy === "answer" || !value.trim()}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-sm transition hover:shadow-md active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {busy === "answer" ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                                {busy === "answer" ? "Saving…" : viewMode === "focus" ? "Save & next" : "Save answer"}
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}

                  {/* Next batch CTA when current batch is done */}
                  {viewMode === "batch" && activeBatch < totalBatches && qMeta.can_stop && (
                    <div className="flex items-center justify-between rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2.5">
                      <span className="text-[11px] font-medium text-indigo-800">
                        {activeBatch === 1
                          ? "First 5 required questions completed! Continue to the next 5 or stop and generate your plan."
                          : `Ready for questions ${activeBatch * BATCH_SIZE + 1}–${Math.min(allQuestions.length, (activeBatch + 1) * BATCH_SIZE)}.`}
                      </span>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setActiveBatch((b) => Math.min(totalBatches, b + 1));
                          setFocusIndex(activeBatch * BATCH_SIZE);
                        }}
                      >
                        Next 5 <ChevronRight size={13} />
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {!qMeta.can_stop && allQuestions.length > 0 && session.status === "active" && (
                <Notice tone="amber">
                  Answer the first {qMeta.required_count} required questions to unlock stopping or generating the plan ({qMeta.first_five_answered}/{qMeta.required_count} answered).
                </Notice>
              )}

              {qMeta.stopped_early && (
                <Notice tone="indigo">
                  You stopped at {qMeta.answered_count}/{qMeta.total_questions} answered. Remaining questions are marked TBD in the plan.
                </Notice>
              )}

              <div className="flex gap-2">
                <input
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Add a planning note or clarification…"
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs outline-none focus:border-indigo-400"
                />
                <Button variant="secondary" onClick={addNote} disabled={busy === "note" || !note.trim()}>
                  Add note
                </Button>
              </div>

              <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                {session.status === "active" && qMeta.open_count > 0 && (
                  <Button
                    variant="secondary"
                    onClick={stopAndGeneratePlan}
                    disabled={busy === "stop" || !qMeta.can_stop}
                    title={!qMeta.can_stop ? `Answer the first ${qMeta.required_count} questions first` : "Stop here and generate the plan with remaining questions marked TBD"}
                  >
                    <Square size={11} />
                    {busy === "stop" ? "Stopping…" : "Stop here & generate plan"}
                  </Button>
                )}
                <Button
                  onClick={() => run("plan", () => studioApi.generatePlan(projectId, session.id))}
                  disabled={busy === "plan" || (!qMeta.can_generate_plan && allQuestions.length > 0)}
                >
                  {busy === "plan" ? "Generating…" : session.plan_version ? "Regenerate plan" : "Generate plan"}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => run("approve", () => studioApi.approvePlan(projectId, session.id, "project owner"))}
                  disabled={busy === "approve" || !session.plan_version}
                  title={!session.plan_version ? "Generate the plan first" : "Approve and freeze the baseline"}
                >
                  {busy === "approve" ? "Approving…" : "Approve baseline"}
                </Button>
              </div>
            </div>
          )}
        </Card>

        <Card title="Session history" subtitle="Every planning session remains retrievable.">
          {sessions.length === 0 ? (
            <p className="text-xs text-slate-500">No sessions yet.</p>
          ) : (
            <div className="space-y-1.5">
              {sessions.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    setSession(item);
                    setActiveBatch(1);
                    setFocusIndex(0);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition ${session?.id === item.id ? "border-indigo-200 bg-indigo-50" : "border-slate-200 hover:bg-slate-50"}`}
                >
                  <span>
                    <span className="block font-semibold text-slate-700">Session {item.id.slice(0, 8)}</span>
                    <span className="text-[10px] text-slate-400">{new Date(item.created_at).toLocaleString()}</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Badge tone={statusTone(item.status)}>{item.status}</Badge>
                    <Badge tone="indigo">v{item.plan_version || 0}</Badge>
                  </span>
                </button>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card
        title={plan.version ? `Plan v${plan.version}` : "Generated plan"}
        subtitle={plan.version ? `${summary.confirmed || 0} client-confirmed · ${summary.proposed || 0} proposed · ${summary.tbd || 0} TBD` : "Answer the first 5 required questions (or all 15), then generate the plan."}
      >
        {!plan.version ? (
          <Empty title="No plan generated" detail="Answer at least the first 5 required questions, then stop & generate the plan (or answer all 15). Items are marked CLIENT_CONFIRMED, TEAM_PROPOSED or TBD." />
        ) : (
          <div className="space-y-3">
            <Notice tone="amber">
              TBD and TEAM_PROPOSED items are not confirmed scope. Approval freezes the snapshot as an immutable baseline.
            </Notice>
            {items.map(([key, entries]) => (
              <div key={key} className="rounded-xl border border-slate-200">
                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-3 py-2">
                  <h4 className="text-xs font-semibold text-slate-700">{GROUP_LABELS[key] || key}</h4>
                  <Badge>{entries.length}</Badge>
                </div>
                <div className="divide-y divide-slate-100">
                  {entries.map((entry: any) => (
                    <div key={entry.id} className="flex items-start justify-between gap-2 px-3 py-2">
                      <div className="min-w-0">
                        <p className="text-xs leading-relaxed text-slate-700">{entry.text}</p>
                        <p className="mt-0.5 text-[10px] text-slate-400">
                          {entry.id}
                          {entry.source_requirement_ids?.length ? ` · source ${entry.source_requirement_ids.join(", ")}` : ""}
                        </p>
                      </div>
                      <Badge tone={statusTone(entry.status)}>{entry.status}</Badge>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
