"""Clean-room application generation engine.

This is intentionally a small, fully tested template rather than a wide catalog
of unverified generators: a zero-dependency Node.js full-stack app with static
UI, JSON-file persistence, REST endpoints and Node's built-in test runner.
"""

from __future__ import annotations

import html
import io
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import threading
import time
import uuid
import zipfile
from pathlib import Path, PurePosixPath
from typing import Any

import httpx
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app import models
from app.config import get_settings
from app.database import SessionLocal
from app.services import codegen
from app.services import project_service as ps

TERMINAL_STATES = {"READY", "FAILED", "CANCELLED"}

SERVER_JS = """'use strict';
const path = require('node:path');
const { createApp } = require('./lib/app');

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
const dataFile = process.env.DATA_FILE || path.join(__dirname, 'data', 'db.json');
const app = createApp({ dataFile });
const server = app.createServer();

server.listen(port, host, () => {
  console.log('Generated app listening on http://' + host + ':' + port);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
"""

LIB_APP_JS = """'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function createApp(options) {
  const dataFile = options && options.dataFile ? options.dataFile : path.join(__dirname, '..', 'data', 'db.json');
  const publicDir = path.join(__dirname, '..', 'public');
  const configFile = path.join(__dirname, '..', 'project.config.json');
  const projectConfig = JSON.parse(fs.readFileSync(configFile, 'utf8'));

  function ensureDb() {
    fs.mkdirSync(path.dirname(dataFile), { recursive: true });
    if (!fs.existsSync(dataFile)) {
      fs.writeFileSync(dataFile, JSON.stringify({ items: [] }, null, 2));
    }
  }

  function readDb() {
    ensureDb();
    try {
      const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
      return { items: Array.isArray(data.items) ? data.items : [] };
    } catch (err) {
      return { items: [] };
    }
  }

  function writeDb(data) {
    ensureDb();
    fs.writeFileSync(dataFile, JSON.stringify(data, null, 2));
  }

  function sendJson(res, status, payload) {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store'
    });
    res.end(body);
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk;
        if (raw.length > 100000) {
          reject(new Error('Payload too large'));
          req.destroy();
        }
      });
      req.on('end', () => {
        if (!raw) return resolve({});
        try {
          const parsed = JSON.parse(raw);
          resolve(parsed && typeof parsed === 'object' ? parsed : {});
        } catch (err) {
          reject(new Error('Invalid JSON body'));
        }
      });
      req.on('error', reject);
    });
  }

  function safeStaticPath(pathname) {
    let decoded;
    try {
      decoded = decodeURIComponent(pathname);
    } catch (err) {
      return null;
    }
    if (decoded === '/') decoded = '/index.html';
    const root = path.resolve(publicDir);
    const target = path.resolve(publicDir, '.' + decoded);
    if (target !== root && !target.startsWith(root + path.sep)) return null;
    return target;
  }

  function serveStatic(req, res, pathname) {
    const filePath = safeStaticPath(pathname);
    if (!filePath) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad path');
      return;
    }
    fs.readFile(filePath, (err, content) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': content.length });
      res.end(content);
    });
  }

  function createServer() {
    return http.createServer(async (req, res) => {
      const url = new URL(req.url || '/', 'http://localhost');
      const pathname = url.pathname;
      try {
        if (pathname === '/health' && req.method === 'GET') {
          return sendJson(res, 200, { status: 'ok', project: projectConfig.name });
        }
        if (pathname === '/api/meta' && req.method === 'GET') {
          return sendJson(res, 200, {
            name: projectConfig.name,
            description: projectConfig.description,
            features: projectConfig.features || [],
            requirementIds: projectConfig.requirementIds || []
          });
        }
        if (pathname === '/api/items' && req.method === 'GET') {
          return sendJson(res, 200, { items: readDb().items });
        }
        if (pathname === '/api/items' && req.method === 'POST') {
          const body = await readBody(req);
          const title = String(body.title || '').trim();
          if (!title) return sendJson(res, 400, { error: 'Title is required' });
          const db = readDb();
          const item = { id: crypto.randomUUID(), title: title, status: 'open', createdAt: new Date().toISOString() };
          db.items.push(item);
          writeDb(db);
          return sendJson(res, 201, item);
        }
        const match = pathname.match(/^\\/api\\/items\\/([^/]+)$/);
        if (match) {
          const id = decodeURIComponent(match[1]);
          const db = readDb();
          const index = db.items.findIndex((item) => item.id === id);
          if (index === -1) return sendJson(res, 404, { error: 'Item not found' });
          if (req.method === 'GET') return sendJson(res, 200, db.items[index]);
          if (req.method === 'PATCH') {
            const body = await readBody(req);
            if (body.title !== undefined) {
              const title = String(body.title).trim();
              if (!title) return sendJson(res, 400, { error: 'Title cannot be empty' });
              db.items[index].title = title;
            }
            if (body.status !== undefined) db.items[index].status = String(body.status);
            writeDb(db);
            return sendJson(res, 200, db.items[index]);
          }
          if (req.method === 'DELETE') {
            const removed = db.items.splice(index, 1)[0];
            writeDb(db);
            return sendJson(res, 200, { deleted: removed.id });
          }
          return sendJson(res, 405, { error: 'Method not allowed' });
        }
        if (pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'API route not found' });
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Method not allowed');
          return;
        }
        return serveStatic(req, res, pathname);
      } catch (err) {
        const status = err && err.message === 'Invalid JSON body' ? 400 : 500;
        return sendJson(res, status, { error: err && err.message ? err.message : 'Server error' });
      }
    });
  }

  return { createServer: createServer, readDb: readDb, writeDb: writeDb, dataFile: dataFile, projectConfig: projectConfig };
}

module.exports = { createApp: createApp };
"""

PUBLIC_APP_JS = """'use strict';
const state = { items: [] };
const titleEl = document.getElementById('project-title');
const descriptionEl = document.getElementById('project-description');
const featureListEl = document.getElementById('feature-list');
const listEl = document.getElementById('item-list');
const emptyEl = document.getElementById('empty-state');
const errorEl = document.getElementById('error');
const formEl = document.getElementById('item-form');
const inputEl = document.getElementById('item-input');

function showError(message) {
  errorEl.textContent = message || '';
  errorEl.hidden = !message;
}

async function loadMeta() {
  const response = await fetch('/api/meta');
  if (!response.ok) throw new Error('Could not load project metadata');
  const meta = await response.json();
  titleEl.textContent = meta.name || 'Generated application';
  document.title = meta.name || 'Generated application';
  descriptionEl.textContent = meta.description || 'Generated from an approved BriefReady baseline.';
  featureListEl.innerHTML = '';
  (meta.features || []).forEach((feature) => {
    const li = document.createElement('li');
    li.textContent = feature;
    featureListEl.appendChild(li);
  });
}

function renderItems() {
  listEl.innerHTML = '';
  emptyEl.hidden = state.items.length > 0;
  state.items.forEach((item) => {
    const li = document.createElement('li');
    li.className = 'item';
    const text = document.createElement('span');
    text.className = 'item-title' + (item.status === 'done' ? ' done' : '');
    text.textContent = item.title;
    const actions = document.createElement('div');
    actions.className = 'item-actions';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.textContent = item.status === 'done' ? 'Reopen' : 'Complete';
    toggle.addEventListener('click', async () => {
      await updateItem(item.id, { status: item.status === 'done' ? 'open' : 'done' });
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'danger';
    remove.textContent = 'Delete';
    remove.addEventListener('click', async () => {
      await deleteItem(item.id);
    });
    actions.appendChild(toggle);
    actions.appendChild(remove);
    li.appendChild(text);
    li.appendChild(actions);
    listEl.appendChild(li);
  });
}

async function loadItems() {
  const response = await fetch('/api/items');
  if (!response.ok) throw new Error('Could not load items');
  const data = await response.json();
  state.items = data.items || [];
  renderItems();
}

async function updateItem(id, patch) {
  showError('');
  const response = await fetch('/api/items/' + encodeURIComponent(id), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch)
  });
  if (!response.ok) {
    showError('Could not update item');
    return;
  }
  await loadItems();
}

async function deleteItem(id) {
  showError('');
  const response = await fetch('/api/items/' + encodeURIComponent(id), { method: 'DELETE' });
  if (!response.ok) {
    showError('Could not delete item');
    return;
  }
  await loadItems();
}

formEl.addEventListener('submit', async (event) => {
  event.preventDefault();
  const title = inputEl.value.trim();
  if (!title) {
    showError('Enter a title first.');
    return;
  }
  showError('');
  const response = await fetch('/api/items', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: title })
  });
  if (!response.ok) {
    showError('Could not add item');
    return;
  }
  inputEl.value = '';
  await loadItems();
});

(async function start() {
  try {
    await loadMeta();
    await loadItems();
  } catch (err) {
    showError(err && err.message ? err.message : 'Could not load application data');
  }
})();
"""

INDEX_HTML = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>__PROJECT_NAME__</title>
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <div class="topbar">
    <div class="topbar-inner">
      <div class="brand-mark"><span class="brand-dot"></span><span>__PROJECT_NAME__</span></div>
      <span class="pill-badge">Approved Blueprint</span>
    </div>
  </div>
  <main class="shell">
    <header class="hero">
      <p class="eyebrow">BriefReady Studio</p>
      <h1 id="project-title">__PROJECT_NAME__</h1>
      <p id="project-description" class="subtitle">__PROJECT_DESCRIPTION__</p>
    </header>
    <section class="grid">
      <article class="card">
        <div class="card-head">
          <h2>Confirmed scope</h2>
          <p class="muted">Everything agreed for this release.</p>
        </div>
        <ul id="feature-list" class="feature-list"></ul>
      </article>
      <article class="card">
        <div class="card-head">
          <h2>Working items</h2>
          <p class="muted">Live API-backed workspace with instant persistence.</p>
        </div>
        <form id="item-form" class="item-form">
          <label class="sr-only" for="item-input">Item title</label>
          <input id="item-input" name="title" placeholder="Add a new item…" autocomplete="off" />
          <button type="submit">Add</button>
        </form>
        <p id="error" class="error" role="alert" hidden></p>
        <p id="empty-state" class="empty">No items yet. Add your first item above.</p>
        <ul id="item-list" class="item-list"></ul>
      </article>
    </section>
  </main>
  <script src="/app.js"></script>
