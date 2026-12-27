/** Targeted live-browser retest after multilingual word-boundary repair. */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE = "http://localhost:3000";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const RUN = "C:/Users/darak/Downloads/3rdhackthon project/briefready/artifacts/manual_browser_audit/MBA-20261225T201323Z";
const SHOTS = path.join(RUN, "screenshots");
const TRACES = path.join(RUN, "traces");

const LIVE_014 =
  "मुझे एक college project assessment website चाहिए. Students should be able to register, create a team and submit their project title and abstract. Faculty should evaluate submissions using a marking rubric and give feedback. The website should be secure and easy to use on mobile.";
const SUBSTR =
  "मुझे एक college website चाहिए. Students should see information about courses, issues should be reported to the admin and students should register.";
const MUSIC =
  "Build a guitar learning website where teachers upload lessons and students can browse lessons, attend live classes and download lessons for offline practice. Students should track their daily practice sessions.";

const out = { run_id: "MBA-20261225T201323Z", retest_at: new Date().toISOString(), live014: {}, substr: {}, branch: {}, runtime: { console_errors: [], page_errors: [], failed_requests: [] } };
const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.setDefaultTimeout(30000);
let phase = "auth";
page.on("console", (m) => { if (m.type() === "error") out.runtime.console_errors.push({ phase, text: m.text() }); });
page.on("pageerror", (e) => out.runtime.page_errors.push({ phase, text: String(e) }));
page.on("requestfailed", (r) => out.runtime.failed_requests.push({ phase, method: r.method(), url: r.url(), failure: r.failure()?.errorText }));
const save = () => fs.writeFileSync(path.join(TRACES, "repair_retest.json"), JSON.stringify(out, null, 2));
const shot = async (name) => { await page.screenshot({ path: path.join(SHOTS, name) }); return name; };
const apiGet = async (p) => page.evaluate(async (url) => { const r = await fetch(url, { credentials: "include" }); return { status: r.status, body: await r.json().catch(() => null) }; }, p);

async function submit(title, text) {
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("heading", { name: "New request" }).waitFor();
  await page.getByPlaceholder("e.g. Bakery e-commerce website").fill(title);
  await page.getByPlaceholder("Optional client or team name").fill("Synthetic Repair Retest");
  await page.getByLabel("Client brief").fill(text);
  const p = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/requests");
  await page.getByRole("button", { name: "Analyze request" }).click();
  const created = await (await p).json();
  await page.getByRole("heading", { name: title }).waitFor({ timeout: 60000 });
  await page.locator('[data-testid^="requirement-card-"]').first().waitFor({ timeout: 60000 });
  await page.waitForLoadState("networkidle");
  const analysis = (await apiGet(`/api/requests/${created.id}/analysis`)).body;
  return { id: created.id, analysis, dom: (await page.locator("main").innerText()).replace(/\s+/g, " ") };
}

async function answer(qid, answer) {
  await page.getByTestId("tab-requirements").click();
  await page.getByRole("tab", { name: "Questions", exact: true }).click();
  const card = page.getByTestId(`question-${qid}`);
  await card.waitFor({ timeout: 15000 });
  await card.scrollIntoViewIfNeeded();
  await card.locator('input[placeholder="Type an answer..."], textarea').first().fill(answer);
  const p = page.waitForResponse((r) => r.request().method() === "PATCH" && /\/api\/requests\/[^/]+\/questions\/[^/]+$/.test(new URL(r.url()).pathname));
  await card.getByLabel("Save answer").click();
  const resp = await p;
  await page.waitForLoadState("networkidle");
  return resp.status();
}

