// Guided redesign verification — phase 6: Step 8 preview, tests, files edit/version/restore, verified exports, improve -> new build plan.
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const OUT = process.env.GUIDED_OUT || path.join(os.tmpdir(), "opencode", "guided_verify");
const state = JSON.parse(fs.readFileSync(path.join(OUT, "state.json"), "utf8"));
const BASE = state.base || "http://localhost:3100";
const projectId = state.projectId;

const browser = await chromium.launch({ headless: true, executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: path.join(OUT, "storage.json"), acceptDownloads: true });
await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE }).catch(() => {});
const page = await context.newPage();
const consoleErrors = [];
const pageErrors = [];
const badResponses = [];
const downloads = [];
page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 300)); });
page.on("pageerror", (err) => pageErrors.push(String(err).slice(0, 400)));
page.on("response", (res) => { if (res.status() >= 400) badResponses.push(`${res.status()} ${res.request().method()} ${res.url().replace(BASE, "")}`); });
page.on("download", async (d) => {
  try {
    const p = await d.path();
    downloads.push({ suggested: d.suggestedFilename(), bytes: p ? fs.statSync(p).size : 0 });
  } catch { downloads.push({ suggested: d.suggestedFilename(), bytes: -1 }); }
});
const shot = async (name, fullPage = false) => { await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage }); console.log(`shot ${name}`); };
const log = (...a) => console.log(...a);
const results = {};
const section = async (name, fn) => {
  log(`\n=== ${name} ===`);
  try { results[name] = await fn(); log(`RESULT ${name}:`, JSON.stringify(results[name])); }
  catch (err) { results[name] = { error: String(err && err.message || err).slice(0, 400) }; log(`ERROR ${name}:`, results[name].error); try { await shot(`err-${name.replace(/[^a-z0-9]+/gi, "-")}`, true); } catch {} }
};

await page.goto(`${BASE}/?project=${projectId}&step=8`, { waitUntil: "domcontentloaded" });
await page.getByRole("heading", { name: /Your application is ready to review/i }).waitFor({ timeout: 30000 });
await page.waitForTimeout(2500);
log("dialogs on load:", await page.getByRole("dialog").count());
await shot("19-step8-overview");
log("step8 top body:", (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 500));

// ---------------------------------------------------------------------------
await section("preview", async () => {
  const out = {};
  out.stoppedBefore = await page.getByText("Preview is stopped").count();
  await page.getByTestId("preview-open").scrollIntoViewIfNeeded();
  await page.getByTestId("preview-open").click();
  await page.getByTestId("preview-iframe").waitFor({ timeout: 45000 });
  const loadedMsg = await page.getByText(/Embedded preview loaded/i).waitFor({ timeout: 45000 }).then(() => true).catch(() => false);
  out.iframeLoadedMessage = loadedMsg;
  out.statusText = (await page.locator("main").innerText()).replace(/\s+/g, " ").match(/(Preview running[^.]{0,80}|Preview stopped)/)?.[0] || "";
  out.bodyMentionsLocalPreview = /local preview/i.test(await page.locator("main").innerText());
  out.bodyClaimsDeployed = /deployed to the internet|published to the internet|live deployment/i.test(await page.locator("main").innerText());
  // Read the embedded app frame.
  const frame = page.frameLocator('[data-testid="preview-iframe"]');
  out.frameTitle = await frame.locator("h1, title").first().innerText().catch(() => "");
  out.frameText = (await frame.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 180);
  await shot("20-step8-preview-running");
  // Phone viewport toggle
  await page.getByTestId("viewport-mobile").click();
  await page.waitForTimeout(700);
  out.mobilePressed = await page.getByTestId("viewport-mobile").getAttribute("aria-pressed");
  await page.getByTestId("preview-iframe").scrollIntoViewIfNeeded().catch(() => {});
  await shot("21-step8-preview-phone");
  await page.getByTestId("viewport-desktop").click();
  await page.waitForTimeout(500);
  // Reload preview
  await page.getByTestId("preview-reload").click();
  await page.getByText(/Preview reloaded/i).first().waitFor({ timeout: 10000 }).catch(() => {});
  await page.getByText(/Embedded preview loaded/i).waitFor({ timeout: 30000 });
  out.reloaded = true;
  // Stop preview
  await page.getByTestId("preview-stop").click();
  await page.getByText("Preview is stopped").waitFor({ timeout: 15000 });
  out.stoppedAfter = await page.getByTestId("preview-iframe").count() === 0;
  await page.waitForTimeout(600);
  await shot("22-step8-preview-stopped");
  // Start again so the final state shows a working preview; stop at the very end after screenshots.
  await page.getByTestId("preview-open").click();
  await page.getByTestId("preview-iframe").waitFor({ timeout: 45000 });
  await page.getByText(/Embedded preview loaded/i).waitFor({ timeout: 45000 });
  out.restarted = true;
  return out;
});

