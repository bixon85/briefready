"use client";

import { useEffect, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Highlight from "@tiptap/extension-highlight";
import { Bold, Italic, List, Save } from "lucide-react";

const SECTIONS: { key: string; label: string }[] = [
  { key: "project_summary", label: "Project summary" },
  { key: "confirmed_scope", label: "Confirmed scope" },
  { key: "open_decisions", label: "Open decisions" },
  { key: "deliverables_checklist", label: "Deliverables checklist" },
  { key: "responsibilities", label: "Responsibilities" },
  { key: "clarification_questions", label: "Clarification questions" },
  { key: "approval_note", label: "Approval note" },
  { key: "risk_summary", label: "Risk summary" },
];

function textToHtml(text: string): string {
  const lines = (text || "").split("\n");
  let inList = false;
  const html: string[] = [];
  for (const line of lines) {
    if (line.startsWith("- ")) {
      if (!inList) {
        html.push("<ul>");
        inList = true;
      }
      html.push(`<li>${line.slice(2)}</li>`);
    } else {
      if (inList) {
        html.push("</ul>");
        inList = false;
      }
      if (line.trim()) html.push(`<p>${line}</p>`);
    }
  }
  if (inList) html.push("</ul>");
  return html.join("") || "<p></p>";
}

export function BriefEditor({
  content,
  onChange,
  onSave,
  onApprove,
  approved,
  dirty,
  saving,
  canEdit = true,
  canApprove = true,
  showApproveButton = true,
}: {
  content: Record<string, string>;
  onChange: (key: string, value: string) => void;
  onSave: () => void;
  onApprove: () => void;
  approved: boolean;
  dirty: boolean;
  saving: boolean;
  canEdit?: boolean;
  canApprove?: boolean;
  showApproveButton?: boolean;
}) {
  const [section, setSection] = useState(SECTIONS[0].key);
  const value = content[section] || "";

  const editor = useEditor({
    immediatelyRender: false,
    editable: canEdit,
    extensions: [
      StarterKit,
      Highlight,
      Placeholder.configure({ placeholder: `Write the ${SECTIONS.find((s) => s.key === section)?.label.toLowerCase()}...` }),
    ],
    content: textToHtml(value),
    onUpdate: ({ editor: instance }) => {
      if (canEdit) onChange(section, instance.getText());
    },
  });

  useEffect(() => {
    editor?.setEditable(canEdit);
  }, [editor, canEdit]);

  useEffect(() => {
    if (editor && editor.getText() !== value) {
      editor.commands.setContent(textToHtml(value), { emitUpdate: false });
    }
  }, [section, editor, value]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-semibold text-ink">{content.title || "Scope Brief"}</h3>
          <p className="mt-0.5 text-[11px] text-slate-400">
            Tiptap editor —{" "}
            {canEdit
              ? "click Save edits to persist; saved edits survive reload and copy."
              : "read-only for your role. Editing needs the brief-edit permission."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onSave}
            disabled={!canEdit || !dirty || saving}
            title={canEdit ? "Save brief edits" : "Your role cannot edit the brief"}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-[11px] font-medium text-slate-600 enabled:hover:border-indigo-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Save size={13} /> {saving ? "Saving..." : "Save edits"}
          </button>
          {showApproveButton && (
            <button
              onClick={onApprove}
              disabled={!canApprove}
              title={canApprove ? "Approve this brief as the baseline" : "Your role cannot approve briefs"}
              data-testid="approve-brief"
              className="flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {approved ? "✓ Approved" : "Approve"}
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {SECTIONS.map((item) => (
          <button
            key={item.key}
            onClick={() => setSection(item.key)}
            className={`rounded-lg px-2.5 py-1 text-[10.5px] font-medium transition ${
              section === item.key ? "bg-indigo-50 text-indigo-700" : "bg-slate-50 text-slate-500 hover:bg-slate-100"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="overflow-hidden rounded-xl border border-line bg-white">
        <div className="flex items-center gap-1 border-b border-line bg-slate-50/70 px-2.5 py-1.5">
          <button
            onClick={() => editor?.chain().focus().toggleBold().run()}
            className="rounded p-1.5 text-slate-500 hover:bg-white"
            title="Bold"
            aria-label="Bold"
          >
            <Bold size={13} />
          </button>
          <button
            onClick={() => editor?.chain().focus().toggleItalic().run()}
            className="rounded p-1.5 text-slate-500 hover:bg-white"
            title="Italic"
            aria-label="Italic"
          >
            <Italic size={13} />
          </button>
          <button
            onClick={() => editor?.chain().focus().toggleBulletList().run()}
            className="rounded p-1.5 text-slate-500 hover:bg-white"
            title="Bullet list"
            aria-label="Bullet list"
          >
            <List size={13} />
          </button>
          <span className="ml-auto text-[9.5px] text-slate-400">
            {SECTIONS.find((s) => s.key === section)?.label}
          </span>
        </div>
        <EditorContent
          editor={editor}
          className="brief-editor thin-scroll min-h-[180px] px-4 py-3 text-[12.5px] leading-relaxed text-slate-600 outline-none"
        />
      </div>
    </div>
  );
}
