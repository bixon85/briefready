"use client";

import { useMemo, useState } from "react";

export type FileTreeItem = { id: string; path: string };

type TreeNode = {
  name: string;
  path: string;
  id?: string;
  children: TreeNode[];
};

function buildTree(items: FileTreeItem[]): TreeNode[] {
  const root: TreeNode = { name: "", path: "", children: [] };
  const folders = new Map<string, TreeNode>([["", root]]);
  for (const item of items) {
    const parts = item.path.split("/").filter(Boolean);
    let parentPath = "";
    parts.forEach((part, index) => {
      const currentPath = parentPath ? `${parentPath}/${part}` : part;
      const isFile = index === parts.length - 1;
      let node = folders.get(currentPath);
      if (!node) {
        node = { name: part, path: currentPath, children: [], id: isFile ? item.id : undefined };
        folders.set(currentPath, node);
        folders.get(parentPath)!.children.push(node);
      }
      parentPath = currentPath;
    });
  }
  const sortNode = (node: TreeNode) => {
    node.children.sort((a, b) => {
      const aFolder = a.children.length > 0;
      const bFolder = b.children.length > 0;
      if (aFolder !== bFolder) return aFolder ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    node.children.forEach(sortNode);
  };
  sortNode(root);
  return root.children;
}

function FolderRow({ node, depth, selectedId, onSelect }: { node: TreeNode; depth: number; selectedId: string; onSelect: (id: string) => void }) {
  const [open, setOpen] = useState(true);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-1 rounded px-1.5 py-0.5 text-left text-[10px] font-semibold uppercase tracking-wide text-slate-500 hover:bg-white"
        style={{ paddingLeft: 6 + depth * 10 }}
      >
        <span className="w-2 text-slate-400">{open ? "▾" : "▸"}</span>
        <span className="truncate">{node.name}</span>
      </button>
      {open &&
        node.children.map((child) =>
          child.children.length > 0 || !child.id ? (
            <FolderRow key={child.path} node={child} depth={depth + 1} selectedId={selectedId} onSelect={onSelect} />
          ) : (
            <FileRow key={child.path} node={child} depth={depth + 1} selectedId={selectedId} onSelect={onSelect} />
          ),
        )}
    </div>
  );
}

function FileRow({ node, depth, selectedId, onSelect }: { node: TreeNode; depth: number; selectedId: string; onSelect: (id: string) => void }) {
  const active = node.id === selectedId;
  return (
    <button
      type="button"
      onClick={() => node.id && onSelect(node.id)}
      title={node.path}
      className={`block w-full truncate rounded px-1.5 py-0.5 text-left font-mono text-[10px] transition ${active ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-white"}`}
      style={{ paddingLeft: 6 + depth * 10 }}
    >
      {node.name}
    </button>
  );
}

export function FileTree({ items, selectedId, onSelect }: { items: FileTreeItem[]; selectedId: string; onSelect: (id: string) => void }) {
  const tree = useMemo(() => buildTree(items), [items]);
  if (items.length === 0) return null;
  return (
    <div className="max-h-[420px] space-y-0.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-1.5">
      {tree.map((node) =>
        node.children.length > 0 || !node.id ? (
          <FolderRow key={node.path} node={node} depth={0} selectedId={selectedId} onSelect={onSelect} />
        ) : (
          <FileRow key={node.path} node={node} depth={0} selectedId={selectedId} onSelect={onSelect} />
        ),
      )}
    </div>
  );
}