// ---------------------------------------------------------------------------
await section("tests", async () => {
  const out = {};
  await page.getByTestId("run-tests").scrollIntoViewIfNeeded();
  await page.getByTestId("run-tests").click();
  await page.getByText(/Test results \(\d+\)/).first().waitFor({ timeout: 90000 });
  await page.waitForTimeout(1500);
  const sectionText = (await page.locator('section:has(#test-results), #test-results').first().innerText().catch(() => page.locator("main").innerText())).replace(/\s+/g, " ");
  const counts = sectionText.match(/Passed (\d+) Failed (\d+) Manual \/ not automated (\d+) Blocked \/ total rows (\d+) \/ (\d+)/);
  out.counts = counts ? { passed: +counts[1], failed: +counts[2], manual: +counts[3], blocked: +counts[4], total: +counts[5] } : null;
  out.rows = await page.locator('[data-testid^="test-row-"]').count();
  out.hasNotAutomatedRows = /Manual - not automated/i.test(sectionText);
  out.hasManualNotice = /Manual verification required/i.test(sectionText);
  out.summaryLine = sectionText.match(/Persisted totals[^.]+\.[^.]*\./)?.[0] || "";
  // Expand the first manual row.
  const rows = page.locator('[data-testid^="test-row-"]');
  const n = await rows.count();
  for (let i = 0; i < n; i++) {
    const txt = (await rows.nth(i).innerText()).replace(/\s+/g, " ");
    if (/Manual - not automated/i.test(txt)) {
      await rows.nth(i).scrollIntoViewIfNeeded();
      await rows.nth(i).click();
      await page.waitForTimeout(300);
      const detail = (await rows.nth(i).locator("xpath=..").innerText()).replace(/\s+/g, " ");
      out.manualRowDetail = detail.match(/Honest result:[^.]+\.[^.]*\./)?.[0] || detail.slice(0, 260);
      out.manualRowRequirement = detail.match(/Requirement link:[^A-Z]*/)?. [0] || "";
      await rows.nth(i).scrollIntoViewIfNeeded();
      await shot("23-step8-test-row-expanded");
      break;
    }
  }
  await page.locator("#test-results").scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(300);
  await shot("24-step8-tests", true);
  return out;
});

// ---------------------------------------------------------------------------
await section("exports", async () => {
  const out = {};
  const statusTextFor = async (testId, timeout = 30000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const txt = await page.locator(`[data-testid="${testId}"]`).locator("xpath=ancestor::div[contains(@class,'flex-col')][1]").innerText().catch(() => "");
      const m = txt.match(/([\w.-]+\.(?:zip|pdf|json))[^\n]*?(\d[\d.,]*\s?(?:B|KB|MB))[^\n]*?((?:Valid|Response|Report)[^\n]*)/i);
      if (m) return { filename: m[1], size: m[2], detail: m[3].replace(/\s+/g, " ").trim() };
      await page.waitForTimeout(400);
    }
    return null;
  };
  await page.getByTestId("export-zip").scrollIntoViewIfNeeded();
  await page.getByTestId("export-zip").click();
  out.zip = await statusTextFor("export-zip");
  await page.getByTestId("export-srs-pdf").scrollIntoViewIfNeeded();
  await page.getByTestId("export-srs-pdf").click();
  out.pdf = await statusTextFor("export-srs-pdf");
  await page.getByTestId("export-test-report").scrollIntoViewIfNeeded();
  await page.getByTestId("export-test-report").click();
  out.report = await statusTextFor("export-test-report");
  await page.getByTestId("copy-brief").scrollIntoViewIfNeeded();
  await page.getByTestId("copy-brief").click();
  await page.getByText(/Copied .* characters of project brief Markdown/i).first().waitFor({ timeout: 10000 }).catch(() => {});
  out.copyStatus = (await page.locator("main").innerText()).replace(/\s+/g, " ").match(/Copied [\d,]+ characters of project brief Markdown/)?.[0] || "";
  out.clipboard = await page.evaluate(async () => { try { const t = await navigator.clipboard.readText(); return { length: t.length, head: t.slice(0, 80) }; } catch (e) { return { error: String(e) }; } });
  await page.locator("#exports").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await shot("25-step8-exports");
  out.downloadEvents = downloads.slice();
  return out;
});

