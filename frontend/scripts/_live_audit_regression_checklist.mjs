import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

// Regression guard for the UI deliverables checklist: explicit exclusions and
// confirmed-but-conflicting statements must never be presented as deliverables.
const BASE = process.env.E2E_BASE_URL || "http://localhost:3000";
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const RUN_DIR = process.env.MBA_RUN_DIR;
const OUT_NAME = process.env.MBA_CHECK_OUT || "checklist_regression.json";
const TITLE = process.env.MBA_PROJECT_TITLE || "LEAD LIVE-003 Attendance Conflict";
const OUT = RUN_DIR ? path.join(RUN_DIR, "traces", OUT_NAME) : null;

const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
page.setDefaultTimeout(30000);
const started = new Date().toISOString();
const report = { title: TITLE, started_at: started, checks: {}, errors: [] };
try {
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.getByTestId("demo-owner").click();
  await page.getByText("Turn your idea into a complete, working application.").waitFor();
  await page.locator("aside button").filter({ hasText: TITLE }).first().click();
  await page.getByRole("heading", { name: TITLE }).waitFor();
  await page.getByTestId("tab-requirements").click();
  await page.getByTestId("requirement-card-confirmed").first().waitFor();
  const api = await page.evaluate(async () => {
    const r = await fetch("/api/requests", { credentials: "include" });
    return await r.json();
  });
  const request = api.find((r) => r.title === TITLE) || api[0];
  const analysis = await page.evaluate(async (id) => {
    const r = await fetch(`/api/requests/${id}/analysis`, { credentials: "include" });
    return await r.json();
  }, request.id);
  const expected = analysis.requirements
    .filter((r) => r.status === "confirmed" && !r.exclusion && !r.conflict_flag)
    .map((r) => r.statement);
  const excluded = analysis.requirements.filter((r) => r.exclusion).map((r) => r.statement);
  await page.getByTestId("tab-brief").click();
  await page.getByRole("heading", { name: "Deliverables checklist", exact: true }).waitFor();
  const panel = page.getByRole("heading", { name: "Deliverables checklist", exact: true }).locator('xpath=ancestor::div[contains(@class,"rounded-xl")]').first();
  const panelText = (await panel.innerText()).replace(/\s+/g, " ").trim();
  const countText = await panel.locator("span").first().innerText();
  report.request_id = request.id;
  report.expected_deliverables = expected;
  report.api_excluded = excluded;
  report.panel_text = panelText;
  report.panel_count_label = countText;
  report.checks.exclusions_absent = excluded.every((s) => !panelText.toLowerCase().includes(s.toLowerCase().replace(/^excluded:\s*/i, "")));
  report.checks.excluded_count_absent = !/Facial recognition|GPS tracking/i.test(panelText);
  report.checks.count_matches_confirmed_nonexcluded = countText.trim() === `${expected.length} confirmed only`;
  report.checks.all_expected_present = expected.every((s) => panelText.includes(s));
  // Firewall must keep explicit exclusions out of confirmed scope and acceptance criteria.
  await page.getByTestId("tab-requirements").click();
  await page.getByRole("tab", { name: "Firewall", exact: true }).click();
  const firewall = page.getByTestId("firewall-panel");
  await firewall.waitFor();
  const firewallText = (await firewall.innerText()).replace(/\s+/g, " ");
  report.firewall_text = firewallText;
  const confirmedScopeMatch = firewallText.match(/Confirmed scope \(evidence-backed\)[^0-9]*(\d+)/i);
  report.checks.firewall_confirmed_count_excludes_exclusions =
    Boolean(confirmedScopeMatch) && Number(confirmedScopeMatch[1]) === expected.length;
  report.checks.firewall_separates_exclusions =
    /Explicit exclusions \(out of scope\)/i.test(firewallText) &&
    /Facial recognition/i.test(firewallText) &&
    /GPS tracking/i.test(firewallText);
  const acceptanceMatch = firewallText.match(/Acceptance criteria \(confirmed only\)[^0-9]*(\d+)/i);
  report.checks.firewall_acceptance_count_excludes_exclusions =
    Boolean(acceptanceMatch) && Number(acceptanceMatch[1]) === expected.length;
  report.pass = Object.values(report.checks).every(Boolean);
} catch (err) {
  report.errors.push(String(err?.stack || err));
  report.pass = false;
  try { await page.screenshot({ path: path.join(RUN_DIR || ".", "screenshots", "checklist_regression_error.png") }); } catch {}
} finally {
  report.finished_at = new Date().toISOString();
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
}
process.exit(report.pass ? 0 : 1);