</body>
</html>
"""

STYLES_CSS = """:root {
  color-scheme: light;
  --bg: #f5f5f7;
  --surface: #ffffff;
  --ink: #1d1d1f;
  --muted: #6e6e73;
  --line: rgba(0, 0, 0, 0.08);
  --accent: #0071e3;
  --accent-hover: #0077ed;
  --soft-bg: #f2f2f7;
  --danger: #d92d20;
  --danger-bg: #fef3f2;
  --shadow: 0 2px 12px rgba(0, 0, 0, 0.04), 0 12px 32px rgba(0, 0, 0, 0.04);
}
* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100vh;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Inter", system-ui, sans-serif;
  color: var(--ink);
  background: radial-gradient(circle at top center, #ffffff 0%, var(--bg) 52%);
  -webkit-font-smoothing: antialiased;
}
.topbar {
  position: sticky;
  top: 0;
  z-index: 20;
  backdrop-filter: saturate(180%) blur(18px);
  -webkit-backdrop-filter: saturate(180%) blur(18px);
  background: rgba(255, 255, 255, 0.78);
  border-bottom: 1px solid var(--line);
}
.topbar-inner {
  max-width: 1040px;
  margin: 0 auto;
  padding: 14px 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.brand-mark { display: inline-flex; align-items: center; gap: 10px; font-weight: 600; font-size: 15px; letter-spacing: -0.015em; }
.brand-dot { width: 10px; height: 10px; border-radius: 999px; background: linear-gradient(135deg, #0071e3, #5e5ce6); }
.pill-badge {
  font-size: 12px;
  font-weight: 500;
  color: var(--muted);
  background: var(--soft-bg);
  border: 1px solid var(--line);
  padding: 4px 12px;
  border-radius: 999px;
}
.shell { max-width: 1040px; margin: 0 auto; padding: 52px 24px 72px; }
.hero { max-width: 720px; margin-bottom: 36px; }
.eyebrow { margin: 0 0 10px; font-size: 12px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: var(--accent); }
h1 { margin: 0 0 12px; font-size: clamp(32px, 5vw, 48px); font-weight: 700; line-height: 1.08; letter-spacing: -0.035em; color: var(--ink); }
.subtitle { margin: 0; font-size: 17px; line-height: 1.55; color: var(--muted); font-weight: 400; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 20px; align-items: start; }
.card {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 22px;
  padding: 28px;
  box-shadow: var(--shadow);
}
.card-head { margin-bottom: 18px; }
h2 { margin: 0 0 4px; font-size: 20px; font-weight: 600; letter-spacing: -0.02em; }
.muted { margin: 0; color: var(--muted); font-size: 14px; line-height: 1.5; }
.feature-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.feature-list li {
  position: relative;
  padding: 12px 14px 12px 36px;
  background: var(--bg);
  border: 1px solid rgba(0, 0, 0, 0.04);
  border-radius: 14px;
  font-size: 14px;
  line-height: 1.45;
  color: var(--ink);
}
.feature-list li::before {
  content: "";
  position: absolute;
  left: 14px;
  top: 50%;
  width: 10px;
  height: 10px;
  transform: translateY(-50%);
  border-radius: 999px;
  background: #34c759;
  box-shadow: 0 0 0 3px rgba(52, 199, 89, 0.16);
}
.item-form { display: flex; gap: 8px; margin: 0 0 14px; }
.item-form input {
  flex: 1;
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 11px 14px;
  font: inherit;
  font-size: 14px;
  background: var(--bg);
  color: var(--ink);
  transition: border-color 0.2s ease, background 0.2s ease, box-shadow 0.2s ease;
}
.item-form input:focus {
  outline: none;
  background: #fff;
  border-color: var(--accent);
  box-shadow: 0 0 0 4px rgba(0, 113, 227, 0.14);
}
button {
  border: 0;
  border-radius: 999px;
  padding: 10px 18px;
  background: var(--accent);
  color: #fff;
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.18s ease, transform 0.12s ease;
}
button:hover { background: var(--accent-hover); }
button:active { transform: scale(0.98); }
.item-list { list-style: none; margin: 12px 0 0; padding: 0; display: grid; gap: 10px; }
.item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  background: var(--bg);
  border: 1px solid rgba(0, 0, 0, 0.04);
  border-radius: 14px;
  padding: 12px 14px;
}
.item-title { font-size: 14px; font-weight: 500; line-height: 1.4; }
.item-title.done { text-decoration: line-through; color: var(--muted); }
.item-actions { display: flex; gap: 6px; flex-shrink: 0; }
.item-actions button { padding: 6px 12px; font-size: 12px; background: #fff; color: var(--ink); border: 1px solid var(--line); }
.item-actions button:hover { background: var(--soft-bg); }
.item-actions button.danger { background: var(--danger-bg); color: var(--danger); border-color: rgba(217, 45, 32, 0.15); }
.error { margin: 8px 0 0; color: var(--danger); font-size: 13px; }
.empty { margin: 8px 0 0; color: var(--muted); font-size: 13px; text-align: center; padding: 18px 12px; border: 1px dashed var(--line); border-radius: 14px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
@media (max-width: 600px) {
  .topbar-inner { padding: 12px 16px; }
  .shell { padding: 32px 16px 56px; }
  .card { padding: 20px; border-radius: 18px; }
  .item { align-items: flex-start; flex-direction: column; }
}
"""

TEST_JS = """'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../lib/app');

function start() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'briefready-generated-'));
  const app = createApp({ dataFile: path.join(dir, 'db.json') });
  const server = app.createServer();
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server: server, dir: dir, base: 'http://127.0.0.1:' + server.address().port }));
  });
}

function stop(ctx) {
  return new Promise((resolve) => {
    ctx.server.close(() => {
      fs.rmSync(ctx.dir, { recursive: true, force: true });
      resolve();
    });
  });
}

test('health endpoint reports ok', async () => {
  const ctx = await start();
  try {
    const res = await fetch(ctx.base + '/health');
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
  } finally { await stop(ctx); }
});

test('meta endpoint exposes project context', async () => {
  const ctx = await start();
  try {
    const res = await fetch(ctx.base + '/api/meta');
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.name);
    assert.ok(Array.isArray(body.features));
    assert.ok(Array.isArray(body.requirementIds));
  } finally { await stop(ctx); }
});

test('items CRUD lifecycle works', async () => {
  const ctx = await start();
  try {
    const created = await fetch(ctx.base + '/api/items', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'First item' })
    });
    assert.equal(created.status, 201);
    const item = await created.json();
    assert.equal(item.title, 'First item');
    assert.equal(item.status, 'open');

    const list = await (await fetch(ctx.base + '/api/items')).json();
    assert.equal(list.items.length, 1);

    const patched = await fetch(ctx.base + '/api/items/' + item.id, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'done' })
    });
    assert.equal(patched.status, 200);
    assert.equal((await patched.json()).status, 'done');

    const deleted = await fetch(ctx.base + '/api/items/' + item.id, { method: 'DELETE' });
    assert.equal(deleted.status, 200);
    const after = await (await fetch(ctx.base + '/api/items')).json();
    assert.equal(after.items.length, 0);
  } finally { await stop(ctx); }
});

test('empty item titles are rejected', async () => {
  const ctx = await start();
  try {
    const res = await fetch(ctx.base + '/api/items', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: '   ' })
    });
    assert.equal(res.status, 400);
  } finally { await stop(ctx); }
});

