// Guided redesign verification — phase 3: Step 4 approve scope -> Step 5 generate/validate/approve SRS -> Step 6 reached.
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const OUT = process.env.GUIDED_OUT || path.join(os.tmpdir(), "opencode", "guided_verify");
const state = JSON.parse(fs.readFileSync(path.join(OUT, "state.json"), "utf8"));
const BASE = state.base || "http://localhost:3100";
const projectId = state.projectId;

const browser = await chromium.launch({ headless: true, executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: path.join(OUT, "storage.json") });
const page = await context.newPage();
const consoleErrors = [];
const pageErrors = [];
const badResponses = [];
page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 300)); });
page.on("pageerror", (err) => pageErrors.push(String(err).slice(0, 400)));
page.on("response", (res) => { if (res.status() >= 400) badResponses.push(`${res.status()} ${res.request().method()} ${res.url().replace(BASE, "")}`); });
const shot = async (name, fullPage = false) => { await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage }); console.log(`shot ${name}`); };
const stepOf = () => new URL(page.url()).searchParams.get("step");
const log = (...a) => console.log(...a);

await page.goto(`${BASE}/?project=${projectId}&step=4`, { waitUntil: "domcontentloaded" });
await page.getByRole("heading", { name: /Review your project scope/i }).waitFor({ timeout: 30000 });
await page.waitForTimeout(1500);
const dialogVisibleOnLoad = await page.getByRole("dialog").count().catch(() => 0);
log("dialog count on fresh step 4 load:", dialogVisibleOnLoad, "| body has Approve this project scope?:", await page.getByText("Approve this project scope?").count());
await shot("05-step4-scope-fresh", true);

// Approval state may already be frozen.
const alreadyApproved = await page.getByText(/Scope approved/i).count();
if (!alreadyApproved) {
  if (await page.getByRole("dialog").count()) {
    // close any unexpected dialog first
    await page.getByRole("button", { name: /Keep editing/i }).click();
    await page.waitForTimeout(300);
  }
  const openBtn = page.getByRole("button", { name: /^Approve this project scope$/ });
  log("footer approve button visible:", await openBtn.isVisible().catch(() => false), "disabled:", await openBtn.isDisabled().catch(() => true));
  await openBtn.click();
  await page.getByText("Approve this project scope?").first().waitFor({ timeout: 5000 });
  await page.waitForTimeout(300);
  await shot("06-step4-approve-modal");
  const confirmBtn = page.getByRole("button", { name: /Approve and freeze baseline/i });
  log("confirm button:", (await confirmBtn.innerText()).replace(/\s+/g, " "), "disabled:", await confirmBtn.isDisabled());
  await confirmBtn.click();
  // Wait for the approval flow to finish (button progress + success notice).
  await page.getByText(/Scope approved/i).first().waitFor({ timeout: 90000 });
  await page.waitForTimeout(1500);
  await shot("07-step4-approved");
  log("after approval header:", (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 320));
}
// Now continue to SRS.
const cont = page.getByRole("button", { name: /Continue to SRS document/i });
log("continue to SRS visible:", await cont.isVisible().catch(() => false), "disabled:", await cont.isDisabled().catch(() => true));
await cont.scrollIntoViewIfNeeded().catch(() => {});
await cont.click();
await page.waitForFunction(() => new URL(location.href).searchParams.get("step") === "5", null, { timeout: 20000 });
await page.waitForTimeout(1800);
log("on step 5:", page.url().replace(BASE, ""));
log("step5 body:", (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 500));
await shot("08-step5-before-generate");

const createBtn = page.getByRole("button", { name: /Create my SRS document/i });
if (await createBtn.count()) {
  await createBtn.click();
  log("clicked Create my SRS document; waiting for document header...");
  await page.getByText(/Software Requirements Specification/i).first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(2500);
  log("srs loaded; body:", (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 700));
  await shot("09-step5-srs-draft", true);
}

// Inspect validation / approve buttons
const validateBtn = page.getByRole("button", { name: /Validate SRS/i });
const approveBtn = page.getByRole("button", { name: /Approve SRS$/ });
log("Validate SRS button count:", await validateBtn.count(), "| top Approve SRS count:", await approveBtn.count());
if (await validateBtn.count()) {
  await validateBtn.first().click();
  await page.waitForTimeout(2500);
  log("after validate body excerpt:", (await page.locator("main").innerText()).replace(/\s+/g, " ").match(/Validation[\s\S]{0,260}/)?.[0] || "(no validation text)");
}
if (await approveBtn.count()) {
  log("approve top disabled:", await approveBtn.first().isDisabled().catch(() => true));
  if (!(await approveBtn.first().isDisabled().catch(() => true))) {
    await approveBtn.first().click();
    await page.getByText(/Approve SRS v\d+\?/i).first().waitFor({ timeout: 5000 });
    await shot("10-step5-srs-approve-modal");
    const confirmApprove = page.getByRole("button", { name: /^Approve SRS v\d+$/i });
    log("confirm approve enabled:", !(await confirmApprove.isDisabled()));
    await confirmApprove.click();
    await page.getByText(/Approved SRS v\d+/i).first().waitFor({ timeout: 45000 });
    await page.waitForTimeout(1500);
    log("SRS approved. body excerpt:", (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 420));
    await shot("11-step5-srs-approved");
  }
}
const contPlan = page.getByRole("button", { name: /Continue to development plan/i });
await contPlan.scrollIntoViewIfNeeded().catch(() => {});
log("continue to plan visible:", await contPlan.isVisible().catch(() => false), "disabled:", await contPlan.isDisabled().catch(() => true));
if (!(await contPlan.isDisabled().catch(() => true))) {
  await contPlan.click();
  await page.waitForFunction(() => new URL(location.href).searchParams.get("step") === "6", null, { timeout: 20000 });
  await page.waitForTimeout(2500);
  await shot("12-step6-plan", true);
  log("step6 heading:", await page.locator("h1").first().innerText());
  log("step6 body:", (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 700));
  state.stepReached = 6;
  fs.writeFileSync(path.join(OUT, "state.json"), JSON.stringify(state, null, 2));
}

log("\nFINAL URL:", page.url().replace(BASE, ""));
log("--- consoleErrors ---", JSON.stringify(consoleErrors, null, 1));
log("--- pageErrors ---", JSON.stringify(pageErrors, null, 1));
log("--- badResponses ---", JSON.stringify(badResponses, null, 1));
await context.storageState({ path: path.join(OUT, "storage.json") });
await browser.close();
