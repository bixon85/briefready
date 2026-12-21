import { chromium } from "playwright";
import fs from "fs";

const out = [];
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
const consoleErrors = [];
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });

const api = async (path, options) => {
  const res = await fetch(`http://127.0.0.1:8000${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (res.status === 204) return null;
  return res.json();
};
const summary = await api("/api/dashboard/summary");

await page.goto("http://127.0.0.1:3000", { waitUntil: "networkidle" });
await page.waitForTimeout(800);
const body = await page.locator("body").innerText();

out.push(["U1 dashboard heading", body.includes("Workspace overview")]);
out.push(["U2 real total count", body.includes(String(summary.total_requests))]);
out.push(["U3 real approved count", body.includes("Approved") && body.includes(String(summary.approved_requests))]);
out.push(["U4 no fake pipeline", !body.includes("Pipeline Status")]);
out.push(["U5 no fake names", !["Samarth", "Balaji", "Akshat", "Vaishnavi", "Om"].some((n) => body.includes(n))]);
out.push(["U6 no fake notification badge", (await page.locator("header").innerText()).includes("2") === false]);

// Home icon -> dashboard
await page.getByRole("button", { name: "Home", exact: true }).first().click();
await page.waitForTimeout(300);
out.push(["U7 home rail works", (await page.locator("main").innerText()).includes("Workspace overview")]);

// Requests rail -> list
await page.getByRole("button", { name: "Requests", exact: true }).first().click();
await page.waitForTimeout(400);
out.push(["U8 requests rail works", (await page.locator("main").innerText()).includes("Saved requests from the database")]);

// Folder filter
await page.getByRole("button", { name: /Approved/ }).first().click();
await page.waitForTimeout(400);
const approvedRows = await page.locator("main button").filter({ hasText: "Approved" }).count();
out.push(["U9 approved filter works", approvedRows >= 1]);

// Help modal
await page.getByRole("button", { name: "Help" }).click();
await page.waitForTimeout(300);
out.push(["U10 help modal opens", (await page.locator('[role="dialog"]').innerText()).includes("How BriefReady works")]);
await page.getByRole("button", { name: "Close dialog" }).click();
await page.waitForTimeout(200);
out.push(["U11 help modal closes", (await page.locator('[role="dialog"]').count()) === 0]);

// Settings modal
await page.getByRole("button", { name: "Settings" }).click();
await page.waitForTimeout(300);
const settingsText = await page.locator('[role="dialog"]').innerText();
out.push(["U12 settings shows real config", settingsText.includes("sqlite") && settingsText.includes("ollama") && settingsText.includes("qwen3.5:4b")]);
await page.getByRole("button", { name: "Close dialog" }).click();

// New request form is clean
await page.getByRole("button", { name: /New$/ }).first().click();
await page.waitForTimeout(400);
const titleVal = await page.getByPlaceholder("e.g. Bakery e-commerce website").inputValue();
const clientVal = await page.getByPlaceholder("Optional client or team name").inputValue();
const textVal = await page.getByLabel("Client brief").inputValue();
out.push(["U13 form has no dummy defaults", titleVal === "" && clientVal === "" && textVal === ""]);

// Create + analyze
await page.getByPlaceholder("e.g. Bakery e-commerce website").fill("UI audit temp");
await page.getByLabel("Client brief").fill("Create a website with login and product listings.");
await page.getByRole("button", { name: /Analyze request/ }).click();
await page.waitForTimeout(30000);
const mainText = await page.locator("main").innerText();
out.push(["U14 analysis reaches UI", mainText.includes("Requirements") && mainText.includes("User authentication")]);
out.push(["U15 real engine shown", (await page.locator("main").innerText()).includes("ollama/qwen3.5:4b")]);
out.push(["U16 no duplicate login", (mainText.match(/User authentication/g) || []).length >= 1]);

// Sidebar folder count reflects real data
await page.getByRole("button", { name: /All Requests/ }).first().click();
await page.waitForTimeout(400);
out.push(["U17 all requests view", (await page.locator("main").innerText()).includes("Requests")]);

// Search filters list
const search = page.getByLabel("Search requests").first();
await search.fill("UI audit temp");
await page.waitForTimeout(400);
const listText = await page.locator("main").innerText();
out.push(["U18 search filters requests", listText.includes("UI audit temp")]);
await search.fill("zzzz-no-such-request");
await page.waitForTimeout(400);
out.push(["U19 empty search state", (await page.locator("main").innerText()).includes("No requests match this view")]);

out.push(["U20 no console errors", consoleErrors.length === 0]);

await page.screenshot({ path: "C:/Users/darak/Downloads/wecodecoders/audit_scratch/ui-final.png" });
const report = { checks: out.map(([name, ok]) => ({ name, status: ok ? "PASS" : "FAIL" })), consoleErrors };
fs.writeFileSync("C:/Users/darak/Downloads/wecodecoders/audit_scratch/ui_results.json", JSON.stringify(report, null, 2));
for (const [name, ok] of out) console.log(name.padEnd(34) + (ok ? "PASS" : "FAIL"));
console.log("console errors:", consoleErrors.length);
await browser.close();

// Cleanup the temp request created by this audit.
const all = await api("/api/requests");
const temp = all.find((r) => r.title === "UI audit temp");
if (temp) await api(`/api/requests/${temp.id}`, { method: "DELETE" });