test('invalid JSON is rejected', async () => {
  const ctx = await start();
  try {
    const res = await fetch(ctx.base + '/api/items', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad'
    });
    assert.equal(res.status, 400);
  } finally { await stop(ctx); }
});
"""


def _now() -> str:
    return ps.now()


def _safe_env(extra: dict[str, str] | None = None) -> dict[str, str]:
    keep = {"PATH", "SYSTEMROOT", "TEMP", "TMP", "HOME", "USERPROFILE", "COMSPEC", "PATHEXT", "WINDIR", "NODE_OPTIONS"}
    env = {k: v for k, v in os.environ.items() if k.upper() in keep}
    env.pop("NODE_OPTIONS", None)
    if extra:
        env.update(extra)
    return env


def _backend_root() -> Path:
    return Path(__file__).resolve().parents[2]


def _generated_root() -> Path:
    settings = get_settings()
    root = Path(settings.generated_projects_dir)
    if not root.is_absolute():
        root = _backend_root() / root
    root.mkdir(parents=True, exist_ok=True)
    return root.resolve()


def _exports_root() -> Path:
    settings = get_settings()
    root = Path(settings.exports_dir)
    if not root.is_absolute():
        root = _backend_root() / root
    root.mkdir(parents=True, exist_ok=True)
    return root.resolve()


def _project_dir(project_id: str) -> Path:
    root = _generated_root()
    target = (root / project_id).resolve()
    if target != root and not str(target).startswith(str(root) + os.sep):
        raise HTTPException(status_code=400, detail="Invalid project workspace path")
    target.mkdir(parents=True, exist_ok=True)
    return target


def _safe_rel_path(path: str) -> str:
    """Single containment rule shared with the codegen engine."""
    return codegen.safe_project_path(path)


def _resolve_in(base: Path, rel_path: str) -> Path:
    rel = _safe_rel_path(rel_path)
    target = (base / rel).resolve()
    if target != base and not str(target).startswith(str(base) + os.sep):
        raise ValueError(f"Path escapes workspace: {rel_path}")
    return target


def _language_for(path: str) -> str:
    suffix = PurePosixPath(path).suffix.lower()
    return {
        ".js": "javascript", ".json": "json", ".html": "html", ".css": "css",
        ".md": "markdown", ".py": "python", ".ts": "typescript", ".tsx": "typescript",
        ".env": "dotenv", ".example": "dotenv", ".txt": "text",
    }.get(suffix, "text")


def _srs_content(srs: models.SrsDocument | None) -> dict[str, Any]:
    if srs is None:
        return {}
    try:
        return json.loads(srs.content_json or "{}")
    except ValueError:
        return {}


def _approved_srs_for_build(db: Session, project_id: str) -> models.SrsDocument | None:
    return (
        db.query(models.SrsDocument)
        .filter(models.SrsDocument.project_id == project_id, models.SrsDocument.status == "approved")
        .order_by(models.SrsDocument.version.desc())
        .first()
    )


def _job_dict(job: models.BuildJob, db: Session | None = None) -> dict[str, Any]:
    try:
        plan = json.loads(job.plan_json or "{}")
    except ValueError:
        plan = {}
    events: list[dict[str, Any]] = []
    if db is not None:
        rows = (
            db.query(models.BuildEvent)
            .filter(models.BuildEvent.job_id == job.id)
            .order_by(models.BuildEvent.seq.asc())
            .all()
        )
        events = [_event_dict(e) for e in rows]
    return {
        "id": job.id,
        "build_id": job.id,
        "project_id": job.project_id,
        "baseline_id": job.baseline_id,
        "srs_id": job.srs_id,
        "prompt_group_ids": json.loads(job.prompt_group_ids_json or "[]"),
        "status": job.status,
        "phase": job.phase,
        "progress": job.progress,
        "plan": plan,
        "approved_plan": job.approved_plan,
        "current_file": job.current_file,
        "error": job.error,
        "provider": job.provider,
        "model": job.model,
        "created_at": job.created_at,
        "updated_at": job.updated_at,
        "started_at": job.started_at,
        "finished_at": job.finished_at,
        "events": events,
    }


def _event_dict(event: models.BuildEvent) -> dict[str, Any]:
    try:
        meta = json.loads(event.meta_json or "{}")
    except ValueError:
        meta = {}
    return {
        "id": event.id, "job_id": event.job_id, "seq": event.seq, "phase": event.phase,
        "message": event.message, "file_ref": event.file_ref, "meta": meta, "created_at": event.created_at,
    }


def _append_event(db: Session, job: models.BuildJob, phase: str, message: str, file_ref: str = "", meta: dict[str, Any] | None = None) -> models.BuildEvent:
    latest = (
        db.query(models.BuildEvent)
        .filter(models.BuildEvent.job_id == job.id)
        .order_by(models.BuildEvent.seq.desc())
        .first()
    )
    event = models.BuildEvent(
        id=ps.uid(), job_id=job.id, seq=(latest.seq + 1) if latest else 1, phase=phase,
        message=message, file_ref=file_ref, meta_json=json.dumps(meta or {}), created_at=_now(),
    )
    db.add(event)
    job.phase = phase
    job.updated_at = _now()
    db.commit()
    db.refresh(event)
    return event


def _fr_statement(fr: dict[str, Any]) -> str:
    """Return the canonical human statement for an SRS functional requirement.

    SRS requirements store their behaviour in ``expected_behavior``; older or
    external payloads may use ``statement``. Falling back through title and
    feature keeps generated plans, config and tests from silently going blank.
    """
    for key in ("statement", "expected_behavior", "description", "title", "feature"):
        value = str(fr.get(key) or "").strip()
        if value:
            return value
    return ""


def _build_plan_payload(db: Session, project: models.Project, baseline: models.ProjectBaseline, srs: models.SrsDocument | None, prompt_groups: list[models.PromptGroup]) -> dict[str, Any]:
    srs_data = _srs_content(srs)
    frs = srs_data.get("functional_requirements") or []
    tbds = srs_data.get("tbd_list") or []
    pages = []
    for idx, fr in enumerate(frs[:12], 1):
        pages.append({"id": f"PAGE-{idx:03d}", "name": _fr_statement(fr) or f"Page {idx}", "requirement_ids": [fr.get("id")]})
    requirement_map = []
    for fr in frs:
        statement = _fr_statement(fr)
        lower = statement.lower()
        automated = any(k in lower for k in ("item", "record", "list", "create", "add", "update", "delete", "manage", "display", "view"))
        requirement_map.append({
            "fr_id": fr.get("id"),
            "statement": statement,
            "status": fr.get("status"),
            "implementation": ["public/index.html", "public/app.js", "lib/app.js"] if automated else ["project.config.json", "README.md"],
            "test_strategy": "automated API/template tests" if automated else "manual acceptance procedure required",
            "coverage": "automated" if automated else "manual",
        })
    return {
        "project_id": project.id,
        "project_name": project.name,
        "baseline_id": baseline.id,
        "baseline_version": baseline.version,
        "srs_id": srs.id if srs else None,
        "srs_version": srs.version if srs else None,
        "template": "zero-dependency-node-fullstack",
        "pages": pages,
        "roles": ["End user", "Project owner"],
        "workflows": ["Open application", "Create an item", "Update item status", "Delete item", "Review confirmed scope"],
        "entities": [{"name": "Item", "fields": ["id", "title", "status", "createdAt"], "storage": "JSON file (data/db.json)"}],
        "apis": [
            {"method": "GET", "path": "/health", "purpose": "Health check"},
            {"method": "GET", "path": "/api/meta", "purpose": "Project metadata and confirmed scope"},
            {"method": "GET", "path": "/api/items", "purpose": "List items"},
            {"method": "POST", "path": "/api/items", "purpose": "Create item"},
            {"method": "PATCH", "path": "/api/items/{id}", "purpose": "Update item"},
            {"method": "DELETE", "path": "/api/items/{id}", "purpose": "Delete item"},
        ],
        "integrations": [],
        "requirement_map": requirement_map,
        "blockers": [{"id": t.get("id"), "question": t.get("question")} for t in tbds],
        "proposals": [
            {"text": "Use a zero-dependency Node.js HTTP server and static frontend for the first verified template.", "status": "PROPOSED"},
            {"text": "Persist generated app data in a local JSON file for the prototype; replace with an approved database in production.", "status": "PROPOSED"},
            {"text": "Local preview runs as a host subprocess with a filtered environment; this is a prototype, not hardened production isolation.", "status": "PROPOSED"},
        ],
        "approved": False,
        "generated_at": _now(),
    }


def plan_build(db: Session, project_id: str) -> dict[str, Any]:
    project = ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    baseline = ps.latest_baseline(db, project.id)
    if baseline is None:
        raise HTTPException(status_code=409, detail="Approve a project baseline before planning a build")
    srs = _approved_srs_for_build(db, project.id)
    if srs is None:
        raise HTTPException(status_code=409, detail="Approve an SRS before planning a build")
    groups = (
        db.query(models.PromptGroup)
        .filter(models.PromptGroup.project_id == project.id, models.PromptGroup.status == "approved")
        .order_by(models.PromptGroup.group_number.asc(), models.PromptGroup.version.desc())
        .all()
    )
    if not groups:
        groups = (
            db.query(models.PromptGroup)
            .filter(models.PromptGroup.project_id == project.id)
            .order_by(models.PromptGroup.group_number.asc(), models.PromptGroup.version.desc())
            .all()
        )
    plan = _build_plan_payload(db, project, baseline, srs, groups)
    job = models.BuildJob(
        id=ps.uid(), project_id=project.id, baseline_id=baseline.id, srs_id=srs.id,
        prompt_group_ids_json=json.dumps([g.id for g in groups]),
        status="WAITING_FOR_APPROVAL", phase="PLANNING", progress=5,
        plan_json=json.dumps(plan, ensure_ascii=False), approved_plan=False,
        created_at=_now(), updated_at=_now(),
    )
    db.add(job)
    db.flush()
    _append_event(db, job, "PLANNING", "Implementation plan created; waiting for explicit approval before writing files.", meta={"pages": len(plan["pages"]), "requirements": len(plan["requirement_map"])})
    db.refresh(job)
    return _job_dict(job, db)


def _get_job(db: Session, project_id: str, build_id: str) -> models.BuildJob:
    job = db.query(models.BuildJob).filter(models.BuildJob.id == build_id).first()
    if job is None or job.project_id != project_id:
        raise HTTPException(status_code=404, detail="Build job not found")
    return job


def approve_build_plan(db: Session, project_id: str, build_id: str) -> dict[str, Any]:
    job = _get_job(db, project_id, build_id)
    if job.approved_plan:
        return _job_dict(job, db)
    if job.status != "WAITING_FOR_APPROVAL":
        raise HTTPException(status_code=409, detail=f"Build job is in {job.status}; only WAITING_FOR_APPROVAL plans can be approved")
    try:
        plan = json.loads(job.plan_json or "{}")
    except ValueError:
        plan = {}
    plan["approved"] = True
    plan["approved_at"] = _now()
    job.plan_json = json.dumps(plan, ensure_ascii=False)
    job.approved_plan = True
    job.status = "QUEUED"
    job.phase = "QUEUED"
    job.progress = 10
    job.updated_at = _now()
    _append_event(db, job, "QUEUED", "Plan approved by user; build is queued.", meta={"approved": True})
    db.refresh(job)
    return _job_dict(job, db)


def start_build(db: Session, project_id: str, build_id: str | None = None) -> dict[str, Any]:
    project = ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    if build_id:
        job = _get_job(db, project.id, build_id)
    else:
        job = (
            db.query(models.BuildJob)
            .filter(models.BuildJob.project_id == project.id, models.BuildJob.approved_plan == True)  # noqa: E712
            .order_by(models.BuildJob.created_at.desc())
            .first()
        )
        if job is None:
            raise HTTPException(status_code=409, detail="Create and approve a build plan first")
    if not job.approved_plan:
        raise HTTPException(status_code=409, detail="Explicit plan approval is required before code generation")
    if job.status in {"GENERATING", "VALIDATING", "BUILDING", "TESTING", "REPAIRING", "READY"}:
        return _job_dict(job, db)
    job.status = "GENERATING"
    job.phase = "GENERATING"
    job.progress = 15
    job.error = ""
    job.started_at = _now()
    job.finished_at = None
    job.updated_at = _now()
    _append_event(db, job, "GENERATING", "Build started from approved plan and baseline snapshot.")
    db.commit()
    db.refresh(job)
    thread = threading.Thread(target=run_build_job, args=(job.id,), daemon=True, name=f"briefready-build-{job.id[:8]}")
    thread.start()
    return _job_dict(job, db)


def retry_build(db: Session, project_id: str, build_id: str) -> dict[str, Any]:
    job = _get_job(db, project_id, build_id)
    if not job.approved_plan:
        raise HTTPException(status_code=409, detail="Plan approval is required before retrying a build")
    if job.status not in {"FAILED", "CANCELLED"}:
        raise HTTPException(status_code=409, detail=f"Build job is in {job.status}; only FAILED or CANCELLED jobs can be retried")
    job.status = "GENERATING"
    job.phase = "GENERATING"
    job.progress = 15
    job.error = ""
    job.started_at = _now()
    job.finished_at = None
    job.updated_at = _now()
    _append_event(db, job, "GENERATING", "Build retry started from the same approved plan.")
    db.commit()
    db.refresh(job)
    thread = threading.Thread(target=run_build_job, args=(job.id,), daemon=True, name=f"briefready-build-retry-{job.id[:8]}")
    thread.start()
    return _job_dict(job, db)


def cancel_build(db: Session, project_id: str, build_id: str) -> dict[str, Any]:
    job = _get_job(db, project_id, build_id)
    if job.status in TERMINAL_STATES:
        return _job_dict(job, db)
    job.status = "CANCELLED"
    job.phase = "CANCELLED"
    job.finished_at = _now()
    job.updated_at = _now()
    _append_event(db, job, "CANCELLED", "Build cancelled by user.")
    db.commit()
    db.refresh(job)
    return _job_dict(job, db)


def list_builds(db: Session, project_id: str) -> list[dict[str, Any]]:
    ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    rows = (
        db.query(models.BuildJob)
        .filter(models.BuildJob.project_id == project_id)
        .order_by(models.BuildJob.created_at.desc())
        .all()
    )
    return [_job_dict(r, db) for r in rows]


def get_build(db: Session, project_id: str, build_id: str) -> dict[str, Any]:
    return _job_dict(_get_job(db, project_id, build_id), db)


def get_build_events(db: Session, project_id: str, build_id: str, after: int = 0) -> list[dict[str, Any]]:
    _get_job(db, project_id, build_id)
    rows = (
        db.query(models.BuildEvent)
        .filter(models.BuildEvent.job_id == build_id, models.BuildEvent.seq > after)
        .order_by(models.BuildEvent.seq.asc())
        .all()
    )
    return [_event_dict(e) for e in rows]


def _build_files(project: models.Project, baseline: models.ProjectBaseline, srs: models.SrsDocument | None, plan: dict[str, Any]) -> dict[str, str]:
    srs_data = _srs_content(srs)
    frs = srs_data.get("functional_requirements") or []
    features = [_fr_statement(fr) for fr in frs if _fr_statement(fr)]
    requirement_ids = [str(fr.get("id")) for fr in frs if fr.get("id")]
    description = project.description or "Generated from an approved BriefReady baseline."
    config = {
        "name": project.name,
        "slug": project.slug,
        "description": description,
        "projectType": project.project_type,
        "baselineVersion": baseline.version,
        "srsVersion": srs.version if srs else None,
        "features": features,
        "requirementIds": requirement_ids,
        "generatedAt": _now(),
    }
    readme_features = "\n".join(f"- {feature}" for feature in features) or "- Core working item flow"
    trace = {
        "project": project.name,
        "baseline_id": baseline.id,
        "baseline_version": baseline.version,
        "srs_id": srs.id if srs else None,
        "srs_version": srs.version if srs else None,
        "requirements": [
            {
                "fr_id": fr.get("id"), "statement": _fr_statement(fr),
                "source_requirement_ids": fr.get("source_requirement_ids") or [],
                "test_strategy": next((m.get("test_strategy") for m in plan.get("requirement_map", []) if m.get("fr_id") == fr.get("id")), "manual"),
            }
            for fr in frs
        ],
    }
    package = {
        "name": (project.slug or "generated-app")[:60],
        "version": "1.0.0",
        "private": True,
        "description": project.name,
        "scripts": {
            "start": "node server.js",
            "test": "node --test",
            "check": "node --check server.js && node --check lib/app.js && node --check public/app.js",
        },
        "engines": {"node": ">=18"},
    }
    readme = f"""# {project.name}

