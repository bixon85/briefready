/**
 * Final gap checks: 1280px responsive viewport (LIVE-016) and live
 * retired-question export verification for the backend scope=questions fix.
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
const OUTPUT = process.env.AUDIT_OUTPUT || "lead_final_gaps_live.json";
const PREFIX = process.env.AUDIT_SHOT_PREFIX || "lead_live016_1280";
const RETIRED_REQUEST_ID = process.env.RETIRED_REQUEST_ID || "";

const report = { started_at: new Date().toISOString(), base_url: BASE, checks: {}, evidence: {}, console_errors: [], page_errors: [], failed_requests: [] };
const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();
page.setDefaultTimeout(30000);
page.on("console", (m) => { if (m.type() === "error") report.console_errors.push({ text: m.text() }); });
page.on("pageerror", (e) => report.page_errors.push(String(e)));
page.on("requestfailed", (r) => report.failed_requests.push({ url: r.url(), failure: r.failure()?.errorText }));
async function shot(name) { await page.screenshot({ path: path.join(SHOTS, `${PREFIX}_${name}.png`), fullPage: false }); }
async function api(p) {
  return await page.evaluate(async (p) => {
    const r = await fetch(p, { credentials: "include" });
    let body = null;
    try { body = await r.json(); } catch {}
    return { status: r.status, body };
  }, p);
}
async function overflow(label) {
  const dims = await page.evaluate(() => ({
    inner_width: window.innerWidth,
    doc_scroll_width: document.documentElement.scrollWidth,
    body_scroll_width: document.body.scrollWidth,
  }));
  report.evidence[label] = dims;
  return dims.doc_scroll_width <= dims.inner_width + 2 && dims.body_scroll_width <= dims.inner_width + 2;
}

try {
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.getByTestId("demo-owner").click();
  await page.getByText("Turn your idea into a complete, working application.").waitFor({ timeout: 30000 });
  report.checks.viewport_1280_home_no_overflow = await overflow("home_1280");
  await shot("01_home_1280");

  const requests = await api("/api/requests");
  const project = Array.isArray(requests.body)
    ? requests.body.find((r) => /SmartBudget Browser Verification/i.test(r.title || "")) || requests.body[0]
    : null;
  if (!project) throw new Error("no request available for 1280 viewport check");
  report.evidence.selected_project = { id: project.id, title: project.title };
  await page.locator("aside button").filter({ hasText: project.title }).first().click();
  await page.getByRole("heading", { name: project.title }).waitFor({ timeout: 30000 });
  await page.getByTestId("tab-requirements").click();
  await page.getByTestId("requirement-card-confirmed").first().waitFor({ timeout: 30000 });
  report.checks.viewport_1280_workspace_no_overflow = await overflow("workspace_1280");
  await shot("02_workspace_1280");

  await page.goto(`${BASE}/studio?project=${project.id}`, { waitUntil: "networkidle" });
  await page.getByRole("tab", { name: "Plan Mode", exact: true }).waitFor({ timeout: 30000 });
  report.checks.viewport_1280_studio_no_overflow = await overflow("studio_1280");
  await shot("03_studio_1280");

  if (RETIRED_REQUEST_ID) {
    const analysis = await api(`/api/requests/${RETIRED_REQUEST_ID}/analysis`);
    const exportRes = await page.evaluate(async (id) => {
      const r = await fetch(`/api/requests/${id}/export?format=md&scope=questions`, { credentials: "include" });
      return { status: r.status, text: await r.text() };
    }, RETIRED_REQUEST_ID);
    const questions = analysis.body?.questions || [];
    const openQuestions = questions.filter((q) => q.status !== "retired" && q.follow_up_state !== "retired" && q.follow_up_state !== "parent_retired");
    const retiredQuestions = questions.filter((q) => q.status === "retired" || q.follow_up_state === "retired" || q.follow_up_state === "parent_retired");
    const numbered = (exportRes.text.match(/^\d+\.\s/gm) || []).length;
    report.evidence.retired_export = {
      request_id: RETIRED_REQUEST_ID,
      export_status: exportRes.status,
      total_questions: questions.length,
      open_questions: openQuestions.length,
      retired_or_parent_retired_questions: retiredQuestions.length,
      numbered_export_questions: numbered,
      mentions_why_retired: /why retired|retired/i.test(exportRes.text),
      excerpt: exportRes.text.replace(/\s+/g, " ").slice(0, 500),
    };
    report.checks.retired_question_export_excludes_retired =
      exportRes.status === 200 &&
      retiredQuestions.length > 0 &&
      numbered === openQuestions.length &&
      !/why retired|retired/i.test(exportRes.text);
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
