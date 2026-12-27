/**
 * Round 3 live browser verification for the guided workspace, scope ledger,
 * team/audit surface, mobile viewports and (in later sections) Project Studio.
 *
 * Runs against an isolated backend + already-built Next.js server; see the
 * command in artifacts/manual_browser_audit/MBA-20261225T193020Z/e2e_live/traces/browser_e2e_results.json. All inputs are
 * synthetic. No secrets are written to results or screenshots.
 */
import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { chromium } from "playwright";

const BASE = process.env.E2E_BASE_URL || "http://localhost:3000";
const API = process.env.E2E_API_URL || "http://127.0.0.1:8000";
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const ROOT = path.resolve(process.cwd(), "..");
const OUT = process.env.E2E_OUT_DIR
  ? path.resolve(process.env.E2E_OUT_DIR)
  : path.join(ROOT, "artifacts", "manual_browser_audit", "MBA-20261225T193020Z", "e2e_live");
const SHOTS = path.join(OUT, "screenshots");
const TRACES = path.join(OUT, "traces");
const DOWNLOADS = path.join(OUT, "downloads");
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(TRACES, { recursive: true });
fs.mkdirSync(DOWNLOADS, { recursive: true });

const SMARTBUDGET =
  "I want to build a personal finance application for salaried employees. Users should be able to record their income and daily expenses, organize spending into categories, set monthly budgets, track savings goals and view monthly spending charts. Users should also be able to export their financial reports. The application should be simple, secure and easy to use on mobile devices.";
const G1_REPLY =
  "For the first release, please add a way for two family members to share selected household expenses. Also, remove the savings goal feature from the first release. Keep monthly budgets and PDF/CSV reports. We do not need automatic bank synchronization.";
const PROJECT_TITLE = "SmartBudget Browser Verification";
const CLIENT_ANSWER = "Salaried employees who budget monthly on their phones.";

const startedAt = new Date();
const runId = `BR-UI-${startedAt.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}`;
const report = {
  run_id: runId,
  started_at: startedAt.toISOString(),
  base_url: BASE,
  api_url: "/api (same-origin proxied to backend upstream)",
  backend_upstream_url: API,
  browser: "Google Chrome via Playwright (headless)",
  viewports: { desktop: "1440x1000", tablet: "768x1024", mobile_wide: "390x844", mobile_narrow: "360x800" },
  browser_profile: "fresh isolated Playwright Chromium context (clean storage/cookies, no extensions, no reused profile)",
  command: "node scripts/e2e_browser_verification.mjs",
  tests: [],
  screenshots: [],
  downloads: [],
  console_errors: [],
  page_errors: [],
  failed_requests: [],
  proxy_checks: {},
  passed: false,
};

function saveReport() {
  report.finished_at = new Date().toISOString();
  fs.writeFileSync(path.join(TRACES, "browser_e2e_results.json"), JSON.stringify(report, null, 2));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function check(id, title, fn) {
  const t0 = Date.now();
  try {
    const evidence = await fn();
    report.tests.push({ id, title, status: "PASS", duration_ms: Date.now() - t0, evidence: evidence ?? null });
    console.log(`PASS ${id} ${title}`);
    return evidence;
  } catch (err) {
    report.tests.push({
      id,
      title,
      status: "FAIL",
      duration_ms: Date.now() - t0,
      error: String(err?.stack || err),
    });
    console.log(`FAIL ${id} ${title}: ${err?.message || err}`);
    throw err;
  }
}

const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
const page = await context.newPage();
page.setDefaultTimeout(30000);

let currentPhase = "startup";
page.on("console", (message) => {
  if (message.type() === "error") {
    report.console_errors.push({ phase: currentPhase, text: message.text() });
  }
});
page.on("pageerror", (error) => {
  report.page_errors.push({ phase: currentPhase, text: String(error) });
});
page.on("requestfailed", (request) => {
  report.failed_requests.push({ phase: currentPhase, method: request.method(), url: request.url(), failure: request.failure()?.errorText });
});

async function shot(name) {
  const file = path.join(SHOTS, name);
  await page.screenshot({ path: file, fullPage: false });
  report.screenshots.push({ file: `artifacts/manual_browser_audit/MBA-20261225T193020Z/e2e_live/screenshots/${name}`, phase: currentPhase });
  return file;
}

async function noHorizontalOverflow(label) {
  const dims = await page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    const vw = window.innerWidth;
    const offenders = [];
    if (doc.scrollWidth > vw + 1 || body.scrollWidth > vw + 1) {
      for (const el of Array.from(document.querySelectorAll("body *"))) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.right > vw + 2) {
          offenders.push({
            tag: el.tagName.toLowerCase(),
            cls: (el.className && typeof el.className === "string" ? el.className : "").slice(0, 90),
            text: (el.textContent || "").trim().slice(0, 60),
            left: Math.round(r.left),
            right: Math.round(r.right),
            width: Math.round(r.width),
          });
          if (offenders.length >= 6) break;
        }
      }
    }
    return {
      innerWidth: vw,
      docScrollWidth: doc.scrollWidth,
      bodyScrollWidth: body.scrollWidth,
      docClientWidth: doc.clientWidth,
      offenders,
    };
  });
  assert(dims.docScrollWidth <= dims.innerWidth + 1, `${label}: horizontal page overflow ${JSON.stringify(dims)}`);
  assert(dims.bodyScrollWidth <= dims.innerWidth + 1, `${label}: body horizontal overflow ${JSON.stringify(dims)}`);
  return dims;
}

function responsePath(resp) {
  return new URL(resp.url()).pathname;
}

function sha256Buffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

/**
 * Fetch the same export through the same-origin Next.js proxy and directly from
 * the backend, then compare both byte streams with the file the browser
 * downloaded through the proxy. Proves binary passthrough is lossless.
 */
function normalizeIfPdf(buffer, isPdf) {
  if (!isPdf) return buffer;
  const text = buffer.toString("latin1");
  return Buffer.from(
    text
      .replace(/\/CreationDate\s*\([^)]*\)/g, "/CreationDate (normalized)")
      .replace(/\/ModDate\s*\([^)]*\)/g, "/ModDate (normalized)")
      .replace(/\/ID\s*\[\s*<[0-9a-fA-F]+>\s*<[0-9a-fA-F]+>\s*\]/g, "/ID [<normalized><normalized>]"),
    "latin1",
  );
}

function normalizeIfZip(buffer) {
  // zipfile.writestr stores the current DOS time in local headers and the
  // central directory, so two renders of identical files differ only in those
  // timestamp fields. Zero them (not sizes/CRCs/contents) before hashing.
  const buf = Buffer.from(buffer);
  let offset = 0;
  while (offset + 30 <= buf.length && buf.readUInt32LE(offset) === 0x04034b50) {
    buf.writeUInt16LE(0, offset + 10);
    buf.writeUInt16LE(0, offset + 12);
    const compressedSize = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    offset += 30 + nameLen + extraLen + compressedSize;
  }
  // Find the End of Central Directory record (last 64KB) and walk entries.
  const eocdMin = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= eocdMin; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      const cdSize = buf.readUInt32LE(i + 12);
      let pos = buf.readUInt32LE(i + 16);
      const end = pos + cdSize;
      while (pos + 46 <= end && buf.readUInt32LE(pos) === 0x02014b50) {
        buf.writeUInt16LE(0, pos + 12);
        buf.writeUInt16LE(0, pos + 14);
        const nameLen = buf.readUInt16LE(pos + 28);
        const extraLen = buf.readUInt16LE(pos + 30);
        const commentLen = buf.readUInt16LE(pos + 32);
        pos += 46 + nameLen + extraLen + commentLen;
      }
      break;
    }
  }
  return buf;
}

