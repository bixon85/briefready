"use client";

import Editor from "@monaco-editor/react";
import { useState } from "react";

const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "javascript",
  ts: "typescript", tsx: "typescript", json: "json", html: "html", css: "css",
  md: "markdown", py: "python", sql: "sql", yml: "yaml", yaml: "yaml",
  sh: "shell", xml: "xml", svg: "xml", txt: "plaintext", env: "plaintext",
};

export function languageForPath(path: string): string {
  const name = (path || "").split("/").pop() || "";
  if (name === ".env.example" || name.startsWith(".env")) return "plaintext";
  const extension = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  return LANGUAGE_BY_EXTENSION[extension] || "plaintext";
}

export function CodeEditor({
  path,
  value,
  onChange,
  height = 380,
  readOnly = false,
  initialPlain = false,
}: {
  path: string;
  value: string;
  onChange: (value: string) => void;
  height?: number;
  readOnly?: boolean;
  initialPlain?: boolean;
}) {
  const [plain, setPlain] = useState(initialPlain);
  return (
    <div className="w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-slate-200">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-2.5 py-1.5">
        <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-slate-500">{path || "editor"}</span>
        <button
          type="button"
          onClick={() => setPlain((value) => !value)}
          className="shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium text-slate-600 transition hover:bg-white hover:text-slate-900"
          title="Monaco loads from a CDN; switch to a plain editor when offline."
        >
          {plain ? "Use Monaco" : "Plain editor"}
        </button>
      </div>
      {plain ? (
        <textarea
          value={value}
          onChange={(event) => onChange(event.target.value)}
          readOnly={readOnly}
          spellCheck={false}
          style={{ height }}
          className="thin-scroll block w-full bg-slate-900 p-3 font-mono text-[11px] leading-relaxed text-slate-100 outline-none"
        />
      ) : (
        <div className="w-full min-w-0 overflow-hidden bg-slate-900" style={{ height }}>
          <Editor
            width="100%"
            height={`${height}px`}
            language={languageForPath(path)}
            value={value}
            onChange={(next) => onChange(next ?? "")}
            theme="vs-dark"
            loading={<div className="flex h-full items-center justify-center bg-slate-900 text-[11px] text-slate-400">Loading editor…</div>}
            options={{
              readOnly,
              minimap: { enabled: false },
              fontSize: 12,
              wordWrap: "on",
              automaticLayout: true,
              scrollBeyondLastLine: false,
              renderLineHighlight: "none",
              padding: { top: 8, bottom: 8 },
            }}
          />
        </div>
      )}
    </div>
  );
}
