"use client";

import { useCallback, useEffect, useState } from "react";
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

export function PlanPanel({ projectId, refreshKey, onChanged }: { projectId: string; refreshKey: number; onChanged: () => void }) {
  const [sessions, setSessions] = useState<any[]>([]);
  const [session, setSession] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");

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
      return created;
    });

  const submitAnswer = async (questionId: string, question: string) => {
    const answer = (answers[questionId] || "").trim();
    if (!answer || !session) return;
    await run("answer", async () => {
      await studioApi.postPlanAnswer(projectId, session.id, { question_id: questionId, question, answer });
      setAnswers((prev) => ({ ...prev, [questionId]: "" }));
      return null;
    });
  };

  const addNote = async () => {
    const content = note.trim();
    if (!content || !session) return;
    await run("note", async () => {
      await studioApi.postPlanMessage(projectId, session.id, content);
      setNote("");
      return null;
    });
  };

  const plan = session?.plan || {};
  const items: [string, any[]][] = Object.entries(plan.items || {});
  const summary = plan.summary || {};

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="space-y-4">
        <Card
          title="Plan Mode"
          subtitle="One focused question at a time. Answers are stored with their session and source."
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
              detail="Start a session to turn the analysed request into an interactive, approvable plan and an immutable baseline."
            />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={statusTone(session.status)}>{session.status}</Badge>
                <Badge tone="indigo">Plan v{session.plan_version || 0}</Badge>
                {session.baseline && <Badge tone="green">Baseline v{session.baseline.version}</Badge>}
              </div>
              {session.baseline && (
                <Notice tone="green">
                  Baseline v{session.baseline.version} is approved and frozen. Later changes must be reviewed as proposed changes and never overwrite this baseline.
                </Notice>
              )}

              <div className="max-h-72 space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                {(session.messages || []).map((message: any) => (
                  <div key={message.id} className={`rounded-xl px-3 py-2 text-xs leading-relaxed ${message.role === "user" ? "ml-8 bg-indigo-600 text-white" : "mr-8 bg-white text-slate-700 shadow-sm"}`}>
                    <div className="mb-1 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wide opacity-70">
                      {message.role} · {message.kind}
                    </div>
                    {message.content}
                  </div>
                ))}
              </div>

              {(session.open_questions || []).length > 0 && (
                <div className="space-y-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Open questions</h4>
                  {session.open_questions.map((question: any) => {
                    const qid = question.question_id || question.id;
                    return (
                      <div key={qid} className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3">
                        <p className="text-xs font-medium text-slate-800">{question.text}</p>
                        <textarea
                          value={answers[qid] || ""}
                          onChange={(event) => setAnswers((prev) => ({ ...prev, [qid]: event.target.value }))}
                          rows={2}
                          placeholder="Type the client's answer…"
                          className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-indigo-400"
                        />
                        <div className="mt-2 flex justify-end">
                          <Button onClick={() => submitAnswer(qid, question.text)} disabled={busy === "answer" || !(answers[qid] || "").trim()}>
                            {busy === "answer" ? "Saving…" : "Save answer"}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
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
                <Button onClick={() => run("plan", () => studioApi.generatePlan(projectId, session.id))} disabled={busy === "plan"}>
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
                  onClick={() => setSession(item)}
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
        subtitle={plan.version ? `${summary.confirmed || 0} client-confirmed · ${summary.proposed || 0} proposed · ${summary.tbd || 0} TBD` : "Generate a plan to review every section before approval."}
      >
        {!plan.version ? (
          <Empty title="No plan generated" detail="Answer the open questions, then generate the plan. Items are marked CLIENT_CONFIRMED, TEAM_PROPOSED or TBD." />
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