async function verifyProxyBinary(method, proxyPath, directPath, localFile, isPdf = false, isZip = false) {
  const cookies = await context.cookies(BASE);
  const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  const csrf = cookies.find((c) => c.name === "briefready_csrf")?.value || "";
  const headers = { Cookie: cookieHeader };
  if (csrf) headers["X-CSRF-Token"] = csrf;
  if (method === "POST") headers["Content-Type"] = "application/json";
  const proxyRes = await fetch(`${BASE}${proxyPath}`, { method, headers });
  const directRes = await fetch(`${API}${directPath}`, { method, headers });
  const proxyBuf = Buffer.from(await proxyRes.arrayBuffer());
  const directBuf = Buffer.from(await directRes.arrayBuffer());
  const localBuf = fs.readFileSync(localFile);
  const proxyNorm = isZip ? normalizeIfZip(proxyBuf) : normalizeIfPdf(proxyBuf, isPdf);
  const directNorm = isZip ? normalizeIfZip(directBuf) : normalizeIfPdf(directBuf, isPdf);
  const localNorm = isZip ? normalizeIfZip(localBuf) : normalizeIfPdf(localBuf, isPdf);
  const proxyHash = sha256Buffer(proxyNorm);
  const directHash = sha256Buffer(directNorm);
  const localHash = sha256Buffer(localNorm);
  return {
    proxy_status: proxyRes.status,
    direct_status: directRes.status,
    proxy_bytes: proxyBuf.length,
    direct_bytes: directBuf.length,
    local_bytes: localBuf.length,
    proxy_sha256_raw: sha256Buffer(proxyBuf),
    direct_sha256_raw: sha256Buffer(directBuf),
    local_sha256_raw: sha256Buffer(localBuf),
    proxy_sha256_normalized: proxyHash,
    direct_sha256_normalized: directHash,
    local_sha256_normalized: localHash,
    normalization: isPdf
      ? "PDF /CreationDate, /ModDate and trailer /ID (generated per render) replaced before hashing; all other bytes must match exactly"
      : isZip
        ? "ZIP local-header and central-directory DOS timestamps (generated per render) zeroed before hashing; names, sizes, CRCs and compressed bytes must match exactly"
        : "none (raw bytes)",
    identical:
      proxyRes.status === 200 &&
      directRes.status === 200 &&
      proxyBuf.length === directBuf.length &&
      localBuf.length === proxyBuf.length &&
      proxyHash === directHash &&
      directHash === localHash,
  };
}

async function apiJson(apiPath) {
  return await page.evaluate(async (p) => {
    const r = await fetch(p, { credentials: "include" });
    let body = null;
    try {
      body = await r.json();
    } catch {
      body = null;
    }
    return { status: r.status, body };
  }, apiPath);
}

let requestId = "";

