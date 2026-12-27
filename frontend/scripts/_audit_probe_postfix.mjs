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

function verifyOffsets(raw, analysis) {
  const issues = [];
  let checkedReq = 0;
  let checkedFinding = 0;
  const walk = (items, label, withReq) => {
    for (const item of items || []) {
      if (withReq && typeof item.quote === "string" && item.quote) {
        if (Number.isInteger(item.start_char) && Number.isInteger(item.end_char)) {
          checkedReq += 1;
          if (raw.slice(item.start_char, item.end_char) !== item.quote) {
            issues.push({ kind: label, statement: item.statement, start_char: item.start_char, end_char: item.end_char });
          }
        }
      }
      for (const ev of item.evidence || []) {
        if (typeof ev.quote === "string" && ev.quote) {
          const s = Number.isInteger(ev.start) ? ev.start : ev.start_char;
          const e = Number.isInteger(ev.end) ? ev.end : ev.end_char;
          if (Number.isInteger(s) && Number.isInteger(e)) {
            checkedFinding += 1;
            if (raw.slice(s, e) !== ev.quote) {
              issues.push({ kind: `${label}_evidence`, quote: ev.quote, start: s, end: e, actual: raw.slice(s, e) });
            }
          }
        }
      }
    }
  };
  walk(analysis.requirements, "requirement", true);
  walk(analysis.findings, "finding", false);
  return { checked_requirement_slices: checkedReq, checked_evidence_slices: checkedFinding, mismatches: issues };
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
  await page.getByRole("heading", { name: title }).waitFor({ timeout: 60000 });
  await page.getByTestId("requirement-card-confirmed").first().waitFor({ timeout: 60000 });
  await page.waitForLoadState("networkidle");
  return { id: cj.id, create_status: cr.status(), original_text: cj.original_text };
}

async function collect(label, requestId, original, shotsPrefix) {
  const analysis = await api(`/api/requests/${requestId}/analysis`);
  const brief = await api(`/api/requests/${requestId}/brief`);
  const questionsApi = await api(`/api/requests/${requestId}/questions`);
  const depsApi = await api(`/api/requests/${requestId}/dependencies`);
  const a = analysis.body || {};
  const b = brief.body || {};
  const offsets = verifyOffsets(original, a);
  const reqs = (a.requirements || []).map((r) => ({
    id: r.id, statement: r.statement, type: r.type || r.requirement_type, status: r.status,
    quote: r.quote, start_char: r.start_char, end_char: r.end_char, quote_found: r.quote_found,
    evidence_status: r.evidence_status, semantic_support: r.semantic_support, exclusion: r.exclusion,
    conflict_flag: r.conflict_flag, category: r.category, actor: r.actor, action: r.action, object: r.object,
    reason: r.reason,
  }));
  const findings = (a.findings || []).map((f) => ({
    id: f.id, type: f.type || f.category, title: f.title, severity: f.severity,
    explanation: f.explanation, evidence: f.evidence, clarification_question: f.clarification_question,
  }));
  const questions = (a.questions || questionsApi.body || []).map((q) => ({ ...q }));
  const deps = a.dependencies || depsApi.body || [];
  const domText = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  const dom = {
    body_excerpt: domText.slice(0, 2500),
    body_has_undefined: /\bundefined\b|\bnull\b|NaN/.test(await page.locator("body").innerText()),
    confirmed_cards: await page.getByTestId("requirement-card-confirmed").count(),
    unclear_cards: await page.getByTestId("requirement-card-unclear").count(),
    missing_cards: await page.getByTestId("requirement-card-missing").count(),
  };
  return {
    label, request_id: requestId, original_text: original,
    analysis_status: analysis.status, brief_status: brief.status, questions_status: questionsApi.status,
    raw_original_echo: a.original_text ?? a.raw_text ?? null,
    summary: a.summary, meta: { engine: a.engine, prompt_version: a.prompt_version, validation_mode: a.validation_mode, llm: a.llm_metadata, intent: a.intent, language: a.language, domain_profile: a.domain_profile, project_type: a.project_type, created_at: a.created_at },
    requirement_count: reqs.length, requirements: reqs,
    findings_count: findings.length, findings,
    questions_count: questions.length, questions,
    dependencies_count: deps.length, dependencies: deps,
    radar: a.radar, radar_explanation: a.radar_explanation,
    offsets,
    brief_version: b.version, brief_approved: b.approved,
    brief: b.content || null,
    brief_keys: b.content ? Object.keys(b.content) : null,
    dom,
  };
}

