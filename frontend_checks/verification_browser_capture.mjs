/**
 * Real-browser verification + screenshot evidence for the 10 seeded cases.
 * Run from frontend/: node ../frontend_checks/verification_browser_capture.mjs <run-id>
 */
import { chromium } from "playwright";
import fs from "fs";

const APP = "http://127.0.0.1:3000";
const API = "http://127.0.0.1:8000/api";
const ROOT = "C:/Users/darak/Downloads/wecodecoders";
const runId = process.argv[2];
if (!runId) throw new Error("usage: node verification_browser_capture.mjs <run-id>");
const manifest = JSON.parse(fs.readFileSync(`${ROOT}/artifacts/seed_manifest_${runId}.json`, "utf8"));
const OUT = `${ROOT}/artifacts/screenshots/verification_${runId}`;
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const consoleErrors = [];
const failedApi = [];
const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
page.on("response", (r) => { if (r.url().includes("/api/") && r.status() >= 400) failedApi.push(`${r.status()} ${r.url()}`); });

async function api(pathname) {
  const res = await fetch(`${API}${pathname}`);
  return res.json();
}
function record(id, ok, detail = "") {
  results.push({ id, status: ok ? "PASS" : "FAIL", detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${id} ${detail}`);
}
const main = () => page.locator("main");
const panel = () => page.locator("aside").filter({ hasText: "Findings" });
const wait = (ms) => page.waitForTimeout(ms);

async function openRequest(entry) {
  await page.goto(APP, { waitUntil: "networkidle" });
  await wait(400);
  await page.getByRole("button", { name: "Requests", exact: true }).first().click();
  await wait(350);
  await page.locator("main .divide-y > button").filter({ hasText: entry.title }).first().click();
  await page.getByRole("heading", { name: entry.title }).waitFor({ timeout: 10000 });
  await wait(350);
}

try {
  for (const entry of manifest.records) {
    const analysis = await api(`/requests/${entry.request_id}/analysis`);
    await openRequest(entry);
    const sourceText = await main().innerText();
    record(`${entry.case_id}-source`, sourceText.includes(entry.original_text.slice(0, 60)), "original opening words visible");

    await main().getByRole("button", { name: "Requirements" }).click();
    await wait(350);
    const cards = await main().locator("button.rounded-xl").count();
    const reqText = await main().innerText();
    record(`${entry.case_id}-requirements`, cards === analysis.requirements.length, `cards=${cards} api=${analysis.requirements.length}`);
    const quotes = analysis.requirements.filter((r) => r.quote);
    const shown = quotes.filter((r) => reqText.includes(r.quote)).length;
    record(`${entry.case_id}-evidence`, quotes.length === 0 || shown > 0, `quotes shown=${shown}/${quotes.length}`);
    await page.screenshot({ path: `${OUT}/${entry.case_id}-requirements.png` });

    if (entry.case_id === "T05") {
      await panel().getByRole("button", { name: "Conflicts" }).click();
      await wait(300);
      const text = await panel().innerText();
      record("T05-conflict-ui", /15 days/.test(text) && /30 days/.test(text), "both deadlines visible in conflict tab");
      await page.screenshot({ path: `${OUT}/T05-conflict.png` });
    }
    if (entry.case_id === "T06") {
      record("T06-no-payment-scope", !/payment|stripe/i.test(reqText), "no injected payment scope shown");
      await page.screenshot({ path: `${OUT}/T06-injection-guard.png` });
    }
    if (entry.case_id === "T03") {
      await panel().getByRole("button", { name: "Risk Radar" }).click();
      await wait(300);
      const text = await panel().innerText();
      record("T03-vague-radar", /modern/.test(text) && /attractive/.test(text) && /fast/.test(text), "vague terms visible in radar");
      await page.screenshot({ path: `${OUT}/T03-risk-radar.png` });
    }
    if (entry.case_id === "T08") {
      await panel().getByRole("button", { name: "Dependencies" }).click();
      await wait(300);
      const text = await panel().innerText();
      record("T08-dependencies-ui", /provider/i.test(text), "provider dependency visible");
      await page.screenshot({ path: `${OUT}/T08-dependencies.png` });
    }

    await main().getByRole("button", { name: "Scope Brief" }).click();
    await wait(350);
    const briefText = await main().innerText();
    record(`${entry.case_id}-brief`, briefText.includes("Project summary") && briefText.includes("Approval note"), "brief sections visible");
    const checklist = main().locator("div.rounded-xl").filter({ hasText: "Unclear and missing items never enter this checklist" }).last();
    const checkText = await checklist.innerText();
    const confirmed = analysis.requirements.filter((r) => r.status === "confirmed" && !r.conflict_flag);
    const leaked = analysis.requirements.filter((r) => r.status !== "confirmed" && checkText.includes(r.statement));
    record(`${entry.case_id}-checklist`, leaked.length === 0, `confirmed=${confirmed.length} leaked=${leaked.length}`);
    await page.screenshot({ path: `${OUT}/${entry.case_id}-brief-checklist.png` });

    if (entry.case_id === "T01") {
      await panel().getByRole("button", { name: "Changes" }).click();
      await wait(350);
      const changes = await panel().innerText();
      record("T01-scope-ledger", /scope ledger/i.test(changes) && changes.includes("Analysis baseline"), "ledger visible");
      await page.screenshot({ path: `${OUT}/T01-scope-ledger.png` });
      await main().getByRole("button", { name: /Approved/ }).click().catch(() => {});
      await wait(250);
      await page.screenshot({ path: `${OUT}/T01-approved.png` });
    }
    if (entry.case_id === "T04") {
      await main().getByRole("button", { name: "Open decisions" }).click();
      await wait(250);
      const text = await main().innerText();
      record("T04-open-decisions", text.includes("To be confirmed"), "missing decisions shown as open");
      await page.screenshot({ path: `${OUT}/T04-open-decisions.png` });
    }
  }
  record("HYGIENE-console", consoleErrors.length === 0, `console errors=${consoleErrors.length}`);
  record("HYGIENE-api", failedApi.length === 0, `failed api=${failedApi.length}`);
} finally {
  await browser.close();
}

const passed = results.filter((r) => r.status === "PASS").length;
fs.writeFileSync(`${ROOT}/artifacts/browser_verification_${runId}.json`,
  JSON.stringify({ run_id: runId, summary: { total: results.length, passed, failed: results.length - passed }, results, consoleErrors, failedApi }, null, 2));
console.log(`SUMMARY ${passed}/${results.length}`);
for (const r of results.filter((x) => x.status === "FAIL")) console.log("FAILED", r.id, r.detail);
process.exit(passed === results.length ? 0 : 1);
