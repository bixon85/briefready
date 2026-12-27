/**
 * LIVE-008 live browser verification of the remaining `modified` and `conflict`
 * scope-ledger categories using fresh synthetic CraftCart fixtures.
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE = process.env.E2E_BASE_URL || "http://localhost:3000";
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const RUN_DIR = process.env.MBA_RUN_DIR;
if (!RUN_DIR) throw new Error("MBA_RUN_DIR required");
const SHOTS = path.join(RUN_DIR, "screenshots");
const TRACES = path.join(RUN_DIR, "traces");
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(TRACES, { recursive: true });
const OUTPUT = process.env.AUDIT_OUTPUT || "lead_scope_categories_live.json";
const PREFIX = process.env.AUDIT_SHOT_PREFIX || "lead_live008_categories";
const PASSWORD = "Synthetic#Audit2026!x";
const uid = Date.now().toString(36) + Math.floor(Math.random() * 1000);
const ownerEmail = `scope-${uid}@example.test`;
const TITLE = `LEAD LIVE-008 CraftCart Categories ${uid}`;
const BRIEF =
  "We need an e-commerce website with product listings, shopping cart, online payments and order tracking. " +
  "Customers can log in and register. Guest checkout is available. Delivery within 20 days. Budget is Rs 50,000. " +
  "Which payment provider should be used?";
const REPLY_1 =
  "Please add a customer review page and a wishlist. Remove order tracking. " +
  "The payment provider will be Razorpay. Delivery should be in 30 days. " +
  "Refund rules are still to be decided.";
const REPLY_2 = "Please add a blog section. Remove the wishlist.";

const report = {
  started_at: new Date().toISOString(),
  base_url: BASE,
  account: { owner_email: ownerEmail },
  project: { title: TITLE, brief: BRIEF, reply_1: REPLY_1, reply_2: REPLY_2 },
  checks: {},
  evidence: {},
  console_errors: [],
  page_errors: [],
  failed_requests: [],
};

const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
page.setDefaultTimeout(30000);
page.on("console", (m) => { if (m.type() === "error") report.console_errors.push({ text: m.text() }); });
page.on("pageerror", (e) => report.page_errors.push(String(e)));
page.on("requestfailed", (r) => report.failed_requests.push({ url: r.url(), failure: r.failure()?.errorText }));
async function shot(name) { await page.screenshot({ path: path.join(SHOTS, `${PREFIX}_${name}.png`), fullPage: false }); }
async function api(p) {
  return await page.evaluate(async (p) => {
    const r = await fetch(p, { credentials: "include" });
    let body = null;
    try { body = await r.json(); } catch {}
    return { status: r.status, body };
  }, p);
}

try {
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.getByTestId("auth-switch-register").click();
  await page.getByPlaceholder("e.g. Asha Patil").fill("Synthetic Scope Reviewer");
  await page.getByTestId("auth-email").fill(ownerEmail);
  await page.getByTestId("auth-password").fill(PASSWORD);
  const regRespPromise = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/auth/register");
  await page.getByTestId("auth-submit").click();
  const regResp = await regRespPromise;
  if (!regResp.ok()) throw new Error(`register failed: ${regResp.status()}`);
  await page.getByText("Turn your idea into a complete, working application.").waitFor({ timeout: 30000 });

  await page.getByRole("button", { name: "New", exact: true }).first().click();
  await page.getByRole("heading", { name: "New request" }).waitFor();
  await page.getByPlaceholder("e.g. Bakery e-commerce website").fill(TITLE);
  await page.getByPlaceholder("Optional client or team name").fill("Synthetic CraftCart Client (example.test)");
  await page.getByLabel("Client brief").fill(BRIEF);
  const createPromise = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/requests");
  await page.getByRole("button", { name: "Analyze request" }).click();
  const created = await (await createPromise).json();
  const projectId = created.id;
  await page.getByRole("heading", { name: TITLE }).waitFor({ timeout: 60000 });
  await page.getByTestId("requirement-card-confirmed").first().waitFor({ timeout: 60000 });
  await page.getByTestId("tab-brief").click();
  const approvePromise = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === `/api/requests/${projectId}/approve`);
  await page.getByTestId("approve-brief").click();
  const approveResp = await approvePromise;
  await page.getByText(/Approved/).first().waitFor({ timeout: 20000 });
  await page.waitForLoadState("networkidle");
  const baseline = await api(`/api/requests/${projectId}/brief`);
  report.evidence.baseline = { approve_status: approveResp.status(), version: baseline.body?.version, approved: baseline.body?.approved };
  report.checks.baseline_approved = approveResp.ok() && baseline.body?.approved === true && baseline.body?.version >= 1;

  // First client reply -> modified + added + removed + resolved + still_unresolved + unchanged
  await page.getByTestId("tab-scope").click();
  await page.getByTestId("scope-reply-input").waitFor();
  await page.getByTestId("scope-reply-input").fill(REPLY_1);
  const reply1Promise = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === `/api/requests/${projectId}/replies`);
  await page.getByTestId("scope-reply-submit").click();
  const reply1Resp = await reply1Promise;
  const changeSet1 = await reply1Resp.json();
  await page.getByTestId("scope-item-0").waitFor({ timeout: 20000 });
  const categories1 = await page.locator('[data-testid^="scope-item-"]').evaluateAll((els) => els.map((el) => el.getAttribute("data-category")));
  const modifiedItems = (changeSet1.items || []).filter((i) => i.category === "modified");
  const uiModified = await page.locator('[data-category="modified"]').count();
  report.evidence.reply_1 = {
    status: reply1Resp.status(),
    change_set_id: changeSet1.id,
    counts_by_category: changeSet1.counts_by_category,
    ui_categories: Array.from(new Set(categories1)),
    modified_items: modifiedItems.map((i) => ({ baseline_statement: i.baseline_statement, proposed_statement: i.proposed_statement, decision: i.decision })),
    ui_modified_cards: uiModified,
  };
  report.checks.modified_category_live = reply1Resp.status() === 201 && modifiedItems.length >= 1 && uiModified >= 1 && categories1.includes("modified");
  await shot("01_modified_category");

  // Reject the wishlist with a reason first, then accept the remaining pending
  // decisions and finalize so follow-up "Remove the wishlist" is a true conflict.
  const wishlistIdx = (changeSet1.items || []).findIndex((i) => (i.proposed_statement || "").toLowerCase().includes("wishlist"));
  if (wishlistIdx < 0) throw new Error("wishlist item not found in proposed change set");
  await page.getByTestId(`scope-reason-${wishlistIdx}`).fill("Deferred: not needed for first release.");
  const rejectPromise = page.waitForResponse((r) => r.request().method() === "POST" && /\/items\/[^/]+\/decision$/.test(new URL(r.url()).pathname));
  await page.getByTestId(`scope-reject-${wishlistIdx}`).click();
  const rejectResp = await rejectPromise;
  report.evidence.wishlist_rejected = { status: rejectResp.status(), item_index: wishlistIdx };
  await page.getByTestId("scope-bulk-accept").click();
  await page.waitForFunction(() => {
    const b = document.querySelector('[data-testid="scope-finalize"]');
    return b && !b.disabled;
  }, null, { timeout: 15000 });
  await page.getByTestId("scope-finalize-reason").fill("Synthetic live browser review of modified scope and timeline.");
  const finalizePromise = page.waitForResponse((r) => r.request().method() === "POST" && /\/api\/scope-changes\/[^/]+\/finalize$/.test(new URL(r.url()).pathname));
  await page.getByTestId("scope-finalize").click();
  const finalizeResp = await finalizePromise;
  const finalized = await finalizeResp.json();
  report.evidence.finalized = { status: finalizeResp.status(), change_set_status: finalized.status, result_version: finalized.result_version };
  report.checks.finalized_new_baseline = finalizeResp.ok() && finalized.status === "approved" && finalized.result_version > report.evidence.baseline.version;
  await shot("02_finalized_baseline");

  // Follow-up reply removing an already-removed feature -> conflict (informational)
  await page.getByTestId("scope-reply-input").fill(REPLY_2);
  const reply2Promise = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === `/api/requests/${projectId}/replies`);
  await page.getByTestId("scope-reply-submit").click();
  const reply2Resp = await reply2Promise;
  const changeSet2 = await reply2Resp.json();
  await page.locator('[data-category="conflict"]').first().waitFor({ timeout: 20000 });
  const categories2 = await page.locator('[data-testid^="scope-item-"]').evaluateAll((els) => els.map((el) => el.getAttribute("data-category")));
  const conflicts = (changeSet2.items || []).filter((i) => i.category === "conflict");
  const conflictText = (await page.locator('[data-category="conflict"]').first().innerText()).replace(/\s+/g, " ");
  report.evidence.reply_2 = {
    status: reply2Resp.status(),
    change_set_id: changeSet2.id,
    baseline_version: changeSet2.baseline_version,
    counts_by_category: changeSet2.counts_by_category,
    ui_categories: Array.from(new Set(categories2)),
    conflicts: conflicts.map((i) => ({ proposed_statement: i.proposed_statement, decision: i.decision, rationale: i.rationale })),
    ui_conflict_excerpt: conflictText.slice(0, 500),
  };
  report.checks.conflict_category_live = reply2Resp.status() === 201 && conflicts.length >= 1 && categories2.includes("conflict") && /conflict/i.test(conflictText);
  report.checks.conflict_informational_no_decision = conflicts.every((i) => i.decision === "not_required" && Boolean(i.rationale));
  await shot("03_conflict_category");

  report.failed_checks = Object.entries(report.checks).filter(([, v]) => !v).map(([k]) => k);
  report.passed = report.failed_checks.length === 0;
} catch (err) {
  report.fatal_error = String(err?.stack || err);
  report.passed = false;
  try { await shot("failure"); } catch {}
} finally {
  report.finished_at = new Date().toISOString();
  fs.writeFileSync(path.join(TRACES, OUTPUT), JSON.stringify(report, null, 2));
  await context.close();
  await browser.close();
}
console.log(JSON.stringify({ passed: report.passed, failed_checks: report.failed_checks || [], fatal_error: report.fatal_error || null, checks: report.checks, evidence: report.evidence }, null, 2));
process.exit(report.passed ? 0 : 1);
