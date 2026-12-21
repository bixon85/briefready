import { chromium } from "playwright";
import fs from "fs";

const out = [];
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const consoleErrors = [];
const networkUrls = new Set();
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
page.on("request", (r) => networkUrls.add(r.url()));

const text = "Build a modern e-commerce website quickly, with product listings and online payment.";
await page.goto("http://127.0.0.1:3000", { waitUntil: "networkidle" });
await page.getByRole("button", { name: /New$/ }).first().click();
await page.waitForTimeout(400);
out.push(["F1 input screen", await page.getByRole("heading", { name: "New request" }).count() > 0]);

await page.getByRole("textbox", { name: "Client brief" }).fill(text);
const counter = await page.locator("text=/\\d+ \\/ 8000/").first().innerText();
out.push(["F2 char counter", counter.includes("8000")]);

await page.getByRole("button", { name: /Analyze request/ }).click();
await page.waitForTimeout(35000);
out.push(["F3 analysis reached UI", await page.locator("main h1").count() > 0]);
await page.getByRole("button", { name: /Client Brief/ }).first().click();
await page.waitForTimeout(400);
out.push(["F4 original text unchanged", (await page.locator("main").innerText()).includes("Build a modern e-commerce website quickly")]);

await page.getByRole("button", { name: /Requirements/ }).first().click();
await page.waitForTimeout(400);
const reqCards = await page.locator("main button").count();
out.push(["F5 requirement cards", reqCards > 5]);
out.push(["F6 status badges", (await page.locator("main").innerText()).includes("Confirmed")]);

await page.getByRole("button", { name: /Client Brief/ }).first().click();
await page.waitForTimeout(300);
const marks = await page.locator("mark").count();
out.push(["F7 source highlights", marks > 0]);

// click a requirement card then verify source tab and ring
await page.getByRole("button", { name: /Requirements/ }).first().click();
await page.waitForTimeout(300);
await page.locator("main button").filter({ hasText: "Confirmed" }).first().click();
await page.waitForTimeout(500);
out.push(["F8 click requirement -> source", await page.locator("mark.ring-2").count() > 0]);

// findings four-part
await page.getByText("Vague term", { exact: false }).first().click();
await page.waitForTimeout(300);
const panelText = await page.locator("aside").last().innerText();
out.push(["F9 four-part finding", panelText.includes("Why it matters") && panelText.includes("What could go wrong") && panelText.includes("Ask the client")]);

// conflicts side by side
await page.getByRole("button", { name: "conflicts" }).click();
await page.waitForTimeout(300);
out.push(["F10 conflicts tab", (await page.locator("aside").last().innerText()).includes("No conflicts found") || (await page.locator("aside").last().innerText()).includes("Statement 1")]);

// dependencies
await page.getByRole("button", { name: "dependencies" }).click();
await page.waitForTimeout(300);
out.push(["F11 dependencies tab", (await page.locator("aside").last().innerText()).includes("Payment provider")]);

// questions priority + copy
await page.getByRole("button", { name: "questions" }).click();
await page.waitForTimeout(300);
const qtext = await page.locator("aside").last().innerText();
out.push(["F12 priority groups", /blocking/i.test(qtext) && /planning|refinement/i.test(qtext)]);
out.push(["F13 copy all button", await page.getByRole("button", { name: /Copy all questions/ }).count() > 0]);

// brief editor + checklist
await page.getByRole("button", { name: "Scope Brief" }).click();
await page.waitForTimeout(600);
out.push(["F14 Tiptap editor", await page.locator(".brief-editor .ProseMirror").count() > 0]);
out.push(["F15 checklist confirmed-only", (await page.locator("main").innerText()).includes("confirmed only")]);

// edit and save
await page.locator(".brief-editor .ProseMirror").click();
await page.keyboard.press("End");
await page.keyboard.type(" AUDIT-UI-EDIT");
await page.waitForTimeout(300);
await page.getByRole("button", { name: /Save edits/ }).click();
await page.waitForTimeout(600);
out.push(["F16 edit saved", (await page.locator(".brief-editor").innerText()).includes("AUDIT-UI-EDIT")]);

// reload persistence
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(900);
await page.locator("aside").nth(1).getByRole("button").filter({ hasText: "Untitled request" }).first().click();
await page.waitForTimeout(900);
await page.getByRole("button", { name: "Scope Brief" }).click();
await page.waitForTimeout(500);
out.push(["F17 reload persists", (await page.locator(".brief-editor").innerText()).includes("AUDIT-UI-EDIT")]);

const nonBackend = [...networkUrls].filter((u) => u.startsWith("http") && !u.includes("127.0.0.1:3000") && !u.includes("127.0.0.1:8000") && !u.includes("localhost:8000"));
out.push(["F18 no external network", nonBackend.length === 0]);
out.push(["F19 no console errors", consoleErrors.length === 0]);
await page.screenshot({ path: "C:/Users/darak/Downloads/wecodecoders/audit_scratch/frontend-final.png" });

const report = { checks: out.map(([name, ok]) => ({ name, status: ok ? "PASS" : "FAIL" })), consoleErrors, networkUrls: [...networkUrls], nonBackend };
fs.writeFileSync("C:/Users/darak/Downloads/wecodecoders/audit_scratch/frontend_results.json", JSON.stringify(report, null, 2));
for (const [name, ok] of out) console.log(name.padEnd(30) + (ok ? "PASS" : "FAIL"));
console.log("console errors:", consoleErrors.length, "non-backend URLs:", nonBackend.length);
await browser.close();