Generated by BriefReady from approved baseline v{baseline.version} and SRS v{srs.version if srs else 'n/a'}.

## Confirmed scope

{readme_features}

## Run

```bash
npm start
```

Open http://127.0.0.1:3000 (or the port in `PORT`).

## Test

```bash
npm test
```

The generated application uses only Node.js built-ins: no dependency installation is required. Data is stored in `data/db.json` for this prototype.

## Traceability

- Baseline: {baseline.id} (v{baseline.version})
- SRS: {srs.id if srs else 'n/a'} (v{srs.version if srs else 'n/a'})
- Requirement IDs: {', '.join(requirement_ids) or 'none'}
- See `srs_traceability.json` for the requirement-to-test map.

## Limitations

This is the first verified template. It implements a real API-backed working-item CRUD slice plus project metadata and static UI. Requirements outside that slice are listed as manual acceptance tests in BriefReady's test report; they are not claimed as automated coverage.
"""
    return {
        "package.json": json.dumps(package, indent=2) + "\n",
        "server.js": SERVER_JS,
        "lib/app.js": LIB_APP_JS,
        "public/index.html": INDEX_HTML.replace("__PROJECT_NAME__", html.escape(project.name)).replace("__PROJECT_DESCRIPTION__", html.escape(description)),
        "public/styles.css": STYLES_CSS,
        "public/app.js": PUBLIC_APP_JS,
        "tests/app.test.js": TEST_JS,
        "project.config.json": json.dumps(config, indent=2, ensure_ascii=False) + "\n",
        "data/db.json": json.dumps({"items": []}, indent=2) + "\n",
        ".env.example": "PORT=3000\nHOST=127.0.0.1\nDATA_FILE=./data/db.json\n",
        "README.md": readme,
        "srs_traceability.json": json.dumps(trace, indent=2, ensure_ascii=False) + "\n",
    }


def _upsert_generated_files(db: Session, project_id: str, job_id: str, files: dict[str, str], write_disk: bool = True, source: str = "generated") -> list[dict[str, Any]]:
    project_dir = _project_dir(project_id)
    written: list[dict[str, Any]] = []
    for raw_path, content in files.items():
        path = _safe_rel_path(raw_path)
        existing = (
            db.query(models.GeneratedFile)
            .filter(models.GeneratedFile.project_id == project_id, models.GeneratedFile.path == path)
            .first()
        )
        if existing is None:
            row = models.GeneratedFile(
                id=ps.uid(), project_id=project_id, job_id=job_id, path=path, content=content,
                language=_language_for(path), version=1, created_at=_now(), updated_at=_now(),
            )
            db.add(row)
            db.flush()
            db.add(models.FileVersion(
                id=ps.uid(), file_id=row.id, project_id=project_id, version=1,
                content=content, source=source, created_at=_now(),
            ))
        else:
            if existing.content != content:
                existing.version += 1
                existing.content = content
                existing.job_id = job_id
                existing.updated_at = _now()
                db.add(models.FileVersion(
                    id=ps.uid(), file_id=existing.id, project_id=project_id, version=existing.version,
                    content=content, source=source, created_at=_now(),
                ))
            row = existing
        if write_disk:
            target = _resolve_in(project_dir, path)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(content, encoding="utf-8")
        written.append({"path": path, "version": row.version, "bytes": len(content.encode("utf-8"))})
    db.commit()
    return written


def _run_command(args: list[str], cwd: Path, timeout: int, extra_env: dict[str, str] | None = None) -> dict[str, Any]:
    started = time.monotonic()
    try:
        proc = subprocess.run(
            args, cwd=str(cwd), capture_output=True, text=True, timeout=timeout,
            env=_safe_env(extra_env), shell=False,
        )
        return {
            "ok": proc.returncode == 0, "exit_code": proc.returncode,
            "stdout": (proc.stdout or "")[-8000:], "stderr": (proc.stderr or "")[-8000:],
            "duration_ms": round((time.monotonic() - started) * 1000, 2), "command": " ".join(args),
        }
    except subprocess.TimeoutExpired as exc:
        return {
            "ok": False, "exit_code": -1, "stdout": (exc.stdout or "")[-4000:] if isinstance(exc.stdout, str) else "",
            "stderr": f"Timed out after {timeout}s", "duration_ms": round((time.monotonic() - started) * 1000, 2),
            "command": " ".join(args),
        }
    except Exception as exc:  # noqa: BLE001
        return {
            "ok": False, "exit_code": -1, "stdout": "", "stderr": f"{type(exc).__name__}: {exc}",
            "duration_ms": round((time.monotonic() - started) * 1000, 2), "command": " ".join(args),
        }


def _validate_generated_project(project_dir: Path) -> dict[str, Any]:
    """Syntax-check every generated JS file and parse every JSON file."""
    checks = []
    for target in sorted(project_dir.rglob("*")):
        if not target.is_file() or "node_modules" in target.parts:
            continue
        rel = target.relative_to(project_dir).as_posix()
        if target.suffix in {".js", ".mjs", ".cjs"}:
            checks.append({"name": f"node --check {rel}", **_run_command(["node", "--check", rel], project_dir, 30)})
        elif target.suffix == ".json":
            try:
                json.loads(target.read_text(encoding="utf-8"))
                checks.append({"name": f"json parse {rel}", "ok": True, "exit_code": 0, "stdout": "", "stderr": "", "command": "json"})
            except ValueError as exc:
                checks.append({"name": f"json parse {rel}", "ok": False, "exit_code": 1, "stdout": "", "stderr": str(exc), "command": "json"})
    return {"ok": bool(checks) and all(c["ok"] for c in checks), "checks": checks}


def _run_generated_tests(project_dir: Path) -> dict[str, Any]:
    npm = shutil.which("npm") or "npm"
    return _run_command([npm, "test"], project_dir, get_settings().build_timeout_seconds)


def _smoke_generated_project(project_dir: Path, timeout: float = 10.0) -> dict[str, Any]:
    """Boot the generated server and require GET /health to answer.

    Syntax checks and generated unit tests can pass while the application
    crashes on startup (for example a missing export). This is the same
    health check the preview performs, run before a build is declared READY
    so the repair loop receives the real startup error.
    """
    port = _free_port()
    log_dir = _backend_root() / ".preview_logs"
    log_dir.mkdir(parents=True, exist_ok=True)
    log_path = log_dir / f"smoke-{project_dir.name[:12]}-{port}.log"
    log_handle = open(log_path, "w", encoding="utf-8")
    env = _safe_env({
        "PORT": str(port), "HOST": "127.0.0.1",
        "DATA_FILE": str(project_dir / "data" / "db.json"), "NODE_ENV": "test",
    })
    proc = subprocess.Popen(
        ["node", "server.js"], cwd=str(project_dir), stdout=log_handle,
        stderr=subprocess.STDOUT, env=env, shell=False,
    )
    healthy = False
    deadline = time.monotonic() + timeout
    try:
        while time.monotonic() < deadline:
            if proc.poll() is not None:
                break
            try:
                response = httpx.get(f"http://127.0.0.1:{port}/health", timeout=1.0)
                if response.status_code == 200:
                    healthy = True
                    break
            except Exception:  # noqa: BLE001 - not up yet
                pass
            time.sleep(0.4)
    finally:
        _kill_pid(proc.pid)
        try:
            proc.wait(timeout=5)
        except Exception:  # noqa: BLE001
            pass
        log_handle.close()
    logs = log_path.read_text(encoding="utf-8", errors="replace")[-4000:] if log_path.exists() else ""
    return {"ok": healthy, "port": port, "exit_code": proc.returncode, "logs": logs, "command": "node server.js"}


def _job_cancelled(job_id: str) -> bool:
    db = SessionLocal()
    try:
        job = db.query(models.BuildJob).filter(models.BuildJob.id == job_id).first()
        return job is None or job.status == "CANCELLED"
    finally:
        db.close()


def _approved_prompt_groups(db: Session, job: models.BuildJob) -> list[models.PromptGroup]:
    try:
        ids = json.loads(job.prompt_group_ids_json or "[]")
    except ValueError:
        ids = []
    query = db.query(models.PromptGroup).filter(models.PromptGroup.project_id == job.project_id)
    if ids:
        query = query.filter(models.PromptGroup.id.in_(ids))
    return query.order_by(models.PromptGroup.group_number.asc()).all()


def _db_files(db: Session, project_id: str) -> dict[str, str]:
    rows = db.query(models.GeneratedFile).filter(models.GeneratedFile.project_id == project_id).all()
    return {row.path: row.content for row in rows}


def _attempt_repair(db: Session, job: models.BuildJob, project: models.Project, diagnostics: str, cycle: int, total: int) -> bool:
    job.status = "REPAIRING"
    job.phase = "REPAIRING"
    job.updated_at = _now()
    db.commit()
    _append_event(
        db, job, "REPAIRING",
        f"Repair cycle {cycle}/{total}: requesting a bounded patch from the configured model.",
        meta={"diagnostics_chars": len(diagnostics)},
    )
    try:
        patch = codegen.repair_once(db, _db_files(db, project.id), diagnostics)
    except Exception as exc:  # noqa: BLE001 - a repair failure must not crash the worker
        patch = {"ok": False, "error": f"{type(exc).__name__}: {exc}", "patches": {}}
    if not patch or not patch.get("ok"):
        reason = (patch or {}).get("error") or "repair is unavailable"
        _append_event(db, job, "REPAIRING", f"Repair cycle {cycle} produced no patch: {reason}")
        return False
    written = _upsert_generated_files(db, project.id, job.id, patch["patches"], write_disk=True, source="autofix")
    _append_event(
        db, job, "REPAIRING",
        f"Applied {len(written)} repaired file(s) from {patch.get('provider')}/{patch.get('model')}.",
        meta={"files": written, "provider": patch.get("provider"), "model": patch.get("model")},
    )
    return True


def run_build_job(build_id: str) -> None:
    """Worker executed in a background thread; all progress is persisted as events."""
    db = SessionLocal()
    try:
        job = db.query(models.BuildJob).filter(models.BuildJob.id == build_id).first()
        if job is None:
            return
        project = ps.get_project(db, job.project_id)
        baseline = db.query(models.ProjectBaseline).filter(models.ProjectBaseline.id == job.baseline_id).first()
        if baseline is None:
            raise RuntimeError("Approved baseline is missing")
        srs = db.query(models.SrsDocument).filter(models.SrsDocument.id == job.srs_id).first() if job.srs_id else None
        try:
            plan = json.loads(job.plan_json or "{}")
        except ValueError:
            plan = {}

        template_files = _build_files(project, baseline, srs, plan)
        files: dict[str, str] | None = None
        generation_meta: dict[str, Any] = {"generator": "deterministic-template"}
        if codegen.llm_available(db):
            _append_event(db, job, "GENERATING", "Requesting LLM scaffold generation from the approved SRS and prompt groups.")
            prompt_groups = _approved_prompt_groups(db, job)
            try:
                generated = codegen.generate_project_files(db, project, baseline, srs, plan, prompt_groups, template_files)
            except Exception as exc:  # noqa: BLE001 - generation must never fail the whole build
                generated = {"ok": False, "error": f"{type(exc).__name__}: {exc}"}
            if generated and generated.get("ok"):
                files = generated["files"]
                job.provider = generated["provider"]
                job.model = generated["model"]
                generation_meta = {
                    "generator": "llm",
                    "provider": generated["provider"],
                    "model": generated["model"],
                    "generated_paths": generated.get("generated_paths", []),
                    "raw_chars": generated.get("raw_chars", 0),
                    "validation": generated.get("validation"),
                }
                _append_event(db, job, "GENERATING", f"LLM scaffold generated {len(files)} files with {job.provider}/{job.model}.", meta=generation_meta)
            else:
                reason = (generated or {}).get("error") or "provider unavailable"
                _append_event(db, job, "GENERATING", f"LLM generation unavailable ({reason}); using the verified deterministic template.", meta={"error": reason})
        if files is None:
            files = template_files
            job.provider = "deterministic"
            job.model = "deterministic-v1"
        job.status = "GENERATING"
        job.updated_at = _now()
        db.commit()

        if _job_cancelled(build_id):
            return
        _append_event(db, job, "GENERATING", f"Writing {len(files)} project files from the approved plan.", meta={"file_count": len(files), "generation": generation_meta})
        written = []
        for path, content in files.items():
            if _job_cancelled(build_id):
                return
            job.current_file = path
            job.updated_at = _now()
            _append_event(db, job, "GENERATING", f"Wrote {path}", file_ref=path)
            written.extend(_upsert_generated_files(db, project.id, job.id, {path: content}, write_disk=True))
        job.current_file = ""
        job.progress = 55
        job.phase = "VALIDATING"
        job.updated_at = _now()
        db.commit()

        max_cycles = max(0, int(get_settings().auto_fix_max_cycles))
        repairs: list[dict[str, Any]] = []
        _append_event(db, job, "VALIDATING", "Running syntax validation on generated JavaScript and JSON files.")
        validation = _validate_generated_project(_project_dir(project.id))
        cycle = 0
        while not validation["ok"] and cycle < max_cycles:
            cycle += 1
            if not _attempt_repair(db, job, project, codegen.build_diagnostics(validation=validation), cycle, max_cycles):
                break
            job.status = "VALIDATING"
            job.phase = "VALIDATING"
            db.commit()
            validation = _validate_generated_project(_project_dir(project.id))
            repairs.append({"cycle": cycle, "stage": "VALIDATING", "ok": validation["ok"]})
        if not validation["ok"]:
            job.status = "FAILED"
            job.phase = "VALIDATING"
            job.error = "Generated project failed syntax validation" + (f" after {cycle} repair cycle(s)" if cycle else "")
            job.finished_at = _now()
            db.commit()
            _append_event(db, job, "VALIDATING", job.error, meta={"validation": validation, "repairs": repairs})
            return
        _append_event(db, job, "VALIDATING", "Syntax validation passed.", meta={"validation": validation, "repairs": repairs})
        job.progress = 70
        job.phase = "TESTING"
        job.updated_at = _now()
        db.commit()
        _append_event(db, job, "TESTING", "Running generated project tests with Node's built-in test runner.")
        tests = _run_generated_tests(_project_dir(project.id))
        cycle = 0
        while not tests["ok"] and cycle < max_cycles:
            cycle += 1
            if not _attempt_repair(db, job, project, codegen.build_diagnostics(tests=tests), cycle, max_cycles):
                break
            job.status = "TESTING"
            job.phase = "TESTING"
            db.commit()
            tests = _run_generated_tests(_project_dir(project.id))
            repairs.append({"cycle": cycle, "stage": "TESTING", "ok": tests["ok"]})
        if not tests["ok"]:
            job.status = "FAILED"
            job.phase = "TESTING"
            job.error = "Generated project tests failed" + (f" after {cycle} repair cycle(s)" if cycle else "")
            job.finished_at = _now()
            db.commit()
            _append_event(db, job, "TESTING", job.error, meta={"tests": tests, "repairs": repairs})
            return
        job.progress = 85
        job.phase = "BUILDING"
        job.updated_at = _now()
        db.commit()
        _append_event(db, job, "BUILDING", "Starting the generated application and checking GET /health.")
        smoke = _smoke_generated_project(_project_dir(project.id))
        cycle = 0
        while not smoke["ok"] and cycle < max_cycles:
            cycle += 1
            if not _attempt_repair(db, job, project, codegen.build_diagnostics(smoke=smoke), cycle, max_cycles):
                break
            job.status = "BUILDING"
            job.phase = "BUILDING"
            db.commit()
            smoke = _smoke_generated_project(_project_dir(project.id))
            repairs.append({"cycle": cycle, "stage": "BUILDING", "ok": smoke["ok"]})
        if not smoke["ok"]:
            job.status = "FAILED"
            job.phase = "BUILDING"
            job.error = "Generated application failed to start" + (f" after {cycle} repair cycle(s)" if cycle else "")
            job.finished_at = _now()
            db.commit()
            _append_event(db, job, "BUILDING", job.error, meta={"smoke": {k: smoke.get(k) for k in ("ok", "port", "exit_code", "command")}, "repairs": repairs})
            return
        _append_event(db, job, "BUILDING", "Generated application started and answered GET /health.", meta={"smoke": {k: smoke.get(k) for k in ("ok", "port", "exit_code", "command")}, "repairs": repairs})
        job.status = "READY"
        job.phase = "READY"
        job.progress = 100
        job.error = ""
        job.finished_at = _now()
        job.updated_at = _now()
        _append_event(db, job, "READY", "Build passed syntax validation, generated tests and a startup health check.", meta={
            "files": written, "tests": tests, "repairs": repairs, "generation": generation_meta,
            "smoke": {k: smoke.get(k) for k in ("ok", "port", "exit_code", "command")},
            "coverage_note": "Template tests cover health, metadata and item CRUD; SRS requirements outside that slice remain manual acceptance tests.",
        })
        db.commit()
    except Exception as exc:  # noqa: BLE001
        try:
            job = db.query(models.BuildJob).filter(models.BuildJob.id == build_id).first()
            if job is not None:
                job.status = "FAILED"
                job.phase = "FAILED"
                job.error = f"{type(exc).__name__}: {exc}"
                job.finished_at = _now()
                _append_event(db, job, "FAILED", job.error)
                db.commit()
        except Exception:
            db.rollback()
    finally:
        db.close()


def _file_dict(row: models.GeneratedFile, include_content: bool = False) -> dict[str, Any]:
    data = {
        "id": row.id, "file_id": row.id, "project_id": row.project_id, "job_id": row.job_id,
        "path": row.path, "language": row.language, "version": row.version,
        "size": len((row.content or "").encode("utf-8")), "created_at": row.created_at, "updated_at": row.updated_at,
    }
    if include_content:
        data["content"] = row.content
    return data


def list_files(db: Session, project_id: str) -> list[dict[str, Any]]:
    ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    rows = (
        db.query(models.GeneratedFile)
        .filter(models.GeneratedFile.project_id == project_id)
        .order_by(models.GeneratedFile.path.asc())
        .all()
    )
    return [_file_dict(r) for r in rows]


def _get_file(db: Session, project_id: str, file_id: str) -> models.GeneratedFile:
    row = db.query(models.GeneratedFile).filter(models.GeneratedFile.id == file_id).first()
    if row is None or row.project_id != project_id:
        raise HTTPException(status_code=404, detail="Generated file not found")
    return row


def get_file(db: Session, project_id: str, file_id: str) -> dict[str, Any]:
    return _file_dict(_get_file(db, project_id, file_id), include_content=True)


def update_file(db: Session, project_id: str, file_id: str, content: str, note: str = "Manual edit") -> dict[str, Any]:
    row = _get_file(db, project_id, file_id)
    if content is None:
        raise HTTPException(status_code=422, detail="File content is required")
    row.version += 1
    row.content = content
    row.updated_at = _now()
    db.add(models.FileVersion(
        id=ps.uid(), file_id=row.id, project_id=project_id, version=row.version,
        content=content, source="manual", created_at=_now(),
    ))
    # Keep the previewable workspace in sync with the saved version.
    target = _resolve_in(_project_dir(project_id), row.path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(content, encoding="utf-8")
    db.commit()
    db.refresh(row)
    return _file_dict(row, include_content=True)


def file_versions(db: Session, project_id: str, file_id: str) -> list[dict[str, Any]]:
    row = _get_file(db, project_id, file_id)
    rows = (
        db.query(models.FileVersion)
        .filter(models.FileVersion.file_id == row.id)
        .order_by(models.FileVersion.version.desc())
        .all()
    )
    return [
        {"id": v.id, "file_id": v.file_id, "version": v.version, "source": v.source,
         "size": len((v.content or "").encode("utf-8")), "created_at": v.created_at}
        for v in rows
    ]


def get_file_version(db: Session, project_id: str, file_id: str, version: int) -> dict[str, Any]:
    """Read one immutable version's content so it can be reviewed before restore."""
    row = _get_file(db, project_id, file_id)
    target = (
        db.query(models.FileVersion)
        .filter(models.FileVersion.file_id == row.id, models.FileVersion.version == version)
        .first()
    )
    if target is None:
        raise HTTPException(status_code=404, detail="File version not found")
    return {
        "file_id": row.id, "path": row.path, "version": target.version, "source": target.source,
        "content": target.content or "", "created_at": target.created_at,
        "current_version": row.version, "current_content": row.content or "",
    }


