import { chromium } from "playwright";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
const OUT = path.join(os.tmpdir(), "opencode", "guided_verify");
const fullDir = path.join(OUT, "full");
const fullState = JSON.parse(fs.readFileSync(path.join(fullDir, "full-state.json"), "utf8"));
const BASE = fullState.base || "http://localhost:3100";
const pid = fullState.projectId;
const browser = await chromium.launch({ headless: true, executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: path.join(fullDir, "storage.json") });
const page = await context.newPage();
const res = {};
const errors = []; const bad = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
page.on("response", (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url().replace(BASE, "")}`); });

// 1) Step 2: expand "View original words" on the first requirement card and inspect the highlighted quote.
await page.goto(`${BASE}/?project=${pid}&step=2`, { waitUntil: "domcontentloaded" });
await page.getByRole("heading", { name: /Here is what we understood/i }).waitFor({ timeout: 30000 });
await page.waitForTimeout(2000);
const viewWords = page.getByRole("button", { name: /View original words/i }).first();
res.viewWordsButton = await viewWords.count();
if (await viewWords.count()) {
  await viewWords.scrollIntoViewIfNeeded();
  await viewWords.click();
  await page.waitForTimeout(500);
  const main = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  res.quote = {
    offsetMention: main.match(/(?:characters?|offset)[^.]{0,90}/i)?.[0] || "",
    excerptAroundFirst: main.match(/Original words[^]{0,180}/i)?.[0] || "",
    markCount: await page.locator("main mark").count(),
    highlightClassCount: await page.locator("main [class*='amber'], main [class*='highlight']").count(),
  };
  await page.screenshot({ path: path.join(fullDir, "s2-quote-highlight.png"), fullPage: false });
}

// 2) Help modal keyboard: focus Help, Enter to open, focus inside dialog, Escape closes and returns focus.
await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
await page.getByRole("heading", { name: /Welcome back, Demo/i }).waitFor({ timeout: 30000 });
await page.waitForTimeout(1200);
const helpBtn = page.getByRole("button", { name: /^Help$/ }).first();
await helpBtn.focus();
res.focusOnHelp = await page.evaluate(() => (document.activeElement?.textContent || "").trim().slice(0, 40));
await page.keyboard.press("Enter");
const dialog = page.getByRole("dialog", { name: "How BriefReady works" });
await dialog.waitFor({ timeout: 5000 });
res.dialogOpenedByKeyboard = true;
res.focusInsideDialog = await page.evaluate(() => Boolean(document.activeElement?.closest("[role='dialog']")));
res.focusTagInDialog = await page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName}:${(a.textContent || "").trim().slice(0, 40)}` : ""; });
await page.keyboard.press("Escape");
await page.waitForTimeout(400);
res.dialogClosedByEscape = (await page.getByRole("dialog", { name: "How BriefReady works" }).count()) === 0;
res.focusAfterClose = await page.evaluate(() => (document.activeElement?.textContent || "").trim().slice(0, 40));

// 3) Keyboard tab order on Home (first 12 stops) + visible focus ring on first stop.
await page.keyboard.press("Tab");
const stops = [];
for (let i = 0; i < 12; i++) {
  stops.push(await page.evaluate(() => {
    const a = document.activeElement;
    if (!a) return "";
    const label = (a.getAttribute("aria-label") || a.textContent || a.getAttribute("placeholder") || "").trim().replace(/\s+/g, " ").slice(0, 42);
    return `${a.tagName.toLowerCase()}${a.getAttribute("data-testid") ? "#" + a.getAttribute("data-testid") : ""}:${label}`;
  }));
  await page.keyboard.press("Tab");
}
res.homeTabStops = stops;

// 4) Projects: reopen the fresh garden project from the real Projects list (dropdown -> Projects).
await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Projects" }).click();
await page.getByRole("heading", { name: "Your projects" }).waitFor({ timeout: 15000 });
await page.waitForTimeout(1600);
const gardenCard = page.locator("main li").filter({ hasText: /Riverbend Garden Plots/ }).first();
res.projectsCardFound = (await gardenCard.count()) > 0;
res.projectsCardText = res.projectsCardFound ? (await gardenCard.innerText()).replace(/\s+/g, " ").slice(0, 190) : "";
if (res.projectsCardFound) {
  await gardenCard.getByRole("button", { name: /Continue/i }).first().click();
  await page.waitForURL(new RegExp(`project=${pid}`), { timeout: 15000 });
  await page.waitForTimeout(2200);
  res.reopened = { url: page.url().replace(BASE, ""), heading: await page.locator("h1").first().innerText(), dialogs: await page.getByRole("dialog").count() };
  await page.screenshot({ path: path.join(fullDir, "s8-reopened-from-projects.png"), fullPage: false });
}

console.log(JSON.stringify({ res, errors, bad }, null, 2));
fs.writeFileSync(path.join(fullDir, "extras-results.json"), JSON.stringify({ res, errors, bad }, null, 2));
await browser.close();
