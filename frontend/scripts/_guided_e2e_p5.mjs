// Guided redesign verification — phase 5: Step 7 create build plan -> approve -> READY -> Step 8.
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

await page.goto(`${BASE}/?project=${projectId}&step=7`, { waitUntil: "domcontentloaded" });
await page.getByRole("heading", { name: /Build your application/i }).waitFor({ timeout: 30000 });
await page.waitForTimeout(2500);
log("dialogs on load:", await page.getByRole("dialog").count());
log("step7 body (initial):", (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 520));

// Create the build plan if no build exists yet.
const createPlanEmpty = page.getByRole("button", { name: /^Create build plan$/i });
if (await createPlanEmpty.count()) {
  log("clicking Create build plan (first build)");
  await createPlanEmpty.first().click();
  await page.getByRole("button", { name: /^Approve build and generate files$/i }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(1500);
}
await shot("16-step7-build-plan", true);

const approveBuild = page.getByRole("button", { name: /^Approve build and generate files$/i });
log("approve build button count:", await approveBuild.count(), "disabled:", await approveBuild.first().isDisabled().catch(() => true));
if (await approveBuild.count() && !(await approveBuild.first().isDisabled().catch(() => true))) {
  await approveBuild.first().scrollIntoViewIfNeeded().catch(() => {});
  await approveBuild.first().click();
  await page.getByText("Approve the build plan and generate files?").first().waitFor({ timeout: 5000 });
  await page.waitForTimeout(300);
  await shot("17-step7-build-approve-modal");
  const confirm = page.getByRole("button", { name: /^Approve plan & generate files$/i });
  log("confirm build button visible:", await confirm.isVisible().catch(() => false), "disabled:", await confirm.isDisabled().catch(() => true));
  await confirm.click();
  // Wait for READY status (polling in the page every 1.5s).
  const deadline = Date.now() + 120000;
  let ready = false;
  while (Date.now() < deadline) {
    await page.waitForTimeout(1500);
    const badgeCount = await page.locator("main").getByText("READY", { exact: true }).count();
    const contDisabled = await page.getByRole("button", { name: /Continue to preview & test/i }).first().isDisabled().catch(() => true);
    const errVisible = await page.getByText(/The build did not finish|The build was not started/i).count();
    if (badgeCount > 0 && !contDisabled) { ready = true; break; }
    if (errVisible > 0) {
      log("build error visible:", (await page.locator("main").innerText()).replace(/\s+/g, " ").match(/The build (did not finish|was not started)[^.]{0,300}/)?.[0]);
      break;
    }
  }
  log("build READY:", ready, "after waiting");
  await page.waitForTimeout(1000);
  await shot("18-step7-build-ready", true);
  log("step7 body (after):", (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 700));
}

const cont = page.getByRole("button", { name: /Continue to preview & test/i });
await cont.scrollIntoViewIfNeeded().catch(() => {});
log("continue to preview visible:", await cont.isVisible().catch(() => false), "disabled:", await cont.isDisabled().catch(() => true));
if (!(await cont.isDisabled().catch(() => true))) {
  await cont.click();
  await page.waitForFunction(() => new URL(location.href).searchParams.get("step") === "8", null, { timeout: 20000 });
  await page.getByRole("heading", { name: /Your application is ready to review/i }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(2500);
  log("dialogs on step 8 load:", await page.getByRole("dialog").count());
  await shot("19-step8-preview", true);
  log("step8 body:", (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 800));
  state.stepReached = 8;
  fs.writeFileSync(path.join(OUT, "state.json"), JSON.stringify(state, null, 2));
}

log("\nFINAL URL:", page.url().replace(BASE, ""));
log("--- consoleErrors ---", JSON.stringify(consoleErrors, null, 1));
log("--- pageErrors ---", JSON.stringify(pageErrors, null, 1));
log("--- badResponses ---", JSON.stringify(badResponses, null, 1));
await context.storageState({ path: path.join(OUT, "storage.json") });
await browser.close();