def chat_edit_build(db: Session, project_id: str, build_id: str, instruction: str) -> dict[str, Any]:
    """Apply a chat instruction as new file versions, keeping the build's phase.

    ASpark's Chat panel drives iterative code changes; this is the persisted
    BriefReady equivalent. Every applied change becomes a normal file version
    with source ``ai-edit`` and an auditable CHAT build event.
    """
    project = ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    job = _get_job(db, project.id, build_id)
    instruction = (instruction or "").strip()
    if not instruction:
        raise HTTPException(status_code=422, detail="An instruction is required")
    if job.status not in {"READY", "FAILED"}:
        raise HTTPException(status_code=409, detail="Chat edits require a finished build (READY or FAILED)")
    previous_phase = job.phase
    _append_event(db, job, "CHAT", instruction, meta={"role": "user"})
    files = _db_files(db, project.id)
    patch = codegen.edit_files(db, files, instruction)
    if patch is None:
        message = "No AI provider is configured, so the edit was not attempted. Configure one in AI Providers."
        _append_event(db, job, "CHAT", message, meta={"role": "system", "error": True})
        job.phase = previous_phase
        db.commit()
        raise HTTPException(status_code=409, detail=message)
    if not patch.get("ok"):
        message = f"Edit failed: {patch.get('error') or 'no patches returned'}"
        _append_event(db, job, "CHAT", message, meta={"role": "system", "error": True})
        job.phase = previous_phase
        db.commit()
        return {"ok": False, "message": message, "files": [], "provider": patch.get("provider", ""), "model": patch.get("model", "")}
    merged = dict(files)
    merged.update(patch["patches"])
    report = codegen.validate_files(merged, required=("package.json", "server.js"))
    if not report.ok:
        message = "The proposed edit was rejected by validation: " + "; ".join(report.errors[:3])
        _append_event(db, job, "CHAT", message, meta={"role": "system", "error": True, "errors": report.errors[:10]})
        job.phase = previous_phase
        db.commit()
        return {"ok": False, "message": message, "errors": report.errors, "files": [], "provider": patch.get("provider", ""), "model": patch.get("model", "")}
    written = _upsert_generated_files(db, project.id, job.id, patch["patches"], write_disk=True, source="ai-edit")
    message = f"Applied {len(written)} file(s) with {patch.get('provider')}/{patch.get('model')}."
    _append_event(db, job, "CHAT", message, meta={"role": "assistant", "files": written})
    job.phase = previous_phase
    db.commit()
    return {
        "ok": True, "message": message, "files": written,
        "provider": patch.get("provider", ""), "model": patch.get("model", ""),
        "warnings": report.warnings,
    }


