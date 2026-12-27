// Guided redesign verification — navigation, Project tools, classic workspace/studio access, workspace admin, help/account menus, responsive widths.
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
page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 260)); });
page.on("pageerror", (err) => pageErrors.push(String(err).slice(0, 400)));
page.on("response", (res) => { if (res.status() >= 400) badResponses.push(`${res.status()} ${res.request().method()} ${res.url().replace(BASE, "")}`); });
const shot = async (name, fullPage = false) => { await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage }); console.log(`shot ${name}`); };
const log = (...a) => console.log(...a);
const results = {};
const section = async (name, fn) => {
  log(`\n=== ${name} ===`);
  try { results[name] = await fn(); log(`RESULT ${name}:`, JSON.stringify(results[name])); }
  catch (err) { results[name] = { error: String(err && err.message || err).slice(0, 400) }; log(`ERROR ${name}:`, results[name].error); try { await shot(`adv-err-${name.replace(/[^a-z0-9]+/gi, "-")}`, true); } catch {} }
};

await page.goto(`${BASE}/?project=${projectId}&step=8`, { waitUntil: "domcontentloaded" });
await page.getByRole("heading", { name: /Your application is ready to review/i }).waitFor({ timeout: 30000 });
await page.waitForTimeout(1800);

await section("shell-and-menus", async () => {
  const out = {};
  const mainNav = page.getByRole("navigation", { name: "Main navigation" });
  out.navItems = await mainNav.getByRole("button").allInnerTexts();
  out.hasStudioInMainNav = (await mainNav.innerText()).includes("Studio");
  await page.getByRole("button", { name: /^Help$/ }).click();
  const help = page.getByRole("dialog", { name: "How BriefReady works" });
  await help.waitFor({ timeout: 5000 });
  out.helpSteps = (await help.locator("ol li").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
  await shot("32-help-modal");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  out.helpClosed = await page.getByRole("dialog", { name: "How BriefReady works" }).count() === 0;
  await page.getByRole("button", { name: /^Account menu for / }).click();
  const acct = page.getByRole("menu", { name: "Account menu" });
  await acct.waitFor({ timeout: 5000 });
  out.accountMenu = (await acct.innerText()).replace(/\s+/g, " ").slice(0, 300);
  await shot("33-account-menu");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  return out;
});

await section("projects-view", async () => {
  const out = {};
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Projects" }).click();
  await page.waitForURL(/view=projects/, { timeout: 10000 });
  await page.getByRole("heading", { name: "Your projects" }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(1200);
  out.url = page.url().replace(BASE, "");
  out.searchVisible = await page.getByPlaceholder(/Search projects/i).isVisible();
  out.folders = await page.getByRole("tablist", { name: "Project folders" }).getByRole("button").allInnerTexts().catch(() => []);
  out.listText = (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 420);
  await shot("34-projects-view");
  // Search narrows the list using the real API
  await page.getByPlaceholder(/Search projects/i).fill("Harbor");
  await page.waitForTimeout(1800);
  out.searchResult = (await page.locator("main").innerText()).replace(/\s+/g, " ").match(/Harbor[\s\S]{0,160}/)?.[0]?.slice(0, 180) || "(no harbor result)";
  await page.getByPlaceholder(/Search projects/i).fill("");
  await page.waitForTimeout(1200);
  // Open our project (Continue) and verify browser Back returns here
  const card = page.locator("main li").filter({ hasText: /Harbor Tool Share/ }).first();
  await card.getByRole("button", { name: /Continue|Open/i }).first().click();
  await page.waitForURL(new RegExp(`project=${projectId}`), { timeout: 15000 });
  await page.waitForTimeout(1800);
  out.openedUrl = page.url().replace(BASE, "");
  out.openedStep = new URL(page.url()).searchParams.get("step");
  await page.goBack();
  await page.waitForURL(/view=projects/, { timeout: 10000 });
  out.backToProjects = true;
  await page.goForward();
  await page.waitForURL(new RegExp(`project=${projectId}`), { timeout: 10000 });
  await page.waitForTimeout(1200);
  out.forwardStep = new URL(page.url()).searchParams.get("step");
  return out;
});

await section("project-tools-menu", async () => {
  const out = { tools: {} };
  // Make sure we're on the project step URL
  if (!page.url().includes(`project=${projectId}`)) await page.goto(`${BASE}/?project=${projectId}&step=8`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
  await page.getByTestId("project-more").click();
  const menu = page.getByRole("menu", { name: "Project tools" });
  await menu.waitFor({ timeout: 5000 });
  out.menuLabels = (await menu.innerText()).replace(/\s+/g, " ").slice(0, 420);
  await shot("35-project-tools-menu");
  const items = [
    ["Findings & risk details", "findings", /Findings|risk|analysis|requirements/i],
    ["Scope history (Living Scope Ledger)", "scope-history", /scope|ledger|history|change/i],
    ["Versions & history", "versions", /version|snapshot|history/i],
    ["Export center", "exports", /export|download|ZIP|brief/i],
    ["Team & access", "team", /team|member|access|invite/i],
  ];
  for (const [label, key] of items) {
    if (!(await menu.isVisible().catch(() => false))) { await page.getByTestId("project-more").click(); await menu.waitFor({ timeout: 5000 }); }
    const item = menu.getByRole("menuitem", { name: new RegExp("^" + label.replace(/[()&]/g, "\\$&")) }).first();
    if (!(await item.count())) { out.tools[key] = { missing: true }; continue; }
    await item.click();
    await page.waitForURL(new RegExp(`tool=${key}`), { timeout: 10000 });
    await page.waitForTimeout(2200);
    const body = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    out.tools[key] = { url: page.url().replace(BASE, ""), bodyLen: body.length, excerpt: body.slice(0, 150) };
    await shot(`36-tool-${key}`);
    if (key === "findings" || key === "exports") await shot(`36-tool-${key}-full`, true);
    await page.getByRole("button", { name: /Back to guided step/i }).click();
    await page.waitForURL(/step=\d+/, { timeout: 10000 });
    await page.waitForTimeout(1200);
    await page.getByTestId("project-more").click();
    await menu.waitFor({ timeout: 5000 });
  }
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(300);
  const state2 = JSON.parse(fs.readFileSync(path.join(OUT, "state.json"), "utf8"));
  out.stepAfterBackToGuidedStep = new URL(page.url()).searchParams.get("step");
  out.rememberedStep = state2.stepReached;
  return out;
});

await section("classic-workspace-and-studio", async () => {
  const out = {};
  await page.keyboard.press("Escape").catch(() => {});
  await page.goto(`${BASE}/advanced?project=${projectId}&tab=scope&findings=radar`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(6000);
  out.advancedTitle = await page.title();
  const advBody = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  out.advancedExcerpt = advBody.slice(0, 260);
  out.advancedHasProject = advBody.includes("Harbor Tool Share");
  out.advancedDeepLink = { mentionsScope: /scope/i.test(advBody), mentionsFindings: /findings|risk radar|radar/i.test(advBody) };
  await shot("37-advanced-workspace", true);
  await page.goto(`${BASE}/advanced?project=${projectId}&tab=requirements&findings=questions`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(5000);
  out.advancedQuestionsExcerpt = (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 220);
  await shot("38-advanced-questions");
  await page.goto(`${BASE}/studio?project=${projectId}&tab=plan`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(6000);
  out.studioTitle = await page.title();
  const studioBody = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  out.studioExcerpt = studioBody.slice(0, 260);
  await shot("39-classic-studio", true);
  return out;
});

await section("workspace-admin", async () => {
  const out = { tabs: {} };
  await page.goto(`${BASE}/?view=workspace`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Workspace overview" }).waitFor({ timeout: 20000 });
  await page.waitForTimeout(2500);
  const nav = page.getByRole("navigation", { name: "Workspace sections" });
  const tabButtons = nav.getByRole("button");
  out.tabLabels = await tabButtons.allInnerTexts();
  const total = await tabButtons.count();
  for (let i = 0; i < total; i++) {
    const label = (await tabButtons.nth(i).innerText()).replace(/\s+/g, " ").trim();
    await tabButtons.nth(i).click();
    await page.waitForTimeout(2200);
    const body = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    out.tabs[label] = { bodyLen: body.length, excerpt: body.slice(0, 170) };
    if (i < 2) await shot(`40-workspace-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`);
  }
  return out;
});

await section("responsive", async () => {
  const out = {};
  const pages = [
    ["home", `${BASE}/`],
    ["projects", `${BASE}/?view=projects`],
    ["step4", `${BASE}/?project=${projectId}&step=4`],
    ["step8", `${BASE}/?project=${projectId}&step=8`],
    ["workspace", `${BASE}/?view=workspace`],
  ];
  const widths = [360, 390, 768, 1024, 1440];
  for (const [name, url] of pages) {
    out[name] = {};
    for (const w of widths) {
      await page.setViewportSize({ width: w, height: w <= 390 ? 780 : w <= 768 ? 1024 : 900 });
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(w === 1440 ? 1800 : 2200);
      const m = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        dialogs: document.querySelectorAll('[role="dialog"]').length,
      }));
      out[name][w] = m;
      if (w === 360 && (name === "home" || name === "step8")) await shot(`41-mobile-360-${name}`, true);
      if (w === 768 && name === "step8") await shot(`42-tablet-768-step8`, true);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  return out;
});

await section("signout-signin", async () => {
  const out = {};
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2000);
  await page.getByRole("button", { name: /^Account menu for / }).click();
  await page.getByTestId("logout").click();
  await page.getByRole("heading", { name: "Sign in to BriefReady" }).waitFor({ timeout: 15000 });
  out.signedOut = true;
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Sign in to BriefReady" }).waitFor({ timeout: 15000 });
  out.stillSignedOutAfterReload = true;
  await page.getByTestId("demo-owner").click();
  await page.getByRole("heading", { name: /Welcome back, Demo/i }).waitFor({ timeout: 30000 });
  out.signedBackIn = true;
  return out;
});

log("\n--- consoleErrors ---", JSON.stringify(consoleErrors, null, 1));
log("--- pageErrors ---", JSON.stringify(pageErrors, null, 1));
log("--- badResponses ---", JSON.stringify(badResponses, null, 1));
fs.writeFileSync(path.join(OUT, "advanced-results.json"), JSON.stringify({ results, consoleErrors, pageErrors, badResponses }, null, 2));
await browser.close();
