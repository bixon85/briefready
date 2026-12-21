import { chromium } from "playwright";
import fs from "fs";
import path from "path";

const ROOT = "C:/Users/darak/Downloads/wecodecoders";
const API = "http://127.0.0.1:8000/api";
const results = [];
const consoleErrors = [];
const failedRequests = [];

const record = (name, ok, detail = "") => {
  results.push({ name, status: ok ? "PASS" : "FAIL", detail });
  console.log(`${name.padEnd(46)} ${ok ? "PASS" : "FAIL"} ${detail}`);
};

async function apiCall(pathname, options = {}) {
  const res = await fetch(`${API}${pathname}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (res.status === 204) return null;
  return res.json();
}

async function createAndAnalyze(title, text, approve = false) {
  const created = await apiCall("/requests", {
    method: "POST",
    body: JSON.stringify({ title, client_name: "Audit Client", text }),
  });
  await apiCall(`/requests/${created.id}/analyze`, { method: "POST" });
  if (approve) await apiCall(`/requests/${created.id}/approve`, { method: "POST" });
  return created;
}

const createdIds = [];
const reqA = await createAndAnalyze(
  "Audit Alpha",
  "Build a modern e-commerce website quickly, with product listings and online payment."
);
createdIds.push(reqA.id);
const reqB = await createAndAnalyze(
  "Audit Beta",
  "We need delivery in 15 days. Later in the chat: actually delivery in 30 days."
);
createdIds.push(reqB.id);
const reqC = await createAndAnalyze("Audit Gamma", "Create a website with login and product listings.", true);
createdIds.push(reqC.id);

const summary = await apiCall("/dashboard/summary");

const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  permissions: ["clipboard-read", "clipboard-write"],
});
const page = await context.newPage();
page.on("console", (m) => {
  if (m.type() === "error") consoleErrors.push(m.text());
});
page.on("response", (res) => {
  if (res.status() >= 400) failedRequests.push(`${res.status()} ${res.url()}`);
});

const sidebar = () => page.locator("aside").filter({ hasText: "Folders" });
const searchInput = () => page.locator('header input[aria-label="Search requests"]');

await page.goto("http://127.0.0.1:3000", { waitUntil: "networkidle" });
await page.waitForTimeout(900);
const homeText = await page.locator("body").innerText();
record("S1 home dashboard loads", homeText.includes("Workspace overview"));
record("S2 dashboard total matches DB", homeText.includes(String(summary.total_requests)), `total=${summary.total_requests}`);
record("S3 dashboard approved matches DB", homeText.includes(String(summary.approved_requests)), `approved=${summary.approved_requests}`);
record("S4 no fake collaborators/pipeline", !["Samarth", "Balaji", "Akshat", "Vaishnavi", "Pipeline Status"].some((x) => homeText.includes(x)));
record("S5 no fake notification badge", !(await page.locator("header").innerText()).match(/\b2\b/));

// Sidebar folder filters
await sidebar().getByRole("button", { name: /^Needs Review\s+\d+$/ }).click();
await page.waitForTimeout(500);
const reviewText = await page.locator("main").innerText();
const reviewRows = await page.locator("main .divide-y > button").count();
record("S6 Needs Review filters real rows", reviewRows === summary.needs_review_requests, `rows=${reviewRows} expected=${summary.needs_review_requests}`);
record("S7 Needs Review view heading", reviewText.includes("Requests"));

await sidebar().getByRole("button", { name: /^Approved\s+\d+$/ }).click();
await page.waitForTimeout(500);
const approvedRows = await page.locator("main .divide-y > button").count();
record("S8 Approved filters real rows", approvedRows === summary.approved_requests, `rows=${approvedRows} expected=${summary.approved_requests}`);

await sidebar().getByRole("button", { name: /^All Requests\s+\d+$/ }).click();
await page.waitForTimeout(500);
const allRows = await page.locator("main .divide-y > button").count();
record("S9 All Requests shows every record", allRows === summary.total_requests, `rows=${allRows} expected=${summary.total_requests}`);

// Request history opens correct record
await sidebar().getByRole("button", { name: /Audit Alpha/ }).first().click();
await page.waitForTimeout(1200);
record("S10 request history opens correct record", (await page.locator("main h1").innerText()).includes("Audit Alpha"));
record("S11 real engine shown", (await page.locator("main").innerText()).includes("ollama/qwen3.5:4b"));

// Help and Settings dialogs
await page.getByRole("button", { name: "Help" }).click();
await page.waitForTimeout(300);
const helpText = await page.locator('[role="dialog"]').innerText();
record("S12 Help dialog has required content", ["How to", "Statuses", "Known limits"].every((x) => helpText.includes(x)) || helpText.includes("How BriefReady works"));
await page.keyboard.press("Escape");
await page.waitForTimeout(200);
record("S13 Escape closes dialog", (await page.locator('[role="dialog"]').count()) === 0);

await page.getByRole("button", { name: "Settings" }).click();
await page.waitForTimeout(300);
const settingsText = await page.locator('[role="dialog"]').innerText();
record("S14 Settings shows real runtime config", settingsText.includes("sqlite") && settingsText.includes("ollama") && settingsText.includes("qwen3.5:4b"));
await page.getByRole("button", { name: "Close dialog" }).click();
await page.waitForTimeout(200);
record("S15 Close button closes dialog", (await page.locator('[role="dialog"]').count()) === 0);

// Tabs + evidence
await page.getByRole("button", { name: "Client Brief" }).click();
await page.waitForTimeout(400);
record("W1 source tab highlights evidence", (await page.locator("mark").count()) > 0);
await page.locator("main").getByRole("button", { name: /^Requirements\d+$/ }).click();
await page.waitForTimeout(400);
const reqCardCount = await page.locator("main button").filter({ hasText: "Confirmed" }).count();
record("W2 requirements tab shows cards", reqCardCount > 0, `cards=${reqCardCount}`);
await page.locator("main button").filter({ hasText: "Confirmed" }).first().click();
await page.waitForTimeout(500);
record("W3 selecting requirement opens source highlight", (await page.locator("mark.ring-2").count()) > 0);

// Findings tabs
await page.getByRole("button", { name: /Risk Radar/ }).click();
await page.waitForTimeout(300);
record("W4 Risk Radar renders", (await page.locator("aside").last().innerText()).includes("Scope confidence"));

// Switch to Beta for conflict content
await sidebar().getByRole("button", { name: /Audit Beta/ }).first().click();
await page.waitForTimeout(1200);
await page.getByRole("button", { name: /conflicts/i }).click();
await page.waitForTimeout(400);
const conflictText = (await page.locator("aside").last().innerText()).toLowerCase();
record("W5 Conflicts show both quotes", conflictText.includes("statement 1") && conflictText.includes("statement 2"));
await page.getByRole("button", { name: /dependencies/i }).click();
await page.waitForTimeout(300);
record("W6 Dependencies tab renders", (await page.locator("aside").last().innerText()).length > 20);
await page.getByRole("button", { name: /questions/i }).click();
await page.waitForTimeout(300);
const questionsText = await page.locator("aside").last().innerText();
record("W7 Questions tab has priority groups", /blocking/i.test(questionsText));
await page.getByRole("button", { name: /Copy all questions/ }).click();
await page.waitForTimeout(300);
const clipboard = await page.evaluate(() => navigator.clipboard.readText());
record("W8 Copy all questions copies text", clipboard.includes("BLOCKING") || clipboard.length > 10);
await page.getByRole("button", { name: /comments/i }).click();
await page.waitForTimeout(300);
const commentBox = page.locator('aside').last().locator('input[placeholder="Write something..."]');
await commentBox.fill("Audit comment");
await page.getByRole("button", { name: "Send comment" }).click();
await page.waitForTimeout(500);
const commentText = await page.locator("aside").last().innerText();
record("W9 Comments persist and use real timestamps", commentText.includes("Audit comment") && !commentText.includes("2h ago"));

// Brief edit/save/reload persistence
await page.getByRole("button", { name: "Scope Brief" }).click();
await page.waitForTimeout(700);
const editor = page.locator(".brief-editor .ProseMirror");
await editor.click();
await page.keyboard.press("End");
await page.keyboard.type(" AUDIT-EDIT-1");
await page.waitForTimeout(300);
await page.getByRole("button", { name: /Save edits/ }).click();
await page.waitForTimeout(600);
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(800);
await sidebar().getByRole("button", { name: /Audit Beta/ }).first().click();
await page.waitForTimeout(1000);
await page.getByRole("button", { name: "Scope Brief" }).click();
await page.waitForTimeout(600);
record("W10 brief edit persists after reload", (await page.locator(".brief-editor").innerText()).includes("AUDIT-EDIT-1"));

// Toolbar search dropdown
await searchInput().fill("Audit Alpha");
await page.waitForTimeout(700);
record("T1 search dropdown shows backend result", (await page.locator('[role="listbox"]').count()) === 1 && (await page.locator('[role="listbox"]').innerText()).includes("Audit Alpha"));
await page.keyboard.press("Enter");
await page.waitForTimeout(1200);
record("T2 Enter opens selected search result", (await page.locator("main h1").innerText()).includes("Audit Alpha"));
await searchInput().fill("zzzz-no-such");
await page.waitForTimeout(700);
record("T3 search no-results state", (await page.locator('[role="listbox"]').innerText()).includes("No requests match"));
await page.getByRole("button", { name: "Clear search" }).click();
await page.waitForTimeout(300);
record("T4 clear search works", (await searchInput().inputValue()) === "");

// Topbar menu + questions export
await page.getByRole("button", { name: "Request actions" }).click();
await page.waitForTimeout(300);
const menuText = await page.locator("header").innerText();
record("T5 three-dot menu has real actions", ["Export brief", "Export questions", "Delete request"].every((x) => menuText.includes(x)));
const downloadPromise = page.waitForEvent("download");
await page.getByRole("button", { name: /Export questions/ }).click();
const download = await downloadPromise;
record("T6 export questions downloads file", download.suggestedFilename().endsWith("-questions.md"), download.suggestedFilename());
await page.waitForTimeout(300);

// Findings panel toggle + close
await page.getByRole("button", { name: "Toggle findings panel" }).click();
await page.waitForTimeout(300);
record("T7 findings panel closes", (await page.locator("aside").filter({ hasText: "Findings" }).count()) === 0);
await page.getByRole("button", { name: "Toggle findings panel" }).click();
await page.waitForTimeout(300);
await page.getByRole("button", { name: "Close findings panel" }).click();
await page.waitForTimeout(300);
record("T8 close findings button works", (await page.locator("aside").filter({ hasText: "Findings" }).count()) === 0);

// Rename via sidebar row actions
await page.getByRole("button", { name: "Toggle findings panel" }).click();
await page.waitForTimeout(200);
await page.getByRole("button", { name: "Actions for Audit Beta" }).click();
await page.waitForTimeout(200);
await page.getByRole("button", { name: "Rename", exact: true }).click();
await page.waitForTimeout(300);
const renameInput = page.locator('[role="dialog"] input');
await renameInput.fill("Audit Beta Renamed");
await page.getByRole("button", { name: "Save title" }).click();
await page.waitForTimeout(800);
const renamed = (await apiCall(`/requests/${reqB.id}`)).title === "Audit Beta Renamed";
record("T9 rename persists through backend", renamed && (await sidebar().innerText()).includes("Audit Beta Renamed"));

// New request guard + mobile nav
await page.getByRole("button", { name: /^New$/ }).click();
await page.waitForTimeout(400);
record("T10 New opens blank form", (await page.getByLabel("Client brief").inputValue()) === "" && (await page.getByPlaceholder("e.g. Bakery e-commerce website").inputValue()) === "");

// Delete Alpha through UI
await sidebar().getByRole("button", { name: /Audit Alpha/ }).first().click();
await page.waitForTimeout(1000);
await page.getByRole("button", { name: "Request actions" }).click();
await page.getByRole("button", { name: /Delete request/ }).click();
await page.waitForTimeout(300);
await page.locator('[role="dialog"]').getByRole("button", { name: "Delete request" }).click();
await page.waitForTimeout(900);
const afterDelete = await apiCall("/requests");
record("T11 delete removes only selected request", !afterDelete.some((r) => r.id === reqA.id) && afterDelete.some((r) => r.id === reqB.id));

// Unnamed visible buttons check
const unnamed = await page.evaluate(() =>
  Array.from(document.querySelectorAll("button"))
    .filter((b) => b.offsetParent !== null)
    .filter((b) => !(b.innerText || "").trim() && !b.getAttribute("aria-label") && !b.getAttribute("title"))
    .map((b) => b.outerHTML.slice(0, 120))
);
record("T12 all visible buttons have accessible names", unnamed.length === 0, unnamed.join(" | "));

// Mobile layout
await page.setViewportSize({ width: 390, height: 844 });
await page.goto("http://127.0.0.1:3000", { waitUntil: "networkidle" });
await page.waitForTimeout(800);
const mobileNav = await page.locator("div.md\\:hidden").first().innerText();
record("M1 mobile nav visible", mobileNav.includes("Home") && mobileNav.includes("Requests") && mobileNav.includes("New"));
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
record("M2 no horizontal overflow on mobile", overflow <= 2, `overflow=${overflow}`);
await page.getByRole("button", { name: "Requests", exact: true }).last().click();
await page.waitForTimeout(500);
record("M3 mobile Requests navigation works", (await page.locator("main").innerText()).includes("Saved requests from the database"));
await page.screenshot({ path: path.join(ROOT, "audit_scratch", "complete-mobile.png") });

record("I1 no console errors", consoleErrors.length === 0, consoleErrors.join(" | "));
record("I2 no failed API requests", failedRequests.length === 0, failedRequests.join(" | "));

await browser.close();

// Cleanup test records through the API.
for (const id of createdIds) {
  try {
    await apiCall(`/requests/${id}`, { method: "DELETE" });
  } catch {
    // already deleted via UI
  }
}

const report = {
  generated_at: new Date().toISOString(),
  total: results.length,
  passed: results.filter((r) => r.status === "PASS").length,
  failed: results.filter((r) => r.status === "FAIL").length,
  results,
  consoleErrors,
  failedRequests,
};
fs.writeFileSync(path.join(ROOT, "audit_scratch", "complete_interaction_results.json"), JSON.stringify(report, null, 2));
console.log(`\nTOTAL ${report.passed}/${report.total} passed`);
process.exit(report.failed > 0 ? 1 : 0);