try {
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Sign in to BriefReady" }).waitFor();
  await page.getByTestId("demo-owner").click();
  await page.getByText("Turn your idea into a complete, working application.").waitFor();

  phase = "LIVE-014-retest";
  const s14 = await submit("Multilingual College Assessment Retest", LIVE_014);
  const feeReqs = s14.analysis.requirements.filter((r) => /\bfees?\b|\bpayments?\b/i.test(r.statement || ""));
  const feedbackReqs = s14.analysis.requirements.filter((r) => /feedback/i.test(r.statement || ""));
  const offsetsExact = s14.analysis.requirements.filter((r) => r.quote).every((r) => LIVE_014.slice(r.start_char, r.end_char) === r.quote);
  await shot("live014_retest_after_fix.png");
  out.live014 = { request_id: s14.id, fee_or_payment_requirements: feeReqs, feedback_requirements: feedbackReqs.map((r) => ({ statement: r.statement, status: r.status, quote: r.quote })), all_quotes_offsets_exact: offsetsExact, confirmed_count: s14.analysis.summary.confirmed_count, visible_has_fee_payment: /Fee payment/i.test(s14.dom), dom_excerpt: s14.dom.slice(0, 500) };
  save();

  phase = "substr-retest";
  const ss = await submit("Multilingual Substring Retest", SUBSTR);
  const bad = ss.analysis.requirements.filter((r) => ["inform", "report", "fee"].includes((r.quote || "").toLowerCase()));
  await shot("substr_retest_after_fix.png");
  out.substr = { request_id: ss.id, bad_substring_quotes: bad, confirmed: ss.analysis.requirements.filter((r) => r.status === "confirmed").map((r) => r.statement) };
  save();

  phase = "branch-flow";
  const sb = await submit("Music Learning Branch Flow", MUSIC);
  const qs = sb.analysis.questions || [];
  const liveQ = qs.find((q) => /live class/i.test(q.text));
  const offlineQ = qs.find((q) => /offline/i.test(q.text));
  out.branch = { request_id: sb.id, questions: qs.map((q) => ({ id: q.id, text: q.text, rule_id: q.rule_id, status: q.status })), live_question: liveQ?.id || null, offline_question: offlineQ?.id || null };
  if (liveQ && offlineQ) {
    const sYes = await answer(liveQ.id, "Yes, include live classes.");
    await shot("live_branch_live_yes.png");
    const a1 = (await apiGet(`/api/requests/${sb.id}/analysis`)).body.questions;
    out.branch.after_yes = { http: sYes, target: a1.find((q) => q.id === liveQ.id), follow_ups: a1.filter((q) => q.parent_question_id === liveQ.id).map((q) => ({ id: q.id, text: q.text, status: q.status, follow_up_state: q.follow_up_state })) };
    const sNo = await answer(offlineQ.id, "No, streaming only. No offline downloads.");
    await shot("live_branch_offline_no.png");
    const a2 = (await apiGet(`/api/requests/${sb.id}/analysis`)).body.questions;
    out.branch.after_offline_no = { http: sNo, target: a2.find((q) => q.id === offlineQ.id) };
    const sRe = await answer(liveQ.id, "No, recorded lessons only. No live classes.");
    await shot("live_branch_live_no.png");
    const a3 = (await apiGet(`/api/requests/${sb.id}/analysis`)).body.questions;
    out.branch.after_live_reanswer_no = { http: sRe, target: a3.find((q) => q.id === liveQ.id), follow_ups: a3.filter((q) => q.parent_question_id === liveQ.id).map((q) => ({ id: q.id, status: q.status, follow_up_state: q.follow_up_state, retired_reason: q.retired_reason })) };
  }
  save();
  console.log(JSON.stringify({ ok: true, live014_fixed: out.live014.fee_or_payment_requirements.length === 0 && !out.live014.visible_has_fee_payment, substr_fixed: out.substr.bad_substring_quotes.length === 0, branch_found_both: !!(out.branch.live_question && out.branch.offline_question), runtime: Object.fromEntries(Object.entries(out.runtime).map(([k, v]) => [k, v.length])) }, null, 2));
} catch (e) {
  out.fatal_error = String(e?.stack || e);
  try { await shot(`retest_failure_${phase}.png`); } catch {}
  save();
  console.error("RETEST FAILED at", phase, e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
