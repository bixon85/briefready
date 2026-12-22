"use client";

import { useCallback, useEffect, useState } from "react";
import { studioApi } from "@/lib/studio-api";
import { Badge, Button, Card, Empty, ErrorText, Notice, Spinner, statusTone } from "./ui";

export function PromptsPanel({ projectId, refreshKey, onChanged }: { projectId: string; refreshKey: number; onChanged: () => void }) {
  const [project, setProject] = useState<any | null>(null);
  const [docs, setDocs] = useState<any[]>([]);
  const [groups, setGroups] = useState<any[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [projectData, srsList, latest, all] = await Promise.all([
        studioApi.getProject(projectId),
        studioApi.listSrs(projectId),
        studioApi.listPrompts(projectId),
        studioApi.listPrompts(projectId, true),
      ]);
      setProject(projectData);
      setDocs(srsList);
      setGroups(latest);
      setHistory(all);
      setSelectedId((current) => (current && latest.some((g) => g.id === current) ? current : latest[0]?.id || ""));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load prompt groups");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const selected = groups.find((group) => group.id === selectedId) || null;
  useEffect(() => {
    setDraft(selected?.prompt_text || "");
  }, [selected?.id, selected?.prompt_text]);

  const pick = (group: any) => {
    setSelectedId(group.id);
    setDraft(group.prompt_text || "");
  };

  const approvedSrs = docs.find((doc) => doc.status === "approved") || null;

  const run = async (label: string, fn: () => Promise<any>) => {
    setBusy(label);
    setError("");
    try {
      const result = await fn();
      if (Array.isArray(result) && result[0]?.id) setSelectedId(result[0].id);
      else if (result?.id) setSelectedId(result.id);
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusy("");
    }
  };

  if (loading && !groups.length) return <Spinner label="Loading Development Prompt Studio…" />;

  return (
    <div className="space-y-4">
      <Card
        title="Development Prompt Studio"
        subtitle="Exactly seven project-specific master prompts from the approved SRS, each with role, scope, steps, deliverables, tests, security and handoff."
        actions={
          <>
            {groups.length > 0 && (
              <Button variant="secondary" onClick={() => studioApi.downloadPromptsPdf(projectId, "master-prompts.pdf").catch((err) => setError(err.message))}>
                Export PDF
              </Button>
            )}
            <Button onClick={() => run("generate", () => studioApi.generatePrompts(projectId, approvedSrs?.id))} disabled={busy === "generate" || !approvedSrs}>
              {busy === "generate" ? "Generating…" : groups.length ? "Regenerate all 7" : "Generate 7 groups"}
            </Button>
          </>
        }
      >
        <ErrorText error={error} />
        {!approvedSrs ? (
          <Notice tone="amber">Approve an SRS document before generating the seven master development prompts.</Notice>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <Badge tone="green">SRS v{approvedSrs.version} approved</Badge>
            <Badge tone="indigo">{groups.length} / 7 groups</Badge>
            <Badge tone={groups.filter((g) => g.status === "approved").length === 7 ? "green" : "amber"}>
              {groups.filter((g) => g.status === "approved").length} approved
            </Badge>
            <span>Every generated group is project-specific and versioned; edits are preserved.</span>
          </div>
        )}
      </Card>

      {groups.length === 0 ? (
        <Empty title="No prompt groups yet" detail="Generate all seven groups from the approved SRS. Each group includes the 13 required sections and references real FR IDs." />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[280px_minmax(0,1fr)]">
          <Card title="Groups" subtitle="Select a group to review or edit.">
            <div className="space-y-1.5">
              {groups.map((group) => (
                <button
                  key={group.id}
                  onClick={() => pick(group)}
                  className={`w-full rounded-xl border px-3 py-2 text-left transition ${selectedId === group.id ? "border-indigo-200 bg-indigo-50" : "border-slate-200 hover:bg-slate-50"}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">Group {group.group_number}</span>
                    <Badge tone={statusTone(group.status)}>{group.status}</Badge>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-600">{group.title}</p>
                  <p className="mt-1 text-[10px] text-slate-400">v{group.version} · {group.content?.source_requirement_ids?.length || 0} requirement IDs</p>
                </button>
              ))}
            </div>
            <div className="mt-3 border-t border-slate-100 pt-3">
              <label className="flex items-center gap-2 text-[11px] text-slate-600">
                <input type="checkbox" checked={showHistory} onChange={(event) => setShowHistory(event.target.checked)} />
                Show version history ({history.length})
              </label>
              {showHistory && (
                <div className="mt-2 max-h-48 space-y-1 overflow-y-auto">
                  {history.map((item) => (
                    <button key={item.id} onClick={() => setSelectedId(item.id)} className="flex w-full items-center justify-between rounded-lg border border-slate-200 px-2 py-1 text-[10px] hover:bg-slate-50">
                      <span>G{item.group_number} · v{item.version}</span>
                      <Badge tone={statusTone(item.status)}>{item.status}</Badge>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </Card>

          {selected && (
            <Card
              title={`Group ${selected.group_number}: ${selected.title}`}
              subtitle={`Version ${selected.version} · ${selected.status} · SRS ${selected.srs_id ? selected.srs_id.slice(0, 8) : "n/a"}`}
              actions={
                <>
                  {selected.status !== "approved" && (
                    <>
                      <Button
                        onClick={() => run("save", () => studioApi.patchPrompt(projectId, selected.id, { prompt_text: draft }))}
                        disabled={busy === "save" || draft === selected.prompt_text}
                      >
                        {busy === "save" ? "Saving…" : "Save prompt"}
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => run("approve", () => studioApi.approvePrompt(projectId, selected.id))}
                        disabled={busy === "approve"}
                      >
                        {busy === "approve" ? "Approving…" : "Approve"}
                      </Button>
                    </>
                  )}
                  <Button variant="secondary" onClick={() => run("regen", () => studioApi.regeneratePrompt(projectId, selected.id))} disabled={busy === "regen"}>
                    {busy === "regen" ? "Regenerating…" : "Regenerate"}
                  </Button>
                </>
              }
            >
              {selected.status === "approved" && (
                <div className="mb-3"><Notice tone="green">Approved prompts are immutable. Use Regenerate to create a new version without overwriting this one.</Notice></div>
              )}
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                readOnly={selected.status === "approved"}
                rows={26}
                className="thin-scroll w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-700 outline-none focus:border-indigo-400"
              />
              <p className="mt-2 text-[10px] text-slate-400">
                Source FR IDs: {(selected.content?.source_requirement_ids || []).join(", ") || "none"}
              </p>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
