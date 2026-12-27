"use client";

import { useCallback, useEffect, useState } from "react";
import { studioApi } from "@/lib/studio-api";
import { Badge, Button, Card, Empty, ErrorText, Notice, Spinner, statusTone } from "./ui";

function Blocks({ blocks }: { blocks: any[] }) {
  return (
    <div className="space-y-2">
      {(blocks || []).map((block, index) => {
        if (block.type === "paragraph") {
          return <p key={index} className="text-xs leading-relaxed text-slate-700">{block.text}</p>;
        }
        if (block.type === "list") {
          return (
            <ul key={index} className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-700">
              {(block.items || []).map((item: any, itemIndex: number) => (
                <li key={itemIndex}>
                  {item.text ?? String(item)}
                  {item.status ? <span className="ml-1 text-[10px] text-slate-400">[{item.status}]</span> : null}
                </li>
              ))}
            </ul>
          );
        }
        if (block.type === "table") {
          return (
            <div key={index} className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full border-collapse text-left text-[11px]">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>{(block.headers || []).map((header: string, hi: number) => <th key={hi} className="border-b border-slate-200 px-2.5 py-1.5 font-semibold">{header}</th>)}</tr>
                </thead>
                <tbody>
                  {(block.rows || []).map((row: any[], ri: number) => (
                    <tr key={ri} className="border-b border-slate-100 last:border-0">
                      {row.map((cell: any, ci: number) => <td key={ci} className="px-2.5 py-1.5 align-top text-slate-700">{String(cell)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (block.type === "subsection") {
          return (
            <div key={index} className="rounded-xl border border-slate-200 bg-slate-50/50 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h5 className="text-xs font-semibold text-slate-800">{block.number} {block.title}</h5>
                <Badge tone={statusTone(block.status)}>{block.status}</Badge>
              </div>
              <Blocks blocks={block.blocks || []} />
            </div>
          );
        }
        return null;
      })}
    </div>
  );
}

export function SrsPanel({ projectId, refreshKey, onChanged }: { projectId: string; refreshKey: number; onChanged: () => void }) {
  const [project, setProject] = useState<any | null>(null);
  const [docs, setDocs] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [trace, setTrace] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [editSectionId, setEditSectionId] = useState("");
  const [editJson, setEditJson] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [projectData, list] = await Promise.all([studioApi.getProject(projectId), studioApi.listSrs(projectId)]);
      setProject(projectData);
      setDocs(list);
      setSelectedId((current) => (current && list.some((d) => d.id === current) ? current : list[0]?.id || ""));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load SRS documents");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const selected = docs.find((doc) => doc.id === selectedId) || null;

  useEffect(() => {
    if (!selected) {
      setTrace(null);
      return;
    }
    studioApi.srsTraceability(projectId, selected.id).then(setTrace).catch(() => setTrace(null));
  }, [projectId, selected?.id]);

  const run = async (label: string, fn: () => Promise<any>) => {
    setBusy(label);
    setError("");
    try {
      const result = await fn();
      if (result?.id && result?.content) setSelectedId(result.id);
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusy("");
    }
  };

  const startEdit = (section: any) => {
    setEditSectionId(section.id);
    setEditJson(JSON.stringify(section.blocks || [], null, 2));
  };

  const saveEdit = async () => {
    if (!selected || !editSectionId) return;
    let blocks: any[];
    try {
      blocks = JSON.parse(editJson);
      if (!Array.isArray(blocks)) throw new Error("Section blocks must be a JSON array");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid JSON");
      return;
    }
    await run("save", async () => {
      const sections = (selected.content.sections || []).map((section: any) =>
        section.id === editSectionId ? { ...section, blocks } : section
      );
      await studioApi.patchSrs(projectId, selected.id, { sections, note: `Edited section ${editSectionId}`, author: "project owner" });
      setEditSectionId("");
      setEditJson("");
    });
  };

  if (loading && !docs.length) return <Spinner label="Loading SRS Studio…" />;

  const validation = selected?.validation || selected?.content?.validation || {};
  const tbdList = selected?.tbd_list || selected?.content?.tbd_list || [];
  const traceRows = trace?.rows || selected?.traceability || [];

  return (
    <div className="space-y-4">
      <Card
        title="SRS Studio"
        subtitle="Generated only from an approved baseline. Missing information stays TBD; nothing is fabricated."
        actions={
          <>
            {docs.length > 0 && selected && (
              <Button variant="secondary" onClick={() => studioApi.downloadSrsPdf(projectId, selected.id, `srs-${selected.version}.pdf`).catch((err) => setError(err.message))}>
                Export PDF
              </Button>
            )}
            <Button onClick={() => run("generate", () => studioApi.generateSrs(projectId))} disabled={busy === "generate" || !project?.baseline}>
              {busy === "generate" ? "Generating…" : "Generate SRS"}
            </Button>
          </>
        }
      >
        <ErrorText error={error} />
        {!project?.baseline ? (
          <Notice tone="amber">Approve a project baseline in Plan Mode before generating an SRS.</Notice>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <Badge tone="green">Baseline v{project.baseline.version}</Badge>
            <span>Documents generated from this baseline:</span>
            {docs.length === 0 ? <span className="text-slate-400">none yet</span> : docs.map((doc) => (
              <button
                key={doc.id}
                onClick={() => setSelectedId(doc.id)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${selectedId === doc.id ? "border-indigo-300 bg-indigo-50 text-indigo-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
              >
                v{doc.version} · {doc.status}
              </button>
            ))}
          </div>
        )}
      </Card>

      {!selected ? (
        <Empty title="No SRS document yet" detail="Approve a baseline, then generate the SRS. It will include all template sections, unique FR IDs, traceability and a synchronized Appendix C TBD list." />
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Validation" subtitle="Structural and semantic checks; TBD items may still remain open.">
              <div className="flex items-center gap-2">
                <Badge tone={validation.passed ? "green" : "red"}>{validation.passed ? "PASSED" : "FAILED"}</Badge>
                <span className="text-xs text-slate-500">{validation.checks_passed || 0} / {validation.checks_total || 0} checks</span>
              </div>
              <div className="mt-3 space-y-1.5">
                {(validation.checks || []).map((check: any) => (
                  <div key={check.name} className="flex items-start justify-between gap-2 text-[11px]">
                    <span className="text-slate-600">{check.name.replaceAll("_", " ")}</span>
                    <Badge tone={check.passed ? "green" : "red"}>{check.passed ? "PASS" : "FAIL"}</Badge>
                  </div>
                ))}
              </div>
              {validation.note && <p className="mt-3 text-[11px] leading-relaxed text-slate-500">{validation.note}</p>}
            </Card>

            <Card title="Document status" subtitle="Approval freezes this version.">
              <div className="space-y-2 text-xs text-slate-600">
                <div className="flex items-center justify-between"><span>Version</span><Badge tone="indigo">v{selected.version}</Badge></div>
                <div className="flex items-center justify-between"><span>Status</span><Badge tone={statusTone(selected.status)}>{selected.status}</Badge></div>
                <div className="flex items-center justify-between"><span>Functional requirements</span><span className="font-semibold">{selected.functional_requirements?.length || 0}</span></div>
                <div className="flex items-center justify-between"><span>TBD items</span><span className="font-semibold">{tbdList.length}</span></div>
                <div className="flex items-center justify-between"><span>Provider / model</span><span className="font-semibold">{selected.provider} / {selected.model}</span></div>
              </div>
              {selected.status !== "approved" ? (
                <div className="mt-3">
                  <Button onClick={() => run("approve", () => studioApi.approveSrs(projectId, selected.id))} disabled={busy === "approve"}>
                    {busy === "approve" ? "Approving…" : "Approve SRS"}
                  </Button>
                </div>
              ) : (
                <div className="mt-3"><Notice tone="green">Approved and immutable. Generate a new SRS version to make further changes.</Notice></div>
              )}
            </Card>

            <Card title="TBD list (Appendix C)" subtitle="Every TBD is synchronized into the appendix.">
              {tbdList.length === 0 ? <p className="text-xs text-slate-500">No TBD items recorded.</p> : (
                <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                  {tbdList.map((item: any) => (
                    <div key={item.id} className="rounded-lg border border-amber-100 bg-amber-50/50 px-2.5 py-2 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-amber-800">{item.id}</span>
                        <Badge tone="amber">{item.status}</Badge>
                      </div>
                      <p className="mt-1 leading-relaxed text-amber-900">{item.question}</p>
                      <p className="mt-0.5 text-[10px] text-amber-700">Section {item.section}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <Card title="Sections" subtitle="Preview and edit a section's blocks. Regenerating another section never overwrites your saved edit.">
            <div className="space-y-2">
              {(selected.content.sections || []).map((section: any) => (
                <details key={section.id} className="rounded-xl border border-slate-200 bg-white" open={section.id === "4" || section.id === "1.1"}>
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2">
                    <span className="text-xs font-semibold text-slate-700">{section.number ? `${section.number} · ` : ""}{section.title}</span>
                    <span className="flex items-center gap-1.5">
                      <Badge tone={statusTone(section.status)}>{section.status}</Badge>
                      {selected.status !== "approved" && (
                        <button
                          onClick={(event) => { event.preventDefault(); startEdit(section); }}
                          className="rounded-md border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-50"
                        >
                          Edit blocks
                        </button>
                      )}
                    </span>
                  </summary>
                  <div className="border-t border-slate-100 px-3 py-3">
                    {editSectionId === section.id ? (
                      <div className="space-y-2">
                        <textarea value={editJson} onChange={(event) => setEditJson(event.target.value)} rows={14} className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2 font-mono text-[11px] text-slate-700 outline-none focus:border-indigo-400" />
                        <div className="flex gap-2">
                          <Button onClick={saveEdit} disabled={busy === "save"}>{busy === "save" ? "Saving…" : "Save section"}</Button>
                          <Button variant="secondary" onClick={() => setEditSectionId("")}>Cancel</Button>
                        </div>
                      </div>
                    ) : (
                      <Blocks blocks={section.blocks || []} />
                    )}
                  </div>
                </details>
              ))}
            </div>
          </Card>

          <Card title="Traceability" subtitle="SRS requirement ID → source requirement → evidence → test case.">
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full border-collapse text-left text-[11px]">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    {["SRS ID", "Source requirement", "Section", "Prompt group", "Test case", "Status"].map((header) => <th key={header} className="border-b border-slate-200 px-2.5 py-2 font-semibold">{header}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {traceRows.map((row: any) => (
                    <tr key={row.srs_requirement_id} className="border-b border-slate-100 last:border-0">
                      <td className="px-2.5 py-2 font-semibold text-indigo-700">{row.srs_requirement_id}</td>
                      <td className="px-2.5 py-2 text-slate-600">{(row.source_requirement_ids || []).join(", ")}</td>
                      <td className="px-2.5 py-2 text-slate-600">{row.section}</td>
                      <td className="px-2.5 py-2 text-slate-600">{row.prompt_group ? `Group ${row.prompt_group}` : "—"}</td>
                      <td className="px-2.5 py-2 text-slate-600">{row.test_case_id}</td>
                      <td className="px-2.5 py-2 text-slate-600">{row.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
