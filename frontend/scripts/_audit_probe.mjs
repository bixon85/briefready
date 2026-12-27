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

const PROMPTS = {
  live001: "I want to create a website for my college project assessment. Students should be able to register, create a team, submit their project title, abstract, technology stack, GitHub repository link and final report PDF. Faculty evaluators should be able to view assigned projects, evaluate submissions using a marking rubric, add comments and request corrections. Students should be able to see their marks and feedback. The admin should manage departments, students, faculty evaluators, project deadlines and final results. The website should be modern, secure, easy to use and work properly on mobile phones. I want the first version ready before the next semester assessment.",
  live002: "Create a simple and attractive website for managing college events. It should be fast and easy for everyone.",
  live003: "Build a student attendance website. Teachers should record attendance every day. The first message says the system must support student login, but later the client says students must not log in and should only view attendance through a public roll-number page. The project must launch in 20 days, but the same request also says final delivery is 45 days from approval. Do not include facial recognition or GPS tracking in the first release.",
};

const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
page.setDefaultTimeout(30000);
const consoleErrors = [];
const pageErrors = [];
const failedRequests = [];
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
page.on("pageerror", (e) => pageErrors.push(String(e)));
page.on("requestfailed", (r) => failedRequests.push({ url: r.url(), failure: r.failure()?.errorText }));

async function api(p) {
  return await page.evaluate(async (p) => {
    const r = await fetch(p, { credentials: "include" });
    let body = null;
    try { body = await r.json(); } catch {}
    return { status: r.status, body };
  }, p);
}

async function submitNew(title, client, prompt) {
  await page.getByRole("button", { name: "New", exact: true }).first().click();
  await page.getByRole("heading", { name: "New request" }).waitFor();
  await page.getByPlaceholder("e.g. Bakery e-commerce website").fill(title);
  await page.getByPlaceholder("Optional client or team name").fill(client);
  await page.getByLabel("Client brief").fill(prompt);
  if ((await page.getByLabel("Client brief").inputValue()) !== prompt) throw new Error("prompt not preserved in textarea");
  const created = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/requests");
  await page.getByRole("button", { name: "Analyze request" }).click();
  const cr = await created;
  const cj = await cr.json();
  await page.getByRole("heading", { name: title }).waitFor({ timeout: 45000 });
  await page.getByTestId("requirement-card-confirmed").first().waitFor({ timeout: 45000 });
  await page.waitForLoadState("networkidle");
  return { id: cj.id, create_status: cr.status(), original_text: cj.original_text };
}

async function collect(label, requestId, original) {
  const analysis = await api(`/api/requests/${requestId}/analysis`);
  const brief = await api(`/api/requests/${requestId}/brief`);
  const a = analysis.body || {};
  const reqs = (a.requirements || []).map((r) => ({
    id: r.id, statement: r.statement, type: r.type || r.requirement_type, status: r.status,
    quote: r.quote, quote_start: r.quote_start ?? r.start, quote_end: r.quote_end ?? r.end,
    quote_found: r.quote_found, evidence_status: r.evidence_status, semantic_support: r.semantic_support,
    exclusion: r.exclusion, actor: r.actor, action: r.action, object: r.object,
  }));
  const questions = (a.questions || []).map((q) => ({
    id: q.id, text: q.text, priority: q.priority, status: q.status, category: q.category,
    follow_up_state: q.follow_up_state, parent_question_id: q.parent_question_id,
    answered: q.answered, answer: q.answer, retired_reason: q.retired_reason, resolved: q.resolved,
    decision_key: q.decision_key,
  }));
  const deps = (a.dependencies || []).map((d) => ({ ...d }));
  const findings = (a.findings || []).map((f) => ({ id: f.id, type: f.type || f.category, title: f.title, severity: f.severity, explanation: f.explanation }));
  const dom = {
    body_excerpt: (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 1800),
    confirmed_cards: await page.getByTestId("requirement-card-confirmed").count(),
    unclear_cards: await page.getByTestId("requirement-card-unclear").count(),
    missing_cards: await page.getByTestId("requirement-card-missing").count(),
    body_has_undefined: /\bundefined\b|\bnull\b|NaN/.test(await page.locator("body").innerText()),
  };
  return {
    label, request_id: requestId, original_text: original,
    analysis_status: analysis.status, brief_status: brief.status,
    summary: a.summary, meta: { engine: a.engine, prompt_version: a.prompt_version, validation_mode: a.validation_mode, llm: a.llm_metadata, intent: a.intent, language: a.language, domain_profile: a.domain_profile, project_type: a.project_type, created_at: a.created_at },
    requirement_count: reqs.length, requirements: reqs,
    findings_count: findings.length, findings,
    questions_count: questions.length, questions,
    dependencies_count: deps.length, dependencies: deps,
    radar: a.radar, radar_explanation: a.radar_explanation,
    brief_version: brief.body?.version, brief_approved: brief.body?.approved,
    brief_keys: brief.body?.content ? Object.keys(brief.body.content) : null,
    brief: brief.body?.content,
    dom,
  };
}