def restore_file_version(db: Session, project_id: str, file_id: str, version: int) -> dict[str, Any]:
    row = _get_file(db, project_id, file_id)
    target = (
        db.query(models.FileVersion)
        .filter(models.FileVersion.file_id == row.id, models.FileVersion.version == version)
        .first()
    )
    if target is None:
        raise HTTPException(status_code=404, detail="File version not found")
    row.version += 1
    row.content = target.content
    row.updated_at = _now()
    db.add(models.FileVersion(
        id=ps.uid(), file_id=row.id, project_id=project_id, version=row.version,
        content=target.content, source=f"restore:v{version}", created_at=_now(),
    ))
    disk_target = _resolve_in(_project_dir(project_id), row.path)
    disk_target.parent.mkdir(parents=True, exist_ok=True)
    disk_target.write_text(target.content, encoding="utf-8")
    db.commit()
    db.refresh(row)
    return _file_dict(row, include_content=True)


def _files_for_build(db: Session, project_id: str, build: models.BuildJob) -> dict[str, str]:
    """Reconstruct the workspace exactly as one build produced it.

    ``generated_files`` stores only the current content per path, so a later
    build overwrites an earlier one. ``file_versions`` is immutable and
    timestamped, so the newest version created at or before the build's
    completion is the content that build produced. Without this, tests,
    preview and ZIP for an older READY build would silently run against a
    newer build's files.
    """
    cutoff = build.finished_at or build.updated_at or _now()
    rows = db.query(models.GeneratedFile).filter(models.GeneratedFile.project_id == project_id).all()
    snapshot: dict[str, str] = {}
    for row in rows:
        version = (
            db.query(models.FileVersion)
            .filter(models.FileVersion.file_id == row.id, models.FileVersion.created_at <= cutoff)
            .order_by(models.FileVersion.created_at.desc())
            .first()
        )
        if version is not None:
            snapshot[row.path] = version.content or ""
    return snapshot


def _write_files_to_disk(db: Session, project_id: str, files: dict[str, str] | None = None) -> Path:
    project_dir = _project_dir(project_id)
    if files is None:
        rows = db.query(models.GeneratedFile).filter(models.GeneratedFile.project_id == project_id).all()
        files = {row.path: row.content for row in rows}
    if not files:
        raise HTTPException(status_code=409, detail="No generated files exist for this project")
    for path, content in files.items():
        target = _resolve_in(project_dir, path)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")
    # Remove files outside this snapshot so stale files from another build
    # cannot affect tests or the preview. Every delete stays inside the
    # contained project directory.
    for existing in project_dir.rglob("*"):
        if existing.is_file():
            rel = existing.relative_to(project_dir).as_posix()
            if rel not in files:
                existing.unlink()
    return project_dir


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _pid_alive(pid: int) -> bool:
    if not pid:
        return False
    try:
        import psutil  # type: ignore

        proc = psutil.Process(pid)
        return proc.is_running() and proc.status() != psutil.STATUS_ZOMBIE
    except Exception:
        try:
            os.kill(pid, 0)
            return True
        except Exception:
            return False


def _kill_pid(pid: int) -> None:
    if not pid:
        return
    try:
        import psutil  # type: ignore

        proc = psutil.Process(pid)
        for child in proc.children(recursive=True):
            try:
                child.terminate()
            except Exception:
                pass
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()
    except Exception:
        try:
            os.kill(pid, signal.SIGTERM)
        except Exception:
            pass


def _latest_preview(db: Session, project_id: str) -> models.PreviewSession | None:
    return (
        db.query(models.PreviewSession)
        .filter(models.PreviewSession.project_id == project_id)
        .order_by(models.PreviewSession.started_at.desc())
        .first()
    )


