// Guided redesign verification — phase 6b: file version diff + restore in Step 8.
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
const consoleErrors = [], pageErrors = [], badResponses = [];
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text().slice(0, 250)); });
page.on("pageerror", (e) => pageErrors.push(String(e).slice(0, 300)));
page.on("response", (r) => { if (r.status() >= 400) badResponses.push(`${r.status()} ${r.request().method()} ${r.url().replace(BASE, "")}`); });
const shot = async (name, fullPage = false) => { await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage }); console.log(`shot ${name}`); };

await page.goto(`${BASE}/?project=${projectId}&step=8`, { waitUntil: "domcontentloaded" });
await page.getByRole("heading", { name: /Your application is ready to review/i }).waitFor({ timeout: 30000 });
await page.waitForTimeout(2500);

const filesSection = page.locator("section").filter({ hasText: /Generated files/i }).first();
const heading = (await filesSection.innerText()).match(/Generated files[\s\S]{0,160}/)?.[0]?.replace(/\s+/g, " ") || "";
console.log("files section heading:", heading);
await filesSection.scrollIntoViewIfNeeded();
await page.waitForTimeout(500);

// Wait for the README editor to load
const editor = filesSection.locator("textarea").first();
await editor.waitFor({ timeout: 20000 });
const beforeText = (await filesSection.innerText()).replace(/\s+/g, " ");
console.log("before:", beforeText.match(/README\.md · Markdown · current v\d+[^·]*· [^·]+· updated [^A-Z]*/i)?.[0] || beforeText.match(/current v\d+/i)?.[0]);
const versionButtons = filesSection.locator("button").filter({ hasText: /^v\d+\s*·/ });
console.log("version buttons:", await versionButtons.allInnerTexts());

// Click the oldest version (v1) to compare with current.
const v1 = versionButtons.filter({ hasText: /^v1\s*·/ }).first();
if (!(await v1.count())) throw new Error("v1 version button not found");
await v1.click();
const restoreBtn = filesSection.getByRole("button", { name: /^Restore v\d+$/i });
await restoreBtn.waitFor({ timeout: 15000 });
const diffText = (await filesSection.innerText()).replace(/\s+/g, " ");
console.log("diff visible:", /Version v1|Comparing|Restore v1/i.test(diffText), "| restore label:", await restoreBtn.innerText());
await shot("27-step8-file-version-diff");
await restoreBtn.click();
await filesSection.getByText(/Restored .* from v\d+ as a new version/i).first().waitFor({ timeout: 25000 });
await page.waitForTimeout(1500);
const afterText = (await filesSection.innerText()).replace(/\s+/g, " ");
console.log("after:", {
  current: afterText.match(/current v\d+/i)?.[0],
  history: afterText.match(/Version history \(\d+\)/i)?.[0],
  notice: afterText.match(/Restored [^.]{0,140}\./i)?.[0],
  versionButtons: await versionButtons.allInnerTexts(),
});
await shot("28-step8-file-restored", true);

// Open the newest/current file content to confirm v1 content is back (marker removed)
const currentText = await editor.inputValue();
console.log("restored editor has marker:", currentText.includes("guided verification edit"), "| length:", currentText.length);

console.log("consoleErrors:", JSON.stringify(consoleErrors));
console.log("pageErrors:", JSON.stringify(pageErrors));
console.log("badResponses:", JSON.stringify(badResponses));
await browser.close();
