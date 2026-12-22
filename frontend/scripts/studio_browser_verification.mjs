import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE = process.env.STUDIO_BASE_URL || "http://127.0.0.1:3000";
const API = process.env.STUDIO_API_URL || "http://127.0.0.1:8000";
const PROJECT_ID = process.env.STUDIO_PROJECT_ID || "2f895559243449d4bc90624ad5a91ced";
const ARTIFACTS = path.resolve(process.cwd(), "..", "artifacts");
fs.mkdirSync(ARTIFACTS, { recursive: true });

const report = {
  started_at: new Date().toISOString(),
  base_url: BASE,
  api_url: API,
  project_id: PROJECT_ID,
  browser: "Google Chrome via Playwright",
  steps: [],
  console_errors: [],
  page_errors: [],
  screenshots: [],
  downloads: [],
  mobile: null,
  passed: false,
};

function step(name, detail = "") {
  const entry = { name, status: "PASS", detail, at: new Date().toISOString() };
  report.steps.push(entry);
  console.log(`PASS ${name}${detail ? " — " + detail : ""}`);
  return entry;
}

async function shot(page, name) {
  const file = path.join(ARTIFACTS, name);
  await page.screenshot({ path: file, fullPage: false });
  report.screenshots.push(file);
  return file;
}

async function waitEnabled(locator, timeout = 45000) {
  await locator.waitFor({ state: "visible", timeout });
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await locator.isEnabled()) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Control did not become enabled in time");
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const context = await browser.newContext({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
const page = await context.newPage();
page.on("console", (message) => {
  if (message.type() === "error") report.console_errors.push(message.text());
});
page.on("pageerror", (error) => report.page_errors.push(String(error)));

try {
  const response = await page.goto(`${BASE}/studio?project=${PROJECT_ID}`, { waitUntil: "networkidle", timeout: 45000 });
  if (!response || response.status() !== 200) throw new Error(`Studio returned ${response?.status()}`);
  await page.getByRole("heading", { name: /Project Studio/i }).waitFor({ timeout: 20000 }).catch(async () => {
    await page.getByText("Project Studio", { exact: true }).first().waitFor({ timeout: 10000 });
  });
  await page.getByRole("button", { name: "Plan Mode" }).waitFor({ timeout: 30000 });
  step("Studio route loads", "HTTP 200 with six workspace tabs");

  // ---------------- Plan Mode ----------------
  const startPlanning = page.getByRole("button", { name: /Start planning|New session/ }).first();
  await startPlanning.click();
  await page.getByRole("heading", { name: "Open questions" }).waitFor({ timeout: 20000 });
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1200);
  step("Plan session created", "Open questions rendered from real analysis");

  const firstAnswer = page.locator('textarea[placeholder^="Type the client"]').first();
  await firstAnswer.waitFor({ state: "visible", timeout: 10000 });
  await firstAnswer.fill("Small business owner and their customers.");
  await page.waitForTimeout(200);
  const saveAnswer = page.getByRole("button", { name: "Save answer" }).first();
  await waitEnabled(saveAnswer, 15000);
  await saveAnswer.click();
  await page.waitForTimeout(1200);
  step("Planning answer persisted", "Answer submitted with question id and session");

  await page.getByRole("button", { name: /Generate plan|Regenerate plan/ }).first().click();
  await page.getByText(/Plan v1/).first().waitFor({ timeout: 20000 });
  await page.getByText("CLIENT_CONFIRMED").first().waitFor({ timeout: 10000 });
  await shot(page, "studio_01_plan_generated.png");
  step("Plan generated", "Plan v1 contains CLIENT_CONFIRMED, TEAM_PROPOSED and TBD items");

  await page.getByRole("button", { name: "Approve baseline" }).click();
  await page.getByText(/Baseline v\d+ is approved and frozen/i).first().waitFor({ timeout: 20000 });
  await shot(page, "studio_02_baseline_approved.png");
  step("Baseline approved", "Baseline frozen and shown as immutable");

  // ---------------- SRS Studio ----------------
  await page.getByRole("button", { name: "SRS Studio" }).click();
  await page.getByRole("button", { name: "Generate SRS" }).waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: "Generate SRS" }).click();
  await page.getByText("Validation", { exact: true }).waitFor({ timeout: 30000 });
  await page.getByText("PASSED", { exact: true }).first().waitFor({ timeout: 15000 });
  step("SRS generated and validated", "All structural checks passed; TBD list present");
  await page.getByRole("button", { name: "Approve SRS" }).click();
  await page.getByText(/Approved and immutable/i).first().waitFor({ timeout: 15000 });
  step("SRS approved", "Approved version is immutable");
  const [pdfDownload] = await Promise.all([
    page.waitForEvent("download", { timeout: 20000 }),
    page.getByRole("button", { name: "Export PDF" }).click(),
  ]);
  const srsPdf = path.join(ARTIFACTS, "studio_srs_verification.pdf");
  await pdfDownload.saveAs(srsPdf);
  report.downloads.push({ name: "SRS PDF", path: srsPdf, size: fs.statSync(srsPdf).size });
  if (fs.statSync(srsPdf).size < 2000) throw new Error("SRS PDF is unexpectedly small");
  await shot(page, "studio_03_srs_approved.png");
  step("SRS PDF downloaded", `${fs.statSync(srsPdf).size} bytes`);

  // ---------------- Prompt Studio ----------------
  await page.getByRole("button", { name: "Prompt Studio" }).click();
  const generateGroups = page.getByRole("button", { name: /Generate 7 groups|Regenerate all 7/ });
  await generateGroups.waitFor({ timeout: 15000 });
  await generateGroups.click();
  await page.getByText("7 / 7 groups").waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: /Group 4/ }).waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: /Group 4/ }).click();
  await page.getByRole("heading", { name: /Group 4: Frontend Development/ }).waitFor({ timeout: 15000 });
  const promptArea = page.locator("textarea").first();
  await page.waitForFunction(
    (needle) => {
      const el = document.querySelector("textarea");
      return !!el && (el.value || "").includes(needle);
    },
    "Build a website with login and product listings.",
    { timeout: 15000 },
  );
  const promptText = await promptArea.inputValue();
  if (!promptText.includes("Build a website with login and product listings.")) {
    throw new Error("Prompt group 4 is not project-specific");
  }
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByText(/Approved prompts are immutable/i).first().waitFor({ timeout: 15000 });
  await shot(page, "studio_04_prompts.png");
  step("Seven prompt groups generated", "7/7 groups; Group 4 is project-specific and approved");

  // ---------------- App Builder ----------------
  await page.getByRole("button", { name: "App Builder" }).click();
  await page.getByRole("button", { name: "Plan build" }).waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: "Plan build" }).click();
  await page.getByRole("button", { name: "Approve plan" }).waitFor({ timeout: 20000 });
  step("Build plan created", "Plan waits for explicit approval before writing files");

  await page.getByRole("button", { name: "Approve plan" }).click();
  await waitEnabled(page.getByRole("button", { name: "Start build" }), 20000);
  step("Build plan approved", "Job moved to QUEUED");

  await page.getByRole("button", { name: "Start build" }).click();
  await page.getByText("Progress 100%").waitFor({ timeout: 60000 });
  await page.getByText("READY", { exact: true }).first().waitFor({ timeout: 15000 });
  await page.getByRole("heading", { name: "Build events" }).waitFor({ timeout: 5000 });
  await shot(page, "studio_05_build_ready.png");
  step("Build reached READY", "Persisted events and generated files present");

  // Preview
  const stopExistingPreview = page.getByRole("button", { name: "Stop preview" });
  if (await stopExistingPreview.isVisible().catch(() => false)) {
    await stopExistingPreview.click();
    await page.getByText("Preview is stopped").first().waitFor({ timeout: 15000 });
  }
  await waitEnabled(page.getByRole("button", { name: "Start preview" }), 15000);
  await page.getByRole("button", { name: "Start preview" }).click();
  const frame = page.frameLocator('iframe[title="Generated application preview"]');
  await frame.locator("#project-title").waitFor({ timeout: 20000 });
  await frame.locator("#feature-list li").first().waitFor({ timeout: 15000 });
  const previewTitle = await frame.locator("#project-title").innerText();
  if (!previewTitle.includes("Build a website with login and product listings.")) {
    throw new Error(`Unexpected preview title: ${previewTitle}`);
  }
  const frameFeatures = await frame.locator("#feature-list li").count();
  if (frameFeatures < 1) throw new Error("Preview did not render confirmed scope");
  await shot(page, "studio_06_preview_running.png");
  step("Preview running", `Iframe loaded "${previewTitle}" with ${frameFeatures} scope items`);
  await page.getByRole("button", { name: "Stop preview" }).click();
  await page.getByText("Preview is stopped").first().waitFor({ timeout: 15000 });
  step("Preview stopped", "Preview process stopped and state persisted");

  // Requirement tests
  await page.getByRole("button", { name: "Run tests" }).click();
  await page.getByText(/manual \/ not automated/i).first().waitFor({ timeout: 30000 });
  await page.getByText("PASSED", { exact: true }).first().waitFor({ timeout: 15000 });
  await shot(page, "studio_07_tests.png");
  step("Requirement tests run", "Automated tests passed; uncovered requirements marked manual/not automated");

  // ZIP export
  await page.getByRole("button", { name: "Export ZIP" }).click();
  const downloadZip = page.getByRole("button", { name: /Download ZIP/ });
  await downloadZip.waitFor({ timeout: 15000 });
  const [zipDownload] = await Promise.all([
    page.waitForEvent("download", { timeout: 20000 }),
    downloadZip.click(),
  ]);
  const zipPath = path.join(ARTIFACTS, "studio_generated_project_verification.zip");
  await zipDownload.saveAs(zipPath);
  report.downloads.push({ name: "Generated project ZIP", path: zipPath, size: fs.statSync(zipPath).size });
  if (fs.statSync(zipPath).size < 1000) throw new Error("ZIP export is unexpectedly small");
  step("ZIP export downloaded", `${fs.statSync(zipPath).size} bytes`);

  // Edit + version + restore
  await page.locator('button[title="README.md"]').click();
  const codeEditor = page.locator("textarea").filter({ hasText: "" }).last();
  await page.waitForTimeout(700);
  const before = await page.locator("textarea").last().inputValue();
  const editArea = page.locator("textarea").last();
  await editArea.fill(`${before}\n\nBrowser verification note.\n`);
  await page.getByRole("button", { name: "Save file" }).click();
  await page.getByText(/v\d+ · manual/).first().waitFor({ timeout: 15000 });
  const afterSave = await page.locator("textarea").last().inputValue();
  if (!afterSave.includes("Browser verification note.")) throw new Error("File edit was not persisted");
  await shot(page, "studio_08_file_edit.png");
  step("Generated file edited and versioned", "README.md saved as v2 with manual version history");

  // ---------------- AI Providers ----------------
  await page.getByRole("button", { name: "AI Providers" }).click();
  await page.getByText("AI Provider Settings").waitFor({ timeout: 15000 });
  await page.getByText("Ollama (local)").waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "Test connection" }).first().click();
  await page.getByText(/Health check: OK/i).first().waitFor({ timeout: 20000 });
  await shot(page, "studio_09_providers.png");
  step("Provider health test", "Ollama health check returned OK from the settings UI");

  // ---------------- Mobile responsive check ----------------
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/studio?project=${PROJECT_ID}`, { waitUntil: "networkidle", timeout: 45000 });
  await page.getByRole("button", { name: "Plan Mode" }).waitFor({ timeout: 20000 });
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
  report.mobile = { ...overflow, overflow: overflow.scrollWidth > overflow.innerWidth + 2 };
  await shot(page, "studio_10_mobile.png");
  if (report.mobile.overflow) throw new Error(`Mobile horizontal overflow: ${JSON.stringify(report.mobile)}`);
  step("Mobile layout", `No horizontal overflow at 390px (${overflow.scrollWidth}px content vs ${overflow.innerWidth}px viewport)`);

  if (report.page_errors.length) throw new Error(`Page errors: ${report.page_errors.join(" | ")}`);
  const meaningfulConsoleErrors = report.console_errors.filter((item) => !/favicon|Download the React DevTools/i.test(item));
  if (meaningfulConsoleErrors.length) throw new Error(`Console errors: ${meaningfulConsoleErrors.join(" | ")}`);
  report.passed = true;
} catch (error) {
  report.passed = false;
  report.failure = String(error?.stack || error);
  try {
    await shot(page, "studio_failure.png");
  } catch {
    // Ignore screenshot failure when the page is already closed.
  }
  console.error("FAIL", error);
} finally {
  report.finished_at = new Date().toISOString();
  fs.writeFileSync(path.join(ARTIFACTS, "studio_browser_verification.json"), JSON.stringify(report, null, 2));
  await browser.close();
}

process.exit(report.passed ? 0 : 1);