const results = { base: BASE, started_at: new Date().toISOString(), prompts: PROMPTS, results: [] };
try {
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Sign in to BriefReady" }).waitFor();
  await page.screenshot({ path: path.join(SHOTS, "postfix_01_signin.png") });
  await page.getByTestId("demo-owner").click();
  await page.getByText("Turn your idea into a complete, working application.").waitFor();
  await page.screenshot({ path: path.join(SHOTS, "postfix_02_home.png") });

  let silentPosts = 0;
  const countPost = (r) => { if (r.method() === "POST" && new URL(r.url()).pathname === "/api/requests") silentPosts += 1; };
  page.on("request", countPost);
  await page.getByRole("button", { name: "E-commerce website", exact: true }).click();
  const sampleText = await page.locator("#guided-brief").inputValue();
  await page.waitForTimeout(500);
  page.off("request", countPost);
  results.sample_shortcut = { filled: sampleText.length, silent_posts: silentPosts };

  await page.locator("#guided-brief").fill("   ");
  results.guided_whitespace_disabled = await page.getByRole("button", { name: "Analyze project" }).isDisabled();
  await page.locator("#guided-brief").fill("");
  results.guided_empty_disabled = await page.getByRole("button", { name: "Analyze project" }).isDisabled();

  const live001 = await submitNew("LEAD LIVE-001 College Project Assessment", "Synthetic College Client (example.test)", PROMPTS.live001);
  await page.screenshot({ path: path.join(SHOTS, "postfix_03_live001_requirements.png"), fullPage: false });
  const c1 = await collect("LIVE-001", live001.id, PROMPTS.live001);
  c1.ui_required_terms = {};
  for (const term of ["College project assessment website", "Marking rubric", "Student registration", "Excluded"]) {
    c1.ui_required_terms[term] = c1.dom.body_excerpt.toLowerCase().includes(term.toLowerCase());
  }
  try {
    await page.getByRole("tab", { name: "Risk Radar", exact: true }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SHOTS, "postfix_04_live001_risk_radar.png") });
    c1.radar_tab_text = (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 2200);
    await page.getByRole("tab", { name: "Dependencies", exact: true }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SHOTS, "postfix_05_live001_dependencies.png") });
    c1.dependencies_tab_text = (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 2200);
    await page.getByRole("tab", { name: "Questions", exact: true }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SHOTS, "postfix_06_live001_questions.png") });
    c1.questions_tab_text = (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 2400);
  } catch (err) { c1.tab_nav_error = String(err); }
  await page.getByTestId("tab-source").click();
  await page.getByText(PROMPTS.live001, { exact: true }).waitFor();
  c1.source_visible_exact = true;
  await page.screenshot({ path: path.join(SHOTS, "postfix_07_live001_source.png") });
  await page.getByTestId("tab-brief").click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(SHOTS, "postfix_08_live001_brief.png") });
  c1.brief_ui_text = (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 2600);
  results.results.push(c1);

  const live002 = await submitNew("LEAD LIVE-002 College Events Vague", "Synthetic Events Client (example.test)", PROMPTS.live002);
  await page.screenshot({ path: path.join(SHOTS, "postfix_09_live002_requirements.png") });
  const c2 = await collect("LIVE-002", live002.id, PROMPTS.live002);
  await page.getByTestId("tab-brief").click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(SHOTS, "postfix_10_live002_brief.png") });
  c2.brief_ui_text = (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 2200);
  results.results.push(c2);

  const live003 = await submitNew("LEAD LIVE-003 Attendance Conflict", "Synthetic Attendance Client (example.test)", PROMPTS.live003);
  await page.screenshot({ path: path.join(SHOTS, "postfix_11_live003_requirements.png") });
  const c3 = await collect("LIVE-003", live003.id, PROMPTS.live003);
  try {
    await page.getByRole("tab", { name: "Conflicts", exact: true }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SHOTS, "postfix_12_live003_conflicts.png") });
    c3.conflicts_tab_text = (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 2600);
  } catch (err) { c3.tab_nav_error = String(err); }
  await page.getByTestId("tab-brief").click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(SHOTS, "postfix_13_live003_brief.png") });
  c3.brief_ui_text = (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 2600);
  results.results.push(c3);
} catch (err) {
  results.fatal_error = String(err?.stack || err);
  try { await page.screenshot({ path: path.join(SHOTS, "postfix_error.png") }); } catch {}
} finally {
  results.finished_at = new Date().toISOString();
  results.console_errors = consoleErrors;
  results.page_errors = pageErrors;
  results.failed_requests = failedRequests;
  fs.writeFileSync(path.join(TRACES, "postfix_live_probe.json"), JSON.stringify(results, null, 2));
  await browser.close();
}

const summary = results.results.map((r) => ({
  label: r.label, request_id: r.request_id, original_preserved: r.raw_original_echo === r.original_text,
  summary: r.summary, meta: r.meta,
  requirements: r.requirements.map((x) => `[${x.status}${x.exclusion ? "/excluded" : ""}${x.conflict_flag ? "/conflict" : ""}] ${x.statement} (quote=${JSON.stringify(x.quote)})`),
  findings: r.findings.map((f) => `[${f.severity}] ${f.type}: ${f.title} evidence=${JSON.stringify((f.evidence || []).map((e) => e.quote))}`),
  questions: r.questions.map((q) => `[${q.priority}/${q.status}] ${q.text}`),
  dependencies: r.dependencies.map((d) => `${d.from_requirement} -> ${d.to_decision} (${d.kind || d.provenance || ""})`),
  offsets: r.offsets, dom: { ...r.dom, body_excerpt: undefined },
  source_visible_exact: r.source_visible_exact,
  brief_version: r.brief_version, brief_approved: r.brief_approved,
  brief: r.brief, ui_required_terms: r.ui_required_terms,
  radar_tab_text: r.radar_tab_text, dependencies_tab_text: r.dependencies_tab_text,
  questions_tab_text: r.questions_tab_text, conflicts_tab_text: r.conflicts_tab_text, brief_ui_text: r.brief_ui_text,
}));
const out = { base: results.base, started_at: results.started_at, finished_at: results.finished_at, fatal_error: results.fatal_error || null, sample_shortcut: results.sample_shortcut, guided_whitespace_disabled: results.guided_whitespace_disabled, guided_empty_disabled: results.guided_empty_disabled, console_errors: results.console_errors, page_errors: results.page_errors, failed_requests: results.failed_requests, results: summary };
fs.writeFileSync(path.join(TRACES, "postfix_live_probe_summary.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify({ ok: !results.fatal_error, error: results.fatal_error || null, results: summary.map((r) => ({ label: r.label, request_id: r.request_id, summary: r.summary, meta: r.meta, offsets: r.offsets, dom: { ...r.dom, body_excerpt: undefined }, console_errors: results.console_errors.length })) }, null, 2));
