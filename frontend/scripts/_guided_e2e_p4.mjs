// Guided redesign verification — phase 4: Step 6 plan + seven prompt groups -> approve plan -> Step 7.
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

await page.goto(`${BASE}/?project=${projectId}&step=6`, { waitUntil: "domcontentloaded" });
await page.getByRole("heading", { name: /Your development plan/i }).waitFor({ timeout: 30000 });
await page.waitForTimeout(2000);
log("dialogs on load:", await page.getByRole("dialog").count());
await shot("12-step6-plan-before");

// Generate prompts if not already present
const genEmpty = page.getByRole("button", { name: /^Generate seven developer instructions$/i });
if (await genEmpty.count()) {
  log("clicking Generate seven developer instructions");
  await genEmpty.first().click();
  await page.getByText(/Seven developer instructions generated/i).first().waitFor({ timeout: 60000 }).catch(async () => {
    log("no success notice yet; body:", (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 500));
  });
  await page.waitForTimeout(2000);
}
const groupCards = await page.locator("main").getByText(/^7\.\s/).count().catch(() => 0);
const bodyNow = (await page.locator("main").innerText()).replace(/\s+/g, " ");
log("groups visible (text '7. '):", groupCards, "| 'Seven developer instructions'? ", /seven developer instructions/i.test(bodyNow));
await shot("13-step6-prompts", true);

// Approve development plan
const approveBtn = page.getByRole("button", { name: /^Approve development plan$/i });
log("Approve development plan visible:", await approveBtn.isVisible().catch(() => false), "disabled:", await approveBtn.isDisabled().catch(() => true));
if (await approveBtn.count() && !(await approveBtn.isDisabled().catch(() => true))) {
  await approveBtn.scrollIntoViewIfNeeded().catch(() => {});
  await approveBtn.click();
  await page.getByText("Approve the development plan?").first().waitFor({ timeout: 5000 });
  await page.waitForTimeout(300);
  await shot("14-step6-approve-plan-modal");
  const confirmPlan = page.getByRole("button", { name: /^Approve plan & \d+ group/i });
  log("confirm plan button:", (await confirmPlan.innerText()).replace(/\s+/g, " "), "disabled:", await confirmPlan.isDisabled());
  await confirmPlan.click();
  await page.getByText("Development plan approved").first().waitFor({ timeout: 90000 });
  await page.waitForTimeout(1500);
  log("plan approved; body excerpt:", (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 380));
  await shot("15-step6-plan-approved", true);
}

const cont = page.getByRole("button", { name: /Continue to build application/i });
await cont.scrollIntoViewIfNeeded().catch(() => {});
log("Continue to build application visible:", await cont.isVisible().catch(() => false), "disabled:", await cont.isDisabled().catch(() => true));
if (!(await cont.isDisabled().catch(() => true))) {
  await cont.click();
  await page.waitForFunction(() => new URL(location.href).searchParams.get("step") === "7", null, { timeout: 20000 });
  await page.waitForTimeout(3000);
  await shot("16-step7-build-before");
  log("step7 heading:", await page.locator("h1").first().innerText());
  log("step7 body:", (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 800));
  log("dialogs on step 7 load:", await page.getByRole("dialog").count());
  state.stepReached = 7;
  fs.writeFileSync(path.join(OUT, "state.json"), JSON.stringify(state, null, 2));
}

log("\nFINAL URL:", page.url().replace(BASE, ""));
log("--- consoleErrors ---", JSON.stringify(consoleErrors, null, 1));
log("--- pageErrors ---", JSON.stringify(pageErrors, null, 1));
log("--- badResponses ---", JSON.stringify(badResponses, null, 1));
await context.storageState({ path: path.join(OUT, "storage.json") });
await browser.close();
