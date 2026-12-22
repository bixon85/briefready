"use client";

import { useCallback, useEffect, useState } from "react";
import { studioApi } from "@/lib/studio-api";
import { Badge, Card, Empty, ErrorText, Notice, Spinner, statusTone } from "./ui";

export function TestsPanel({ projectId, refreshKey }: { projectId: string; refreshKey: number }) {
  const [runs, setRuns] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const list = await studioApi.listTests(projectId);
      setRuns(list);
      setSelectedId((current) => (current && list.some((run) => run.id === current) ? current : list[0]?.id || ""));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load test runs");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const selected = runs.find((run) => run.id === selectedId) || null;

  if (loading && !runs.length) return <Spinner label="Loading test reports…" />;

  return (
    <div className="space-y-4">
      <Card title="Test & Build Reports" subtitle="Actual generated test output and SRS requirement traceability. Manual requirements are never shown as passed.">
        <ErrorText error={error} />
        {runs.length === 0 ? (
          <Empty title="No test runs yet" detail="Run tests from the App Builder after a READY build. The report lists automated template tests and marks uncovered requirements as NOT_AUTOMATED." />
        ) : (
          <div className="flex flex-wrap gap-2">
            {runs.map((run) => (
              <button
                key={run.id}
                onClick={() => setSelectedId(run.id)}
                className={`rounded-full border px-3 py-1 text-[11px] font-medium transition ${selectedId === run.id ? "border-indigo-300 bg-indigo-50 text-indigo-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
              >
                {new Date(run.started_at).toLocaleString()} · {run.status} · {run.passed}/{run.total}
              </button>
            ))}
          </div>
        )}
      </Card>

      {selected && (
        <>
          <div className="grid gap-4 md:grid-cols-4">
            <Card><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Status</p><div className="mt-2"><Badge tone={statusTone(selected.status)}>{selected.status}</Badge></div></Card>
            <Card><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Passed</p><p className="mt-1 text-2xl font-bold text-emerald-600">{selected.passed}</p></Card>
            <Card><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Failed</p><p className="mt-1 text-2xl font-bold text-rose-600">{selected.failed}</p></Card>
            <Card><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Manual / not automated</p><p className="mt-1 text-2xl font-bold text-amber-600">{selected.skipped}</p></Card>
          </div>

          {selected.results?.coverage && <Notice tone="amber">{selected.results.coverage.note}</Notice>}

          <Card title="Test cases" subtitle={selected.results?.command ? `Command: ${selected.results.command}` : "Persisted test cases"}>
            <div className="space-y-1.5">
              {(selected.results?.test_cases || []).map((testCase: any) => (
                <div key={testCase.id} className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold text-indigo-700">{testCase.id}</span>
                      <Badge tone={testCase.kind === "automated" ? "green" : "amber"}>{testCase.kind}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-700">{testCase.name}</p>
                    {testCase.procedure && <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">{testCase.procedure}</p>}
                    {testCase.requirement_id && <p className="mt-0.5 text-[10px] text-slate-400">Requirement: {testCase.requirement_id}</p>}
                  </div>
                  <Badge tone={statusTone(testCase.status)}>{testCase.status}</Badge>
                </div>
              ))}
            </div>
          </Card>

          <Card title="Requirement traceability" subtitle="SRS requirement → test case → kind → result.">
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full border-collapse text-left text-[11px]">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>{["SRS requirement", "Test case", "Kind", "Status", "Generated files"].map((header) => <th key={header} className="border-b border-slate-200 px-2.5 py-2 font-semibold">{header}</th>)}</tr>
                </thead>
                <tbody>
                  {(selected.traceability || []).map((row: any) => (
                    <tr key={row.srs_requirement_id} className="border-b border-slate-100 last:border-0">
                      <td className="px-2.5 py-2">
                        <span className="font-semibold text-indigo-700">{row.srs_requirement_id}</span>
                        <p className="mt-0.5 text-[10px] text-slate-500">{row.statement}</p>
                      </td>
                      <td className="px-2.5 py-2 font-mono text-[10px] text-slate-600">{row.test_case_id}</td>
                      <td className="px-2.5 py-2"><Badge tone={row.kind === "automated" ? "green" : "amber"}>{row.kind}</Badge></td>
                      <td className="px-2.5 py-2"><Badge tone={statusTone(row.status)}>{row.status}</Badge></td>
                      <td className="px-2.5 py-2 text-[10px] text-slate-500">{(row.generated_files || []).join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {selected.results?.stdout && (
            <Card title="Exact test output" subtitle={`Exit code ${selected.results.exit_code} · ${selected.results.duration_ms} ms`}>
              <pre className="thin-scroll max-h-72 overflow-auto rounded-xl bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-100">{selected.results.stdout}</pre>
              {selected.results.stderr && <pre className="mt-2 max-h-40 overflow-auto rounded-xl bg-rose-950 p-3 text-[11px] text-rose-100">{selected.results.stderr}</pre>}
            </Card>
          )}
        </>
      )}
    </div>
  );
}
