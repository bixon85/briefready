"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

type VersionMeta = { version: number; approved: boolean; updated_at: string; sections: number };
type VersionContent = { version: number; approved: boolean; updated_at: string; content: Record<string, string> };

function label(key: string): string {
  return key.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

/** Side-by-side comparison of two stored brief versions (Living Scope Ledger). */
export function BriefVersionCompare({ requestId }: { requestId: string }) {
  const [versions, setVersions] = useState<VersionMeta[]>([]);
  const [leftVersion, setLeftVersion] = useState("");
  const [rightVersion, setRightVersion] = useState("");
  const [contents, setContents] = useState<{ left?: VersionContent; right?: VersionContent }>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    api
      .briefVersions(requestId)
      .then((list) => {
        if (cancelled) return;
        setVersions(list);
        if (list.length >= 2) {
          setLeftVersion(String(list[0].version));
          setRightVersion(String(list[list.length - 1].version));
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load brief versions");
      });
    return () => {
      cancelled = true;
    };
  }, [requestId]);

  useEffect(() => {
    if (!leftVersion || !rightVersion) return;
    let cancelled = false;
    setLoading(true);
    Promise.all([api.briefVersion(requestId, Number(leftVersion)), api.briefVersion(requestId, Number(rightVersion))])
      .then(([left, right]) => {
        if (!cancelled) {
          setContents({ left, right });
          setError("");
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load brief versions");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [requestId, leftVersion, rightVersion]);

  if (versions.length === 0) {
    return <p className="text-xs text-slate-500">No brief versions stored yet. Edit and save the brief to create version history.</p>;
  }
  if (versions.length < 2) {
    return <p className="text-xs text-slate-500">Only version {versions[0].version} exists. Edit and save the brief to compare two versions.</p>;
  }

  const keys = Array.from(new Set([...Object.keys(contents.left?.content || {}), ...Object.keys(contents.right?.content || {})]));
  const option = (item: VersionMeta) => (
    <option key={item.version} value={item.version}>
      v{item.version}
      {item.approved ? " (approved)" : ""} · {new Date(item.updated_at).toLocaleString()}
    </option>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
        <label className="flex items-center gap-1.5">
          Compare
          <select value={leftVersion} onChange={(event) => setLeftVersion(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1">
            {versions.map(option)}
          </select>
        </label>
        <span>with</span>
        <select value={rightVersion} onChange={(event) => setRightVersion(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1">
          {versions.map(option)}
        </select>
        {loading && <span className="text-slate-400">Loading…</span>}
      </div>
      {error && <p role="alert" className="text-[11px] text-rose-600">{error}</p>}
      <div className="space-y-2">
        {keys.map((key) => {
          const before = contents.left?.content?.[key] ?? "";
          const after = contents.right?.content?.[key] ?? "";
          const changed = before !== after;
          return (
            <div key={key} className={`rounded-xl border p-2.5 ${changed ? "border-amber-200 bg-amber-50/40" : "border-slate-200 bg-white"}`}>
              <p className="mb-1 flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">
                {label(key)}
                {changed ? (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] normal-case text-amber-700">changed</span>
                ) : (
                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] normal-case text-emerald-600">unchanged</span>
                )}
              </p>
              <div className="grid gap-2 md:grid-cols-2">
                <div className="rounded-lg bg-rose-50/50 p-2">
                  <p className="text-[9px] font-semibold uppercase text-rose-500">v{contents.left?.version}</p>
                  <p className="mt-0.5 whitespace-pre-wrap text-[10.5px] leading-relaxed text-slate-600">{before || "—"}</p>
                </div>
                <div className="rounded-lg bg-emerald-50/50 p-2">
                  <p className="text-[9px] font-semibold uppercase text-emerald-600">v{contents.right?.version}</p>
                  <p className="mt-0.5 whitespace-pre-wrap text-[10.5px] leading-relaxed text-slate-600">{after || "—"}</p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