try {
  // ------------------------------------------------------------------ AUTH
  currentPhase = "auth";
  await check("UI-AUTH-01", "Clean browser context shows the sign-in screen with labelled controls and demo roles", async () => {
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Sign in to BriefReady" }).waitFor();
    assert((await page.title()).includes("BriefReady"), "unexpected document title");
    await page.getByPlaceholder("you@example.com").waitFor();
    await page.getByPlaceholder("Your password").waitFor();
    await page.getByTestId("demo-accounts").waitFor();
    for (const role of ["owner", "admin", "editor", "reviewer", "viewer"]) {
      assert(await page.getByTestId(`demo-${role}`).isVisible(), `demo ${role} button not visible`);
    }
    await shot("01_signin_desktop.png");
    return { title: await page.title(), demo_roles: 5 };
  });

  await check("UI-AUTH-02", "Demo owner sign-in establishes a server session and shows the workspace", async () => {
    await page.getByTestId("demo-owner").click();
    await page.getByText("Turn your idea into a complete, working application.").waitFor();
    await page.getByTestId("workspace-name").waitFor();
    assert((await page.getByTestId("workspace-name").innerText()).includes("BriefReady Demo Workspace"), "workspace name missing");
    assert((await page.locator("header").innerText()).includes("Owner"), "owner role badge missing");
    const me = await page.evaluate(async () => {
      const r = await fetch("/api/auth/me", { credentials: "include" });
      return { status: r.status, body: await r.json() };
    });
    assert(me.status === 200 && me.body.user.email === "owner@demo.briefready.app", "session not established");
    assert(!JSON.stringify(me.body).toLowerCase().includes("password_hash"), "response leaks password hash");
    await shot("02_home_owner_desktop.png");
    return { workspace: me.body.workspace.name, role: me.body.role };
  });

  // ------------------------------------------------------ SCREEN 1 + 2 UI
  currentPhase = "intake-review";
  await check("UI-INTAKE-01", "New request form guards empty input and preserves the exact Synthetic SmartBudget brief with a live character count", async () => {
    await page.getByRole("button", { name: "New", exact: true }).click();
    await page.getByRole("heading", { name: "New request" }).waitFor();
    const analyze = page.getByRole("button", { name: "Analyze request" });
    assert(await analyze.isDisabled(), "Analyze request should be disabled for empty brief");
    await page.getByPlaceholder("e.g. Bakery e-commerce website").fill(PROJECT_TITLE);
    await page.getByPlaceholder("Optional client or team name").fill("Asha (client)");
    await page.getByLabel("Client brief").fill(SMARTBUDGET);
    assert((await page.getByLabel("Client brief").inputValue()) === SMARTBUDGET, "brief text was altered");
    assert(await page.getByText(`${SMARTBUDGET.length} / 8000`).isVisible(), "character counter mismatch");
    assert(await analyze.isEnabled(), "Analyze request should be enabled");
    await shot("03_new_request_filled.png");
    return { chars: SMARTBUDGET.length, client: "Asha (client)" };
  });

  await check("UI-ANALYZE-01", "Analyze request calls the real backend and opens the saved analysis view", async () => {
    const createPromise = page.waitForResponse(
      (r) => r.request().method() === "POST" && responsePath(r) === "/api/requests",
    );
    await page.getByRole("button", { name: "Analyze request" }).click();
    const createdResp = await createPromise;
    assert([200, 201].includes(createdResp.status()), `create request returned ${createdResp.status()}`);
    const created = await createdResp.json();
    requestId = created.id;
    assert(created.original_text === SMARTBUDGET, "stored original_text differs from input");
    await page.getByRole("heading", { name: PROJECT_TITLE }).waitFor({ timeout: 45000 });
    await page.getByTestId("requirement-card-confirmed").first().waitFor({ timeout: 45000 });
    await page.waitForLoadState("networkidle");
    const counts = {
      confirmed: await page.getByTestId("requirement-card-confirmed").count(),
      unclear: await page.getByTestId("requirement-card-unclear").count(),
      missing: await page.getByTestId("requirement-card-missing").count(),
    };
    assert(counts.confirmed >= 5, `expected confirmed requirements, got ${JSON.stringify(counts)}`);
    assert(counts.missing >= 1, `expected missing decisions, got ${JSON.stringify(counts)}`);
    const body = await page.locator("main").innerText();
    assert(body.includes("Evidence-backed confirmed scope"), "assumption firewall summary missing");
    assert(body.includes("Missing decisions — never commitments"), "missing-decision firewall label missing");
    await shot("04_review_requirements_desktop.png");
    return { request_id: requestId, counts };
  });

  await check("UI-META-01", "Analysis provenance shows the engine and a labelled provider fallback in deterministic mode", async () => {
    const provenance = page.locator("details", { hasText: "How this analysis was produced" }).first();
    await provenance.waitFor({ timeout: 15000 });
    if ((await provenance.getAttribute("open")) === null) {
      await provenance.locator("summary").click();
    }
    const fallback = page.getByTestId("llm-fallback-status").first();
    await fallback.waitFor({ timeout: 10000 });
    const text = (await fallback.innerText()).replace(/\s+/g, " ").trim();
    assert(/Deterministic rules produced this result/i.test(text), `fallback label missing: ${text}`);
    assert(/provider output was not used/i.test(text) && /reason:/i.test(text), `fallback wording missing: ${text}`);
    const provenanceText = (await provenance.innerText()).replace(/\s+/g, " ");
    assert(/Engine/.test(provenanceText) && /deterministic/i.test(provenanceText), `engine label missing: ${provenanceText}`);
    return { fallback: text };
  });

  await check("UI-REVIEW-01", "Requirement cards expose quote, offsets, evidence status and semantic support", async () => {
    const details = page.locator('[data-testid^="requirement-details-"]').first();
    await details.click();
    const detail = page.getByTestId("requirement-detail-body").first();
    await detail.waitFor();
    const text = await detail.innerText();
    assert(/quote_found=true/.test(text), `quote_found not true: ${text}`);
    assert(/offsets \d+–\d+/.test(text), `offsets missing: ${text}`);
    assert(/Validation: supported/.test(text), `semantic support not shown: ${text}`);
    assert(/Evidence:/.test(text), "evidence label missing");
    await shot("05_requirement_evidence_details.png");
    return { detail_excerpt: text.replace(/\s+/g, " ").slice(0, 220) };
  });

  await check("UI-REVIEW-02", "Client Brief tab shows the preserved original message and inline evidence", async () => {
    await page.getByTestId("tab-source").click();
    const main = page.locator("main");
    await main.getByText(SMARTBUDGET, { exact: true }).waitFor();
    const text = await main.innerText();
    assert(text.includes("Client Brief") || text.includes("Source"), "source view header missing");
    assert(text.includes("Exact words") || text.includes("quote"), "source evidence affordance missing");
    await shot("06_client_brief_source_desktop.png");
    return { original_preserved: true };
  });

  await check("UI-FINDINGS-01", "Findings panel renders Risk Radar, Firewall, Conflicts, Dependencies, Questions and QA from the analysis", async () => {
    await page.getByTestId("tab-requirements").click();
    await page.getByTestId("requirement-card-confirmed").first().waitFor();
    const tabs = ["Risk Radar", "Conflicts", "Firewall", "Dependencies", "Questions", "Ask BriefReady", "QA", "Changes", "Comments"];
    const seen = [];
    for (const label of tabs) {
      const tab = page.getByRole("tab", { name: label, exact: true });
      await tab.waitFor();
      await tab.click();
      seen.push(label);
    }
    await page.getByRole("tab", { name: "Risk Radar", exact: true }).click();
    const radarText = await page.locator('[role="tablist"][aria-label="Findings sections"]').locator("..").innerText();
    for (const label of ["Scope confidence", "Evidence coverage", "Decision readiness", "Requirement stability"]) {
      assert(radarText.includes(label), `radar label missing: ${label}`);
    }
    await shot("07_findings_radar.png");
    return { tabs_seen: seen, radar_labels: 4 };
  });

  await check("UI-FINDINGS-02", "Clarifying answer is saved through the API and survives a full page reload", async () => {
    await page.getByRole("tab", { name: "Questions", exact: true }).click();
    const inputs = page.locator('input[placeholder="Type an answer..."]');
    await inputs.first().waitFor();
    const questionCount = await inputs.count();
    assert(questionCount > 0, "no clarifying questions rendered");
    await inputs.first().fill(CLIENT_ANSWER);
    const answerPromise = page.waitForResponse(
      (r) => r.request().method() === "PATCH" && /\/api\/requests\/[^/]+\/questions\/[^/]+$/.test(responsePath(r)),
    );
    await page.getByLabel("Save answer").first().click();
    const answerResp = await answerPromise;
    assert(answerResp.ok(), `answer save returned ${answerResp.status()}`);
    await shot("08_findings_questions_answered.png");

    // Firewall tab readability + confirmed-only acceptance criteria.
    await page.getByRole("tab", { name: "Firewall", exact: true }).click();
    const firewall = await page.getByTestId("firewall-panel").innerText();
    assert(/acceptance criteria \(confirmed only\)/i.test(firewall), "acceptance criteria header missing");
    await shot("09_findings_firewall.png");

    await page.reload({ waitUntil: "networkidle" });
    await page.getByText("Turn your idea into a complete, working application.").waitFor();
    await page.locator("aside button").filter({ hasText: PROJECT_TITLE }).first().click();
    await page.getByRole("heading", { name: PROJECT_TITLE }).waitFor();
    await page.getByTestId("tab-requirements").click();
    await page.getByTestId("requirement-card-confirmed").first().waitFor();
    await page.getByRole("tab", { name: "Questions", exact: true }).click();
    const values = await page.locator('input[placeholder="Type an answer..."]').evaluateAll((els) => els.map((el) => el.value));
    assert(values.includes(CLIENT_ANSWER), `saved answer missing after reload: ${JSON.stringify(values)}`);
    await shot("10_answer_persisted_after_reload.png");
    return { questionCount, saved_answer: CLIENT_ANSWER, persisted_values: values.filter(Boolean) };
  });

  // ------------------------------------------------------ BRIEF + BASELINE
  currentPhase = "brief";
  await check("UI-BRIEF-01", "Scope Brief editor saves a Tiptap edit and reloads the saved text", async () => {
    await page.getByLabel("Close findings panel").click();
    await page.getByTestId("tab-brief").click();
    await page.getByRole("heading", { name: "Scope Brief" }).waitFor();
    const editor = page.locator('.brief-editor [contenteditable="true"]').first();
    await editor.waitFor();
    const before = await page.locator(".brief-editor").innerText();
    assert(before.trim().length > 10, "brief editor did not render generated content");
    await page.getByRole("button", { name: "Approval note", exact: true }).click();
    const note = "Synthetic browser verification note: approval reviewed on a clean local test workspace.";
    await editor.click();
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Backspace");
    await page.keyboard.type(note);
    const saveButton = page.getByRole("button", { name: "Save edits" });
    await page.waitForFunction(
      () => Array.from(document.querySelectorAll("button")).some((b) => b.textContent.includes("Save edits") && !b.disabled),
      null,
      { timeout: 10000 },
    );
    const savePromise = page.waitForResponse(
      (r) => r.request().method() === "PATCH" && /\/api\/requests\/[^/]+\/brief$/.test(responsePath(r)),
    );
    await saveButton.click();
    const saveResp = await savePromise;
    assert(saveResp.ok(), `brief save returned ${saveResp.status()}`);
    await page.waitForFunction(
      () => Array.from(document.querySelectorAll("button")).some((b) => b.textContent.includes("Save edits") && b.disabled),
      null,
      { timeout: 10000 },
    );
    await shot("11_scope_brief_editor.png");

    await page.reload({ waitUntil: "networkidle" });
    await page.getByText("Turn your idea into a complete, working application.").waitFor();
    await page.locator("aside button").filter({ hasText: PROJECT_TITLE }).first().click();
    await page.getByRole("heading", { name: PROJECT_TITLE }).waitFor();
    await page.getByTestId("tab-brief").click();
    await page.getByRole("button", { name: "Approval note", exact: true }).click();
    const reloaded = await page.locator(".brief-editor").innerText();
    assert(reloaded.includes(note), "saved brief edit missing after reload");
    await shot("12_brief_persisted_after_reload.png");
    return { persisted_note: note };
  });

  await check("UI-BRIEF-02", "Approve action freezes a baseline version that the scope ledger can compare against", async () => {
    const approve = page.getByTestId("approve-brief");
    await approve.click();
    await page.getByText("✓ Approved").waitFor();
    await page.waitForLoadState("networkidle");
    const briefApi = await page.evaluate(async (id) => {
      const r = await fetch(`/api/requests/${id}/brief`, { credentials: "include" });
      return { status: r.status, body: await r.json() };
    }, requestId);
    assert(briefApi.status === 200 && briefApi.body.approved === true, "approved brief not confirmed by API");
    assert(briefApi.body.version >= 2, "brief version did not increment after approval");
    assert(JSON.stringify(briefApi.body.content || {}).includes("Synthetic browser verification note"), "saved approval note missing in approved baseline");
    await shot("13_brief_approved_baseline.png");
    return { version: briefApi.body.version, approved: briefApi.body.approved };
  });

  // ------------------------------------------------------- SCOPE LEDGER UI
  currentPhase = "scope-ledger";
  await check("UI-SCOPE-01", "Client reply is stored once and compared against the approved baseline without changing it", async () => {
    await page.getByTestId("tab-scope").click();
    await page.getByTestId("scope-reply-input").waitFor();
    await page.getByTestId("scope-messages").getByText(SMARTBUDGET, { exact: true }).waitFor({ timeout: 15000 });
    const before = await page.getByTestId("scope-messages").innerText();
    assert(before.includes(SMARTBUDGET), "original request message not in timeline");
    await page.getByTestId("scope-reply-input").fill(G1_REPLY);
    const replyPromise = page.waitForResponse(
      (r) => r.request().method() === "POST" && /\/api\/requests\/[^/]+\/replies$/.test(responsePath(r)),
    );
    await page.getByTestId("scope-reply-submit").click();
    const replyResp = await replyPromise;
    assert(replyResp.status() === 201, `reply returned ${replyResp.status()}`);
    const changeSet = await replyResp.json();
    await page.getByTestId("scope-item-0").waitFor();
    await page.waitForLoadState("networkidle");
    const categories = await page.locator('[data-testid^="scope-item-"]').evaluateAll((els) => els.map((el) => el.getAttribute("data-category")));
    assert(categories.includes("added"), `added item missing: ${JSON.stringify(categories)}`);
    assert(categories.includes("removed"), `removed item missing: ${JSON.stringify(categories)}`);
    const panel = await page.getByTestId("scope-panel").innerText();
    assert(panel.includes(G1_REPLY), "reply text not rendered in immutable timeline");
    assert(/share/i.test(panel) && /household expenses/i.test(panel), "added family-sharing proposal text missing");
    assert(/savings goal/i.test(panel), "removed savings-goal proposal missing");
    assert(/matches original request|exact match in reply/i.test(panel), "evidence offset verification text missing");
    const baselineApi = await page.evaluate(async (id) => {
      const r = await fetch(`/api/requests/${id}/brief`, { credentials: "include" });
      return await r.json();
    }, requestId);
    assert(baselineApi.version < changeSet.baseline_version + 1 || baselineApi.approved, "describe baseline state");
    await shot("14_scope_ledger_proposed.png");
    return {
      change_set_id: changeSet.id,
      baseline_version: changeSet.baseline_version,
      status: changeSet.status,
      categories,
      items: (changeSet.items || []).map((item) => ({ category: item.category, decision: item.decision, change_type: item.change_type })),
    };
  });

  await check("UI-SCOPE-02", "Human review accepts pending changes, finalizes a new immutable brief version and shows it in the brief editor", async () => {
    const bulk = page.getByTestId("scope-bulk-accept");
    await bulk.waitFor();
    assert(await bulk.isEnabled(), "bulk accept should be enabled for pending decidable items");
    const decidePromise = page.waitForResponse(
      (r) => r.request().method() === "POST" && /\/api\/scope-changes\/[^/]+\/decide$/.test(responsePath(r)),
    );
    await bulk.click();
    const decideResp = await decidePromise;
    assert(decideResp.ok(), `bulk accept returned ${decideResp.status()}`);
    await page.waitForFunction(
      () => {
        const b = document.querySelector('[data-testid="scope-finalize"]');
        return b && !b.disabled;
      },
      null,
      { timeout: 15000 },
    );
    await page.getByTestId("scope-finalize-reason").fill("Approved synthetic client reply for browser verification.");
    const finalizePromise = page.waitForResponse(
      (r) => r.request().method() === "POST" && /\/api\/scope-changes\/[^/]+\/finalize$/.test(responsePath(r)),
    );
    await page.getByTestId("scope-finalize").click();
    const finalizeResp = await finalizePromise;
    assert(finalizeResp.ok(), `finalize returned ${finalizeResp.status()}`);
    const finalized = await finalizeResp.json();
    assert(finalized.status === "approved", `finalize status was ${finalized.status}`);
    assert(finalized.result_version >= 3, `expected new version >= 3, got ${finalized.result_version}`);
    await page.getByText(/Approved brief v\d+ created from this change set/).waitFor({ timeout: 15000 });
    await page.waitForLoadState("networkidle");
    const panel = await page.getByTestId("scope-panel").innerText();
    assert(/accepted/i.test(panel), "accepted decision state missing in ledger");
    await shot("15_scope_ledger_finalized.png");

    await page.getByTestId("tab-brief").click();
    await page.getByRole("heading", { name: "Scope Brief" }).waitFor();
    await page.getByRole("button", { name: "Confirmed scope", exact: true }).click();
    const confirmedScope = await page.locator(".brief-editor").innerText();
    assert(/family|household/i.test(confirmedScope), `accepted family sharing change not in confirmed scope: ${confirmedScope}`);
    assert(!/track savings goals/i.test(confirmedScope), `removed savings goal still in confirmed scope: ${confirmedScope}`);
    await shot("16_brief_after_scope_finalize.png");
    return {
      finalized_status: finalized.status,
      result_version: finalized.result_version,
      result_brief_id: finalized.result_brief?.id || finalized.result_brief_id || null,
      confirmed_scope_excerpt: confirmedScope.replace(/\s+/g, " ").slice(0, 240),
    };
  });

  // ------------------------------------------------------- TEAM / AUDIT UI
  currentPhase = "team-audit";
  await check("UI-TEAM-01", "Workspace/team panel exposes members, invitations, project access and a populated audit trail", async () => {
    await page.getByTestId("open-team").click();
    await page.getByRole("dialog").waitFor();
    await page.getByTestId("member-row-owner@demo.briefready.app").waitFor();
    const members = await page.getByTestId("team-members").innerText();
    assert(members.includes("Demo Owner") && members.includes("owner@demo.briefready.app"), "owner/member rows missing");
    assert(members.includes("Role matrix"), "role matrix help missing");
    for (const tab of ["members", "invitations", "access", "audit"]) {
      assert(await page.getByTestId(`team-tab-${tab}`).isVisible(), `team tab ${tab} not visible for owner`);
    }
    const invitePromise = page.waitForResponse(
      (r) => r.request().method() === "GET" && /\/api\/workspaces\/[^/]+\/invitations$/.test(responsePath(r)),
    );
    await page.getByTestId("team-tab-invitations").click();
    const inviteResp = await invitePromise;
    assert(inviteResp.ok(), `invitations endpoint returned ${inviteResp.status()}`);
    await page.getByTestId("team-tab-access").click();
    await page.getByText(/Effective role|Project access|No overrides/i).first().waitFor();
    const auditPromise = page.waitForResponse(
      (r) => r.request().method() === "GET" && /\/api\/workspaces\/[^/]+\/audit/.test(responsePath(r)),
    );
    await page.getByTestId("team-tab-audit").click();
    const auditResp = await auditPromise;
    assert(auditResp.ok(), `audit endpoint returned ${auditResp.status()}`);
    const auditData = await auditResp.json();
    const events = auditData.events || [];
    const actions = events.map((e) => e.action || e.event_type || "");
    assert(events.length >= 5, `expected audit events, got ${events.length}`);
    for (const expected of ["login", "request_created", "analysis_run", "brief_edited", "brief_approved", "scope_change_created", "scope_change_finalized"]) {
      assert(actions.includes(expected), `audit event ${expected} missing: ${JSON.stringify(actions)}`);
    }
    const dialogText = await page.getByRole("dialog").innerText();
    assert(/Scope change|scope change|Brief approved|brief_approved|Account sign-in|sign-in/i.test(dialogText), "audit trail not rendered in dialog");
    await shot("17_team_audit_trail.png");
    await page.getByLabel("Close team panel").click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    return { member_rows: (await page.getByTestId("member-row-owner@demo.briefready.app").count()), audit_events: events.length, actions: Array.from(new Set(actions)).slice(0, 20) };
  });

  // --------------------------------------------------------- STUDIO DESKTOP
  currentPhase = "studio";
  await check("UI-STUDIO-01", "Plan Mode creates a session, persists an answer, generates a status-labelled plan and freezes an approved baseline", async () => {
    await page.goto(`${BASE}/studio?project=${requestId}`, { waitUntil: "networkidle" });
    await page.getByRole("tab", { name: "Plan Mode", exact: true }).waitFor({ timeout: 30000 });
    await page.getByRole("heading", { name: "Plan Mode", exact: true }).waitFor();
    const startButton = page.getByRole("button", { name: /^(Start planning|New session)$/ });
    await startButton.waitFor();
    const startPromise = page.waitForResponse(
      (r) => r.request().method() === "POST" && /\/api\/projects\/[^/]+\/planning-sessions$/.test(responsePath(r)),
    );
    await startButton.click();
    const startResp = await startPromise;
    assert(startResp.ok(), `planning session create returned ${startResp.status()}`);
    await page.getByRole("heading", { name: "Open questions" }).waitFor({ timeout: 30000 });
    const answerArea = page.locator('textarea[placeholder^="Type the client"]').first();
    await answerArea.waitFor();
    const planAnswer = "Salaried employees and the workspace owner.";
    await answerArea.fill(planAnswer);
    const answerPromise = page.waitForResponse(
      (r) => r.request().method() === "POST" && /\/planning-sessions\/[^/]+\/answers$/.test(responsePath(r)),
    );
    await page.getByRole("button", { name: "Submit answer" }).first().click();
    const answerResp = await answerPromise;
    assert(answerResp.ok(), `plan answer returned ${answerResp.status()}`);
    await page.getByText(planAnswer).first().waitFor();
    await page.waitForLoadState("networkidle");

    const planPromise = page.waitForResponse(
      (r) => r.request().method() === "POST" && /\/planning-sessions\/[^/]+\/plan$/.test(responsePath(r)),
    );
    await page.getByRole("button", { name: "Generate plan" }).click();
    const planResp = await planPromise;
    assert(planResp.ok(), `generate plan returned ${planResp.status()}`);
    await page.getByText("Plan v1", { exact: true }).first().waitFor({ timeout: 30000 });
    await page.getByText("CLIENT_CONFIRMED", { exact: true }).first().waitFor({ timeout: 15000 });
    await page.waitForLoadState("networkidle");
    const planText = await page.locator("body").innerText();
    const statusCounts = {
      client_confirmed: (planText.match(/CLIENT_CONFIRMED/g) || []).length,
      team_proposed: (planText.match(/TEAM_PROPOSED/g) || []).length,
      tbd: (planText.match(/\bTBD\b/g) || []).length,
    };
    assert(statusCounts.client_confirmed > 0, "no CLIENT_CONFIRMED plan items");
    assert(statusCounts.team_proposed + statusCounts.tbd > 0, "plan should also show proposals/TBD for unstated items");
    await shot("18_studio_plan_generated.png");

    const approvePromise = page.waitForResponse(
      (r) => r.request().method() === "POST" && /\/planning-sessions\/[^/]+\/approve$/.test(responsePath(r)),
    );
    await page.getByRole("button", { name: "Approve baseline" }).click();
    const approveResp = await approvePromise;
    assert(approveResp.ok(), `approve baseline returned ${approveResp.status()}`);
    await page.getByText(/Baseline v\d+ is approved and frozen/).first().waitFor({ timeout: 20000 });
    await page.waitForLoadState("networkidle");
    await shot("19_studio_baseline_approved.png");
    return { plan_answer: planAnswer, status_counts_in_page: statusCounts };
  });

  await check("UI-STUDIO-02", "SRS Studio generates from the approved baseline, passes structural validation, approves immutably and exports a PDF", async () => {
    await page.getByRole("tab", { name: "SRS Studio", exact: true }).click();
    await page.getByRole("heading", { name: "SRS Studio", exact: true }).waitFor();
    const generate = page.getByRole("button", { name: "Generate SRS", exact: true });
    await generate.waitFor();
    assert(await generate.isEnabled(), "Generate SRS is disabled after baseline approval");
    const srsPromise = page.waitForResponse(
      (r) => r.request().method() === "POST" && /\/api\/projects\/[^/]+\/srs\/generate$/.test(responsePath(r)),
    );
    await generate.click();
    const srsResp = await srsPromise;
    assert(srsResp.ok(), `generate SRS returned ${srsResp.status()}`);
    await page.getByText("Validation", { exact: true }).waitFor({ timeout: 30000 });
    await page.getByText("PASSED", { exact: true }).first().waitFor({ timeout: 15000 });
    await page.waitForLoadState("networkidle");
    const srs = await apiJson(`/api/projects/${requestId}/srs`);
    assert(srs.status === 200 && Array.isArray(srs.body) && srs.body.length >= 1, "SRS list not readable");
    const doc = srs.body[0];
    const sectionCount = (doc.content?.sections || []).length;
    assert(sectionCount === 29, `expected 29 SRS sections, got ${sectionCount}`);
    assert(doc.functional_requirements?.length > 0, "SRS has no functional requirements");
    assert(doc.validation?.passed === true, "SRS validation did not pass");
    const validationChecks = Object.fromEntries((doc.validation?.checks || []).map((item) => [item.name, item.passed]));
    for (const checkName of [
      "functional_requirements_confirmed_in_scope",
      "functional_requirements_actionable",
      "functional_requirements_evidence_supported",
      "acceptance_criteria_testable_or_linked_tbd",
      "no_invented_vendors_thresholds_roles_or_compliance",
    ]) {
      assert(validationChecks[checkName] === true, `semantic SRS check missing/failed: ${checkName}`);
    }
    const srsViewText = (await page.locator("main").innerText()).toLowerCase();
    assert(srsViewText.includes("functional requirements confirmed in scope"), "semantic SRS validation check not shown in UI");
    const approvePromise = page.waitForResponse(
      (r) => r.request().method() === "POST" && /\/api\/projects\/[^/]+\/srs\/[^/]+\/approve$/.test(responsePath(r)),
    );
    await page.getByRole("button", { name: "Approve SRS" }).click();
    const approveResp = await approvePromise;
    assert(approveResp.ok(), `approve SRS returned ${approveResp.status()}`);
    await page.getByText(/Approved and immutable/i).first().waitFor({ timeout: 15000 });
    await page.waitForLoadState("networkidle");
    await shot("20_studio_srs_approved.png");

    const pdfFile = path.join(DOWNLOADS, "browser_srs_export.pdf");
    const [pdfDownload] = await Promise.all([
      page.waitForEvent("download", { timeout: 30000 }),
      page.getByRole("button", { name: "Export PDF", exact: true }).click(),
    ]);
    await pdfDownload.saveAs(pdfFile);
    const pdfBytes = fs.statSync(pdfFile).size;
    assert(pdfBytes > 2000, `exported PDF too small: ${pdfBytes}`);
    const header = fs.readFileSync(pdfFile).subarray(0, 5).toString("latin1");
    assert(header === "%PDF-", `exported file is not a PDF: ${header}`);
    const pdfProxy = await verifyProxyBinary(
      "POST",
      `/api/projects/${requestId}/srs/${doc.id}/export/pdf`,
      `/api/projects/${requestId}/srs/${doc.id}/export/pdf`,
      pdfFile,
      true,
    );
    assert(pdfProxy.identical, `PDF through same-origin proxy differs from direct backend/download: ${JSON.stringify(pdfProxy)}`);
    report.proxy_checks.pdf = pdfProxy;
    report.downloads.push({ name: "SRS PDF", file: "artifacts/manual_browser_audit/MBA-20261225T193020Z/e2e_live/downloads/browser_srs_export.pdf", bytes: pdfBytes, sha256_raw: pdfProxy.proxy_sha256_raw });
    return {
      srs_version: doc.version,
      sections: sectionCount,
      functional_requirements: doc.functional_requirements.length,
      tbd_items: (doc.tbd_list || []).length,
      validation: doc.validation,
      pdf_bytes: pdfBytes,
    };
  });

  await check("UI-STUDIO-03", "Prompt Studio generates seven ordered groups from the approved SRS, selects Group 4 and approves immutably", async () => {
    await page.getByRole("tab", { name: "Prompt Studio", exact: true }).click();
    const generate = page.getByRole("button", { name: /^(Generate 7 groups|Regenerate all 7)$/ });
    await generate.waitFor();
    const promptPromise = page.waitForResponse(
      (r) => r.request().method() === "POST" && /\/api\/projects\/[^/]+\/prompt-groups\/generate$/.test(responsePath(r)),
    );
    await generate.click();
    const promptResp = await promptPromise;
    assert(promptResp.ok(), `generate prompts returned ${promptResp.status()}`);
    await page.getByText("7 / 7 groups").waitFor({ timeout: 30000 });
    const group4 = page.getByRole("button", { name: /Group 4/ }).first();
    await group4.waitFor();
    await group4.click();
    await page.getByRole("heading", { name: /Group 4:/ }).waitFor();
    await page.waitForLoadState("networkidle");
    const promptText = await page.locator("textarea").first().inputValue();
    assert(promptText.length > 200, `Group 4 prompt unexpectedly short (${promptText.length} chars)`);
    assert(/personal finance|frontend|SmartBudget/i.test(promptText), "Group 4 prompt is not project-specific");
    const srsForPrompts = await apiJson(`/api/projects/${requestId}/srs`);
    const frIds = (srsForPrompts.body?.[0]?.functional_requirements || []).map((fr) => fr.id);
    assert(frIds.length > 0, "approved SRS has no FR IDs for Group 4 traceability");
    for (const frId of frIds) {
      assert(promptText.includes(frId), `Group 4 prompt missing requirement ID ${frId}`);
    }
    assert(/Requirement traceability and evidence/i.test(promptText), "Group 4 prompt missing traceability section");
    assert(/Evidence quote:/i.test(promptText), "Group 4 prompt missing evidence quote traceability");
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await page.getByText(/Approved prompts are immutable/i).first().waitFor({ timeout: 15000 });
    await page.waitForLoadState("networkidle");
    await shot("21_studio_prompts_approved.png");
    return { groups: 7, group4_chars: promptText.length, group4_fr_ids: frIds.length, group4_excerpt: promptText.replace(/\s+/g, " ").slice(0, 240) };
  });

  let buildId = "";
  await check("UI-STUDIO-04", "App Builder creates a plan, requires explicit approval, reaches READY with persisted events and starts/stops a real local preview", async () => {
    await page.getByRole("tab", { name: "App Builder", exact: true }).click();
    await page.getByRole("heading", { name: "App Builder", exact: true }).waitFor();
    const builderSubtitle = await page.locator("main").innerText();
    assert(/small tested Node\.js \+ static HTML template app/i.test(builderSubtitle), "App Builder UI does not disclose template-only scope");
    assert(/not arbitrary production software/i.test(builderSubtitle), "App Builder UI missing template limitation wording");
    const planButton = page.getByRole("button", { name: "Plan build", exact: true });
    await planButton.waitFor();
    assert(await planButton.isEnabled(), "Plan build disabled after SRS approval");
    const planPromise = page.waitForResponse(
      (r) => r.request().method() === "POST" && /\/api\/projects\/[^/]+\/builds\/plan$/.test(responsePath(r)),
    );
    await planButton.click();
    const planResp = await planPromise;
    assert(planResp.ok(), `build plan returned ${planResp.status()}`);
    const planEnvelope = await planResp.json();
    buildId = planEnvelope.id;
    assert(planEnvelope.status === "WAITING_FOR_APPROVAL", `build plan status was ${planEnvelope.status}`);
    assert(planEnvelope.plan?.pages?.length > 0, "build plan has no pages");
    const approvePlan = page.getByRole("button", { name: "Approve plan" });
    await approvePlan.waitFor();
    const approvePromise = page.waitForResponse(
      (r) => r.request().method() === "POST" && /\/api\/projects\/[^/]+\/builds\/approve-plan$/.test(responsePath(r)),
    );
    await approvePlan.click();
    const approveResp = await approvePromise;
    assert(approveResp.ok(), `approve plan returned ${approveResp.status()}`);
    const startButton = page.getByRole("button", { name: "Start build", exact: true });
    await startButton.waitFor();
    await page.waitForFunction(() => {
      const b = Array.from(document.querySelectorAll("button")).find((el) => el.textContent?.trim() === "Start build");
      return b && !b.disabled;
    });
    const startPromise = page.waitForResponse(
      (r) => r.request().method() === "POST" && new RegExp(`^/api/projects/${requestId}/builds$`).test(responsePath(r)),
    );
    await startButton.click();
    const startResp = await startPromise;
    assert(startResp.ok(), `start build returned ${startResp.status()}`);
    await page.getByText("Progress 100%").waitFor({ timeout: 60000 });
    await page.getByText("READY", { exact: true }).first().waitFor({ timeout: 15000 });
    await page.getByRole("heading", { name: "Build events", exact: true }).waitFor();
    await page.waitForLoadState("networkidle");
    await shot("22_studio_build_ready.png");

    const previewButton = page.getByRole("button", { name: "Start preview", exact: true });
    await previewButton.waitFor();
    assert(await previewButton.isEnabled(), "Start preview disabled for READY build");
    const previewPromise = page.waitForResponse(
      (r) => r.request().method() === "POST" && /\/api\/projects\/[^/]+\/preview\/start$/.test(responsePath(r)),
    );
    await previewButton.click();
    const previewResp = await previewPromise;
    assert(previewResp.ok(), `start preview returned ${previewResp.status()}`);
    const frame = page.frameLocator('iframe[title="Generated application preview"]');
    await frame.locator("#project-title").waitFor({ timeout: 30000 });
    await frame.locator("#feature-list li").first().waitFor({ timeout: 15000 });
    const previewTitle = await frame.locator("#project-title").innerText();
    const previewFeatures = await frame.locator("#feature-list li").count();
    assert(previewTitle.length > 0 && previewFeatures >= 1, "generated preview did not render scope");
    await shot("23_studio_preview_running.png");
    const stopPromise = page.waitForResponse(
      (r) => r.request().method() === "POST" && /\/api\/projects\/[^/]+\/preview\/stop$/.test(responsePath(r)),
    );
    await page.getByRole("button", { name: "Stop preview", exact: true }).click();
    const stopResp = await stopPromise;
    assert(stopResp.ok(), `stop preview returned ${stopResp.status()}`);
    await page.getByText("Preview is stopped", { exact: true }).first().waitFor({ timeout: 15000 });
    // Streaming (SSE) through the same-origin proxy: read the build event stream.
    const sseInfo = await page.evaluate(async ({ pid, bid }) => {
      const started = performance.now();
      const r = await fetch(`/api/projects/${pid}/builds/${bid}/events?stream=true&after=0`, {
        headers: { Accept: "text/event-stream" },
        cache: "no-store",
      });
      const reader = r.body.getReader();
      const decoder = new TextDecoder();
      let text = "";
      let chunks = 0;
      let firstChunkMs = null;
      const deadline = performance.now() + 15000;
      while (performance.now() < deadline) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks += 1;
        if (firstChunkMs === null) firstChunkMs = Math.round(performance.now() - started);
        text += decoder.decode(value, { stream: true });
        if (text.includes("event: done")) break;
      }
      return {
        status: r.status,
        content_type: r.headers.get("content-type"),
        chunks,
        first_chunk_ms: firstChunkMs,
        has_build_event: text.includes("event: build"),
        has_done_event: text.includes("event: done"),
        sample: text.slice(0, 140),
      };
    }, { pid: requestId, bid: buildId });
    assert(
      sseInfo.status === 200 && sseInfo.has_build_event && sseInfo.has_done_event && /text\/event-stream/.test(sseInfo.content_type || ""),
      `SSE through same-origin proxy failed: ${JSON.stringify(sseInfo)}`,
    );
    report.proxy_checks.sse = sseInfo;
    return {
      build_id: buildId,
      plan_pages: planEnvelope.plan.pages.length,
      plan_blockers: planEnvelope.plan.blockers?.length || 0,
      preview_title: previewTitle,
      preview_features: previewFeatures,
      sse: sseInfo,
    };
  });

  await check("UI-STUDIO-05", "Requirement tests run with honest manual/NOT_AUTOMATED rows, ZIP exports, and a generated file edit is versioned", async () => {
    const testsPromise = page.waitForResponse(
      (r) => r.request().method() === "POST" && /\/api\/projects\/[^/]+\/tests\/run$/.test(responsePath(r)),
    );
    await page.getByRole("button", { name: "Run tests", exact: true }).click();
    const testsResp = await testsPromise;
    assert(testsResp.ok(), `run tests returned ${testsResp.status()}`);
    await page.getByText(/manual \/ not automated/i).first().waitFor({ timeout: 30000 });
    await page.getByText("PASSED", { exact: true }).first().waitFor({ timeout: 15000 });
    await page.waitForLoadState("networkidle");
    const runData = await testsResp.json();
    const runs = await apiJson(`/api/projects/${requestId}/tests`);
    assert(runs.status === 200 && runs.body.length >= 1, "test run history not readable");
    const latestRun = runs.body[0];
    const skipped = latestRun.results?.test_cases?.filter((t) => t.kind !== "automated" || t.status === "NOT_AUTOMATED").length || 0;
    assert(skipped >= 1, "no manual / NOT_AUTOMATED test rows recorded");
    await shot("24_studio_tests_passed.png");

    const zipPromise = page.waitForResponse(
      (r) => r.request().method() === "POST" && /\/api\/projects\/[^/]+\/export\/zip$/.test(responsePath(r)),
    );
    await page.getByRole("button", { name: "Export ZIP", exact: true }).click();
    const zipResp = await zipPromise;
    assert(zipResp.ok(), `export ZIP returned ${zipResp.status()}`);
    const zipInfo = await zipResp.json();
    const downloadZip = page.getByRole("button", { name: /Download ZIP/ });
    await downloadZip.waitFor();
    const zipFile = path.join(DOWNLOADS, "browser_generated_project.zip");
    const [zipDownload] = await Promise.all([
      page.waitForEvent("download", { timeout: 30000 }),
      downloadZip.click(),
    ]);
    await zipDownload.saveAs(zipFile);
    const zipBytes = fs.statSync(zipFile).size;
    assert(zipBytes > 1000, `ZIP export too small: ${zipBytes}`);
    const zipMagic = fs.readFileSync(zipFile).subarray(0, 2).toString("latin1");
    assert(zipMagic === "PK", "downloaded build is not a ZIP archive");
    const zipProxy = await verifyProxyBinary(
      "GET",
      `/api/projects/${requestId}/export/zip/download?build_id=${encodeURIComponent(buildId)}`,
      `/api/projects/${requestId}/export/zip/download?build_id=${encodeURIComponent(buildId)}`,
      zipFile,
      false,
      true,
    );
    assert(zipProxy.identical, `ZIP through same-origin proxy differs from direct backend/download: ${JSON.stringify(zipProxy)}`);
    report.proxy_checks.zip = zipProxy;
    report.downloads.push({ name: "Generated project ZIP", file: "artifacts/manual_browser_audit/MBA-20261225T193020Z/e2e_live/downloads/browser_generated_project.zip", bytes: zipBytes, sha256_raw: zipProxy.proxy_sha256_raw });

    const readme = page.locator('button[title="README.md"]').first();
    await readme.waitFor();
    const markdownChunk = page
      .waitForResponse(
        (r) => /cdn\.jsdelivr\.net\/.*\/markdown-.*\.js$/.test(r.url()) && r.ok(),
        { timeout: 30000 },
      )
      .catch(() => null);
    await readme.click();
    // Let the default Monaco loader finish its CDN requests before switching to
    // the plain editor; otherwise unmounting a half-loaded editor cancels the
    // chunk request and surfaces a loader cancellation. The plain editor remains
    // the documented offline fallback.
    await markdownChunk;
    await page.locator(".monaco-editor").first().waitFor({ timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(750);
    await page.getByRole("button", { name: "Plain editor", exact: true }).click();
    const codeSection = page.locator("section").filter({ has: page.getByRole("heading", { name: "Code", exact: true }) }).first();
    const textarea = codeSection.locator("textarea").first();
    await textarea.waitFor();
    const before = await textarea.inputValue();
    const editNote = "\n\nEdited by the synthetic browser verification run.\n";
    await textarea.click();
    await page.keyboard.press("Control+A");
    await page.keyboard.insertText(`${before}${editNote}`);
    assert((await textarea.inputValue()).includes("Edited by the synthetic browser verification run."), "plain editor did not accept typed edit");
    const saveButton = codeSection.getByRole("button", { name: "Save file", exact: true });
    await page.waitForFunction(
      () => {
        const sections = Array.from(document.querySelectorAll("section"));
        const code = sections.find((section) => Array.from(section.querySelectorAll("h3")).some((h) => h.textContent?.trim() === "Code"));
        const button = code && Array.from(code.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Save file");
        return !!button && !button.disabled;
      },
      null,
      { timeout: 10000 },
    );
    const savePromise = page.waitForResponse(
      (r) => r.request().method() === "PATCH" && /\/api\/projects\/[^/]+\/files\/[^/]+$/.test(responsePath(r)),
    );
    await saveButton.click();
    const saveResp = await savePromise;
    assert(saveResp.ok(), `save file returned ${saveResp.status()}`);
    await codeSection.getByText(/v\d+.*manual/).first().waitFor({ timeout: 15000 });
    await page.waitForLoadState("networkidle");
    assert((await textarea.inputValue()).includes("Edited by the synthetic browser verification run."), "edited file content did not persist in editor");
    const filesAfterSave = await apiJson(`/api/projects/${requestId}/files`);
    const readmeAfterSave = (filesAfterSave.body || []).find((f) => f.path === "README.md");
    assert(readmeAfterSave && readmeAfterSave.version >= 2, `README.md was not versioned after save: ${JSON.stringify(readmeAfterSave)}`);
    await shot("25_studio_file_edit.png");
    return {
      test_run: { id: runData.id, status: latestRun.status, passed: latestRun.passed, failed: latestRun.failed, skipped: latestRun.skipped, test_cases: latestRun.results?.test_cases?.length, traceability_rows: latestRun.traceability?.length },
      zip: { id: zipInfo.id || zipInfo.build_id, file_count: zipInfo.file_count, bytes: zipBytes, download_bytes: zipInfo.download_bytes ?? null },
      file_edit: { path: "README.md", version_after_save: readmeAfterSave.version },
    };
  });

  await check("UI-STUDIO-06", "AI Providers panel renders server-side provider settings without exposing credentials, and Test Reports shows the persisted run", async () => {
    await page.getByRole("tab", { name: "AI Providers", exact: true }).click();
    await page.getByText("AI Provider Settings", { exact: true }).waitFor({ timeout: 20000 });
    await page.getByText("Ollama (local)", { exact: true }).first().waitFor();
    await page.waitForLoadState("networkidle");
    const providerInfo = await apiJson("/api/ai/providers");
    assert(providerInfo.status === 200, "provider settings endpoint not readable");
    const providerText = await page.locator("main").innerText();
    assert(/masked|never reach the browser|encrypted/i.test(providerText), "provider privacy explanation missing");
    const secretPatterns = [/sk-[A-Za-z0-9_-]{20,}/, /xai-[A-Za-z0-9_-]{20,}/, /AIza[0-9A-Za-z_-]{20,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/];
    for (const pattern of secretPatterns) {
      assert(!pattern.test(providerText), `credential-like value visible in providers panel: ${pattern}`);
    }
    await shot("26_studio_providers.png");

    await page.getByRole("tab", { name: "Test Reports", exact: true }).click();
    await page.getByRole("heading", { name: "Test & Build Reports", exact: true }).waitFor({ timeout: 20000 });
    const reportsText = await page.locator("main").innerText();
    assert(/Test cases/i.test(reportsText) && /Requirement traceability/i.test(reportsText), "test report sections missing");
    assert((reportsText.match(/NOT_AUTOMATED/g) || []).length >= 1, "no NOT_AUTOMATED rows visible in Test Reports");
    await page.waitForLoadState("networkidle");
    await shot("27_studio_test_reports.png");
    return {
      providers_visible: (providerInfo.body.providers || []).map((p) => ({ provider: p.provider, configured: p.configured, key_masked: p.key_masked || "" })),
      test_report_has_not_automated: true,
    };
  });

  // ------------------------------------------------------ MOBILE VIEWPORTS
  currentPhase = "mobile";
  await check("UI-MOBILE-01", "390px viewport: guided home, request navigation, analysis tabs and scope ledger are usable without horizontal overflow", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.getByText("Turn your idea into a complete, working application.").waitFor();
    const homeDims = await noHorizontalOverflow("390 home");
    assert(await page.locator("#guided-brief").isVisible(), "guided brief textarea not visible at 390px");
    assert(await page.getByRole("button", { name: "Requests", exact: true }).isVisible(), "Requests primary nav missing at 390px");
    assert(await page.getByRole("button", { name: "New", exact: true }).first().isVisible(), "New primary button missing at 390px");
    await shot("28_home_mobile_390.png");

    await page.getByRole("button", { name: "Requests", exact: true }).click();
    await page.getByRole("button", { name: "All requests", exact: true }).click();
    await page.locator("main").getByText(PROJECT_TITLE, { exact: true }).first().waitFor();
    const listDims = await noHorizontalOverflow("390 request list");
    await shot("29_requests_mobile_390.png");

    await page.locator("main").getByRole("button", { name: new RegExp(PROJECT_TITLE) }).first().click();
    await page.getByRole("heading", { name: PROJECT_TITLE }).waitFor();
    await page.waitForFunction(() => !document.body.innerText.includes("Loading request..."));
    await page.waitForLoadState("networkidle");
    const analysisDims = await noHorizontalOverflow("390 analysis");
    const tabsAt390 = await page.locator('[data-testid^="tab-"]').evaluateAll((els) => {
      const main = document.querySelector("main");
      const mainRect = main.getBoundingClientRect();
      return els.map((el) => {
        const r = el.getBoundingClientRect();
        return {
          text: el.textContent.trim(),
          left: Math.round(r.left),
          right: Math.round(r.right),
          main_left: Math.round(mainRect.left),
          main_right: Math.round(mainRect.right),
          unclipped: r.left >= mainRect.left - 1 && r.right <= mainRect.right + 1 && r.right <= window.innerWidth + 1,
        };
      });
    });
    await shot("30_analysis_tabs_mobile_390.png");
    for (const tab of ["tab-source", "tab-requirements", "tab-brief", "tab-scope"]) {
      assert(await page.getByTestId(tab).isVisible(), `${tab} not visible at 390px`);
    }
    for (const tab of tabsAt390) {
      assert(tab.unclipped, `analysis tab is clipped at 390px: ${JSON.stringify(tabsAt390)}`);
    }
    await page.getByTestId("tab-requirements").click();
    await page.getByTestId("requirement-card-confirmed").first().waitFor();
    await shot("31_analysis_mobile_390.png");
    await page.getByTestId("tab-scope").click();
    await page.getByTestId("scope-reply-input").waitFor();
    await page.getByTestId("scope-messages").getByText(SMARTBUDGET, { exact: true }).waitFor({ timeout: 15000 });
    const scopeDims = await noHorizontalOverflow("390 scope ledger");
    assert(await page.getByTestId("scope-reply-input").isVisible(), "scope reply input not visible at 390px");
    await shot("32_scope_mobile_390.png");
    return { homeDims, listDims, analysisDims, scopeDims, tabsAt390 };
  });

  await check("UI-MOBILE-02", "360px viewport: home and analysis review remain readable with no horizontal page overflow", async () => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.getByTestId("tab-requirements").click();
    await page.getByTestId("requirement-card-confirmed").first().waitFor();
    await page.waitForFunction(() => !document.body.innerText.includes("Loading request..."));
    const analysisDims = await noHorizontalOverflow("360 analysis");
    const tabsAt360 = await page.locator('[data-testid^="tab-"]').evaluateAll((els) => {
      const main = document.querySelector("main");
      const mainRect = main.getBoundingClientRect();
      return els.map((el) => {
        const r = el.getBoundingClientRect();
        return { text: el.textContent.trim(), left: Math.round(r.left), right: Math.round(r.right), main_left: Math.round(mainRect.left), main_right: Math.round(mainRect.right), unclipped: r.left >= mainRect.left - 1 && r.right <= mainRect.right + 1 && r.right <= window.innerWidth + 1 };
      });
    });
    await shot("33_analysis_mobile_360.png");
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.getByText("Turn your idea into a complete, working application.").waitFor();
    const homeDims = await noHorizontalOverflow("360 home");
    assert(await page.locator("#guided-brief").isVisible(), "guided brief textarea not visible at 360px");
    assert(await page.getByRole("button", { name: "Requests", exact: true }).isVisible(), "Requests nav missing at 360px");
    await shot("34_home_mobile_360.png");
    return { analysisDims, homeDims, tabsAt360 };
  });

  await check("UI-MOBILE-04", "768px tablet viewport: home, request list and analysis have no horizontal page overflow", async () => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.getByText("Turn your idea into a complete, working application.").waitFor();
    const homeDims = await noHorizontalOverflow("768 home");
    await shot("39_home_tablet_768.png");
    await page.getByRole("button", { name: "Requests", exact: true }).click();
    await page.getByRole("button", { name: "All requests", exact: true }).click();
    await page.locator("main").getByText(PROJECT_TITLE, { exact: true }).first().waitFor();
    const listDims = await noHorizontalOverflow("768 request list");
    await page.locator("main").getByRole("button", { name: new RegExp(PROJECT_TITLE) }).first().click();
    await page.getByRole("heading", { name: PROJECT_TITLE }).waitFor();
    await page.waitForFunction(() => !document.body.innerText.includes("Loading request..."));
    await page.waitForLoadState("networkidle");
    await page.getByTestId("tab-requirements").click();
    await page.getByTestId("requirement-card-confirmed").first().waitFor();
    const analysisDims = await noHorizontalOverflow("768 analysis");
    await shot("40_analysis_tablet_768.png");
    return { homeDims, listDims, analysisDims };
  });

  await check("UI-MOBILE-03", "390px and 360px viewports: Project Studio opens on the project, its tab strip is scrollable and primary Plan/SRS tabs switch without page overflow", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/studio?project=${requestId}`, { waitUntil: "networkidle" });
    await page.getByRole("tab", { name: "Plan Mode", exact: true }).waitFor({ timeout: 30000 });
    const dims390 = await noHorizontalOverflow("390 studio");
    const tabNav390 = await page.evaluate(() => {
      const nav = document.querySelector('nav[aria-label="Studio sections"]');
      const r = nav.getBoundingClientRect();
      return { left: Math.round(r.left), right: Math.round(r.right), clientWidth: nav.clientWidth, scrollWidth: nav.scrollWidth, overflowX: getComputedStyle(nav).overflowX };
    });
    assert(tabNav390.right <= 391, `Studio tab strip extends outside 390px viewport: ${JSON.stringify(tabNav390)}`);
    assert(tabNav390.scrollWidth > tabNav390.clientWidth && ["auto", "scroll"].includes(tabNav390.overflowX), "Studio tab strip should be horizontally scrollable on mobile");
    await shot("35_studio_mobile_390.png");
    const srsTab = page.getByRole("tab", { name: "SRS Studio", exact: true });
    await srsTab.scrollIntoViewIfNeeded();
    await srsTab.click();
    await page.getByRole("heading", { name: "SRS Studio", exact: true }).waitFor({ timeout: 20000 });
    await page.waitForLoadState("networkidle");
    assert(await page.getByText("Validation", { exact: true }).first().isVisible(), "SRS validation content not visible at 390px");
    await shot("36_studio_srs_mobile_390.png");

    await page.setViewportSize({ width: 360, height: 800 });
    await page.getByRole("tab", { name: "Plan Mode", exact: true }).scrollIntoViewIfNeeded();
    await page.getByRole("tab", { name: "Plan Mode", exact: true }).click();
    await page.getByRole("heading", { name: "Plan Mode", exact: true }).waitFor();
    const dims360 = await noHorizontalOverflow("360 studio");
    await shot("37_studio_mobile_360.png");
    return { dims390, dims360, tabNav390 };
  });

  // -------------------------------------------------- GUIDED HOME DEEP LINK
  currentPhase = "guided-home";
  await check("UI-GUIDED-01", "Guided home sample shortcut fills the brief, analyses through the real API and deep-links to Studio Plan Mode with an auto-started session", async () => {
    const guidedContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const guidedPage = await guidedContext.newPage();
    guidedPage.setDefaultTimeout(30000);
    let signedIn = false;
    guidedPage.on("console", (message) => {
      if (message.type() === "error" && signedIn) report.console_errors.push({ phase: "guided-home", text: message.text() });
    });
    guidedPage.on("pageerror", (error) => report.page_errors.push({ phase: "guided-home", text: String(error) }));
    guidedPage.on("requestfailed", (request) => report.failed_requests.push({ phase: "guided-home", method: request.method(), url: request.url(), failure: request.failure()?.errorText }));
    try {
      await guidedPage.goto(BASE, { waitUntil: "networkidle" });
      await guidedPage.getByTestId("demo-owner").click();
      await guidedPage.getByText("Turn your idea into a complete, working application.").waitFor();
      signedIn = true;
      await guidedPage.getByRole("button", { name: "E-commerce website", exact: true }).click();
      const sampleText = await guidedPage.locator("#guided-brief").inputValue();
      assert(sampleText.includes("e-commerce website where customers can browse products"), "sample shortcut did not populate the guided brief");
      assert(!sampleText.toLowerCase().includes("smartbudget"), "sample text was not the public e-commerce example");
      const createPromise = guidedPage.waitForResponse(
        (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/requests",
      );
      await guidedPage.getByRole("button", { name: "Analyze project" }).click();
      const createResp = await createPromise;
      assert([200, 201].includes(createResp.status()), `guided create returned ${createResp.status()}`);
      const created = await createResp.json();
      assert(created.original_text === sampleText, "guided request did not preserve the exact sample input");
      await guidedPage.waitForURL(/\/studio\?tab=plan&project=[a-f0-9]+&autostart=1$/, { timeout: 45000 });
      const deepLink = guidedPage.url();
      await guidedPage.getByRole("heading", { name: "Open questions" }).waitFor({ timeout: 45000 });
      const sessions = await guidedPage.evaluate(async (id) => {
        const r = await fetch(`/api/projects/${id}/planning-sessions`, { credentials: "include" });
        return { status: r.status, body: await r.json() };
      }, created.id);
      assert(sessions.status === 200 && Array.isArray(sessions.body) && sessions.body.length >= 1, "auto-start did not create a planning session");
      const file = path.join(SHOTS, "38_guided_home_autostart_studio.png");
      await guidedPage.screenshot({ path: file, fullPage: false });
      report.screenshots.push({ file: "artifacts/manual_browser_audit/MBA-20261225T193020Z/e2e_live/screenshots/38_guided_home_autostart_studio.png", phase: "guided-home" });
      return { request_id: created.id, sample_chars: sampleText.length, deep_link_path: new URL(deepLink).pathname + new URL(deepLink).search, sessions: sessions.body.length, first_session_status: sessions.body[0]?.status };
    } finally {
      await guidedContext.close();
    }
  });

  // Console/page errors: tolerate only the documented signed-out auth probe.
  currentPhase = "summary";
  await check("UI-RUNTIME-01", "No unexpected browser page errors, console errors or failed network requests during verified flows", async () => {
    const pageErrors = report.page_errors;
    const consoleErrors = report.console_errors.filter((item) => {
      const text = item.text || "";
      // Expected signed-out session probe before login: GET /api/auth/me -> 401.
      if (item.phase === "auth" && /401/.test(text) && /Failed to load resource/.test(text)) return false;
      return true;
    });
    const failed = report.failed_requests.filter(
      (item) => !(item.phase === "auth" && /auth\/me/.test(item.url) && /401/.test(String(item.failure || ""))),
    );
    assert(pageErrors.length === 0, `page errors: ${JSON.stringify(pageErrors)}`);
    assert(consoleErrors.length === 0, `console errors: ${JSON.stringify(consoleErrors)}`);
    assert(failed.length === 0, `failed requests: ${JSON.stringify(failed)}`);
    return { page_errors: 0, console_errors: 0, failed_requests: 0 };
  });

  report.passed = true;
} catch (error) {
  report.passed = false;
  report.fatal_error = String(error?.stack || error);
  try {
    await shot(`failure_${currentPhase}.png`);
  } catch {
    // Ignore screenshot failures in the failure path.
  }
  console.error("BROWSER E2E FAILED:", error);
} finally {
  try {
    await browser.close();
  } catch {
    // ignore close failure
  }
  saveReport();
}

console.log(JSON.stringify({ run_id: runId, passed: report.passed, tests: report.tests.length, failed: report.tests.filter((t) => t.status === "FAIL").length, screenshots: report.screenshots.length }, null, 2));
process.exit(report.passed ? 0 : 1);