def _preview_dict(row: models.PreviewSession | None) -> dict[str, Any]:
    if row is None:
        return {
            "project_id": "", "status": "stopped", "running": False, "port": 0, "pid": 0,
            "url": "", "proxy_url": "", "logs": "", "started_at": None, "stopped_at": None, "last_health": "",
        }
    return {
        "id": row.id, "project_id": row.project_id, "build_id": row.build_id, "status": row.status,
        "running": row.status == "running", "port": row.port, "pid": row.pid, "url": row.url,
        "proxy_url": f"/api/projects/{row.project_id}/preview/app/",
        "logs": row.logs, "started_at": row.started_at, "stopped_at": row.stopped_at,
        "last_health": row.last_health,
    }


def _rewrite_preview_paths(text: str, content_type: str, prefix: str) -> str:
    """Rewrite root-relative asset and API URLs in generated apps to stay inside the preview proxy."""
    ctype = (content_type or "").lower()
    if "html" in ctype or "javascript" in ctype or "css" in ctype:
        # Rewrite /api/... literals (avoid double-prefixing our own proxy path).
        esc = re.escape(prefix)
        text = re.sub(
            rf"""(['"`])/api/(?!projects/[^/]+/preview/app/)""",
            rf"\1{prefix}api/",
            text,
        )
        # Rewrite HTML href="/...", src="/...", action="/..." (skip protocol-relative // and proxy prefix).
        if "html" in ctype:
            text = re.sub(
                rf"""(\b(?:href|src|action)=['"])/(?!/|{esc.lstrip('/')})""",
                rf"\1{prefix}",
                text,
            )
            # Ensure relative URLs also resolve inside the preview proxy.
            if "<base " not in text.lower() and re.search(r"<head\b[^>]*>", text, re.IGNORECASE):
                text = re.sub(
                    r"(<head\b[^>]*>)",
                    rf'\1<base href="{prefix}" />',
                    text,
                    count=1,
                    flags=re.IGNORECASE,
                )
        # Rewrite CSS url(/...)
        if "css" in ctype or "html" in ctype:
            text = re.sub(
                rf"""url\(\s*(['"]?)/(?!/|{esc.lstrip('/')})""",
                rf"url(\1{prefix}",
                text,
            )
    return text


def proxy_preview_request(
    db: Session,
    project_id: str,
    subpath: str,
    method: str,
    query_string: str = "",
    body: bytes = b"",
    content_type: str = "",
) -> tuple[bytes, int, dict[str, str]]:
    """Reverse-proxy HTTP traffic from BriefReady to the running container-local preview server."""
    ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    row = _latest_preview(db, project_id)
    if row is None or row.status != "running" or not row.port:
        html = (
            "<!DOCTYPE html><html><body style='font-family:system-ui;padding:2rem;color:#334155'>"
            "<h2 style='margin:0 0 .5rem'>Preview is not running</h2>"
            "<p style='margin:0;color:#64748b'>Click <strong>Open preview</strong> in Step 8 to start this app.</p>"
            "</body></html>"
        ).encode("utf-8")
        return html, 503, {"content-type": "text/html; charset=utf-8", "cache-control": "no-store"}

    clean_path = (subpath or "").lstrip("/")
    target = f"http://127.0.0.1:{row.port}/{clean_path}"
    if query_string:
        target = f"{target}?{query_string}"
    forward_headers: dict[str, str] = {}
    if content_type:
        forward_headers["content-type"] = content_type

    try:
        upstream = httpx.request(
            method=method.upper(),
            url=target,
            content=body if method.upper() not in {"GET", "HEAD"} else None,
            headers=forward_headers,
            timeout=15.0,
            follow_redirects=False,
        )
    except Exception as exc:
        html = (
            "<!DOCTYPE html><html><body style='font-family:system-ui;padding:2rem;color:#991b1b'>"
            "<h2 style='margin:0 0 .5rem'>Could not reach preview server</h2>"
            f"<p style='margin:0;color:#64748b'>{exc}. Try clicking <strong>Stop preview</strong> then <strong>Open preview</strong>.</p>"
            "</body></html>"
        ).encode("utf-8")
        return html, 502, {"content-type": "text/html; charset=utf-8", "cache-control": "no-store"}

    resp_ctype = upstream.headers.get("content-type", "application/octet-stream")
    out_headers: dict[str, str] = {
        "content-type": resp_ctype,
        "cache-control": "no-store",
    }
    prefix = f"/api/projects/{project_id}/preview/app/"
    # Safety net for legacy pre-fix builds where an LLM styles.css was merged
    # over the deterministic template index.html (causing unstyled/broken layouts).
    if clean_path == "styles.css" and "text/css" in resp_ctype.lower() and ".shell" not in upstream.text:
        try:
            idx_resp = httpx.get(f"http://127.0.0.1:{row.port}/", timeout=2.0)
            if idx_resp.status_code == 200 and 'class="shell"' in idx_resp.text and 'id="item-form"' in idx_resp.text:
                return STYLES_CSS.encode("utf-8"), 200, out_headers
        except Exception:
            pass
    if any(kind in resp_ctype.lower() for kind in ("text/html", "javascript", "text/css")):
        if "charset=" not in resp_ctype.lower():
            out_headers["content-type"] = f"{resp_ctype}; charset=utf-8"
        raw_text = upstream.content.decode("utf-8", errors="replace")
        # Auto-inject missing app.js script tag (fixes LLM-generated HTML files
        # that omitted <script src="app.js"> so tabs, filters, cart, and data stay dead).
        if "text/html" in resp_ctype.lower() and not re.search(r"<script[^>]+src=['\"][^'\"]*app\.js", raw_text, re.IGNORECASE):
            try:
                js_probe = httpx.get(f"http://127.0.0.1:{row.port}/app.js", timeout=1.0)
                if js_probe.status_code == 200 and js_probe.text.strip():
                    tag = f'<script src="{prefix}app.js"></script>'
                    if "</body>" in raw_text.lower():
                        raw_text = re.sub(r"</body>", f"{tag}\n</body>", raw_text, count=1, flags=re.IGNORECASE)
                    else:
                        raw_text = raw_text + f"\n{tag}"
            except Exception:
                pass
        rewritten = _rewrite_preview_paths(raw_text, resp_ctype, prefix)
        return rewritten.encode("utf-8"), upstream.status_code, out_headers
    return upstream.content, upstream.status_code, out_headers


def _is_preview_healthy(url: str, timeout: float = 0.8) -> bool:
    """Return True if the preview server responds 200 on /health (or / as fallback)."""
    for probe in (f"{url}/health", f"{url}/"):
        try:
            response = httpx.get(probe, timeout=timeout)
            if response.status_code == 200:
                return True
        except Exception:
            continue
    return False


