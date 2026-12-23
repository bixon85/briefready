"use client";

import { useMemo } from "react";

type DiffRow = { type: "same" | "add" | "remove"; text: string; oldNo?: number; newNo?: number };

function lineDiff(before: string, after: string): DiffRow[] {
  const a = before.split("\n");
  const b = after.split("\n");
  const max = 2000;
  const trimmedA = a.slice(0, max);
  const trimmedB = b.slice(0, max);
  const n = trimmedA.length;
  const m = trimmedB.length;
  // LCS length table (bounded by the line cap above).
  const table: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] = trimmedA[i] === trimmedB[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (trimmedA[i] === trimmedB[j]) {
      rows.push({ type: "same", text: trimmedA[i], oldNo: i + 1, newNo: j + 1 });
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      rows.push({ type: "remove", text: trimmedA[i], oldNo: i + 1 });
      i += 1;
    } else {
      rows.push({ type: "add", text: trimmedB[j], newNo: j + 1 });
      j += 1;
    }
  }
  while (i < n) {
    rows.push({ type: "remove", text: trimmedA[i], oldNo: i + 1 });
    i += 1;
  }
  while (j < m) {
    rows.push({ type: "add", text: trimmedB[j], newNo: j + 1 });
    j += 1;
  }
  if (a.length > max || b.length > max) rows.push({ type: "same", text: `… diff truncated at ${max} lines …` });
  return rows;
}

export function VersionDiff({
  version,
  source,
  currentContent,
  versionContent,
  onRestore,
  onClose,
  busy,
}: {
  version: number;
  source: string;
  currentContent: string;
  versionContent: string;
  onRestore: () => void;
  onClose: () => void;
  busy: boolean;
}) {
  const rows = useMemo(() => lineDiff(versionContent, currentContent), [versionContent, currentContent]);
  const added = rows.filter((row) => row.type === "add").length;
  const removed = rows.filter((row) => row.type === "remove").length;
  return (
    <div className="mt-2 overflow-hidden rounded-xl border border-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-2 py-1">
        <span className="text-[10px] text-slate-600">
          Comparing <strong>v{version}</strong> ({source}) → current draft · <span className="text-emerald-600">+{added}</span>{" "}
          <span className="text-rose-600">−{removed}</span>
        </span>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={onRestore}
            disabled={busy}
            className="rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
          >
            {busy ? "Restoring…" : `Restore v${version}`}
          </button>
          <button type="button" onClick={onClose} className="rounded border border-slate-200 px-2 py-0.5 text-[10px] text-slate-600 hover:bg-white">
            Close
          </button>
        </div>
      </div>
      <div className="thin-scroll max-h-[240px] overflow-auto bg-slate-950 font-mono text-[10px] leading-relaxed">
        {rows.map((row, index) => (
          <div
            key={index}
            className={
              row.type === "add"
                ? "bg-emerald-950/60 text-emerald-200"
                : row.type === "remove"
                  ? "bg-rose-950/60 text-rose-200"
                  : "text-slate-400"
            }
          >
            <span className="inline-block w-9 select-none pr-1 text-right text-slate-600">{row.oldNo ?? ""}</span>
            <span className="inline-block w-9 select-none pr-2 text-right text-slate-600">{row.newNo ?? ""}</span>
            <span className="whitespace-pre-wrap">{row.text || " "}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
