/**
 * LIVE-012 / LIVE-013 live browser audit for the AI provider panel and
 * analysis-time provider / deterministic fallback behaviour.
 *
 * All accounts and prompts are fresh synthetic `example.test` fixtures.
 * Read-only API calls are used only to verify UI-visible provider metadata;
 * every user action is performed in a real browser.
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE = process.env.E2E_BASE_URL || "http://localhost:3000";
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const RUN_DIR = process.env.MBA_RUN_DIR;
if (!RUN_DIR) throw new Error("MBA_RUN_DIR required");
const SHOTS = path.join(RUN_DIR, "screenshots");
const TRACES = path.join(RUN_DIR, "traces");
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(TRACES, { recursive: true });
const OUTPUT = process.env.AUDIT_OUTPUT || "lead_provider_live.json";
const PREFIX = process.env.AUDIT_SHOT_PREFIX || "lead_live012";
const LABEL = process.env.AUDIT_LABEL || "Provider Audit";
const EXPECT_OLLAMA = process.env.AUDIT_EXPECT_OLLAMA === "1";
const EXPECT_FALLBACK = process.env.AUDIT_EXPECT_FALLBACK === "1";
const PASSWORD = "Synthetic#Audit2026!x";
const uid = Date.now().toString(36) + Math.floor(Math.random() * 1000);
const ownerEmail = `provider-${uid}@example.test`;
const TITLE = `LEAD LIVE-012/013 ${LABEL} ${uid}`;
const PROMPT =
  "We need a synthetic community library booking portal. Members should be able to search books, reserve a book and view due dates. " +
  "Librarians should be able to add books and manage reservations. An admin should manage members and view usage reports. Launch in 30 days.";

const report = {
  started_at: new Date().toISOString(),
  base_url: BASE,
  mode: { expect_ollama: EXPECT_OLLAMA, expect_fallback: EXPECT_FALLBACK },
  account: { owner_email: ownerEmail },
  project: { title: TITLE, prompt: PROMPT },
  checks: {},
  evidence: {},
  console_errors: [],
  page_errors: [],
  failed_requests: [],
};

const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
page.setDefaultTimeout(30000);
page.on("console", (m) => { if (m.type() === "error") report.console_errors.push({ text: m.text() }); });
page.on("pageerror", (e) => report.page_errors.push(String(e)));
page.on("requestfailed", (r) => report.failed_requests.push({ url: r.url(), failure: r.failure()?.errorText }));

async function shot(name) {
  await page.screenshot({ path: path.join(SHOTS, `${PREFIX}_${name}.png`), fullPage: false });
}
async function api(p) {
  return await page.evaluate(async (p) => {
    const r = await fetch(p, { credentials: "include" });
    let body = null;
    try { body = await r.json(); } catch {}
    return { status: r.status, body };
  }, p);
}

try {
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.getByTestId("auth-switch-register").click();
  await page.getByPlaceholder("e.g. Asha Patil").fill("Synthetic Provider Owner");
  await page.getByTestId("auth-email").fill(ownerEmail);
  await page.getByTestId("auth-password").fill(PASSWORD);
  const regPromise = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/auth/register");
  await page.getByTestId("auth-submit").click();
  const regResp = await regPromise;
  if (!regResp.ok()) throw new Error(`register failed: ${regResp.status()}`);
  await page.getByText("Turn your idea into a complete, working application.").waitFor({ timeout: 30000 });

  // Fresh synthetic request through the real intake UI
  await page.getByRole("button", { name: "New", exact: true }).first().click();
  await page.getByRole("heading", { name: "New request" }).waitFor();
  await page.getByPlaceholder("e.g. Bakery e-commerce website").fill(TITLE);
  await page.getByPlaceholder("Optional client or team name").fill("Synthetic Library Board (example.test)");
  await page.getByLabel("Client brief").fill(PROMPT);
  const createPromise = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/requests");
  await page.getByRole("button", { name: "Analyze request" }).click();
  const createResp = await createPromise;
  const created = await createResp.json();
  const projectId = created.id;
  await page.getByRole("heading", { name: TITLE }).waitFor({ timeout: 60000 });
  await page.getByTestId("requirement-card-confirmed").first().waitFor({ timeout: 300000 });
  await page.waitForLoadState("networkidle");
  report.evidence.project = { id: projectId, create_status: createResp.status(), confirmed_requirements: await page.getByTestId("requirement-card-confirmed").count() };

  // Honest fallback / provider metadata visible on the overview screen
  const fallbackLocator = page.getByTestId("llm-fallback-status").first();
  const provenance = page.locator("details", { hasText: "How this analysis was produced" }).first();
  await provenance.waitFor({ timeout: 15000 });
  if ((await provenance.getAttribute("open")) === null) {
    await provenance.locator("summary").click();
  }
  const fallbackVisible = (await fallbackLocator.count()) > 0;
  const fallbackText = fallbackVisible ? (await fallbackLocator.innerText()).replace(/\s+/g, " ").trim() : "";
  const analysisRes = await api(`/api/requests/${projectId}/analysis`);
  const analysisMeta = analysisRes.body?.analysis_metadata || {};
  const llmMeta = analysisMeta.llm || {};
  report.evidence.analysis_llm = {
    analysis_status: analysisRes.status,
    provider: analysisMeta.llm_provider || null,
    model: analysisMeta.llm_model || null,
    fallback_used: Boolean(llmMeta.fallback_used),
    fallback_reason: llmMeta.fallback_reason || "",
    structured_output: llmMeta.structured_output || null,
    attempts: llmMeta.attempts || null,
    routed: Boolean(llmMeta.routed),
    ui_fallback_status_visible: fallbackVisible,
    ui_fallback_status_text: fallbackText || null,
  };
  report.checks.confirmed_requirements_rendered = report.evidence.project.confirmed_requirements > 0;
  report.checks.honest_fallback_label = !llmMeta.fallback_used || (fallbackVisible && /deterministic rules produced this result/i.test(fallbackText) && /provider output was not used/i.test(fallbackText) && /reason:/i.test(fallbackText));
  report.checks.fallback_reason_exposed = !llmMeta.fallback_used || Boolean(llmMeta.fallback_reason);
  if (EXPECT_OLLAMA) {
    report.checks.real_ollama_analysis = analysisMeta.llm_provider === "ollama" && analysisMeta.llm_model === "qwen3.5:4b" && llmMeta.fallback_used === false && !fallbackVisible;
  }
  if (EXPECT_FALLBACK) {
    report.checks.unavailable_provider_fell_back_honestly = llmMeta.fallback_used === true && Boolean(llmMeta.fallback_reason) && fallbackVisible && /deterministic rules produced this result/i.test(fallbackText);
  }
  await shot("01_analysis_provider_metadata");

  // Studio -> AI Providers panel with real button clicks
  await page.goto(`${BASE}/studio?project=${projectId}`, { waitUntil: "networkidle" });
  await page.getByRole("tab", { name: "AI Providers", exact: true }).click();
  await page.getByText("AI Provider Settings", { exact: true }).waitFor({ timeout: 20000 });
  const card = page.locator("div").filter({ hasText: "Ollama (local)" }).filter({ has: page.getByRole("button", { name: "Test structured" }) }).last();
  await card.getByText("Configured", { exact: true }).waitFor({ timeout: 10000 });
  await shot("02_providers_panel_before_tests");

  async function clickAndAwait(buttonName, expectedPath) {
    await page.waitForTimeout(1200); // respect the server's 1s provider-test cooldown
    const button = page.getByRole("button", { name: buttonName, exact: true }).first();
    await button.waitFor({ timeout: 10000 });
    const respPromise = page
      .waitForResponse((r) => new URL(r.url()).pathname === expectedPath, { timeout: 120000 })
      .catch(() => null);
    await button.click();
    const resp = await respPromise;
    if (!resp) throw new Error(`no response for ${buttonName} (${expectedPath})`);
    let body = null;
    try { body = await resp.json(); } catch {}
    report.evidence[`step_${buttonName.replace(/\s+/g, "_").toLowerCase()}`] = { status: resp.status(), ok: body?.ok, error: body?.error || null, detail: body?.detail || null };
    return { status: resp.status(), body };
  }

  async function clickAndAwaitWithRetry(buttonName, expectedPath) {
    let last = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      last = await clickAndAwait(buttonName, expectedPath);
      if (last.status !== 502) return last;
      await page.waitForTimeout(1500);
    }
    return last;
  }

  const health = await clickAndAwaitWithRetry("Test connection", "/api/ai/providers/ollama/test");
  const structured = await clickAndAwaitWithRetry("Test structured", "/api/ai/providers/ollama/test");
  const streaming = await clickAndAwaitWithRetry("Test streaming", "/api/ai/providers/ollama/test");
  const models = await clickAndAwaitWithRetry("List models", "/api/ai/providers/ollama/models");
  const cardText = (await card.innerText()).replace(/\s+/g, " ");
  await shot("03_providers_panel_after_tests");

  report.evidence.ollama_panel = {
    health: { status: health.status, ok: health.body?.ok, text: (health.body?.text || "").slice(0, 120), error: health.body?.error || null, latency_ms: health.body?.latency_ms || null },
    structured: { status: structured.status, ok: structured.body?.ok, text: (structured.body?.text || "").slice(0, 160), error: structured.body?.error || null },
    streaming: { status: streaming.status, ok: streaming.body?.ok, text: (streaming.body?.text || "").slice(0, 120), error: streaming.body?.error || null, chunks: streaming.body?.meta?.chunks || null },
    models: { status: models.status, ok: models.body?.ok, models: (models.body?.models || []).slice(0, 10), error: models.body?.error || null },
    ui_excerpt: cardText.slice(0, 1100),
  };
  report.checks.ollama_health_visible = /Health check: (OK|unavailable)/.test(cardText);
  if (EXPECT_FALLBACK) {
    report.checks.unavailable_provider_health_reported = health.body?.ok === false && /Health check: unavailable/.test(cardText);
    report.checks.unavailable_provider_errors_visible_ui = structured.body?.ok === false && streaming.body?.ok === false && /Structured: .*Error/.test(cardText) && /Streaming: .*Error/.test(cardText);
  } else {
    report.checks.ollama_health_ok = health.status === 200 && health.body?.ok === true && /Health check: OK/.test(cardText);
    report.checks.ollama_structured_test = structured.status === 200 && structured.body?.ok === true && /Structured: OK/.test(cardText);
    report.checks.ollama_streaming_test = streaming.status === 200 && streaming.body?.ok === true && Boolean((streaming.body?.text || "").trim()) && /Streaming: OK/.test(cardText);
    report.checks.ollama_model_list = models.status === 200 && models.body?.ok === true && (models.body?.models || []).includes("qwen3.5:4b") && cardText.includes("qwen3.5:4b");
  }
  report.failed_checks = Object.entries(report.checks).filter(([, v]) => !v).map(([k]) => k);
  report.passed = report.failed_checks.length === 0;
} catch (err) {
  report.fatal_error = String(err?.stack || err);
  report.passed = false;
  try { await shot("failure"); } catch {}
} finally {
  report.finished_at = new Date().toISOString();
  fs.writeFileSync(path.join(TRACES, OUTPUT), JSON.stringify(report, null, 2));
  await context.close();
  await browser.close();
}
console.log(JSON.stringify({ passed: report.passed, failed_checks: report.failed_checks || [], fatal_error: report.fatal_error || null, checks: report.checks, evidence: report.evidence }, null, 2));
process.exit(report.passed ? 0 : 1);