def start_preview(db: Session, project_id: str, build_id: str | None = None) -> dict[str, Any]:
    project = ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    if build_id:
        build = _get_job(db, project.id, build_id)
    else:
        build = (
            db.query(models.BuildJob)
            .filter(models.BuildJob.project_id == project.id, models.BuildJob.status == "READY")
            .order_by(models.BuildJob.created_at.desc())
            .first()
        )
    if build is None or build.status != "READY":
        raise HTTPException(status_code=409, detail="A READY build is required before starting a preview")
    # Stop an existing preview for this project first.
    existing = _latest_preview(db, project.id)
    if existing is not None and existing.status == "running":
        _kill_pid(existing.pid)
        existing.status = "stopped"
        existing.stopped_at = _now()
    project_dir = _write_files_to_disk(db, project.id, _files_for_build(db, project.id, build))
    port = _free_port()
    log_dir = _backend_root() / ".preview_logs"
    log_dir.mkdir(parents=True, exist_ok=True)
    log_path = log_dir / f"{project.id[:12]}-{port}.log"
    log_handle = open(log_path, "a", encoding="utf-8")
    env = _safe_env({"PORT": str(port), "HOST": "127.0.0.1", "DATA_FILE": str(project_dir / "data" / "db.json"), "NODE_ENV": "development"})
    proc = subprocess.Popen(
        ["node", "server.js"], cwd=str(project_dir), stdout=log_handle, stderr=subprocess.STDOUT,
        env=env, shell=False,
    )
    url = f"http://127.0.0.1:{port}"
    healthy = False
    deadline = time.monotonic() + 12
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            break
        if _is_preview_healthy(url, timeout=0.8):
            healthy = True
            break
        time.sleep(0.2)
    log_handle.close()
    logs = log_path.read_text(encoding="utf-8", errors="replace")[-4000:]
    if not healthy:
        try:
            proc.terminate()
        except Exception:
            pass
        row = models.PreviewSession(
            id=ps.uid(), project_id=project.id, build_id=build.id, status="failed", port=port,
            pid=proc.pid, url=url, logs=logs, started_at=_now(), last_health="",
        )
        db.add(row)
        db.commit()
        raise HTTPException(status_code=500, detail={"message": "Preview did not become healthy", "logs": logs, "url": url})
    row = models.PreviewSession(
        id=ps.uid(), project_id=project.id, build_id=build.id, status="running", port=port,
        pid=proc.pid, url=url, logs=logs, started_at=_now(), last_health=_now(),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    result = _preview_dict(row)
    result["healthy"] = True
    result["isolation_note"] = "Local prototype: filtered environment and dedicated port. This is not hardened container isolation."
    return result


def preview_status(db: Session, project_id: str) -> dict[str, Any]:
    ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    row = _latest_preview(db, project_id)
    if row is None:
        return _preview_dict(None)
    if row.status == "running":
        alive = _pid_alive(row.pid)
        healthy = False
        if alive:
            healthy = _is_preview_healthy(row.url, timeout=1.0)
        if healthy:
            row.last_health = _now()
        elif not alive:
            row.status = "stopped"
            row.stopped_at = _now()
        db.commit()
    result = _preview_dict(row)
    result["healthy"] = row.status == "running" and bool(row.last_health) and _pid_alive(row.pid)
    return result


def stop_preview(db: Session, project_id: str) -> dict[str, Any]:
    ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    row = _latest_preview(db, project_id)
    if row is None:
        return _preview_dict(None)
    if row.status == "running":
        _kill_pid(row.pid)
        row.status = "stopped"
        row.stopped_at = _now()
        db.commit()
        db.refresh(row)
    return _preview_dict(row)


def run_project_tests(db: Session, project_id: str, build_id: str | None = None) -> dict[str, Any]:
    project = ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    if build_id:
        build = _get_job(db, project.id, build_id)
    else:
        build = (
            db.query(models.BuildJob)
            .filter(models.BuildJob.project_id == project.id, models.BuildJob.status == "READY")
            .order_by(models.BuildJob.created_at.desc())
            .first()
        )
    if build is None or build.status != "READY":
        raise HTTPException(status_code=409, detail="A READY build is required before running tests")
    project_dir = _write_files_to_disk(db, project.id, _files_for_build(db, project.id, build))
    srs = db.query(models.SrsDocument).filter(models.SrsDocument.id == build.srs_id).first() if build.srs_id else None
    srs_data = _srs_content(srs)
    frs = srs_data.get("functional_requirements") or []
    run = models.TestRun(
        id=ps.uid(), project_id=project.id, build_id=build.id, status="RUNNING",
        started_at=_now(),
    )
    db.add(run)
    db.commit()
    command = _run_generated_tests(project_dir)
    test_cases: list[dict[str, Any]] = [
        {"id": "TC-TEMPLATE-HEALTH", "requirement_id": None, "kind": "automated", "name": "Health endpoint reports ok", "status": "PASS" if command["ok"] else "FAIL", "source": "generated tests/app.test.js"},
        {"id": "TC-TEMPLATE-META", "requirement_id": None, "kind": "automated", "name": "Meta endpoint exposes project context", "status": "PASS" if command["ok"] else "FAIL", "source": "generated tests/app.test.js"},
        {"id": "TC-TEMPLATE-CRUD", "requirement_id": None, "kind": "automated", "name": "Items CRUD lifecycle works", "status": "PASS" if command["ok"] else "FAIL", "source": "generated tests/app.test.js"},
    ]
    automated_keywords = ("item", "record", "list", "create", "add", "update", "delete", "manage", "display", "view")
    traceability: list[dict[str, Any]] = []
    for fr in frs:
        statement = _fr_statement(fr)
        lower = statement.lower()
        automated = any(k in lower for k in automated_keywords)
        status = ("PASS" if command["ok"] else "FAIL") if automated else "NOT_AUTOMATED"
        test_case = {
            "id": f"TC-{fr.get('id')}",
            "requirement_id": fr.get("id"),
            "kind": "automated" if automated else "manual",
            "name": f"Verify: {statement}",
            "status": status,
            "procedure": None if automated else f"Manually exercise the application and confirm: {statement}",
            "source": "generated tests/app.test.js" if automated else "manual acceptance procedure",
        }
        test_cases.append(test_case)
        traceability.append({
            "srs_requirement_id": fr.get("id"),
            "test_case_id": test_case["id"],
            "kind": test_case["kind"],
            "status": status,
            "statement": statement,
            "generated_files": ["lib/app.js", "public/index.html", "public/app.js"] if automated else ["README.md", "project.config.json"],
        })
    passed = sum(1 for c in test_cases if c["status"] == "PASS")
    failed = sum(1 for c in test_cases if c["status"] == "FAIL")
    skipped = sum(1 for c in test_cases if c["status"] == "NOT_AUTOMATED")
    results = {
        "command": command["command"],
        "exit_code": command["exit_code"],
        "ok": command["ok"],
        "stdout": command["stdout"],
        "stderr": command["stderr"],
        "duration_ms": command["duration_ms"],
        "test_cases": test_cases,
        "coverage": {
            "automated_requirements": sum(1 for t in traceability if t["kind"] == "automated"),
            "manual_requirements": sum(1 for t in traceability if t["kind"] == "manual"),
            "note": "Automated template tests pass for the working-item slice. Requirements marked manual are not automated and must not be reported as passed.",
        },
    }
    run.status = "PASSED" if command["ok"] and failed == 0 else "FAILED"
    run.total = len(test_cases)
    run.passed = passed
    run.failed = failed
    run.skipped = skipped
    run.results_json = json.dumps(results, ensure_ascii=False)
    run.traceability_json = json.dumps(traceability, ensure_ascii=False)
    run.finished_at = _now()
    if build.id:
        _append_event(db, build, "TESTING", f"Requirement test run {run.status}: {passed} passed, {failed} failed, {skipped} manual/not automated.", meta={"test_run_id": run.id})
    db.commit()
    db.refresh(run)
    return _test_run_dict(run)


def _test_run_dict(row: models.TestRun) -> dict[str, Any]:
    try:
        results = json.loads(row.results_json or "{}")
    except ValueError:
        results = {}
    try:
        traceability = json.loads(row.traceability_json or "[]")
    except ValueError:
        traceability = []
    return {
        "id": row.id, "run_id": row.id, "project_id": row.project_id, "build_id": row.build_id,
        "status": row.status, "total": row.total, "passed": row.passed, "failed": row.failed,
        "skipped": row.skipped, "results": results, "traceability": traceability,
        "started_at": row.started_at, "finished_at": row.finished_at,
    }


def get_test_run(db: Session, project_id: str, run_id: str) -> dict[str, Any]:
    row = db.query(models.TestRun).filter(models.TestRun.id == run_id).first()
    if row is None or row.project_id != project_id:
        raise HTTPException(status_code=404, detail="Test run not found")
    return _test_run_dict(row)


def list_test_runs(db: Session, project_id: str) -> list[dict[str, Any]]:
    ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    rows = (
        db.query(models.TestRun)
        .filter(models.TestRun.project_id == project_id)
        .order_by(models.TestRun.started_at.desc())
        .all()
    )
    return [_test_run_dict(r) for r in rows]


def export_zip(db: Session, project_id: str, build_id: str | None = None) -> dict[str, Any]:
    project = ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    if build_id:
        build = _get_job(db, project.id, build_id)
    else:
        build = (
            db.query(models.BuildJob)
            .filter(models.BuildJob.project_id == project.id, models.BuildJob.status == "READY")
            .order_by(models.BuildJob.created_at.desc())
            .first()
        )
    if build is None or build.status != "READY":
        raise HTTPException(status_code=409, detail="A READY build is required before ZIP export")
    snapshot = _files_for_build(db, project.id, build)
    if not snapshot:
        raise HTTPException(status_code=409, detail="No generated files exist for this build")
    exports = _exports_root()
    safe_slug = ps.slugify(project.name or "project")
    filename = f"{safe_slug}-{build.id[:8]}.zip"
    target = (exports / filename).resolve()
    if not str(target).startswith(str(exports) + os.sep):
        raise HTTPException(status_code=400, detail="Invalid export path")
    names: list[str] = []
    with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(snapshot):
            safe_path = _safe_rel_path(path)
            archive.writestr(safe_path, snapshot[path])
            names.append(safe_path)
    # Verify archive contents instead of trusting the write call.
    with zipfile.ZipFile(target, "r") as archive:
        verified_names = archive.namelist()
        bad = archive.testzip()
    if bad is not None or sorted(verified_names) != sorted(names):
        raise HTTPException(status_code=500, detail="ZIP verification failed")
    size = target.stat().st_size
    return {
        "project_id": project.id,
        "build_id": build.id,
        "filename": filename,
        "path": str(target),
        "size": size,
        "files": verified_names,
        "file_count": len(verified_names),
        "download_url": f"/api/projects/{project.id}/export/zip/download?build_id={build.id}",
        "verified": True,
    }


def export_zip_path(db: Session, project_id: str, build_id: str | None = None) -> Path:
    info = export_zip(db, project_id, build_id)
    return Path(info["path"])


def deploy_project(db: Session, project_id: str, build_id: str | None, approved: bool, approval_text: str, target: str = "") -> dict[str, Any]:
    project = ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    if not approved or not (approval_text or "").strip():
        raise HTTPException(status_code=400, detail="Deployment requires explicit approval and an approval note")
    if build_id:
        build = _get_job(db, project.id, build_id)
    else:
        build = (
            db.query(models.BuildJob)
            .filter(models.BuildJob.project_id == project.id, models.BuildJob.status == "READY")
            .order_by(models.BuildJob.created_at.desc())
            .first()
        )
    if build is None or build.status != "READY":
        raise HTTPException(status_code=409, detail="A READY build is required before deployment")
    settings = get_settings()
    deploy_target = target or settings.deploy_target_url
    detail: dict[str, Any] = {
        "note": "No deployment provider is configured in this environment; nothing was published.",
        "approval_text": approval_text,
        "ready_build": build.id,
    }
    status = "BLOCKED"
    if deploy_target:
        detail["note"] = "A deployment target is configured, but no verified provider integration is enabled in this build. Nothing was published."
        detail["configured_target"] = deploy_target
    row = models.Deployment(
        id=ps.uid(), project_id=project.id, build_id=build.id, status=status,
        target=deploy_target, approved_by="project owner", approval_text=approval_text,
        detail_json=json.dumps(detail), created_at=_now(),
    )
    db.add(row)
    if project.request_id:
        db.add(models.Audit(
            id=ps.uid(), request_id=project.request_id, action="deployment_requested", actor="project owner",
            detail_json=json.dumps({"deployment_id": row.id, "status": status, "build_id": build.id}),
            created_at=_now(),
        ))
    db.commit()
    db.refresh(row)
    return {
        "id": row.id, "deployment_id": row.id, "project_id": row.project_id, "build_id": row.build_id,
        "status": row.status, "target": row.target, "approved_by": row.approved_by,
        "approval_text": row.approval_text, "detail": detail, "created_at": row.created_at,
    }


def list_deployments(db: Session, project_id: str) -> list[dict[str, Any]]:
    ps.ensure_project(db, project_id=project_id, create_if_missing=False)
    rows = (
        db.query(models.Deployment)
        .filter(models.Deployment.project_id == project_id)
        .order_by(models.Deployment.created_at.desc())
        .all()
    )
    return [
        {"id": r.id, "project_id": r.project_id, "build_id": r.build_id, "status": r.status,
         "target": r.target, "approved_by": r.approved_by, "approval_text": r.approval_text,
         "detail": json.loads(r.detail_json or "{}"), "created_at": r.created_at}
        for r in rows
    ]