const results = { base: BASE, started_at: new Date().toISOString(), prompts: PROMPTS, results: [] };
try {
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Sign in to BriefReady" }).waitFor();
  await page.screenshot({ path: path.join(SHOTS, "baseline_01_signin.png") });
  await page.getByTestId("demo-owner").click();
  await page.getByText("Turn your idea into a complete, working application.").waitFor();
  await page.screenshot({ path: path.join(SHOTS, "baseline_02_home.png") });

  // Sample shortcut must fill only, no silent API request.
  let silentPosts = 0;
  const countPost = (r) => { if (r.method() === "POST" && new URL(r.url()).pathname === "/api/requests") silentPosts += 1; };
  page.on("request", countPost);
  await page.getByRole("button", { name: "E-commerce website", exact: true }).click();
  const sampleText = await page.locator("#guided-brief").inputValue();
  await page.waitForTimeout(500);
  page.off("request", countPost);
  results.sample_shortcut = { filled: sampleText.length, silent_posts: silentPosts };

  // Guided-home empty button check
  await page.locator("#guided-brief").fill("   ");
  results.guided_whitespace_disabled = await page.getByRole("button", { name: "Analyze project" }).isDisabled();

  const live001 = await submitNew("LIVE-001 College Project Assessment", "Synthetic College Client (example.test)", PROMPTS.live001);
  await page.screenshot({ path: path.join(SHOTS, "baseline_03_live001_requirements.png") });
  results.results.push(await collect("LIVE-001", live001.id, PROMPTS.live001));

  // source tab
  await page.getByTestId("tab-source").click();
  await page.getByText(PROMPTS.live001, { exact: true }).waitFor();
  results.results[0].source_visible_exact = true;
  await page.screenshot({ path: path.join(SHOTS, "baseline_04_live001_source.png") });

  const live002 = await submitNew("LIVE-002 College Events Vague", "Synthetic Events Client (example.test)", PROMPTS.live002);
  await page.screenshot({ path: path.join(SHOTS, "baseline_05_live002_requirements.png") });
  results.results.push(await collect("LIVE-002", live002.id, PROMPTS.live002));

  const live003 = await submitNew("LIVE-003 Attendance Conflict", "Synthetic Attendance Client (example.test)", PROMPTS.live003);
  await page.screenshot({ path: path.join(SHOTS, "baseline_06_live003_requirements.png") });
  results.results.push(await collect("LIVE-003", live003.id, PROMPTS.live003));
} catch (err) {
  results.fatal_error = String(err?.stack || err);
  try { await page.screenshot({ path: path.join(SHOTS, "baseline_error.png") }); } catch {}
} finally {
  results.finished_at = new Date().toISOString();
  results.console_errors = consoleErrors;
  results.page_errors = pageErrors;
  results.failed_requests = failedRequests;
  fs.writeFileSync(path.join(TRACES, "baseline_live_probe.json"), JSON.stringify(results, null, 2));
  await browser.close();
}
console.log(JSON.stringify({ ok: !results.fatal_error, error: results.fatal_error || null, results: results.results.map((r) => ({ label: r.label, reqs: r.requirement_count, qs: r.questions_count, findings: r.findings_count, deps: r.dependencies_count, dom: r.dom, summary: r.summary, meta: r.meta, radar: r.radar })) }, null, 2));
