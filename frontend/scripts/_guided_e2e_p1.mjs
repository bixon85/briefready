// Guided redesign verification — phase 1: sign in -> Home -> Describe -> Analyze -> Step 2.
// Local synthetic data only. Run: node scripts/_guided_e2e_p1.mjs
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const BASE = process.env.GUIDED_BASE || "http://localhost:3100";
const OUT = process.env.GUIDED_OUT || path.join(os.tmpdir(), "opencode", "guided_verify");
fs.mkdirSync(OUT, { recursive: true });

const BRIEF = [
  "I want to build a local community tool library called \"Harbor Tool Share\".",
  "Members can browse tools by category, reserve a tool for a pickup date, and staff can record a pickup and a return.",
  "Each member has a name, email and phone number, and each tool has a name, category, condition and availability status.",
  "Staff should be able to add tools and mark a tool as under repair.",
  "Only staff can approve reservations, and members should get an email reminder one day before pickup.",
  "Members must never see other members' phone numbers.",
  "Payment is not needed because borrowing is free. The app should show a simple summary of overdue returns.",
  "Do not include a public social feed.",
].join(" ");

const browser = await chromium.launch({ headless: true, executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();

const consoleErrors = [];
const pageErrors = [];
const badResponses = [];
page.on("console", (msg) => {
  if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 300));
});
page.on("pageerror", (err) => pageErrors.push(String(err).slice(0, 400)));
page.on("response", (res) => {
  const status = res.status();
  if (status >= 400) badResponses.push(`${status} ${res.request().method()} ${res.url().replace(BASE, "")}`);
});

const shot = async (name, fullPage = false) => {
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage });
  console.log(`shot ${name}`);
};

const step = async (label) => console.log(`\n== ${label} ==  at ${page.url().replace(BASE, "")}`);

await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.getByRole("heading", { name: "Sign in to BriefReady" }).waitFor({ timeout: 30000 });
await shot("00-signin");
await page.getByTestId("demo-owner").click();
await step("home");
await page.getByRole("heading", { name: /Welcome back, Demo/i }).waitFor({ timeout: 30000 });
await page.getByTestId("new-project").first().waitFor({ timeout: 30000 });
await shot("01-home");
console.log("home body:", (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 260));

await page.getByTestId("new-project").first().click();
await step("step1");
await page.getByRole("heading", { name: "What would you like to build?" }).waitFor({ timeout: 20000 });
await shot("02-step1-describe");
await page.locator("textarea#idea-description, textarea").first().fill(BRIEF);
await page.getByRole("button", { name: /analyze my idea/i }).click();
await step("waiting for analysis -> step 2");
await page.waitForURL(/project=[^&]+&step=2/, { timeout: 90000 });
await page.getByRole("heading", { name: /Here is what we understood/i }).waitFor({ timeout: 60000 });
await page.waitForTimeout(800);
await shot("03-step2-review");
await shot("03-step2-review-full", true);
console.log("step2 heading:", await page.locator("h1").first().innerText());
console.log("step2 body:", (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 1200));

const projectId = new URL(page.url()).searchParams.get("project");
fs.writeFileSync(path.join(OUT, "state.json"), JSON.stringify({ projectId, base: BASE, out: OUT, brief: BRIEF, stepReached: 2 }, null, 2));

console.log("\n--- consoleErrors ---", JSON.stringify(consoleErrors, null, 1));
console.log("--- pageErrors ---", JSON.stringify(pageErrors, null, 1));
console.log("--- badResponses ---", JSON.stringify(badResponses, null, 1));
console.log("PROJECT_ID=" + projectId);
await context.storageState({ path: path.join(OUT, "storage.json") });
await browser.close();