// ---------------------------------------------------------------------------
await section("files", async () => {
  const out = {};
  const filesSection = page.locator("section").filter({ hasText: /^Generated files/ }).first();
  await page.getByText(/Project files \(\d+\)/).first().scrollIntoViewIfNeeded({ timeout: 10000 });
  const listText = await page.locator("main").innerText();
  out.fileCountLabel = listText.match(/Project files \((\d+)\)/)?.[0] || "";
  out.files = await page.locator("main button[aria-current], main ul li button").evaluateAll((nodes) => nodes.map((n) => n.textContent.trim()).filter((t) => /^([\w.-]+\/)*[\w.-]+\.\w+v\d+$/i.test(t)).slice(0, 12)).catch(() => []);
  // Ensure plain editor textarea is visible for the initially selected file.
  const editor = page.locator("main textarea").first();
  await editor.waitFor({ timeout: 20000 });
  const before = await editor.inputValue();
  out.initialPath = (await page.locator("main p.font-mono").first().innerText().catch(() => "")).trim();
  out.beforeVersionText = (await page.locator("main").innerText()).match(/current v(\d+)/i)?.[0] || "";
  const marker = out.initialPath.endsWith(".md") ? "\n\n<!-- guided verification edit -->" : "\n// guided verification edit";
  await editor.fill(before + marker);
  await page.getByRole("button", { name: /Save new version/i }).click();
  await page.getByText(/as a new version/i).first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  const after = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  out.after = { current: after.match(/current v(\d+)/i)?.[0], versionHistory: after.match(/Version history \((\d+)\)/)?.[0], savedNotice: after.match(/Saved [^.]{0,120}\./)?.[0] || "" };
  await shot("26-step8-file-saved", true);

  // Open the first (oldest) version and restore it -> creates a new version, nothing deleted.
  const historyButtons = page.locator("main").getByRole("button", { name: /^v\d+$/ });
  out.versionButtons = await historyButtons.evaluateAll((nodes) => nodes.map((n) => n.textContent.trim()));
  if (await historyButtons.count() > 1) {
    await historyButtons.first().scrollIntoViewIfNeeded();
    await historyButtons.first().click();
    await page.getByRole("button", { name: /Restore v\d+/i }).waitFor({ timeout: 10000 });
    out.diffShown = true;
    await shot("27-step8-file-version-diff");
    await page.getByRole("button", { name: /Restore v\d+/i }).click();
    await page.getByText(/Restored .* from v\d+/i).first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(1200);
    const restored = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    out.restore = { current: restored.match(/current v(\d+)/i)?.[0], history: restored.match(/Version history \((\d+)\)/)?.[0], notice: restored.match(/Restored [^.]{0,120}\./)?.[0] || "" };
    await shot("28-step8-file-restored");
  }
  return out;
});

// ---------------------------------------------------------------------------
await section("improve", async () => {
  const out = {};
  await page.getByTestId("improve-application").scrollIntoViewIfNeeded();
  await page.getByTestId("improve-application").click();
  await page.getByText("Improve this application?").first().waitFor({ timeout: 5000 });
  await page.waitForTimeout(300);
  await shot("29-step8-improve-modal");
  await page.getByTestId("confirm-improve").click();
  await page.waitForFunction(() => new URL(location.href).searchParams.get("step") === "7", null, { timeout: 30000 });
  await page.getByRole("heading", { name: /Build your application/i }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(2500);
  const body = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  out.buildHistory = body.match(/Build history \((\d+)\)/)?.[1] || "";
  out.hasWaitingApproval = /Waiting for approval/i.test(body);
  out.planSummary = body.match(/Build history[\s\S]{0,220}/)?.[0]?.slice(0, 240) || "";
  await shot("30-step7-after-improve", true);
  // Back to Step 8: earlier READY build/files must still be intact.
  await page.goto(`${BASE}/?project=${projectId}&step=8`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: /Your application is ready to review/i }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(2500);
  const step8Body = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  out.step8StillUsesReadyBuild = /READY build/i.test(step8Body) && /builds? in history/i.test(step8Body);
  out.step8HistoryLine = step8Body.match(/\d+ builds? in history[^.]*\./)?.[0] || "";
  out.step8FileCount = step8Body.match(/Project files \(\d+\)/)?.[0] || step8Body.match(/\d+ files? in the project snapshot/)?.[0] || "";
  await shot("31-step8-after-improve", true);
  return out;
});

await section("cleanup", async () => {
  const stop = page.getByTestId("preview-stop");
  if (await stop.count()) {
    await stop.scrollIntoViewIfNeeded().catch(() => {});
    await stop.click().catch(() => {});
    await page.waitForTimeout(1500);
  }
  return { previewStopped: await page.getByText("Preview is stopped").count() > 0 };
});

log("\nFINAL URL:", page.url().replace(BASE, ""));
log("--- downloads ---", JSON.stringify(downloads));
log("--- consoleErrors ---", JSON.stringify(consoleErrors, null, 1));
log("--- pageErrors ---", JSON.stringify(pageErrors, null, 1));
log("--- badResponses ---", JSON.stringify(badResponses, null, 1));
fs.writeFileSync(path.join(OUT, "p6-results.json"), JSON.stringify({ results, downloads, consoleErrors, pageErrors, badResponses }, null, 2));
await context.storageState({ path: path.join(OUT, "storage.json") });
await browser.close();
