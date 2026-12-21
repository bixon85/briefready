/**
 * BriefReady — browser verification of the Round 1 plan's MVP features.
 *
 * Real request -> real analysis -> real UI -> real API persistence.
 * Run from frontend/: node ../frontend_checks/pdf_feature_browser_check.mjs
 */
import { chromium } from "playwright";

const APP = "http://127.0.0.1:3000";
const API = "http://127.0.0.1:8000/api";
const TITLE = "PDF Feature Browser Check";
const TEXT = "Build a modern e-commerce website quickly, with product listings and online payment.";

const results = [];
const consoleErrors = [];
const failedRequests = [];

function record(id, action, passed, detail = "") {
  results.push({ id, action, status: passed ? "PASS" : "FAIL", detail });
  console.log(`${passed ? "PASS" : "FAIL"} ${id} ${action}${detail ? " — " + detail : ""}`);
}

function expect(condition, detail) {
  if (!condition) throw new Error(detail);
  return "";
}

async function api(pathname, options = {}) {
  const res = await fetch(`${API}${pathname}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

async function check(id, action, fn) {
  try {
    record(id, action, true, (await fn()) || "");
  } catch (error) {
    record(id, action, false, String(error.message || error).split("\n")[0].slice(0, 220));
  }
}

for (const r of await api("/requests")) {
  if (r.title === TITLE) await api(`/requests/${r.id}`, { method: "DELETE" });
}
const created = await api("/requests", {
  method: "POST",
  body: JSON.stringify({ title: TITLE, client_name: "Plan Verification", text: TEXT }),
});
let requestId = created.id;
const analysis = await api(`/requests/${requestId}/analyze`, { method: "POST", body: "{}" });

const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  permissions: ["clipboard-read", "clipboard-write"],
});
const page = await context.newPage();
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
page.on("response", (res) => {
  if (res.url().includes("/api/") && res.status() >= 400) failedRequests.push(`${res.status()} ${res.url()}`);
});
const wait = (ms) => page.waitForTimeout(ms);
const panel = () => page.locator("aside").filter({ hasText: "Findings" });
const main = () => page.locator("main");

async function openRequest() {
  await page.getByRole("button", { name: "Requests", exact: true }).first().click();
  await wait(400);
  await page.locator("main .divide-y > button").filter({ hasText: TITLE }).first().click();
  await page.getByRole("heading", { name: TITLE }).waitFor({ timeout: 8000 });
  await wait(400);
}

try {
  await page.goto(APP, { waitUntil: "networkidle" });
  await wait(500);
  await openRequest();

  await check("P01", "Intake: original request visible verbatim in the UI", async () => {
    const text = await main().innerText();
    return expect(text.includes(TEXT), "original request text not visible");
  });

  await check("P02", "Requirements: Confirmed / Unclear / Missing labels rendered", async () => {
    await main().getByRole("button", { name: "Requirements" }).click();
    await wait(400);
    const text = await main().innerText();
    const labels = ["Confirmed", "Unclear", "Missing"].filter((x) => text.includes(x));
    return expect(labels.length === 3, `labels found: ${labels.join(",") || "none"}`);
  });

  await check("P03", "Evidence: exact quote and verification label shown", async () => {
    const cards = await main().locator("button.rounded-xl").count();
    const text = await main().innerText();
    expect(cards > 0, "no requirement cards");
    expect(text.includes("product listings"), "source quote missing");
    expect(text.includes("Evidence verified"), "verification label missing");
    return `cards=${cards}`;
  });

  await check("P04", "Ambiguity: vague term findings explain why they matter", async () => {
    await panel().getByRole("button", { name: "Risk Radar" }).click();
    await wait(300);
    const text = await panel().innerText();
    expect(text.includes("modern") && text.includes("quickly"), "vague terms not shown");
    const finding = panel().locator("button").filter({ hasText: /modern|quickly/i }).first();
    expect(await finding.count() > 0, "vague finding card not found");
    await finding.click(); // risk findings are collapsed by default
    await wait(250);
    const expanded = await panel().innerText();
    expect(/Why it matters:/.test(expanded), "no explanation shown after expanding finding");
    return "modern/quickly with explanations";
  });

  await check("P05", "Risk Radar: four scored dimensions displayed", async () => {
    const text = await panel().innerText();
    const dims = ["Scope confidence", "Evidence coverage", "Decision readiness", "Requirement stability"];
    const missing = dims.filter((d) => !text.includes(d));
    return expect(missing.length === 0, `missing dimensions: ${missing.join(",")}`);
  });

  await check("P06", "Brief: open decisions marked To be confirmed", async () => {
    await main().getByRole("button", { name: "Scope Brief" }).click();
    await wait(400);
    await main().getByRole("button", { name: "Open decisions" }).click();
    await wait(300);
    const text = await main().innerText();
    expect(text.includes("To be confirmed"), "open decisions lack To be confirmed");
    expect(text.includes("Approval note"), "approval note section missing");
    return "open decisions + approval note";
  });

  await check("P07", "Checklist: contains only confirmed requirements", async () => {
    const card = main().locator("div.rounded-xl").filter({ hasText: "Unclear and missing items never enter this checklist" }).last();
    const text = await card.innerText();
    const confirmed = analysis.requirements.filter((r) => r.status === "confirmed" && !r.conflict_flag);
    const others = analysis.requirements.filter((r) => r.status !== "confirmed");
    const included = confirmed.filter((r) => text.includes(r.statement)).length;
    const leaked = others.filter((r) => text.includes(r.statement)).length;
    expect(included > 0, "no confirmed items in checklist");
    expect(leaked === 0, `${leaked} unclear/missing items leaked into checklist`);
    return `confirmed=${included}/${confirmed.length} leaked=${leaked}`;
  });

  await check("P08", "Copy output: brief copied to the clipboard", async () => {
    await page.getByRole("button", { name: /Copy brief/ }).click();
    await wait(300);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip.includes("Project summary") && clip.includes("Deliverables checklist"), "clipboard content incomplete");
    return `chars=${clip.length}`;
  });

  await check("P09", "Ask BriefReady: answer grounded in this project", async () => {
    await panel().getByRole("button", { name: "Ask BriefReady" }).click();
    await wait(250);
    await page.getByRole("textbox", { name: "Ask BriefReady question" }).fill("Which payment gateway has the client selected?");
    await page.getByRole("button", { name: "Send question" }).click();
    await panel().getByText("Grounded in this project").waitFor({ timeout: 15000 });
    const text = await panel().innerText();
    expect(!/razorpay|stripe/i.test(text), "invented a payment provider");
    expect(/not (named|specified)|open decision/i.test(text), "did not state the decision is open");
    return "no invented provider";
  });

  await check("P10", "QA: transparent quality checks + feedback saved", async () => {
    await panel().getByRole("button", { name: "QA" }).click();
    await wait(250);
    const text = await panel().innerText();
    expect(text.includes("Output quality gate passed"), "quality gate state not shown");
    await page.getByRole("textbox", { name: "Feedback correction" }).fill("Browser verification note");
    await page.getByRole("button", { name: "Submit feedback" }).click();
    await wait(400);
    const feedback = await api(`/requests/${requestId}/feedback`);
    expect(feedback.length > 0, "feedback not persisted");
    return `feedback=${feedback.length}`;
  });

  await check("P11", "Changes: proposed follow-up saved without overwriting brief", async () => {
    await panel().getByRole("button", { name: "Changes" }).click();
    await wait(250);
    await page.getByRole("textbox", { name: "Proposed change text" }).fill("Also support gift cards.");
    await page.getByRole("button", { name: "Save as proposed change" }).click();
    await wait(400);
    const changes = await api(`/requests/${requestId}/proposed-changes`);
    const brief = await api(`/requests/${requestId}/brief`);
    expect(changes.length > 0, "proposed change not saved");
    expect(!brief.content.project_summary.includes("gift cards"), "approved brief was overwritten");
    return `changes=${changes.length}, brief unchanged`;
  });

  await check("P15", "Scope ledger: timeline visible in the Changes tab", async () => {
    const text = await panel().innerText();
    expect(/scope ledger/i.test(text), "ledger section missing");
    expect(text.includes("Analysis baseline"), "baseline entry missing");
    const ledger = await api(`/requests/${requestId}/scope-ledger`);
    expect(ledger.entries.length > 0, "ledger has no entries");
    return `entries=${ledger.entries.length}`;
  });

  await check("P12", "Findings tabs: all labels fit inside the panel", async () => {
    const box = await panel().boundingBox();
    const tabs = ["Risk Radar", "Conflicts", "Dependencies", "Questions", "Ask BriefReady", "QA", "Changes", "Comments"];
    const clipped = [];
    for (const name of tabs) {
      const b = await panel().getByRole("button", { name }).boundingBox();
      if (!b || b.x < box.x - 1 || b.x + b.width > box.x + box.width + 1) clipped.push(name);
    }
    expect(clipped.length === 0, `clipped: ${clipped.join(",")}`);
    return `tabs=${tabs.length}`;
  });

  await check("P13", "Persistence: reload keeps analysis and findings", async () => {
    await page.reload({ waitUntil: "networkidle" });
    await wait(600);
    await openRequest();
    const text = await main().innerText();
    expect(text.includes("Last analysed"), "analysis state lost after reload");
    const stored = await api(`/requests/${requestId}/analysis`);
    expect(stored.requirements.length === analysis.requirements.length, "stored analysis changed after reload");
    return `requirements=${stored.requirements.length}`;
  });

  await check("P14", "Hygiene: no console errors or failed API calls", async () => {
    expect(consoleErrors.length === 0, `console errors: ${consoleErrors.length}`);
    expect(failedRequests.length === 0, `failed API calls: ${failedRequests.length}`);
    return "clean";
  });
} finally {
  await browser.close();
  if (requestId) await api(`/requests/${requestId}`, { method: "DELETE" });
}

const passed = results.filter((r) => r.status === "PASS").length;
console.log(`\nSUMMARY ${passed}/${results.length}`);
for (const r of results.filter((x) => x.status === "FAIL")) console.log("FAILED:", r.id, r.action, "|", r.detail);
if (consoleErrors.length) console.log("CONSOLE ERRORS:", consoleErrors.slice(0, 6));
if (failedRequests.length) console.log("FAILED API:", failedRequests.slice(0, 6));
process.exit(passed === results.length ? 0 : 1);
