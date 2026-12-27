// Guided redesign verification — phase 2: Step 2 -> Step 3 (answer questions) -> Step 4 reached.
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

await page.goto(`${BASE}/?project=${projectId}&step=2`, { waitUntil: "domcontentloaded" });
await page.getByRole("heading", { name: /Here is what we understood/i }).waitFor({ timeout: 30000 });
console.log("step2 heading visible");

// Continue to questions
await page.getByRole("button", { name: /Continue to questions/i }).click();
await page.waitForFunction(() => new URL(location.href).searchParams.get("step") === "3", null, { timeout: 20000 });
await page.waitForTimeout(1200);
console.log("on step 3:", page.url().replace(BASE, ""));

let answered = 0;
let firstScreenshot = false;
for (let i = 0; i < 30; i++) {
  if (stepOf() === "4") break;
  // Wait for loading state to disappear.
  for (let w = 0; w < 40; w++) {
    const loading = await page.getByText("Loading the open questions.").count();
    const bodyLen = (await page.locator("main").innerText()).length;
    if (!loading && bodyLen > 50) break;
    await page.waitForTimeout(400);
  }
  await page.waitForTimeout(450);
  if (stepOf() === "4") break;

  const mainText = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  const header = await page.locator("main header, h1").first().innerText().catch(() => "");
  console.log(`\n--- iter ${i} url=${page.url().replace(BASE, "")} header="${header.replace(/\s+/g, " ").slice(0, 110)}"`);

  if (!firstScreenshot) {
    await shot("04-step3-question");
    firstScreenshot = true;
  }

  // Already answered state? If "Continue to confirm scope" footer is visible, click it.
  const reviewScope = page.getByRole("button", { name: /^(Review scope|Continue to confirm scope|Next question|Save changes)$/ });
  const primary = reviewScope.first();
  const count = await reviewScope.count();
  if (count === 0) {
    console.log("no primary question/finish button found; body:", mainText.slice(0, 700));
    break;
  }
  const label = (await primary.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
  console.log("primary label:", label);

  if (label === "Continue to confirm scope") {
    await primary.click();
    await page.waitForFunction(() => new URL(location.href).searchParams.get("step") === "4", null, { timeout: 20000 });
    break;
  }

  // Choose an option if nothing selected yet (fieldset enabled and no checked input).
  const fieldset = page.locator("main fieldset").first();
  const hasFieldset = (await fieldset.count()) > 0;
  let needsChoice = false;
  if (hasFieldset) {
    const disabledFs = await fieldset.isDisabled().catch(() => false);
    const checkedCount = await fieldset.locator("input:checked").count();
    needsChoice = !disabledFs && checkedCount === 0;
  }
  if (needsChoice) {
    const labels = fieldset.locator("label");
    const n = await labels.count();
    let chosen = false;
    for (let k = 0; k < n; k++) {
      const txt = ((await labels.nth(k).innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
      if (/^other\b/i.test(txt)) continue;
      const input = labels.nth(k).locator("input").first();
      const type = await input.getAttribute("type");
      const isDisabled = await input.isDisabled().catch(() => true);
      if (isDisabled) continue;
      await labels.nth(k).click();
      chosen = true;
      console.log(`  chose option (${type}): ${txt.slice(0, 90)}`);
      if (type === "radio") break;
      // for multi-select, choose at most 2
      if (k >= 1 && (await fieldset.locator("input:checked").count()) >= 2) break;
    }
    if (!chosen) console.log("  WARNING: no option could be chosen; labels:", n);
    await page.waitForTimeout(200);
  } else if (hasFieldset) {
    console.log("  fieldset already has a checked answer or is disabled");
  }

  // If OTHER was chosen (e.g., only option), fill textarea.
  const other = page.locator("main textarea[id^='other-']");
  if ((await other.count()) > 0 && (await other.first().isVisible().catch(() => false))) {
    const val = await other.first().inputValue();
    if (!val.trim()) await other.first().fill("Use the simplest option that works for the whole team.");
  }

  // Click primary; if disabled, skip the question.
  const isDisabled = await primary.isDisabled().catch(() => true);
  if (isDisabled) {
    const skip = page.getByRole("button", { name: /Skip for now/i }).first();
    if ((await skip.count()) > 0 && !(await skip.isDisabled().catch(() => true))) {
      console.log("  primary disabled -> Skip for now");
      await skip.click();
      answered++;
      await page.waitForTimeout(900);
      continue;
    }
    console.log("  primary disabled and no skip; reason:", (await page.locator("#next-reason").innerText().catch(() => "")).slice(0, 200));
    break;
  }
  await primary.click();
  answered++;
  await page.waitForTimeout(1300);
  if (stepOf() === "4") break;
}

console.log(`\nanswered/skipped ${answered} question actions; final step=${stepOf()}`);
if (stepOf() !== "4") {
  console.log("NOT AT STEP 4. URL:", page.url());
  console.log("BODY:", (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 1500));
  await shot("04-step3-stuck", true);
} else {
  await page.getByRole("heading", { level: 1 }).first().waitFor({ timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2000);
  await shot("05-step4-scope");
  await shot("05-step4-scope-full", true);
  console.log("step4 heading:", await page.locator("h1").first().innerText());
  console.log("step4 body:", (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 900));
  state.stepReached = 4;
  fs.writeFileSync(path.join(OUT, "state.json"), JSON.stringify(state, null, 2));
}

console.log("\n--- consoleErrors ---", JSON.stringify(consoleErrors, null, 1));
console.log("--- pageErrors ---", JSON.stringify(pageErrors, null, 1));
console.log("--- badResponses ---", JSON.stringify(badResponses, null, 1));
await context.storageState({ path: path.join(OUT, "storage.json") });
await browser.close();
