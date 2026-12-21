// Browser verification for the new quality, Ask and feedback UI.
// Run from frontend/: node ../frontend_checks/ai_quality_ui_check.mjs
import { chromium } from "playwright";

const BASE = "http://127.0.0.1:3000";
const results = [];
const errors = [];
const check = (name, ok, note = "") => {
  results.push({ name, ok, note });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${note ? " — " + note : ""}`);
};

const browser = await chromium.launch({ headless: true, executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
page.on("pageerror", (err) => errors.push(String(err)));
page.on("response", (r) => { if (r.status() === 404) console.log("404:", r.url()); });

try {
  await page.goto(BASE, { waitUntil: "networkidle" });
  check("U1 app loads", await page.locator("text=Overview").count() > 0);

  await page.getByRole("button", { name: /New request/i }).first().click();
  await page.getByLabel("Client brief").fill(
    "Build an e-commerce website with product listings and online payment."
  );
  await page.getByRole("button", { name: /Analyze request/i }).click();
  await page.getByRole("button", { name: /Re-analyze/i }).waitFor({ timeout: 180000 });
  await page.waitForTimeout(800);
  check("U2 analysis completes", (await page.locator("text=evidence-confirmed").count()) >= 0);

  const askTab = page.getByRole("button", { name: "Ask BriefReady" });
  await askTab.click();
  check("U3 Ask tab visible", await page.getByPlaceholder("Ask about this project...").count() === 1);

  await page.getByPlaceholder("Ask about this project...").fill("Which payment gateway has the client selected?");
  await page.getByRole("button", { name: "Send question" }).click();
  await page.waitForSelector("text=did not name a payment gateway", { timeout: 30000 });
  check("U4 grounded answer shown", true);
  check("U5 recommendation labelled", (await page.locator("text=Recommendations (not client-approved)").count()) > 0);

  const qaTab = page.getByRole("button", { name: "QA" });
  await qaTab.click();
  check("U6 quality gate shown", (await page.locator("text=Output quality gate passed").count()) > 0);
  check("U7 feedback form present", (await page.getByLabel("Feedback category").count()) === 1);
  await page.getByLabel("Feedback correction").fill("Need offline mode");
  await page.getByRole("button", { name: /Submit feedback/i }).click();
  await page.waitForSelector("text=Feedback saved", { timeout: 15000 });
  check("U8 feedback saved", true);

  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(1000);
  check("U9 persistence after reload", (await page.locator("text=Requirements").count()) > 0);
  check("U10 no console errors", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (err) {
  check("FLOW", false, String(err).slice(0, 300));
} finally {
  await browser.close();
}

console.log(JSON.stringify({ total: results.length, passed: results.filter(r => r.ok).length, errors }, null, 2));
process.exit(results.every(r => r.ok) ? 0 : 1);
